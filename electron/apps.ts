import { access, cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { appsRoot, builtinAppsRoot } from "./paths.js";
import type { CustomAppDiagnostic, CustomAppPreview, CustomAppSummary } from "./types.js";

type RawManifest = Record<string, unknown>;

export async function discoverCustomApps(): Promise<CustomAppSummary[]> {
  const apps: CustomAppSummary[] = [];
  const seen = new Set<string>();
  await appendDiscoveredCustomApps(apps, seen, builtinAppsRoot(), "builtin", false);
  await mkdir(appsRoot(), { recursive: true });
  await appendDiscoveredCustomApps(apps, seen, appsRoot(), "local", true);
  appendBuiltinTemplateUpgrades(apps);
  return apps.sort((a, b) => a.name.localeCompare(b.name));
}

async function appendDiscoveredCustomApps(apps: CustomAppSummary[], seen: Set<string>, root: string, source: CustomAppSummary["source"], requireDirectory = true): Promise<void> {
  if (requireDirectory) await mkdir(root, { recursive: true });
  for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const appDir = path.join(root, entry.name);
    try {
      const app = await readCustomApp(appDir, source);
      if (seen.has(app.id)) continue;
      seen.add(app.id);
      apps.push(app);
    } catch {
      // Ignore incomplete app directories; import and preview surface validation errors.
    }
  }
}

export async function importCustomAppFolder(source: string): Promise<string> {
  const app = await readCustomApp(source, "local");
  const blocking = (app.diagnostics ?? []).filter((item) => item.status === "error");
  if (blocking.length > 0) throw new Error(`自定义应用 ${app.id} 未通过校验：${blocking.map((item) => item.message).join("；")}`);
  const root = appsRoot();
  await mkdir(root, { recursive: true });
  const target = path.join(root, app.id);
  if (path.resolve(source) === path.resolve(target)) return target;
  try {
    await access(target);
    throw new Error(`自定义应用 ${app.id} 已存在，请先删除或更换 app.json id`);
  } catch (error) {
    if (String(error).includes("已存在")) throw error;
  }
  await cp(source, target, { recursive: true, force: false, errorOnExist: true });
  await writeLifecycle(target, "installed");
  await readCustomApp(target, "local");
  return target;
}

export async function upgradeCustomAppFolder(source: string): Promise<string> {
  const app = await readCustomApp(source, "local");
  const blocking = (app.diagnostics ?? []).filter((item) => item.status === "error");
  if (blocking.length > 0) throw new Error(`自定义应用 ${app.id} 未通过校验：${blocking.map((item) => item.message).join("；")}`);
  const root = appsRoot();
  await mkdir(root, { recursive: true });
  const target = path.join(root, app.id);
  await access(target).catch(() => {
    throw new Error(`自定义应用 ${app.id} 尚未安装，不能升级`);
  });
  const previousLifecycle = await readLifecycle(target);
  if (path.resolve(source) !== path.resolve(target)) {
    await rm(target, { recursive: true, force: true });
    await cp(source, target, { recursive: true, force: false, errorOnExist: true });
  }
  await writeLifecycle(target, "upgraded", previousLifecycle.installedAt);
  await readCustomApp(target, "local");
  return target;
}

export async function removeCustomAppFolder(id: string): Promise<boolean> {
  if (!cleanId(id)) return false;
  const target = path.join(appsRoot(), id);
  await rm(target, { recursive: true, force: true });
  return true;
}

export async function customAppPreview(id: string): Promise<CustomAppPreview> {
  const app = (await discoverCustomApps()).find((item) => item.id === id);
  if (!app) throw new Error("自定义应用不存在");
  return {
    app,
    manifest: await readFile(path.join(app.path, "app.json"), "utf8"),
    files: await listFiles(app.path, app.path)
  };
}

