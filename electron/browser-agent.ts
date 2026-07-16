import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { browserUsePythonPath, browserUseRunnerPath } from "./paths.js";
import { completeModelProviders } from "./model-providers.js";
import type { AppConfig, BotConfig, BrowserAgentTaskRequest, BrowserAgentTaskResult } from "./types.js";

export const BROWSER_AGENT_CAPABILITY_ID = "browser-agent-automation";

const SENSITIVE_ACTION_PATTERNS = [
  /提交|确认提交|付款|支付|购买|下单|删除|禁用|归档|发布|上线|发送消息|发消息|修改权限|添加成员|移除成员|重置密钥|导出.*(客户|用户|隐私|数据)/,
  /\b(submit|pay|purchase|delete|disable|archive|publish|send|invite|remove member|reset key|export customer)\b/i
];

const MANUAL_AUTH_PATTERNS = [
  /扫码|二维码|企业微信登录|微信登录|登录|授权|OAuth|SSO/i,
  /\b(qr|login|sign in|signin|authenticate|authorization|oauth|sso)\b/i
];

export function normalizeBrowserAgentTaskRequest(input: unknown): BrowserAgentTaskRequest {
  const value = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const artifacts: NonNullable<BrowserAgentTaskRequest["artifacts"]> = Array.isArray(value.artifacts)
    ? value.artifacts.map(String).filter((item): item is NonNullable<BrowserAgentTaskRequest["artifacts"]>[number] =>
      ["screenshots", "steps", "trace", "downloads"].includes(item))
    : ["screenshots", "steps"];
  const browserMode = value.browserMode === "user-chrome" ? "user-chrome" : "isolated";
  const riskPolicy = value.riskPolicy === "read-only" || value.riskPolicy === "manual-only"
    ? value.riskPolicy
    : "confirm-sensitive-actions";
  return {
    goal: String(value.goal ?? "").trim(),
    startUrl: typeof value.startUrl === "string" && value.startUrl.trim() ? value.startUrl.trim() : undefined,
    browserMode,
    sessionKey: typeof value.sessionKey === "string" && value.sessionKey.trim() ? value.sessionKey.trim() : undefined,
    persistSession: value.persistSession === false ? false : true,
    keepAlive: value.keepAlive === true,
    requireOwnerApproval: value.requireOwnerApproval === true,
    skillId: typeof value.skillId === "string" && value.skillId.trim() ? value.skillId.trim() : undefined,
    source: ["skill", "command", "agent", "manual"].includes(String(value.source ?? "")) ? value.source as BrowserAgentTaskRequest["source"] : "manual",
    requester: value.requester && typeof value.requester === "object" ? value.requester as BrowserAgentTaskRequest["requester"] : undefined,
    artifacts,
    riskPolicy,
    maxSteps: Math.max(1, Math.min(100, Number(value.maxSteps ?? 30) || 30))
  };
}

export function browserAgentRequiresOwnerApproval(task: BrowserAgentTaskRequest): boolean {
  if (task.requireOwnerApproval) return true;
  if (task.browserMode === "user-chrome") return true;
  if (task.riskPolicy !== "confirm-sensitive-actions") return false;
  return SENSITIVE_ACTION_PATTERNS.some((pattern) => pattern.test([task.goal, task.startUrl ?? ""].join("\n")));
}

export function browserAgentOwnerSummary(bot: BotConfig, task: BrowserAgentTaskRequest): string {
  const mode = task.browserMode === "user-chrome"
    ? "用户 Chrome（执行期间请用户不要操作电脑、鼠标、键盘或浏览器）"
    : "隔离浏览器 Profile";
  return [
    `Bot「${bot.name}」请求执行浏览器 Agent 任务。`,
    `任务目标：${task.goal || "未提供"}`,
    task.startUrl ? `起始 URL：${task.startUrl}` : "起始 URL：未指定",
    task.skillId ? `来源 Skill：${task.skillId}` : `来源：${task.source ?? "manual"}`,
    `浏览器模式：${mode}`,
    `风险策略：${task.riskPolicy ?? "confirm-sensitive-actions"}`,
    "敏感动作（提交、付款、删除、发布、发送消息、权限/密钥变更等）必须二次确认；执行结果会携带截图返回原会话。"
  ].join("\n");
}

export async function browserUseRuntimeDiagnostic(): Promise<{ ok: boolean; issues: string[]; pythonPath: string; runnerPath: string }> {
  const pythonPath = browserUsePythonPath();
  const runnerPath = browserUseRunnerPath();
  const issues: string[] = [];
  await access(pythonPath).catch(() => issues.push(`缺少 browser-use Python runtime: ${pythonPath}`));
  await access(runnerPath).catch(() => issues.push(`缺少 qft-browser-use-runner.py: ${runnerPath}`));
  return { ok: issues.length === 0, issues, pythonPath, runnerPath };
}

