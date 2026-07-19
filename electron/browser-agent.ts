import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { ffmpegBinaryPath, browserUsePythonPath, browserUseRunnerPath } from "./paths.js";
import { completeModelProviders } from "./model-providers.js";
import type { AppConfig, BotConfig, BrowserAgentTaskRequest, BrowserAgentTaskResult } from "./types.js";

export const BROWSER_AGENT_CAPABILITY_ID = "browser-agent-automation";

const SENSITIVE_ACTION_PATTERNS = [
  /提交|确认提交|保存|确认|付款|支付|购买|下单|删除|启用|禁用|归档|发布|上线|发送消息|发消息|修改权限|添加成员|移除成员|重置密钥|修改会员等级|会员调整|变更级别|账号角色|修改角色|价格|库存|订单状态|导出.*(客户|用户|隐私|数据|会员|手机号|订单)/,
  /\b(submit|save|confirm|pay|purchase|delete|disable|enable|archive|publish|send|invite|remove member|reset key|change member level|member adjustment|export customer)\b/i
];

const MANUAL_AUTH_PATTERNS = [
  /扫码|二维码|企业微信登录|微信登录|登录|授权|OAuth|SSO/i,
  /\b(qr|login|sign in|signin|authenticate|authorization|oauth|sso)\b/i
];

const BACKOFFICE_SESSION_PATTERNS = [
  /\boms\b|后台|管理系统|客户系统|订单系统|零售系统|ERP|CRM|WMS|进销存/i,
  /\b(backoffice|admin|dashboard|portal|console|oms|erp|crm|wms)\b/i
];

const EXPLICIT_VISIBLE_BROWSER_PATTERNS = [
  /拉起.*(浏览器|Chrome|谷歌)|打开.*(可见浏览器|浏览器窗口|Chrome|谷歌)|用.*(可见浏览器|内置浏览器|托管浏览器|用户浏览器|本机浏览器|我的浏览器|我的 Chrome|用户 Chrome|真实浏览器)/i,
  /不要.*(无头|headless)|非无头|可见窗口|显示.*浏览器|需要.*浏览器窗口/i,
  /\b(managed-browser|user-chrome|visible browser|non-headless|headed|open chrome|use chrome|user chrome)\b/i
];

const APPROVAL_CHECKPOINT_PATTERNS = [
  /等待\s*Owner\s*确认|等待.*Owner.*(确认|审批|授权|批准)|Owner\s*(确认|审批|授权|批准).*后/i,
  /暂停.*(Owner|管理员|人工).*(确认|审批|授权|批准)|待.*(Owner|管理员|人工).*(确认|审批|授权|批准)/i,
  /确认后.*(点击|执行|提交|保存)|通过后.*(点击|执行|提交|保存)/i
];

export function normalizeBrowserAgentTaskRequest(input: unknown): BrowserAgentTaskRequest {
  const value = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const artifacts: NonNullable<BrowserAgentTaskRequest["artifacts"]> = Array.isArray(value.artifacts)
    ? value.artifacts.map(String).filter((item): item is NonNullable<BrowserAgentTaskRequest["artifacts"]>[number] =>
      ["screenshots", "steps", "trace", "downloads"].includes(item))
    : ["screenshots", "steps"];
  const text = [value.goal, value.startUrl].map((item) => String(item ?? "")).join("\n");
  const explicitBrowserMode = value.browserMode === "user-chrome" || value.browserMode === "managed-browser" || value.browserMode === "isolated";
  const browserMode = value.browserMode === "user-chrome"
    ? "user-chrome"
    : value.browserMode === "managed-browser" ? "managed-browser" : "isolated";
  const riskPolicy = value.riskPolicy === "read-only" || value.riskPolicy === "manual-only"
    ? value.riskPolicy
    : "confirm-sensitive-actions";
  return {
    goal: String(value.goal ?? "").trim(),
    startUrl: typeof value.startUrl === "string" && value.startUrl.trim() ? value.startUrl.trim() : undefined,
    browserMode,
    sessionKey: typeof value.sessionKey === "string" && value.sessionKey.trim() ? value.sessionKey.trim() : undefined,
    persistSession: value.persistSession === false ? false : true,
    keepAlive: value.keepAlive === true || needsManualAuthKeepAlive(text),
    manualAuthContinuation: value.manualAuthContinuation === true,
    approvalContinuation: value.approvalContinuation === true,
    requireOwnerApproval: value.requireOwnerApproval === true,
    locale: typeof value.locale === "string" && value.locale.trim() ? value.locale.trim() : "zh-CN",
    skillId: typeof value.skillId === "string" && value.skillId.trim() ? value.skillId.trim() : undefined,
    source: ["skill", "command", "agent", "manual"].includes(String(value.source ?? "")) ? value.source as BrowserAgentTaskRequest["source"] : "manual",
    requester: value.requester && typeof value.requester === "object" ? value.requester as BrowserAgentTaskRequest["requester"] : undefined,
    artifacts,
    riskPolicy,
    maxSteps: Math.max(1, Math.min(100, Number(value.maxSteps ?? 30) || 30))
  };
}

