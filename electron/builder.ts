import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { builderWorkspaceRoot, skillsRoot } from "./paths.js";
import { runBrowserAgentTask } from "./browser-agent.js";
import { discoverSkills } from "./skills.js";
import type {
  AppConfig,
  AuthExplorationAttempt,
  AuthExplorationReport,
  BotCommandBinding,
  BrowserAgentAuthenticationFlow,
  BrowserAgentMode,
  BrowserSkillBuilderInput,
  BrowserSkillDraft,
  BuilderChatMessage,
  BuilderChatResponse,
  BuilderConfigChange,
  BuilderConfigDraft,
  BuilderDraft,
  BuilderDraftSummary,
  BuilderGenericSkillDraft,
  BuilderSkillFile,
  BuilderState,
  ScheduledTask
} from "./types.js";

type StoredChat = BuilderState["chats"][number];

const AUTH_FLOWS: BrowserAgentAuthenticationFlow[] = [
  "none",
  "external-wait",
  "credential-login",
  "captcha-assisted",
  "otp-assisted",
  "manual-input",
  "custom"
];

type BuilderChatMode = "create" | "create-skill" | "create-browser" | "revise" | "revise-skill" | "revise-browser" | "config";

export async function builderState(): Promise<BuilderState> {
  await ensureBuilderRoots();
  const chats = await readStoredChats();
  const drafts = await readDraftSummaries();
  return { chats, drafts };
}

export async function sendBuilderChatMessage(config: AppConfig, input: { chatId?: string; text: string; targetSkillName?: string; mode?: BuilderChatMode; useKernel?: boolean }): Promise<BuilderChatResponse> {
  await ensureBuilderRoots();
  const text = String(input.text ?? "").trim();
  if (!text) throw new Error("请输入要创建或配置的内容。");
  const chat = await getOrCreateChat(input.chatId, text);
  const userMessage = chatMessage("user", text);
  chat.messages.push(userMessage);
  const drafts: BuilderDraft[] = [];
  const responseLines: string[] = [];

  if (input.mode === "revise-browser") {
    const draft = await createSkillRevisionDraft(String(input.targetSkillName ?? ""), text, { target: "browser-workflow" });
    drafts.push(draft);
    responseLines.push(`已基于现有 Browser Workflow Kit「${draft.skillName}」生成契约修改草稿。`);
    responseLines.push("本次只调整 browser-workflow.json 与修订记录；认证 flow、触发词、排除触发词、敏感动作和浏览器模式评估都属于 Browser Workflow Kit 层。");
  } else if (input.mode === "revise" || input.mode === "revise-skill" || input.targetSkillName) {
    const draft = await createSkillRevisionDraft(String(input.targetSkillName ?? ""), text, { target: "skill" });
    drafts.push(draft);
    responseLines.push(`已基于现有 Skill「${draft.skillName}」生成指令修改草稿。`);
    responseLines.push("本次只调整 SKILL.md、knowledge/、references/ 或受控 scripts/ 文字与指令；不会修改 browser-workflow.json。");
    responseLines.push("发布后会写入本地 Skill 市场；外部导入、本地生成、Git 市场或内置来源都可修改。Git 市场和内置来源会生成本地覆盖版本，不会修改原始来源。");
  } else if (input.mode === "config" || looksLikeConfigRequest(text)) {
    const draft = await createConfigDraftFromText(config, text);
    drafts.push(draft);
    responseLines.push(`已生成配置变更草稿「${draft.title}」。`);
    responseLines.push("请检查变更摘要和风险，确认后再应用到真实配置。");
  } else if (input.mode === "create-browser" || looksLikeBrowserSkillRequest(text)) {
    const draft = await createBrowserSkillDraft(inferBrowserSkillInput(text));
    drafts.push(draft);
    responseLines.push(`已生成浏览器能力 Skill 草稿「${draft.skillName}」。`);
    responseLines.push("下一步可以先运行认证探索 Loop，确认 isolated 无头是否可用，再发布到本地 Skill 市场。");
  } else {
    const draft = await createGenericSkillDraft(text);
    drafts.push(draft);
    responseLines.push(`已生成普通 Skill 草稿「${draft.skillName}」。`);
    responseLines.push("这个草稿只在 Builder 工作区内，发布后才会进入本地 Skill 市场，且默认不授权给任何 Bot。");
  }

  if (input.useKernel) {
    responseLines.push("");
    responseLines.push(await builderKernelNoteOrFallback(config, text, drafts, responseLines.join("\n")));
  }

  const assistantMessage = chatMessage("assistant", responseLines.join("\n"), drafts.map((draft) => draft.id));
  chat.messages.push(assistantMessage);
  await writeChat(chat);
  return { chatId: chat.id, message: assistantMessage, drafts };
}

async function builderKernelNoteOrFallback(config: AppConfig, text: string, drafts: BuilderDraft[], controlledSummary: string): Promise<string> {
  try {
    const { runTextModel } = await import("./claude.js");
    const answer = await runTextModel(config, builderKernelPrompt(config, text, drafts, controlledSummary));
    return answer.trim() || "内核没有补充说明。草稿已按受控流程生成，请在右侧详情中继续检查。";
  } catch {
    return "内核暂不可用，已使用受控规则生成草稿。可检查模型 Provider 配置或网络连接。";
  }
}

function builderKernelPrompt(config: AppConfig, text: string, drafts: BuilderDraft[], controlledSummary: string): string {
  return [
    "你是 QuarkfanTools Single 2.3.x 的 Builder 内核，运行在能力工厂页面。",
    "你的职责是帮助用户通过对话创建或修改 Skill 指令层、Browser Workflow Kit 浏览器契约层、认证探索计划和 Bot 配置草稿。",
    "重要边界：草稿文件、配置草稿、发布、认证探索、应用配置都由应用内受控 TypeScript 代码执行。你只能解释、追问、指出风险和建议下一步，不能声称已经写入真实配置、发布 Skill、打开 Chrome、执行登录、保存凭据或完成授权。",
    "Builder 和系统问答助手完全分开：Builder 负责产出能力和草稿；系统问答助手负责系统配置问答、排障和打开配置页面。",
    "必须区分两层：修改 Skill 指令层时只讨论 SKILL.md、knowledge/、references/、受控 scripts/ 的说明和执行要求；修改 Browser Workflow Kit 契约层时才讨论 browser-workflow.json、认证 flow、触发词、排除触发词、敏感动作、浏览器模式和认证探索。",
    "修改现有能力时，外部导入、本地生成、Git 市场或内置来源都允许作为目标。你只能解释修改草稿、指出可能影响和建议验证，不要声称已经改动原始 Skill；发布后才会写入本地 Skill 市场。Git 市场和内置来源发布后形成本地覆盖版本。",
    "Browser Workflow Kit 规则：新增后台类 Skill 优先改 Skill 自己的 browser-workflow.json、knowledge/、references/ 和受控 scripts/，不要把客户系统特例堆进 Runtime。",
    "认证规则：OMS/扫码/外部认证是 external-wait；魔表/账号密码验证码是 credential-login 或 captcha-assisted。不能用“登录页”“授权”“keepAlive”等泛化条件触发扫码早退。",
    "浏览器规则：默认 isolated 无头隔离。只有用户明确要求可见浏览器时，才允许探索 managed-browser；可见窗口被拒绝时应降级无头继续，不代表拒绝任务。",
    "配置规则：OAuth 已授权只代表 token 可用，不代表 scope 充足；缺 scope 要加入 Bot 用户态 OAuth 额外权限后重新授权，并确认飞书开放平台开通。",
    "请用中文回答，短一些。不要输出 Markdown 表格，不要输出 JSON。回答应包含：已生成什么、还缺什么信息、下一步建议、主要风险。",
    "",
    "当前本机配置摘要：",
    builderConfigKernelSummary(config),
    "",
    "受控流程已生成的草稿：",
    drafts.map((draft) => `- ${draft.title} / ${draft.kind} / ${draft.status} / ${draft.summary}`).join("\n") || "- 无",
    "",
    "受控流程基础回复：",
    controlledSummary,
    "",
    "用户输入：",
    text
  ].join("\n");
}