export async function saveCustomAppManifest(id: string, manifestText: string): Promise<string> {
  if (!cleanId(id)) throw new Error("自定义应用 ID 不合法");
  const app = (await discoverCustomApps()).find((item) => item.id === id);
  if (!app) throw new Error("自定义应用不存在");
  if (app.source !== "local") throw new Error("内置自定义应用模板不能直接编辑，请先复制为本地副本。");
  const manifestPath = path.join(app.path, "app.json");
  const previous = await readFile(manifestPath, "utf8");
  await writeFile(manifestPath, ensureTrailingNewline(manifestText), { encoding: "utf8", mode: 0o600 });
  try {
    const updated = await readCustomApp(app.path, "local");
    const blocking = (updated.diagnostics ?? []).filter((item) => item.status === "error");
    if (blocking.length > 0) throw new Error(blocking.map((item) => item.message).join("；"));
    if (updated.id !== id) throw new Error("编辑现有自定义应用时不能修改 app.json id；如需新 ID，请复制模板或重新导入。");
  } catch (error) {
    await writeFile(manifestPath, previous, { encoding: "utf8", mode: 0o600 });
    throw error;
  }
  await writeLifecycle(app.path, "upgraded", app.lifecycle?.installedAt);
  return manifestPath;
}

export async function copyCustomAppTemplate(id: string, newId: string): Promise<string> {
  const source = (await discoverCustomApps()).find((item) => item.id === id);
  if (!source) throw new Error("自定义应用模板不存在");
  const cleanNewId = cleanId(newId);
  if (!cleanNewId) throw new Error("新自定义应用 ID 只能包含小写字母、数字、短横线、下划线和点");
  const target = path.join(appsRoot(), cleanNewId);
  await access(target).then(() => {
    throw new Error(`自定义应用 ${cleanNewId} 已存在`);
  }).catch((error) => {
    if (String(error).includes("已存在")) throw error;
  });
  await mkdir(appsRoot(), { recursive: true });
  await cp(source.path, target, { recursive: true, force: false, errorOnExist: true });
  const manifestPath = path.join(target, "app.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as RawManifest;
  manifest.id = cleanNewId;
  manifest.name = `${stringValue(manifest.name) || source.name} 副本`;
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  await writeLifecycle(target, "installed", undefined, source.source === "builtin"
    ? { id: source.id, version: source.version }
    : source.lifecycle?.templateOrigin);
  await readCustomApp(target, "local");
  return target;
}

export async function applyCustomAppUpgrade(id: string, upgradeId: string): Promise<string> {
  const app = (await discoverCustomApps()).find((item) => item.id === id);
  if (!app || app.source !== "local") throw new Error("只能升级已安装的本地自定义应用");
  const upgrade = app.availableUpgrades?.find((item) => item.id === upgradeId);
  if (!upgrade) throw new Error("该自定义应用当前没有可应用的内置升级");
  const templateId = upgrade.kind === "builtin-template"
    ? app.lifecycle?.templateOrigin?.id
    : "template.hotel-checkin";
  if (!templateId) throw new Error("缺少内置模板来源，已停止升级");
  const template = (await discoverCustomApps()).find((item) => item.source === "builtin" && item.id === templateId);
  if (!template) throw new Error(`内置模板 ${templateId} 不存在，已停止升级`);
  return applyBuiltinTemplateUpgrade(app, template);
}

async function readCustomApp(appDir: string, source: CustomAppSummary["source"]): Promise<CustomAppSummary> {
  const manifestText = await readFile(path.join(appDir, "app.json"), "utf8");
  const manifest = JSON.parse(manifestText) as RawManifest;
  const id = cleanId(requiredString(manifest, "id"));
  if (!id) throw new Error("app.json id 只能包含小写字母、数字、短横线、下划线和点");
  const name = requiredString(manifest, "name");
  const description = stringValue(manifest.description);
  const version = stringValue(manifest.version) || "0.0.0";
  const entryRaw = objectValue(manifest.entry);
  const entryType = stringValue(entryRaw.type) || "node";
  if (!["node", "executable", "webview", "mcp-adapter", "workflow"].includes(entryType)) {
    throw new Error(`不支持的自定义应用 entry.type: ${entryType}`);
  }
  const command = stringValue(entryRaw.command);
  const args = arrayStrings(entryRaw.args);
  if (["node", "executable"].includes(entryType) && !command) {
    throw new Error("node 或 executable 自定义应用必须声明 entry.command");
  }
  const capabilitiesRaw = objectValue(manifest.capabilities);
  const permissionsRaw = objectValue(manifest.permissions);
  const contextPolicyRaw = objectValue(manifest.contextPolicy);
  const recentImagesRaw = objectValue(contextPolicyRaw.recentImages);
  const desktopAutomationRaw = objectValue(permissionsRaw.desktopAutomation);
  const legacyHotelCheckin = source === "local"
    && Object.keys(objectValue(manifest.hotelCheckin)).length > 0
    && permissionsRaw.commandApproval !== "direct";
  const entry = {
    type: entryType as CustomAppSummary["entry"]["type"],
    command,
    args
  };
  const capabilities = {
    agentCallable: booleanValue(capabilitiesRaw.agentCallable),
    commandCallable: booleanValue(capabilitiesRaw.commandCallable),
    scheduledCallable: booleanValue(capabilitiesRaw.scheduledCallable),
    hasUi: booleanValue(capabilitiesRaw.hasUi)
  };
  const permissions = {
    network: booleanValue(permissionsRaw.network),
    filesystem: arrayStrings(permissionsRaw.filesystem),
    requiresOwnerApproval: booleanValue(permissionsRaw.requiresOwnerApproval),
    commandApproval: permissionsRaw.commandApproval === "direct" ? "direct" as const : "policy" as const,
    desktopAutomation: {
      screenCapture: booleanValue(desktopAutomationRaw.screenCapture),
      accessibility: booleanValue(desktopAutomationRaw.accessibility),
      clipboard: booleanValue(desktopAutomationRaw.clipboard),
      keyboardInput: booleanValue(desktopAutomationRaw.keyboardInput),
      autoSend: booleanValue(desktopAutomationRaw.autoSend)
    }
  };
  const contextPolicy = {
    recentImages: {
      enabled: booleanValue(recentImagesRaw.enabled),
      maxMessages: Math.max(1, Math.min(50, Number(recentImagesRaw.maxMessages) || 20)),
      sameSender: recentImagesRaw.sameSender !== false,
      beforeTrigger: recentImagesRaw.beforeTrigger !== false
    }
  };
  const lifecycle = await readLifecycle(appDir);
  return {
    id,
    name,
    description,
    version,
    path: appDir,
    source,
    entry,
    capabilities,
    permissions,
    contextPolicy,
    lifecycle,
    availableUpgrades: legacyHotelCheckin ? [{
      id: "hotel-checkin-direct-command",
      kind: "compatibility",
      title: "签到命令直接执行",
      description: "取消每次签到前的 Owner 确认，保留现有表格、Sheet 和列映射配置。"
    }] : [],
    diagnostics: customAppDiagnostics({ entry, capabilities, permissions })
  };
}

function customAppDiagnostics(app: Pick<CustomAppSummary, "entry" | "capabilities" | "permissions">): CustomAppDiagnostic[] {
  const diagnostics: CustomAppDiagnostic[] = [];
  if (!app.capabilities.agentCallable && !app.capabilities.commandCallable && !app.capabilities.scheduledCallable && !app.capabilities.hasUi) {
    diagnostics.push({ status: "warn", message: "未声明任何调用面，导入后无法被命令、定时任务或 UI 使用" });
  }
  if (app.entry.type === "webview" && !app.capabilities.hasUi) {
    diagnostics.push({ status: "warn", message: "entry.type=webview 但未声明 capabilities.hasUi=true" });
  }
  if (app.entry.type === "mcp-adapter") {
    diagnostics.push({ status: "warn", message: "mcp-adapter 仅作为生命周期和治理元数据接入，当前不会直接执行" });
  }
  if (app.entry.type === "workflow") {
    diagnostics.push({ status: "warn", message: "workflow 类型仅作为元数据接入，当前执行请使用套件 Workflow" });
  }
  if (app.entry.type === "executable" && !app.permissions.requiresOwnerApproval) {
    diagnostics.push({ status: "warn", message: "executable 入口建议开启 requiresOwnerApproval" });
  }
  if (app.permissions.network && !app.permissions.requiresOwnerApproval) {
    diagnostics.push({ status: "warn", message: "声明网络权限的应用建议开启 Owner 审批" });
  }
  if (app.permissions.commandApproval === "direct" && app.permissions.requiresOwnerApproval) {
    diagnostics.push({ status: "warn", message: "requiresOwnerApproval=true 优先于 commandApproval=direct，命令仍会要求 Owner 审批" });
  }
  const desktop = app.permissions.desktopAutomation;
  if (desktop && (desktop.screenCapture || desktop.accessibility || desktop.clipboard || desktop.keyboardInput)) {
    diagnostics.push({ status: "warn", message: "声明桌面自动化权限，需要 macOS 屏幕录制或辅助功能授权，默认应只生成草稿" });
  }
  if (desktop?.autoSend) {
    diagnostics.push({ status: "error", message: "桌面自动化 autoSend 当前不开放；请先使用草稿模式并由用户手动发送" });
  }
  for (const scope of app.permissions.filesystem) {
    if (!["workspace", "state", "readonly"].includes(scope)) {
      diagnostics.push({ status: "error", message: `不支持的 filesystem 权限：${scope}` });
    }
  }
  if (diagnostics.length === 0) diagnostics.push({ status: "ok", message: "manifest 校验通过" });
  return diagnostics;
}

function requiredString(manifest: RawManifest, key: string): string {
  const value = stringValue(manifest[key]);
  if (!value) throw new Error(`app.json 缺少 ${key}`);
  return value;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function objectValue(value: unknown): RawManifest {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RawManifest : {};
}

function arrayStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item).trim()).filter(Boolean);
}