export function browserAgentRequiresOwnerApproval(task: BrowserAgentTaskRequest): boolean {
  if (task.approvalContinuation) return false;
  if (task.requireOwnerApproval) return true;
  if (task.keepAlive || browserAgentNeedsManualAuthKeepAlive(task)) return true;
  if (browserAgentUsesVisibleBrowser(task)) return true;
  if (task.browserMode === "user-chrome") return true;
  if (task.riskPolicy !== "confirm-sensitive-actions") return false;
  return SENSITIVE_ACTION_PATTERNS.some((pattern) => pattern.test([task.goal, task.startUrl ?? ""].join("\n")));
}

export function browserAgentUsesVisibleBrowser(task: BrowserAgentTaskRequest): boolean {
  return task.browserMode === "managed-browser" || task.browserMode === "user-chrome";
}

export function browserAgentUserExplicitlyAllowsVisibleBrowser(text: string): boolean {
  return EXPLICIT_VISIBLE_BROWSER_PATTERNS.some((pattern) => pattern.test(text));
}

export function browserAgentHeadlessFallbackTask(task: BrowserAgentTaskRequest): BrowserAgentTaskRequest {
  return normalizeBrowserAgentTaskRequest({
    ...task,
    browserMode: "isolated",
    requireOwnerApproval: false
  });
}

export function browserAgentOwnerSummary(bot: BotConfig, task: BrowserAgentTaskRequest): string {
  const mode = task.browserMode === "user-chrome"
    ? "用户 Chrome（执行期间请用户不要操作电脑、鼠标、键盘或浏览器）"
    : task.browserMode === "managed-browser" ? "本机 Chrome 托管浏览器（可见窗口，使用 QuarkfanTools 独立 Profile）" : "本机 Chrome 隔离 headless 浏览器 Profile";
  return [
    `Bot「${bot.name}」请求执行浏览器 Agent 任务。`,
    `任务目标：${task.goal || "未提供"}`,
    task.startUrl ? `起始 URL：${task.startUrl}` : "起始 URL：未指定",
    task.skillId ? `来源 Skill：${task.skillId}` : `来源：${task.source ?? "manual"}`,
    `浏览器模式：${mode}`,
    `风险策略：${task.riskPolicy ?? "confirm-sensitive-actions"}`,
    browserAgentUsesVisibleBrowser(task) ? "该任务会拉起可见浏览器窗口；Owner 拒绝时不会拒绝任务本身，系统会改用 isolated/headless 模式继续尝试。" : "",
    "敏感动作（提交、保存、付款、删除、发布、发送消息、会员等级/权限/密钥变更等）必须二次确认；执行结果会携带截图返回原会话。"
  ].filter(Boolean).join("\n");
}

export interface BrowserAgentApprovalCheckpoint {
  reason: string;
  proposedAction: string;
  currentUrl?: string;
}

export function browserAgentApprovalCheckpoint(result: BrowserAgentTaskResult, task?: BrowserAgentTaskRequest): BrowserAgentApprovalCheckpoint | null {
  if (task?.approvalContinuation) return null;
  const currentUrl = browserAgentResultCurrentUrl(result);
  if (result.approval?.reason || result.approval?.proposedAction) {
    return {
      reason: result.approval.reason || "浏览器 Agent 已在敏感动作前暂停，等待 Owner 确认。",
      proposedAction: result.approval.proposedAction || inferBrowserAgentProposedAction(result.summary),
      currentUrl
    };
  }
  const text = [
    result.status,
    result.summary,
    ...result.steps.map((step) => typeof step === "string" ? step : step.action),
    ...result.screenshots.map((screenshot) => `${screenshot.type} ${screenshot.caption}`)
  ].join("\n");
  const hasApprovalScreenshot = result.screenshots.some((screenshot) => screenshot.type === "approval");
  if (result.status !== "needs-approval" && !hasApprovalScreenshot && !APPROVAL_CHECKPOINT_PATTERNS.some((pattern) => pattern.test(text))) {
    return null;
  }
  return {
    reason: "浏览器 Agent 已完成敏感动作前的页面准备，并在提交前暂停。",
    proposedAction: inferBrowserAgentProposedAction(result.summary),
    currentUrl
  };
}