function builderConfigKernelSummary(config: AppConfig): string {
  return [
    `Bot 数量：${config.bots.length}`,
    `模型 Provider：${config.model.providerName || config.model.providerId || "未命名"} / ${config.model.model || "未填写"} / ${(config.model.providers ?? []).length || 1} 个 Provider`,
    `全局 MCP：${config.mcpServers.length}`,
    `运行并发：${config.runtime.maxConcurrentTasks}`,
    "Bot 摘要：",
    ...config.bots.map((bot) => `- ${bot.name} (${bot.id}) enabled=${bot.enabled} skills=${bot.skillNames.length} commands=${(bot.commandBindings ?? []).length} schedules=${(bot.scheduledTasks ?? []).length} oauthScopes=${(bot.oauthScopes ?? []).length}`)
  ].join("\n");
}

export async function createBrowserSkillDraft(input: BrowserSkillBuilderInput): Promise<BrowserSkillDraft> {
  await ensureBuilderRoots();
  const normalized = normalizeBrowserSkillInput(input);
  const now = new Date().toISOString();
  const id = `browser-skill-${Date.now()}-${randomUUID().slice(0, 8)}`;
  const draftRoot = draftPath(id);
  const workflow = browserWorkflow(normalized);
  const files = browserSkillFiles(normalized, workflow);
  const validation = validateBrowserSkillDraft(normalized, workflow);
  const draft: BrowserSkillDraft = {
    id,
    kind: "browser-skill",
    title: `浏览器 Skill：${normalized.name}`,
    status: validation.status === "error" ? "failed" : "draft",
    createdAt: now,
    updatedAt: now,
    path: draftRoot,
    summary: `${normalized.startUrl} / ${normalized.authFlow} / 默认 isolated`,
    skillId: normalized.id!,
    skillName: normalized.name,
    input: normalized,
    files,
    workflow,
    validation
  };
  await writeDraft(draft);
  return draft;
}

export async function createGenericSkillDraft(text: string): Promise<BuilderGenericSkillDraft> {
  await ensureBuilderRoots();
  const name = inferName(text) || "新 Skill";
  const skillId = slugify(name) || `skill-${Date.now()}`;
  const now = new Date().toISOString();
  const id = `skill-${Date.now()}-${randomUUID().slice(0, 8)}`;
  const files: BuilderSkillFile[] = [{
    path: "SKILL.md",
    content: [
      "---",
      `name: ${name}`,
      `description: ${singleLine(text).slice(0, 120) || "通过能力工厂创建的 Skill"}`,
      "---",
      "",
      `# ${name}`,
      "",
      "你是这个 Skill 的执行 Agent。优先使用本 Skill 的 `knowledge/` 和 `references/`，并在回答中明确说明信息来源。",
      "",
      "## 适用场景",
      "",
      `- ${singleLine(text) || "用户通过对话描述的任务"}`,
      "",
      "## 工作要求",
      "",
      "- 不要编造未知信息。",
      "- 涉及外部系统、凭据或敏感动作时，先说明需要的输入和边界。",
      "- 需要新增浏览器自动化时，应改用 Browser Workflow Kit Skill 草稿。",
      ""
    ].join("\n")
  }];
  const draft: BuilderGenericSkillDraft = {
    id,
    kind: "skill",
    title: `Skill：${name}`,
    status: "draft",
    createdAt: now,
    updatedAt: now,
    path: draftPath(id),
    summary: "普通 Skill 草稿，发布后进入本地 Skill 市场。",
    skillId,
    skillName: name,
    files,
    validation: { status: "ok", issues: [] }
  };
  await writeDraft(draft);
  return draft;
}

export async function createSkillRevisionDraft(skillName: string, text: string, options: { target?: "skill" | "browser-workflow" | "auto" } = {}): Promise<BuilderGenericSkillDraft | BrowserSkillDraft> {
  await ensureBuilderRoots();
  const name = String(skillName ?? "").trim();
  if (!name) throw new Error("请选择要修改的现有 Skill。");
  const skill = (await discoverSkills()).find((item) => item.name === name);
  if (!skill) throw new Error(`Skill 不存在：${name}`);
  const root = path.dirname(skill.path);
  const sourceFiles = await readEditableSkillFiles(root);
  if (!sourceFiles.some((file) => file.path === "SKILL.md")) throw new Error(`Skill 缺少 SKILL.md：${name}`);
  const now = new Date().toISOString();
  const id = `revise-skill-${Date.now()}-${randomUUID().slice(0, 8)}`;
  const target = options.target ?? "auto";
  const hasWorkflow = sourceFiles.some((file) => file.path === "browser-workflow.json");
  if (target === "browser-workflow" && !hasWorkflow) throw new Error(`Skill「${name}」没有 browser-workflow.json，不能按 Browser Workflow Kit 修改。`);
  const files = target === "browser-workflow"
    ? reviseBrowserWorkflowFiles(sourceFiles, text)
    : target === "skill" ? reviseSkillInstructionFiles(sourceFiles, text) : reviseSkillFiles(sourceFiles, text);
  const workflowFile = files.find((file) => file.path === "browser-workflow.json");
  if (workflowFile && target !== "skill") {
    const workflow = parseWorkflow(workflowFile.content);
    const normalized = browserInputFromRevision(skill.name, skill.description, workflow, text);
    const draft: BrowserSkillDraft = {
      id,
      kind: "browser-skill",
      title: `修改 Browser Workflow Kit：${skill.name}`,
      status: "draft",
      createdAt: now,
      updatedAt: now,
      path: draftPath(id),
      summary: `基于现有 ${skill.source} Browser Workflow Kit 生成契约修改草稿：${singleLine(text).slice(0, 96)}`,
      skillId: slugify(skill.name),
      skillName: skill.name,
      input: normalized,
      files,
      workflow,
      validation: validateBrowserSkillDraft(normalizeBrowserSkillInput(normalized), workflow)
    };
    await writeDraft(draft);
    return draft;
  }
  const draft: BuilderGenericSkillDraft = {
    id,
    kind: "skill",
    title: `修改 Skill 指令：${skill.name}`,
    status: "draft",
    createdAt: now,
    updatedAt: now,
    path: draftPath(id),
    summary: `基于现有 ${skill.source} Skill 生成指令修改草稿：${singleLine(text).slice(0, 96)}`,
    skillId: slugify(skill.name),
    skillName: skill.name,
    files,
    validation: { status: "ok", issues: [] }
  };
  await writeDraft(draft);
  return draft;
}