export async function runBrowserAgentTask(config: AppConfig, taskInput: unknown, options: { bot?: BotConfig; workspace: string; timeoutMs?: number }): Promise<BrowserAgentTaskResult> {
  const task = normalizeBrowserAgentTaskRequest(taskInput);
  const artifactsDir = path.join(options.workspace, ".browser-agent", `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`);
  const sessionKey = browserAgentSessionKey(task, options.bot);
  const sessionRoot = path.join(options.workspace, ".browser-agent-sessions", sessionKey);
  const shouldKeepAlive = task.keepAlive || browserAgentNeedsManualAuthKeepAlive(task);
  await mkdir(artifactsDir, { recursive: true });
  await mkdir(sessionRoot, { recursive: true });
  if (!task.goal) {
    return unavailable("浏览器任务缺少 goal。", artifactsDir);
  }
  const providers = [
    ...completeModelProviders(config, { compatibilityMode: "openai" }),
    ...completeModelProviders(config, { compatibilityMode: "anthropic" })
  ];
  if (providers.length === 0) {
    return unavailable("browser-use 需要至少一个完整 MODEL PROVIDER，请在配置页填写 Base URL、模型、API Key，并选择 OpenAI-compatible 或 Anthropic-compatible 接口兼容模式。", artifactsDir);
  }
  const runtime = await browserUseRuntimeDiagnostic();
  if (!runtime.ok) return unavailable(runtime.issues.join("\n"), artifactsDir);

  const provider = providers[0];
  const requestPath = path.join(artifactsDir, "task.json");
  const resultPath = path.join(artifactsDir, "result.json");
  await writeFile(requestPath, `${JSON.stringify({
    task: { ...task, keepAlive: shouldKeepAlive },
    modelProvider: {
      baseUrl: provider.baseUrl,
      model: provider.model,
      apiKeyEnv: provider.apiKeyEnv,
      compatibilityMode: provider.compatibilityMode ?? "anthropic"
    },
    artifactsDir,
    session: {
      key: sessionKey,
      root: sessionRoot,
      persist: task.persistSession !== false
    },
    bot: options.bot ? { id: options.bot.id, name: options.bot.name } : undefined
  }, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });

  await spawnRunner(runtime.pythonPath, [runtime.runnerPath, "--input", requestPath, "--output", resultPath], {
    ...process.env,
    [provider.apiKeyEnv || "OPENAI_API_KEY"]: provider.apiKey,
    QFT_BROWSER_AGENT_ARTIFACTS_DIR: artifactsDir
  }, options.timeoutMs ?? 10 * 60_000);

  const parsed = JSON.parse(await readFile(resultPath, "utf8")) as BrowserAgentTaskResult;
  return {
    status: parsed.status,
    summary: parsed.summary || "浏览器任务已结束。",
    steps: Array.isArray(parsed.steps) ? parsed.steps : [],
    screenshots: normalizeScreenshots(parsed.screenshots),
    artifactsDir,
    session: parsed.session,
    approval: parsed.approval,
    error: parsed.error
  };
}

export function browserAgentNeedsManualAuthKeepAlive(task: BrowserAgentTaskRequest): boolean {
  const text = [task.goal, task.startUrl ?? ""].join("\n");
  return MANUAL_AUTH_PATTERNS.some((pattern) => pattern.test(text));
}

export function browserAgentSessionKey(task: BrowserAgentTaskRequest, bot?: BotConfig): string {
  const rawKey = task.sessionKey?.trim() || [
    bot?.id ?? "manual",
    task.skillId ?? "browser",
    task.requester?.chatId ?? "no-chat",
    task.requester?.senderId ?? "no-sender"
  ].join(":");
  const readable = rawKey.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 72);
  const digest = createHash("sha256").update(rawKey).digest("hex").slice(0, 12);
  return `${readable || "browser-session"}-${digest}`;
}

function normalizeScreenshots(input: unknown): BrowserAgentTaskResult["screenshots"] {
  if (!Array.isArray(input)) return [];
  return input.flatMap((item, index) => {
    if (typeof item === "string" && item.trim()) {
      return [{ type: index === input.length - 1 ? "final" as const : "step" as const, path: item, caption: index === input.length - 1 ? "最终截图" : `步骤截图 ${index + 1}` }];
    }
    if (!item || typeof item !== "object") return [];
    const value = item as Record<string, unknown>;
    const screenshotPath = typeof value.path === "string" ? value.path : "";
    if (!screenshotPath) return [];
    const type = ["initial", "step", "final", "error", "approval"].includes(String(value.type)) ? value.type as BrowserAgentTaskResult["screenshots"][number]["type"] : "step";
    const caption = typeof value.caption === "string" && value.caption.trim() ? value.caption.trim() : `截图 ${index + 1}`;
    return [{ type, path: screenshotPath, caption }];
  });
}

function unavailable(summary: string, artifactsDir: string): BrowserAgentTaskResult {
  return {
    status: "unavailable",
    summary,
    steps: [],
    screenshots: [],
    artifactsDir,
    error: summary
  };
}

function spawnRunner(command: string, args: string[], env: NodeJS.ProcessEnv, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`browser-use runner timeout after ${timeoutMs}ms`));
    }, timeoutMs);
    child.stderr.on("data", (chunk) => { stderr += String(chunk); });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("exit", (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`browser-use runner exited with ${code ?? signal}: ${stderr.slice(-2000)}`));
    });
  });
}