export function browserAgentApprovalOwnerSummary(bot: BotConfig, task: BrowserAgentTaskRequest, result: BrowserAgentTaskResult, checkpoint: BrowserAgentApprovalCheckpoint): string {
  return [
    `Bot「${bot.name}」请求确认浏览器 Agent 的敏感网页操作。`,
    `原始任务：${task.goal || "未提供"}`,
    checkpoint.currentUrl ? `当前页面：${checkpoint.currentUrl}` : "",
    `暂停原因：${checkpoint.reason}`,
    `拟执行动作：${checkpoint.proposedAction}`,
    "操作过程视频已回复原会话；Owner 通过后，Runtime 将复用当前浏览器会话继续执行一次提交/确认动作。拒绝则不会继续提交。",
    "请确认截图/视频中的账号、字段和目标值无误后再通过。"
  ].filter(Boolean).join("\n");
}

export function browserAgentApprovalContinuationTask(task: BrowserAgentTaskRequest, result: BrowserAgentTaskResult, checkpoint: BrowserAgentApprovalCheckpoint): BrowserAgentTaskRequest {
  return normalizeBrowserAgentTaskRequest({
    ...task,
    goal: [
      "Owner 已确认上一轮浏览器 Agent 在敏感动作前暂停的操作，请严格复用当前浏览器会话继续执行。",
      `原始任务：${task.goal}`,
      `上一轮暂停原因：${checkpoint.reason}`,
      `Owner 批准执行的动作：${checkpoint.proposedAction}`,
      `上一轮页面摘要：${result.summary}`,
      "继续前必须先核对当前页面仍然处于上一轮截图/视频显示的待提交状态，关键账号、字段和目标值必须一致。",
      "核对一致后，只点击一次确认/提交/保存按钮完成该动作；不要重新登录、不要重新搜索、不要重复提交。",
      "如果页面状态不一致、按钮不可用、已跳转、已提交过或无法确认关键字段，立即停止并截图说明，不要猜测执行。",
      "完成后截图记录结果，并用中文返回是否成功、页面提示和关键字段。"
    ].join("\n"),
    startUrl: checkpoint.currentUrl || task.startUrl,
    persistSession: true,
    keepAlive: task.keepAlive,
    approvalContinuation: true,
    requireOwnerApproval: false,
    riskPolicy: "manual-only",
    maxSteps: Math.max(task.maxSteps ?? 30, 20)
  });
}

export async function browserUseRuntimeDiagnostic(): Promise<{ ok: boolean; issues: string[]; pythonPath: string; runnerPath: string }> {
  const pythonPath = browserUsePythonPath();
  const runnerPath = browserUseRunnerPath();
  const issues: string[] = [];
  await access(pythonPath).catch(() => issues.push(`缺少 browser-use Python runtime: ${pythonPath}`));
  await access(runnerPath).catch(() => issues.push(`缺少 qft-browser-use-runner.py: ${runnerPath}`));
  return { ok: issues.length === 0, issues, pythonPath, runnerPath };
}

export async function runBrowserAgentTask(config: AppConfig, taskInput: unknown, options: {
  bot?: BotConfig;
  workspace: string;
  timeoutMs?: number;
  keepAliveExpiresAt?: string;
  onEarlyLoginScreenshot?: (screenshot: BrowserAgentTaskResult["screenshots"][number]) => Promise<void>;
}): Promise<BrowserAgentTaskResult> {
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
    task: { ...task, keepAlive: shouldKeepAlive, locale: task.locale || "zh-CN" },
    modelProvider: {
      baseUrl: provider.baseUrl,
      model: provider.model,
      apiKeyEnv: provider.apiKeyEnv,
      compatibilityMode: provider.compatibilityMode ?? "anthropic"
    },
    artifactsDir,
    keepAliveExpiresAt: options.keepAliveExpiresAt,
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
  }, options.timeoutMs ?? 10 * 60_000, artifactsDir, {
    earlyScreenshot: browserAgentShouldSendEarlyLoginScreenshot(task)
      ? async (screenshotPath) => {
          await options.onEarlyLoginScreenshot?.({
            type: "initial",
            path: screenshotPath,
            caption: "扫码/登录截图"
          });
        }
      : undefined
  });

  const parsed = JSON.parse(await readFile(resultPath, "utf8")) as BrowserAgentTaskResult;
  const screenshots = normalizeScreenshots(parsed.screenshots);
  const summaryVideoResult = await createBrowserAgentSummaryVideo(screenshots, artifactsDir);
  return {
    status: parsed.status,
    summary: parsed.summary || "浏览器任务已结束。",
    steps: Array.isArray(parsed.steps) ? parsed.steps : [],
    screenshots,
    summaryVideo: summaryVideoResult.video,
    summaryVideoError: summaryVideoResult.error,
    artifactsDir,
    session: parsed.session,
    approval: parsed.approval,
    diagnostics: parsed.diagnostics,
    error: parsed.error
  };
}