export async function createConfigDraftFromText(config: AppConfig, text: string): Promise<BuilderConfigDraft> {
  await ensureBuilderRoots();
  const bot = findMentionedBot(config, text) ?? config.bots[0];
  if (!bot) throw new Error("当前没有可配置的 Bot。");
  const changes: BuilderConfigChange[] = [];
  const scopes = [...text.matchAll(/\b[a-z][a-z0-9_:-]+:[a-z0-9_:-]+\b/g)].map((match) => match[0]);
  for (const scope of scopes) {
    changes.push({
      type: "add-oauth-scope",
      botId: bot.id,
      summary: `为 Bot「${bot.name}」新增用户态 OAuth scope：${scope}`,
      payload: { scope },
      risk: "medium"
    });
  }
  const commandMatch = text.match(/\/([a-zA-Z0-9_-]{2,40})/);
  if (commandMatch) {
    const targetSkill = findMentionedSkill(config, text) ?? "";
    changes.push({
      type: "add-command",
      botId: bot.id,
      summary: `为 Bot「${bot.name}」新增命令 /${commandMatch[1]}${targetSkill ? `，目标 Skill：${targetSkill}` : ""}`,
      payload: { commandName: commandMatch[1], targetSkill, promptTemplate: "{{args}}" },
      risk: targetSkill ? "low" : "medium"
    });
  }
  if (/授权|允许访问|启用.*Skill|挂载/.test(text)) {
    const skill = findMentionedSkill(config, text);
    if (skill) {
      changes.push({
        type: "authorize-skill",
        botId: bot.id,
        summary: `授权 Bot「${bot.name}」访问 Skill：${skill}`,
        payload: { skillName: skill },
        risk: "low"
      });
    }
  }
  if (/定时|每天|每日|每周|cron|早上|晚上/.test(text)) {
    changes.push({
      type: "add-scheduled-task",
      botId: bot.id,
      summary: `为 Bot「${bot.name}」创建一个定时任务草稿`,
      payload: {
        name: "对话创建的定时任务",
        prompt: text,
        chatId: inferChatId(text),
        schedule: inferSchedule(text)
      },
      risk: inferChatId(text) ? "medium" : "high"
    });
  }
  if (changes.length === 0) {
    changes.push({
      type: "authorize-skill",
      botId: bot.id,
      summary: `未能确定具体配置项：请在草稿中补充 Bot、Skill、scope、命令或定时任务目标。`,
      payload: {},
      risk: "medium"
    });
  }
  const now = new Date().toISOString();
  const id = `config-${Date.now()}-${randomUUID().slice(0, 8)}`;
  const draft: BuilderConfigDraft = {
    id,
    kind: "config",
    title: `配置草稿：${bot.name}`,
    status: "draft",
    createdAt: now,
    updatedAt: now,
    path: draftPath(id),
    summary: changes.map((change) => change.summary).join("；"),
    changes,
    beforeSummary: summarizeBot(config, bot.id),
    afterSummary: "确认应用后会写入配置；OAuth scope 变更需要重新授权才会生效。"
  };
  await writeDraft(draft);
  return draft;
}

export async function readBuilderDraft(id: string): Promise<BuilderDraft> {
  const file = path.join(draftPath(safeId(id)), "draft.json");
  return JSON.parse(await readFile(file, "utf8")) as BuilderDraft;
}

export async function publishBuilderSkillDraft(id: string): Promise<BuilderDraft> {
  const draft = await readBuilderDraft(id);
  if (draft.kind !== "skill" && draft.kind !== "browser-skill") throw new Error("只有 Skill 草稿可以发布到本地 Skill 市场。");
  const target = path.join(skillsRoot(), draft.skillId);
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  for (const file of draft.files) {
    const targetFile = path.join(target, file.path);
    assertInside(target, targetFile);
    await mkdir(path.dirname(targetFile), { recursive: true });
    await writeFile(targetFile, file.content, { encoding: "utf8", mode: 0o600 });
  }
  const updated = {
    ...draft,
    status: "published" as const,
    updatedAt: new Date().toISOString(),
    publishedSkillPath: target,
    summary: `${draft.summary} / 已发布到本地 Skill 市场`
  };
  await writeDraft(updated);
  return updated;
}

export async function applyBuilderConfigDraft(config: AppConfig, id: string): Promise<AppConfig> {
  const draft = await readBuilderDraft(id);
  if (draft.kind !== "config") throw new Error("该草稿不是配置变更。");
  const next = structuredClone(config) as AppConfig;
  for (const change of draft.changes) {
    applyConfigChange(next, change);
  }
  await writeDraft({ ...draft, status: "applied", updatedAt: new Date().toISOString() });
  return next;
}