function booleanValue(value: unknown): boolean {
  return value === true;
}

function ensureTrailingNewline(value: string): string {
  return value.endsWith("\n") ? value : `${value}\n`;
}

function cleanId(value: string): string {
  return /^[a-z0-9._-]+$/.test(value) ? value : "";
}

async function readLifecycle(appDir: string): Promise<NonNullable<CustomAppSummary["lifecycle"]>> {
  const lifecycle: Partial<NonNullable<CustomAppSummary["lifecycle"]>> = await readFile(path.join(appDir, ".qft-app-state.json"), "utf8")
    .then((value) => JSON.parse(value) as Partial<NonNullable<CustomAppSummary["lifecycle"]>>)
    .catch(() => ({}));
  return {
    installedAt: typeof lifecycle.installedAt === "string" ? lifecycle.installedAt : undefined,
    updatedAt: typeof lifecycle.updatedAt === "string" ? lifecycle.updatedAt : undefined,
    status: lifecycle.status === "installed" || lifecycle.status === "upgraded" ? lifecycle.status : "legacy",
    templateOrigin: lifecycle.templateOrigin
      && typeof lifecycle.templateOrigin.id === "string"
      && typeof lifecycle.templateOrigin.version === "string"
      ? { id: lifecycle.templateOrigin.id, version: lifecycle.templateOrigin.version }
      : undefined
  };
}