export function browserAgentNeedsManualAuthKeepAlive(task: BrowserAgentTaskRequest): boolean {
  const text = [task.goal, task.startUrl ?? ""].join("\n");
  return needsManualAuthKeepAlive(text);
}

function browserAgentShouldSendEarlyLoginScreenshot(task: BrowserAgentTaskRequest): boolean {
  if (task.manualAuthContinuation) return false;
  const text = [task.goal, task.startUrl ?? ""].join("\n");
  if (/用户已确认.*(扫码|认证|登录).*完成|扫码.*完成.*继续|已登录.*继续/i.test(text)) return false;
  return Boolean(task.keepAlive) && needsManualAuthKeepAlive(text);
}

export function browserAgentSessionKey(task: BrowserAgentTaskRequest, bot?: BotConfig): string {
  const origin = browserAgentStartOrigin(task.startUrl);
  const keyParts = [
    bot?.id ?? "manual",
    task.skillId ?? "browser",
    task.requester?.chatId ?? "no-chat",
    task.requester?.senderId ?? "no-sender"
  ];
  if (task.browserMode === "user-chrome") keyParts.push("user-chrome");
  if (task.browserMode === "managed-browser") keyParts.push("managed-browser");
  const useOriginScopedKey = origin && needsDurableBackofficeSession([task.goal, task.startUrl ?? ""].join("\n"));
  const rawKey = useOriginScopedKey ? [...keyParts, origin].join(":") : task.sessionKey?.trim() || keyParts.join(":");
  const readable = rawKey.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 72);
  const digest = createHash("sha256").update(rawKey).digest("hex").slice(0, 12);
  return `${readable || "browser-session"}-${digest}`;
}

function needsManualAuthKeepAlive(text: string): boolean {
  return MANUAL_AUTH_PATTERNS.some((pattern) => pattern.test(text));
}

function needsDurableBackofficeSession(text: string): boolean {
  return needsManualAuthKeepAlive(text) || BACKOFFICE_SESSION_PATTERNS.some((pattern) => pattern.test(text));
}

function browserAgentStartOrigin(startUrl: string | undefined): string {
  if (!startUrl) return "";
  try {
    const url = new URL(startUrl);
    return `${url.protocol}//${url.host}`;
  } catch {
    return "";
  }
}

function browserAgentResultCurrentUrl(result: BrowserAgentTaskResult): string | undefined {
  const currentUrl = typeof result.diagnostics?.currentUrl === "string" ? result.diagnostics.currentUrl.trim() : "";
  return currentUrl || undefined;
}