export async function runAuthExplorationLoop(config: AppConfig, input: {
  draftId: string;
  execute?: boolean;
  allowManagedBrowser?: boolean;
  allowUserChrome?: boolean;
  credentialsMode?: "provided" | "manual" | "none";
}): Promise<AuthExplorationReport> {
  const draft = await readBuilderDraft(input.draftId);
  if (draft.kind !== "browser-skill") throw new Error("认证探索只能作用于浏览器 Skill 草稿。");
  const now = new Date().toISOString();
  const reportId = `auth-${Date.now()}-${randomUUID().slice(0, 8)}`;
  const allowManagedBrowser = input.allowManagedBrowser ?? draft.input.allowManagedBrowser ?? false;
  const attempts: AuthExplorationAttempt[] = [];
  const modes: BrowserAgentMode[] = ["isolated"];
  if (allowManagedBrowser) modes.push("managed-browser");
  const workspace = path.join(draft.path, "auth-exploration", reportId);
  await mkdir(workspace, { recursive: true });

  for (const mode of modes) {
    const attempt = await runAuthAttempt(config, draft, workspace, mode, Boolean(input.execute));
    attempts.push(attempt);
    if (attempt.status === "success" && attempt.classification === "authenticated") break;
  }

  const isolated = attempts.find((attempt) => attempt.browserMode === "isolated");
  const managed = attempts.find((attempt) => attempt.browserMode === "managed-browser");
  const executedAttempts = attempts.filter((attempt) => attempt.status !== "planned");
  const headlessSupported = executedAttempts.length === 0
    ? null
    : isolated?.status === "success" && isolated.classification === "authenticated";
  const assessment = {
    headlessSupported,
    recommendedMode: headlessSupported ? "isolated" as const : managed?.status === "success" ? "managed-browser" as const : "isolated" as const,
    fallbackMode: headlessSupported && allowManagedBrowser ? "managed-browser" as const : undefined,
    requiresVisibleBrowser: headlessSupported === false && managed?.status === "success",
    reason: headlessSupported
      ? "isolated 无头模式已打通认证，并可作为默认模式。"
      : executedAttempts.length === 0 ? "尚未执行真实认证探索，当前只生成探索计划和证据记录模板。"
        : managed?.status === "success" ? "isolated 未确认可用，managed-browser 打通认证，建议标记需要可见托管 Chrome。" : "尚未打通认证，需要继续人工配合或补充认证信息。",
    evidence: attempts.map((attempt) => `${attempt.browserMode}: ${attempt.summary}`)
  };
  const report: AuthExplorationReport = {
    id: reportId,
    draftId: draft.id,
    createdAt: now,
    updatedAt: new Date().toISOString(),
    startUrl: draft.input.startUrl,
    authFlow: draft.input.authFlow,
    allowManagedBrowser,
    allowUserChrome: input.allowUserChrome ?? draft.input.allowUserChrome ?? false,
    credentialsMode: input.credentialsMode ?? "manual",
    attempts,
    assessment
  };
  const reference = authExplorationReference(report);
  const referencePath = path.join(draft.path, "references", "auth-exploration.md");
  await mkdir(path.dirname(referencePath), { recursive: true });
  await writeFile(referencePath, reference, { encoding: "utf8", mode: 0o600 });
  const updatedWorkflow = {
    ...draft.workflow,
    browserModeAssessment: assessment,
    browserMode: {
      ...(draft.workflow.browserMode && typeof draft.workflow.browserMode === "object" ? draft.workflow.browserMode as Record<string, unknown> : {}),
      default: assessment.recommendedMode
    }
  };
  const updatedFiles = draft.files.map((file) => file.path === "browser-workflow.json"
    ? { ...file, content: `${JSON.stringify(updatedWorkflow, null, 2)}\n` }
    : file.path === "references/auth-exploration.md" ? { ...file, content: reference } : file);
  if (!updatedFiles.some((file) => file.path === "references/auth-exploration.md")) {
    updatedFiles.push({ path: "references/auth-exploration.md", content: reference });
  }
  const updatedDraft: BrowserSkillDraft = {
    ...draft,
    updatedAt: new Date().toISOString(),
    status: assessment.headlessSupported !== null ? "validated" : draft.status,
    workflow: updatedWorkflow,
    files: updatedFiles,
    authExploration: { ...report, referencePath }
  };
  await writeDraft(updatedDraft);
  return { ...report, referencePath };
}

function applyConfigChange(config: AppConfig, change: BuilderConfigChange): void {
  const bot = config.bots.find((item) => item.id === change.botId);
  if (!bot) throw new Error(`Bot 不存在：${change.botId}`);
  if (change.type === "add-oauth-scope") {
    const scope = String(change.payload.scope ?? "").trim();
    if (!scope) return;
    bot.oauthScopes = [...new Set([...(bot.oauthScopes ?? []), scope])];
    return;
  }
  if (change.type === "authorize-skill") {
    const skillName = String(change.payload.skillName ?? "").trim();
    if (!skillName) return;
    bot.skillNames = [...new Set([...(bot.skillNames ?? []), skillName])];
    return;
  }
  if (change.type === "add-command") {
    const commandName = String(change.payload.commandName ?? "").trim().replace(/^\//, "");
    const targetSkill = String(change.payload.targetSkill ?? "").trim();
    if (!commandName || !targetSkill) return;
    bot.skillNames = [...new Set([...(bot.skillNames ?? []), targetSkill])];
    const binding: BotCommandBinding = {
      name: commandName,
      aliases: [],
      enabled: true,
      description: `由能力工厂创建，调用 ${targetSkill}`,
      target: { type: "capability", capability: { kind: "skill", id: targetSkill } },
      promptTemplate: String(change.payload.promptTemplate ?? "{{args}}")
    };
    bot.commandBindings = [...(bot.commandBindings ?? []).filter((item) => item.name !== commandName), binding];
    return;
  }
  if (change.type === "add-scheduled-task") {
    const task: ScheduledTask = {
      id: `builder-task-${Date.now()}`,
      botId: bot.id,
      enabled: false,
      name: String(change.payload.name ?? "能力工厂定时任务"),
      schedule: change.payload.schedule as ScheduledTask["schedule"] ?? { type: "daily", timezone: "Asia/Shanghai", timeOfDay: "09:00" },
      target: { type: "agent", prompt: String(change.payload.prompt ?? "") },
      delivery: { type: "chat", chatId: String(change.payload.chatId ?? ""), replyIdentity: bot.replyIdentity },
      retry: { maxRetries: 0, delayMinutes: 5 }
    };
    bot.scheduledTasks = [...(bot.scheduledTasks ?? []), task];
  }
}

async function runAuthAttempt(config: AppConfig, draft: BrowserSkillDraft, workspace: string, browserMode: BrowserAgentMode, execute: boolean): Promise<AuthExplorationAttempt> {
  const now = new Date().toISOString();
  const id = `${browserMode}-${randomUUID().slice(0, 8)}`;
  if (!execute) {
    return {
      id,
      browserMode,
      status: "planned",
      summary: `${browserMode} 认证探索已规划，点击执行后会打开目标系统并记录证据。`,
      classification: "unknown"
    };
  }
  const goal = authExplorationGoal(draft, browserMode);
  try {
    const result = await runBrowserAgentTask(config, {
      goal,
      startUrl: draft.input.startUrl,
      browserMode,
      sessionKey: draft.input.sessionKey,
      authenticationType: draft.input.authType,
      authenticationFlow: draft.input.authFlow,
      persistSession: true,
      keepAlive: draft.input.authFlow === "external-wait",
      riskPolicy: "manual-only",
      sendSummaryVideo: false,
      skillId: draft.skillId,
      source: "manual",
      artifacts: ["screenshots", "steps"],
      maxSteps: 40
    }, { workspace, timeoutMs: 10 * 60_000 });
    const classification = classifyAuthResult(result);
    return {
      id,
      browserMode,
      status: classification === "authenticated" ? "success" : result.status === "unavailable" ? "unavailable" : "failed",
      startedAt: now,
      finishedAt: new Date().toISOString(),
      summary: result.summary,
      classification,
      currentUrl: result.diagnostics?.currentUrl,
      currentTitle: result.diagnostics?.currentTitle,
      screenshotPaths: result.screenshots.map((item) => item.path),
      result
    };
  } catch (error) {
    return {
      id,
      browserMode,
      status: "failed",
      startedAt: now,
      finishedAt: new Date().toISOString(),
      summary: error instanceof Error ? error.message : String(error),
      classification: /timeout|blank|403|400|blocked|BrowserStart/i.test(String(error)) ? "headlessBlocked" : "unknown"
    };
  }
}

function classifyAuthResult(result: { status: string; summary: string; diagnostics?: { currentUrl?: string; currentTitle?: string; historyErrors?: string[] } }): AuthExplorationAttempt["classification"] {
  const text = [result.status, result.summary, result.diagnostics?.currentUrl, result.diagnostics?.currentTitle, ...(result.diagnostics?.historyErrors ?? [])].join("\n");
  if (/工作台|首页|dashboard|home|console|登录成功|已进入|认证成功|我的表单|welcome/i.test(text) && !/验证码错误|密码错误|账号.*错误|登录失败/i.test(text)) return "authenticated";
  if (/验证码|captcha/i.test(text)) return "captchaFailed";
  if (/短信|OTP|MFA|动态码|一次性|人工输入/i.test(text)) return "manualRequired";
  if (/密码错误|账号.*错误|credential|invalid password|invalid account/i.test(text)) return "credentialRejected";
  if (/空白|403|400|风控|blocked|headless|BrowserStart/i.test(text)) return "headlessBlocked";
  if (/跳回登录|仍在登录|login.*login/i.test(text)) return "navigationLoop";
  return "unknown";
}

function authExplorationGoal(draft: BrowserSkillDraft, browserMode: BrowserAgentMode): string {
  return [
    `你正在为 QuarkfanTools 能力工厂探索「${draft.skillName}」的认证链路。`,
    `目标入口：${draft.input.startUrl}`,
    `认证 flow：${draft.input.authFlow}`,
    `当前浏览器模式：${browserMode}`,
    "只验证登录/授权是否能打通，不探索业务操作。",
    "不得保存账号密码到 Skill、knowledge、references 或普通日志；如果需要验证码、短信码、MFA、扫码或人工确认，请停住并说明需要用户配合。",
    "验证码只能基于当前页面可见内容识别，不要单独访问验证码图片地址，不要主动刷新取码。",
    "成功标准：进入登录后首页/工作台/控制台，并截图记录 URL、title 和可见登录后特征。",
    "如果无头被拦截、空白、400/403、跳回登录页或 session 丢失，请明确分类原因。"
  ].join("\n");
}

function browserWorkflow(input: Required<BrowserSkillBuilderInput>): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id: input.id,
    name: input.name,
    runtimeOnly: true,
    sessionKey: input.sessionKey,
    browserMode: {
      default: "isolated",
      allowManagedBrowserWhenUserExplicitlyRequests: input.allowManagedBrowser,
      allowUserChromeWhenUserExplicitlyRequests: input.allowUserChrome
    },
    triggers: input.triggers,
    excludeTriggers: input.excludeTriggers,
    entry: { startUrl: input.startUrl },
    authentication: {
      type: input.authType,
      flow: input.authFlow,
      persistSession: true,
      loginUrl: input.startUrl
    },
    sensitiveActions: input.sensitiveActions,
    terminationConditions: [
      "页面出现明确成功提示、结果列表、详情页或登录后工作台特征。",
      "连续三次验证码、账号密码、短信码或人工输入失败时停止并说明需要人工介入。",
      "遇到提交、保存、删除、导出敏感数据、权限或会员等级变更时停在最终按钮前等待 Owner 确认。"
    ],
    output: {
      sendSummaryVideo: input.sendSummaryVideo,
      hideLocalPaths: true
    }
  };
}