async function writeLifecycle(
  appDir: string,
  status: "installed" | "upgraded",
  installedAt?: string,
  templateOrigin?: NonNullable<CustomAppSummary["lifecycle"]>["templateOrigin"]
): Promise<void> {
  const existing: NonNullable<CustomAppSummary["lifecycle"]> = await readLifecycle(appDir).catch(() => ({ status: "legacy" as const }));
  const now = new Date().toISOString();
  await writeFile(path.join(appDir, ".qft-app-state.json"), `${JSON.stringify({
    installedAt: installedAt ?? existing.installedAt ?? now,
    updatedAt: now,
    status,
    templateOrigin: templateOrigin ?? existing.templateOrigin
  }, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
}

function appendBuiltinTemplateUpgrades(apps: CustomAppSummary[]): void {
  const templates = new Map(apps.filter((app) => app.source === "builtin").map((app) => [app.id, app]));
  for (const app of apps) {
    const origin = app.source === "local" ? app.lifecycle?.templateOrigin : undefined;
    const template = origin ? templates.get(origin.id) : undefined;
    if (!origin || !template || compareVersions(template.version, origin.version) <= 0) continue;
    app.availableUpgrades = [...(app.availableUpgrades ?? []), {
      id: `builtin-template:${template.id}:${template.version}`,
      kind: "builtin-template",
      title: `${template.name} ${template.version}`,
      description: `从内置模板 ${origin.version} 升级到 ${template.version}；保留应用 ID、名称和业务配置。`,
      fromVersion: origin.version,
      toVersion: template.version
    }];
  }
}

async function applyBuiltinTemplateUpgrade(app: CustomAppSummary, template: CustomAppSummary): Promise<string> {
  const backupRoot = await mkdtemp(path.join(os.tmpdir(), "qft-app-upgrade-"));
  const backup = path.join(backupRoot, app.id);
  await cp(app.path, backup, { recursive: true });
  try {
    const localManifest = JSON.parse(await readFile(path.join(app.path, "app.json"), "utf8")) as RawManifest;
    const templateManifest = JSON.parse(await readFile(path.join(template.path, "app.json"), "utf8")) as RawManifest;
    const mergedManifest = mergeTemplateManifest(templateManifest, localManifest);
    await cp(template.path, app.path, {
      recursive: true,
      force: true,
      filter: (source) => path.basename(source) !== "app.json" && path.basename(source) !== ".qft-app-state.json"
    });
    await writeFile(path.join(app.path, "app.json"), `${JSON.stringify(mergedManifest, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    await writeLifecycle(app.path, "upgraded", app.lifecycle?.installedAt, { id: template.id, version: template.version });
    await readCustomApp(app.path, "local");
    return app.path;
  } catch (error) {
    await rm(app.path, { recursive: true, force: true });
    await cp(backup, app.path, { recursive: true });
    throw error;
  } finally {
    await rm(backupRoot, { recursive: true, force: true });
  }
}

function mergeTemplateManifest(template: RawManifest, local: RawManifest): RawManifest {
  const platformKeys = new Set(["id", "name", "description", "version", "entry", "capabilities", "permissions", "contextPolicy"]);
  const businessConfig = Object.fromEntries(Object.entries(local).filter(([key]) => !platformKeys.has(key)));
  const merged = deepMerge(template, businessConfig);
  merged.id = local.id;
  merged.name = local.name;
  merged.permissions = deepMerge(objectValue(template.permissions), objectValue(local.permissions));
  merged.contextPolicy = deepMerge(objectValue(template.contextPolicy), objectValue(local.contextPolicy));
  return merged;
}

function deepMerge(base: RawManifest, override: RawManifest): RawManifest {
  const result: RawManifest = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const current = result[key];
    result[key] = isPlainObject(current) && isPlainObject(value)
      ? deepMerge(current, value)
      : value;
  }
  return result;
}

function isPlainObject(value: unknown): value is RawManifest {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function compareVersions(left: string, right: string): number {
  const parse = (value: string) => value.split(/[.+-]/).slice(0, 3).map((part) => Number(part) || 0);
  const a = parse(left);
  const b = parse(right);
  for (let index = 0; index < 3; index += 1) {
    if ((a[index] ?? 0) !== (b[index] ?? 0)) return (a[index] ?? 0) - (b[index] ?? 0);
  }
  return 0;
}

async function listFiles(root: string, current: string): Promise<string[]> {
  const result: string[] = [];
  for (const entry of await readdir(current, { withFileTypes: true }).catch(() => [])) {
    if (entry.name === ".git") continue;
    const target = path.join(current, entry.name);
    if (entry.isDirectory()) result.push(...await listFiles(root, target));
    else if (entry.name !== ".qft-app-state.json") result.push(path.relative(root, target));
    if (result.length >= 200) break;
  }
  return result;
}