function inferBrowserAgentProposedAction(summary: string): string {
  const normalized = summary.replace(/\r/g, "").trim();
  const lines = normalized.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const actionLine = lines.find((line) => /将.*(点击|执行|提交|保存|确认)|点击.*(确认|提交|保存)|完成.*(变更|调整|提交|保存)/.test(line));
  if (actionLine) return actionLine.replace(/^[-*•\s]+/, "").slice(0, 500);
  const fieldLines = lines.filter((line) => /手机号|账号|昵称|当前|目标|级别|金额|权限|角色|状态|确认|提交|保存/.test(line)).slice(-8);
  if (fieldLines.length) return fieldLines.join("\n").slice(0, 800);
  return "继续执行上一轮已暂停的确认/提交动作。";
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

async function createBrowserAgentSummaryVideo(
  screenshots: BrowserAgentTaskResult["screenshots"],
  artifactsDir: string
): Promise<{ video?: BrowserAgentTaskResult["summaryVideo"]; error?: string }> {
  const images: string[] = [];
  for (const image of screenshots.map((item) => item.path).filter((item) => /\.(png|jpe?g|webp)$/i.test(item))) {
    if (await access(image).then(() => true).catch(() => false)) images.push(image);
  }
  if (images.length === 0) return { error: `no local image screenshots found from ${screenshots.length} screenshot records` };
  const ffmpeg = ffmpegBinaryPath();
  const errorPath = path.join(artifactsDir, "browser-agent-summary-video-error.log");
  if (!(await access(ffmpeg).then(() => true).catch(() => false))) {
    const error = `ffmpeg not found: ${ffmpeg}`;
    await writeFile(errorPath, `${error}\n`, "utf8").catch(() => undefined);
    return { error };
  }
  const listPath = path.join(artifactsDir, "browser-agent-summary.ffconcat");
  const videoPath = path.join(artifactsDir, "browser-agent-summary.mp4");
  const coverPath = path.join(artifactsDir, "browser-agent-summary-cover.jpg");
  const uniqueImages = images.filter((item, index) => index === 0 || item !== images[index - 1]);
  const concatLines = uniqueImages.flatMap((image) => [
    `file '${image.replace(/'/g, "'\\''")}'`,
    "duration 2.2"
  ]);
  concatLines.push(`file '${uniqueImages[uniqueImages.length - 1]!.replace(/'/g, "'\\''")}'`);
  await writeFile(listPath, `${concatLines.join("\n")}\n`, "utf8");
  try {
    await spawnRunner(ffmpeg, [
      "-hide_banner",
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      listPath,
      "-vf",
      "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=white,format=yuv420p",
      "-r",
      "30",
      "-movflags",
      "+faststart",
      videoPath
    ], process.env, 120_000, artifactsDir);
    await spawnRunner(ffmpeg, [
      "-hide_banner",
      "-y",
      "-i",
      uniqueImages[uniqueImages.length - 1]!,
      "-frames:v",
      "1",
      "-q:v",
      "3",
      coverPath
    ], process.env, 60_000, artifactsDir);
  } catch (error) {
    const detail = String(error);
    await writeFile(errorPath, `${detail}\n`, "utf8").catch(() => undefined);
    return { error: detail };
  }
  const videoOk = await access(videoPath).then(() => true).catch(() => false);
  const coverOk = await access(coverPath).then(() => true).catch(() => false);
  if (!videoOk || !coverOk) return { error: `ffmpeg completed but output missing: video=${videoOk} cover=${coverOk}` };
  return { video: { path: videoPath, coverPath, caption: "浏览器操作过程视频" } };
}

function spawnRunner(command: string, args: string[], env: NodeJS.ProcessEnv, timeoutMs: number, artifactsDir: string, options: { earlyScreenshot?: (path: string) => Promise<void> } = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let earlyScreenshotSent = false;
    let earlyScreenshotTimer: ReturnType<typeof setInterval> | undefined;
    const stopEarlyScreenshotTimer = (): void => {
      if (earlyScreenshotTimer) clearInterval(earlyScreenshotTimer);
      earlyScreenshotTimer = undefined;
    };
    if (options.earlyScreenshot) {
      earlyScreenshotTimer = setInterval(() => {
        if (earlyScreenshotSent) return;
        const candidate = path.join(artifactsDir, "initial.png");
        void access(candidate).then(async () => {
          if (earlyScreenshotSent) return;
          earlyScreenshotSent = true;
          stopEarlyScreenshotTimer();
          await options.earlyScreenshot?.(candidate);
        }).catch(() => undefined);
      }, 500);
    }
    const timer = setTimeout(() => {
      stopEarlyScreenshotTimer();
      child.kill("SIGTERM");
      reject(new Error(`browser-use runner timeout after ${timeoutMs}ms`));
    }, timeoutMs);
    child.stdout.on("data", (chunk) => { stdout += String(chunk); });
    child.stderr.on("data", (chunk) => { stderr += String(chunk); });
    child.on("error", (error) => {
      clearTimeout(timer);
      stopEarlyScreenshotTimer();
      reject(error);
    });
    child.on("exit", async (code, signal) => {
      clearTimeout(timer);
      stopEarlyScreenshotTimer();
      await Promise.all([
        stdout ? writeFile(path.join(artifactsDir, "runner-stdout.log"), stdout.slice(-200_000), "utf8").catch(() => undefined) : Promise.resolve(),
        stderr ? writeFile(path.join(artifactsDir, "runner-stderr.log"), stderr.slice(-200_000), "utf8").catch(() => undefined) : Promise.resolve()
      ]);
      if (code === 0) resolve();
      else reject(new Error(`browser-use runner exited with ${code ?? signal}: ${stderr.slice(-2000)}`));
    });
  });
}