function browserSkillFiles(input: Required<BrowserSkillBuilderInput>, workflow: Record<string, unknown>): BuilderSkillFile[] {
  return [
    {
      path: "SKILL.md",
      content: [
        "---",
        `name: ${input.name}`,
        `description: ${input.description || `${input.name} 浏览器后台助手`}`,
        "---",
        "",
        `# ${input.name}`,
        "",
        "你是一个 Browser Workflow Kit Skill。涉及目标系统的浏览器操作时，最终只输出 `BROWSER_AGENT_TASK`，由 QuarkfanTools Browser Agent Runtime 执行。",
        "",
        "## 目标系统",
        "",
        `- 入口：${input.startUrl}`,
        `- 系统类型：${input.systemType}`,
        `- 稳定 sessionKey：${input.sessionKey}`,
        `- 认证 flow：${input.authFlow}`,
        "",
        "## 浏览器模式",
        "",
        "- 默认必须使用 `isolated` 无头隔离模式。",
        "- 用户没有明确要求可见浏览器时，不得请求 `managed-browser` 或 `user-chrome`。",
        "- 只有用户明确要求拉起可见浏览器/托管浏览器时，才允许 `managed-browser`。",
        "- 只有用户明确要求复用自己的 Chrome 登录态时，才允许 `user-chrome`。",
        "",
        "## 认证要求",
        "",
        authInstructions(input.authFlow),
        "",
        "## 典型任务",
        "",
        ...input.goals.map((goal) => `- ${goal}`),
        "",
        "## 敏感动作",
        "",
        ...input.sensitiveActions.map((action) => `- ${action}`),
        "",
        "遇到敏感动作必须停在最终按钮前，让 Runtime 回传截图/视频并请求 Owner 二次确认。",
        "",
        "## 输出要求",
        "",
        "- 不暴露本机绝对路径、截图路径、视频路径或 profile 目录。",
        "- 结果用中文总结是否完成、关键页面证据和下一步建议。",
        "- 如果认证未打通，说明卡在哪类认证或失败信号，而不是编造结果。",
        ""
      ].join("\n")
    },
    {
      path: "browser-workflow.json",
      content: `${JSON.stringify(workflow, null, 2)}\n`
    },
    {
      path: "knowledge/tasks.md",
      content: [
        `# ${input.name} 任务知识`,
        "",
        "本文件由能力工厂初始化。认证打通后，可以通过业务探索 Loop 持续补充菜单、字段、查询路径和失败处理。",
        "",
        "## 目标任务",
        "",
        ...input.goals.map((goal) => `- ${goal}`),
        ""
      ].join("\n")
    },
    {
      path: "references/auth-exploration.md",
      content: [
        `# ${input.name} 认证探索记录`,
        "",
        "尚未执行认证探索 Loop。",
        "",
        `- 入口：${input.startUrl}`,
        `- 认证 flow：${input.authFlow}`,
        "- 默认先测试 isolated 无头隔离模式。",
        ""
      ].join("\n")
    }
  ];
}

function authInstructions(flow: BrowserAgentAuthenticationFlow): string {
  if (flow === "external-wait") return "- 这是扫码/OAuth/SSO/外部认证链路。返回二维码或外部认证截图后等待用户完成，并通过继续卡片复用同一 session。";
  if (flow === "captcha-assisted") return "- 这是账号密码 + 当前页面验证码链路。用户名和密码必须由用户当次提供；验证码只从当前页面可见内容识别，失败时请求人工输入。";
  if (flow === "credential-login") return "- 这是账号密码登录链路。凭据必须由用户当次提供，不得写入 Skill、knowledge 或 references。";
  if (flow === "otp-assisted") return "- 这是短信码/OTP/MFA 链路。填写固定凭据后停住，请用户提供一次性验证码并复用同一 session。";
  if (flow === "manual-input") return "- 这是人工输入链路。需要用户配合输入一次性信息时停住等待，不要猜测。";
  return "- 当前未声明需要登录；如页面实际出现认证要求，应停止并回报需要补充认证 flow。";
}

function validateBrowserSkillDraft(input: Required<BrowserSkillBuilderInput>, workflow: Record<string, unknown>): BrowserSkillDraft["validation"] {
  const issues: string[] = [];
  if (!input.startUrl) issues.push("缺少入口 URL。");
  if (!input.sessionKey) issues.push("缺少稳定 sessionKey。");
  if (!AUTH_FLOWS.includes(input.authFlow)) issues.push("authentication.flow 不在支持枚举内。");
  if (!Array.isArray(workflow.sensitiveActions) || workflow.sensitiveActions.length === 0) issues.push("缺少敏感动作声明。");
  if (!input.triggers.length) issues.push("缺少触发词。");
  return { status: issues.length ? "warn" : "ok", issues };
}

async function readEditableSkillFiles(root: string): Promise<BuilderSkillFile[]> {
  const files: BuilderSkillFile[] = [];
  await collectEditableSkillFiles(root, root, files);
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

async function collectEditableSkillFiles(root: string, current: string, files: BuilderSkillFile[]): Promise<void> {
  const entries = await readdir(current, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (files.length >= 80 || entry.name === ".git" || entry.name === "node_modules") continue;
    const target = path.join(current, entry.name);
    const relative = path.relative(root, target);
    if (entry.isDirectory()) {
      await collectEditableSkillFiles(root, target, files);
      continue;
    }
    if (!isEditableSkillFile(relative)) continue;
    const content = await readFile(target, "utf8").catch(() => "");
    if (content.length > 200_000) continue;
    files.push({ path: relative, content });
  }
}

function isEditableSkillFile(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, "/");
  if (normalized === "SKILL.md" || normalized === "browser-workflow.json") return true;
  if (/^(knowledge|references|scripts)\//.test(normalized)) return /\.(md|json|txt|js|mjs|cjs|ts|py|yaml|yml)$/i.test(normalized);
  return false;
}

function reviseSkillFiles(files: BuilderSkillFile[], text: string): BuilderSkillFile[] {
  const now = new Date().toISOString();
  const next = files.map((file) => ({ ...file }));
  const skillFile = next.find((file) => file.path === "SKILL.md");
  if (skillFile) {
    skillFile.content = appendRevisionSection(skillFile.content, text, now);
  }
  const workflowFile = next.find((file) => file.path === "browser-workflow.json");
  if (workflowFile) {
    workflowFile.content = `${JSON.stringify(reviseWorkflow(parseWorkflow(workflowFile.content), text), null, 2)}\n`;
  }
  const notesPath = "references/builder-revisions.md";
  const note = [
    `## ${now}`,
    "",
    `- 修改要求：${singleLine(text)}`,
    "- 发布后会写入本地 Skill 市场；外部导入、本地生成、Git 市场或内置来源都允许生成修订草稿，原始内置或 Git 市场来源不会被直接改写。",
    ""
  ].join("\n");
  const notes = next.find((file) => file.path === notesPath);
  if (notes) notes.content = `${notes.content.trimEnd()}\n\n${note}`;
  else next.push({ path: notesPath, content: `# 能力工厂修改记录\n\n${note}` });
  return next;
}

function reviseSkillInstructionFiles(files: BuilderSkillFile[], text: string): BuilderSkillFile[] {
  const now = new Date().toISOString();
  const next = files.map((file) => ({ ...file }));
  const skillFile = next.find((file) => file.path === "SKILL.md");
  if (skillFile) {
    skillFile.content = appendRevisionSection(skillFile.content, text, now);
  }
  const notesPath = "references/builder-revisions.md";
  const note = [
    `## ${now}`,
    "",
    `- 修改对象：Skill 指令层`,
    `- 修改要求：${singleLine(text)}`,
    "- 范围：`SKILL.md`、`knowledge/`、`references/` 与受控 `scripts/`。本次不修改 `browser-workflow.json`；认证 flow、触发词、敏感动作和浏览器模式请使用“修改 Browser Workflow Kit”。",
    ""
  ].join("\n");
  const notes = next.find((file) => file.path === notesPath);
  if (notes) notes.content = `${notes.content.trimEnd()}\n\n${note}`;
  else next.push({ path: notesPath, content: `# 能力工厂修改记录\n\n${note}` });
  return next;
}

function reviseBrowserWorkflowFiles(files: BuilderSkillFile[], text: string): BuilderSkillFile[] {
  const next = files.map((file) => ({ ...file }));
  const workflowFile = next.find((file) => file.path === "browser-workflow.json");
  if (!workflowFile) throw new Error("Browser Workflow Kit 修改需要目标 Skill 包含 browser-workflow.json。");
  const now = new Date().toISOString();
  workflowFile.content = `${JSON.stringify(reviseWorkflow(parseWorkflow(workflowFile.content), text), null, 2)}\n`;
  const notesPath = "references/builder-revisions.md";
  const note = [
    `## ${now}`,
    "",
    `- 修改对象：Browser Workflow Kit 契约层`,
    `- 修改要求：${singleLine(text)}`,
    "- 范围：`browser-workflow.json` 的认证 flow、触发词、排除触发词、敏感动作、浏览器模式评估和治理元数据。本次不修改 `SKILL.md` 指令正文。",
    ""
  ].join("\n");
  const notes = next.find((file) => file.path === notesPath);
  if (notes) notes.content = `${notes.content.trimEnd()}\n\n${note}`;
  else next.push({ path: notesPath, content: `# 能力工厂修改记录\n\n${note}` });
  return next;
}

function appendRevisionSection(content: string, text: string, now: string): string {
  return [
    content.trimEnd(),
    "",
    "## 能力工厂修改记录",
    "",
    `- 时间：${now}`,
    `- 修改要求：${singleLine(text)}`,
    "- 执行要求：按上述修改要求调整回答、工具使用、边界说明和验证步骤；不要保存真实凭据、token、验证码或客户敏感数据。",
    ""
  ].join("\n");
}

function parseWorkflow(content: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(content) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function reviseWorkflow(workflow: Record<string, unknown>, text: string): Record<string, unknown> {
  const next = structuredClone(workflow);
  const authFlow = inferAuthFlow(text);
  if (authFlow !== "manual-input" || /认证|登录|验证码|扫码|OAuth|SSO|OTP|MFA|密码/i.test(text)) {
    const authentication = next.authentication && typeof next.authentication === "object" ? next.authentication as Record<string, unknown> : {};
    next.authentication = { ...authentication, flow: authFlow, type: authentication.type ?? authFlow };
  }
  const trigger = inferQuotedList(text, /(?:触发词|关键词|trigger)[：: ]*([^。；\n]+)/i);
  if (trigger.length) next.triggers = mergeStringList(next.triggers, trigger);
  const exclude = inferQuotedList(text, /(?:排除触发词|不要触发|exclude)[：: ]*([^。；\n]+)/i);
  if (exclude.length) next.excludeTriggers = mergeStringList(next.excludeTriggers, exclude);
  const sensitive = inferQuotedList(text, /(?:敏感动作|二次确认|Owner 确认)[：: ]*([^。；\n]+)/i);
  if (sensitive.length) next.sensitiveActions = mergeStringList(next.sensitiveActions, sensitive);
  next.builderRevision = {
    updatedAt: new Date().toISOString(),
    request: singleLine(text).slice(0, 500)
  };
  return next;
}

function inferQuotedList(text: string, pattern: RegExp): string[] {
  const scoped = text.match(pattern)?.[1] ?? "";
  const source = scoped || text;
  const quoted = [...source.matchAll(/[「“"]([^」”"]{1,40})[」”"]/g)].map((item) => item[1].trim()).filter(Boolean);
  if (quoted.length) return quoted;
  if (!scoped) return [];
  return scoped.split(/[、,，/]/).map((item) => item.trim()).filter((item) => item.length > 0 && item.length <= 40);
}

function mergeStringList(existing: unknown, additions: string[]): string[] {
  const current = Array.isArray(existing) ? existing.map((item) => String(item)).filter(Boolean) : [];
  return [...new Set([...current, ...additions])];
}

function browserInputFromRevision(name: string, description: string, workflow: Record<string, unknown>, text: string): BrowserSkillBuilderInput {
  const auth = workflow.authentication && typeof workflow.authentication === "object" ? workflow.authentication as Record<string, unknown> : {};
  const entry = workflow.entry && typeof workflow.entry === "object" ? workflow.entry as Record<string, unknown> : {};
  return {
    name,
    id: String(workflow.id ?? slugify(name)),
    description,
    startUrl: String(entry.startUrl ?? auth.loginUrl ?? inferUrl(text) ?? "https://example.com/login"),
    systemType: String(workflow.systemType ?? "客户后台"),
    authFlow: AUTH_FLOWS.includes(String(auth.flow) as BrowserAgentAuthenticationFlow) ? String(auth.flow) as BrowserAgentAuthenticationFlow : inferAuthFlow(text),
    authType: String(auth.type ?? auth.flow ?? inferAuthFlow(text)),
    sessionKey: String(workflow.sessionKey ?? slugify(name)),
    goals: [singleLine(text) || "按能力工厂修改要求更新现有浏览器 Skill。"],
    triggers: Array.isArray(workflow.triggers) ? workflow.triggers.map((item) => String(item)) : [name],
    excludeTriggers: Array.isArray(workflow.excludeTriggers) ? workflow.excludeTriggers.map((item) => String(item)) : [],
    sensitiveActions: Array.isArray(workflow.sensitiveActions) ? workflow.sensitiveActions.map((item) => String(item)) : ["提交", "保存", "删除", "导出敏感数据"],
    sendSummaryVideo: true,
    allowManagedBrowser: false,
    allowUserChrome: false
  };
}

function normalizeBrowserSkillInput(input: BrowserSkillBuilderInput): Required<BrowserSkillBuilderInput> {
  const name = String(input.name || inferName(input.startUrl) || "浏览器后台助手").trim();
  const id = slugify(input.id || name) || `browser-skill-${Date.now()}`;
  const startUrl = String(input.startUrl || "").trim();
  if (!startUrl) throw new Error("创建 Browser Workflow Kit 需要入口 URL。");
  const authFlow = AUTH_FLOWS.includes(input.authFlow) ? input.authFlow : "manual-input";
  const origin = safeOrigin(startUrl);
  return {
    name,
    id,
    description: input.description || `${name} Browser Workflow Kit Skill`,
    startUrl,
    systemType: input.systemType || "客户后台",
    authFlow,
    authType: input.authType || authFlow,
    sessionKey: input.sessionKey || slugify(name) || slugify(origin) || id,
    goals: input.goals?.length ? input.goals : ["登录目标系统并完成用户指定的查询、截图或受控操作。"],
    triggers: input.triggers?.length ? input.triggers : [name, origin].filter(Boolean),
    excludeTriggers: input.excludeTriggers?.length ? input.excludeTriggers : ["普通网页搜索", "不需要登录的公开信息查询"],
    sensitiveActions: input.sensitiveActions?.length ? input.sensitiveActions : ["提交", "保存", "删除", "导出敏感数据", "权限或会员等级变更"],
    sendSummaryVideo: input.sendSummaryVideo ?? true,
    allowManagedBrowser: input.allowManagedBrowser ?? true,
    allowUserChrome: input.allowUserChrome ?? true
  };
}

function inferBrowserSkillInput(text: string): BrowserSkillBuilderInput {
  const startUrl = inferUrl(text);
  const authFlow = inferAuthFlow(text);
  const name = inferName(text) || (startUrl ? `${safeHost(startUrl)} 助手` : "浏览器后台助手");
  return {
    name,
    startUrl: startUrl || "https://example.com/login",
    systemType: /政务|政府/.test(text) ? "政务查询" : /OMS|订单/.test(text) ? "OMS" : /CRM/.test(text) ? "CRM" : "客户后台",
    authFlow,
    authType: authFlow,
    goals: [text],
    sendSummaryVideo: !/不.*视频|无需.*视频/.test(text),
    allowManagedBrowser: /可见|Chrome|浏览器窗口|托管/.test(text),
    allowUserChrome: /我的 Chrome|用户 Chrome|已有浏览器/.test(text)
  };
}

function inferAuthFlow(text: string): BrowserAgentAuthenticationFlow {
  if (/扫码|二维码|OAuth|SSO|企业微信登录|微信登录/i.test(text)) return "external-wait";
  if (/验证码|captcha/i.test(text)) return "captcha-assisted";
  if (/短信|OTP|MFA|动态码|一次性/i.test(text)) return "otp-assisted";
  if (/账号|密码|用户名|credential|password/i.test(text)) return "credential-login";
  if (/无需登录|不需要登录/.test(text)) return "none";
  return "manual-input";
}

function looksLikeBrowserSkillRequest(text: string): boolean {
  return /浏览器|后台|OMS|CRM|ERP|政务|网页登录|验证码|扫码|Browser Workflow|browser-workflow|无头|Chrome/i.test(text) && /https?:\/\//i.test(text);
}

function looksLikeConfigRequest(text: string): boolean {
  return /配置|Bot|机器人|scope|权限|授权|OAuth|命令|\/[a-zA-Z0-9_-]+|定时|每天|每周|chat_id|oc_[a-zA-Z0-9_]+/i.test(text) && /增加|新增|添加|设置|修改|改成|创建|帮我|开通|启用|挂载|授权/i.test(text);
}

function findMentionedBot(config: AppConfig, text: string) {
  return config.bots.find((bot) => text.includes(bot.name) || text.includes(bot.id));
}

function findMentionedSkill(config: AppConfig, text: string): string | undefined {
  const names = new Set(config.bots.flatMap((bot) => bot.skillNames));
  return [...names].find((name) => text.includes(name));
}

function inferSchedule(text: string): ScheduledTask["schedule"] {
  const time = text.match(/(\d{1,2})[:：点](\d{2})?/)?.slice(1, 3);
  const hour = Math.max(0, Math.min(23, Number(time?.[0] ?? 9)));
  const minute = Math.max(0, Math.min(59, Number(time?.[1] ?? 0)));
  return { type: "daily", timezone: "Asia/Shanghai", timeOfDay: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}` };
}

function inferChatId(text: string): string {
  return text.match(/\b(?:oc|ou|om|on)_[a-zA-Z0-9_-]+\b/)?.[0] ?? "";
}

function summarizeBot(config: AppConfig, botId: string): string {
  const bot = config.bots.find((item) => item.id === botId);
  if (!bot) return "Bot 不存在。";
  return [
    `Bot：${bot.name}`,
    `Skills：${bot.skillNames.length}`,
    `OAuth extra scopes：${(bot.oauthScopes ?? []).length}`,
    `命令：${(bot.commandBindings ?? []).length}`,
    `定时任务：${(bot.scheduledTasks ?? []).length}`
  ].join(" / ");
}

function authExplorationReference(report: AuthExplorationReport): string {
  return [
    "# 认证探索记录",
    "",
    `- 探索 ID：${report.id}`,
    `- 入口：${report.startUrl}`,
    `- 认证 flow：${report.authFlow}`,
    `- 认证信息模式：${report.credentialsMode}`,
    `- 推荐模式：${report.assessment.recommendedMode}`,
    `- 无头可用：${report.assessment.headlessSupported === null ? "未确认" : report.assessment.headlessSupported ? "是" : "否"}`,
    `- 需要可见托管 Chrome：${report.assessment.requiresVisibleBrowser ? "是" : "否"}`,
    "",
    "## 判断依据",
    "",
    report.assessment.reason,
    "",
    "## 尝试记录",
    "",
    ...report.attempts.flatMap((attempt) => [
      `### ${attempt.browserMode}`,
      "",
      `- 状态：${attempt.status}`,
      `- 分类：${attempt.classification ?? "unknown"}`,
      `- URL：${attempt.currentUrl ?? ""}`,
      `- 标题：${attempt.currentTitle ?? ""}`,
      `- 摘要：${attempt.summary}`,
      ""
    ])
  ].join("\n");
}

async function ensureBuilderRoots(): Promise<void> {
  await Promise.all([
    mkdir(path.join(builderWorkspaceRoot(), "chats"), { recursive: true }),
    mkdir(path.join(builderWorkspaceRoot(), "drafts"), { recursive: true })
  ]);
}

async function getOrCreateChat(chatId: string | undefined, firstText: string): Promise<StoredChat> {
  if (chatId) {
    const existing = await readChat(chatId).catch(() => null);
    if (existing) return existing;
  }
  const now = new Date().toISOString();
  return {
    id: `chat-${Date.now()}-${randomUUID().slice(0, 8)}`,
    title: singleLine(firstText).slice(0, 48) || "能力工厂对话",
    createdAt: now,
    updatedAt: now,
    messages: []
  };
}

function chatMessage(role: BuilderChatMessage["role"], text: string, draftIds?: string[]): BuilderChatMessage {
  return { id: `msg-${Date.now()}-${randomUUID().slice(0, 8)}`, role, text, createdAt: new Date().toISOString(), draftIds };
}

async function readStoredChats(): Promise<StoredChat[]> {
  const root = path.join(builderWorkspaceRoot(), "chats");
  const names = await readdir(root).catch(() => []);
  const chats = await Promise.all(names.filter((name) => name.endsWith(".json")).map((name) => readJson<StoredChat>(path.join(root, name)).catch(() => null)));
  return chats.filter((chat): chat is StoredChat => Boolean(chat)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

async function readChat(id: string): Promise<StoredChat> {
  return readJson<StoredChat>(path.join(builderWorkspaceRoot(), "chats", `${safeId(id)}.json`));
}

async function writeChat(chat: StoredChat): Promise<void> {
  chat.updatedAt = new Date().toISOString();
  await writeJson(path.join(builderWorkspaceRoot(), "chats", `${safeId(chat.id)}.json`), chat);
}

async function readDraftSummaries(): Promise<BuilderDraftSummary[]> {
  const root = path.join(builderWorkspaceRoot(), "drafts");
  const names = await readdir(root).catch(() => []);
  const drafts = await Promise.all(names.map((name) => readJson<BuilderDraft>(path.join(root, name, "draft.json")).catch(() => null)));
  return drafts.filter((draft): draft is BuilderDraft => Boolean(draft)).map((draft) => ({
    id: draft.id,
    kind: draft.kind,
    title: draft.title,
    status: draft.status,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
    path: draft.path,
    summary: draft.summary
  })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

async function writeDraft<T extends BuilderDraft>(draft: T): Promise<void> {
  await mkdir(draft.path, { recursive: true });
  if ("files" in draft) {
    for (const file of draft.files) {
      const target = path.join(draft.path, file.path);
      assertInside(draft.path, target);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, file.content, { encoding: "utf8", mode: 0o600 });
    }
  }
  await writeJson(path.join(draft.path, "draft.json"), draft);
}

function draftPath(id: string): string {
  return path.join(builderWorkspaceRoot(), "drafts", safeId(id));
}

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, "utf8")) as T;
}

async function writeJson(file: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
}

function assertInside(root: string, target: string): void {
  const relative = path.relative(root, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error(`路径越界：${target}`);
}

function safeId(value: string): string {
  return String(value ?? "").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "unknown";
}

function slugify(value: string): string {
  const ascii = String(value ?? "").trim().toLowerCase().replace(/https?:\/\//, "").replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  if (ascii) return ascii.slice(0, 72);
  return createHash("sha256").update(String(value ?? "")).digest("hex").slice(0, 12);
}

function inferUrl(text: string): string {
  return text.match(/https?:\/\/[^\s"'，。)）]+/i)?.[0] ?? "";
}

function safeOrigin(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return "";
  }
}

function safeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

function inferName(text: string): string {
  const quoted = text.match(/[「“"]([^」”"]{2,40})[」”"]/);
  if (quoted?.[1]) return quoted[1].trim();
  const beforeAssistant = text.match(/([\u4e00-\u9fa5A-Za-z0-9_-]{2,30})(?:助手|后台|系统|Skill|能力)/);
  if (beforeAssistant?.[1]) return `${beforeAssistant[1].trim()}助手`;
  return "";
}

function singleLine(value: string): string {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}
