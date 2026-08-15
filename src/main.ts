import "./style.css";
import logoUrl from "../logo.png";
import Phaser from "phaser";
import officeSandboxBaseUrl from "./assets/office-animation/redesigned/ops-floor-v4.png";
import officeRobotIdleUrl from "./assets/office-animation/redesigned/robot-worker.png";
import officeTaskCrateUrl from "./assets/office-animation/redesigned/task-crate.png";
import type { AppConfig, AppInfo, AuthExplorationReport, BotConfig, BrowserAgentAuthenticationFlow, BrowserSkillBuilderInput, BrowserWorkflowGovernanceConfig, BuilderDraft, BuilderState, CapabilityAuditReport, CapabilityAuditSummary, CustomAppPreview, FastWorkflow, LarkChatListItem, LarkChatListResult, LarkUserOAuthStatus, LocalBotChatAttachmentInput, LogEntry, McpServerDiagnostic, ModelProviderConfig, PlatformConnectorDiagnostic, RuntimeSnapshot, ScheduledTask, ScheduledTaskRunSummary, SessionTranscriptEvent, SkillReviewResult, SkillPreview, StorageSessionDetail, StorageStats, SuitePreview, SystemAssistantDraft, SystemAssistantState, WeComChatListResult } from "../electron/types";

const app = document.querySelector<HTMLDivElement>("#app")!;
let snapshot: RuntimeSnapshot;
let logs: LogEntry[] = [];
let storage: StorageStats;
let scheduledRuns: ScheduledTaskRunSummary[] = [];
let mcpDiagnostics: McpServerDiagnostic[] = [];
let platformDiagnostics: PlatformConnectorDiagnostic[] = [];
let capabilityAudit: CapabilityAuditReport = { summaries: [], recent: [] };
let applicationInfo: AppInfo;
let systemAssistant: SystemAssistantState = { chats: [], drafts: [] };
let selectedAssistantChatId = "";
let lastAssistantDraft: SystemAssistantDraft | null = null;
let builder: BuilderState = { chats: [], drafts: [] };
let selectedBuilderChatId = "";
let lastBuilderDraft: BuilderDraft | null = null;
let lastAuthExplorationReport: AuthExplorationReport | null = null;
let shouldScrollBuilderToBottom = false;
let builderMode: "create-skill" | "create-browser" | "revise-skill" | "revise-browser" | "config" = "create-browser";
let selectedBuilderSkillName = "";
type ActiveView = "console" | "builder" | "skills" | "capabilities" | "scheduled" | "config" | "storage";
let activeView: ActiveView = "console";
let selectedBotId = "";
let animationHudOpenBotId = "";
let logLevel: "all" | LogEntry["level"] = "all";
let runHistoryBotFilter = "all";
let runHistoryStatusFilter: "all" | ScheduledTaskRunSummary["status"] = "all";
let cacheBotFilter = "all";
let cacheSourceFilter = "all";
let showReleaseNotes = false;
let showSystemAssistant = false;
let shouldScrollSystemAssistantToBottom = false;
let shouldScrollLocalBotChatToBottom = false;
let localBotChatModalBotId = "";
let localBotChatAttachments: LocalBotChatAttachmentInput[] = [];
type MarketSource = "all" | "local" | "market" | "builtin" | "unused";
let marketSource: MarketSource = "all";
let marketSearch = "";
let activeCapabilitySection: "overview" | "diagnostics" | "mcp" | "suites" | "apps" | "audit" | "fast-workflows" = "overview";
let activeConsoleSection: "bots" | "botLogs" | "botChats" | "botLocalChat" = "bots";
let consoleViewMode: "list" | "animation" = "list";
let activeConfigSection: "model" | "runtimeModel" | "runtimeAgent" | "browserGovernance" | "appearance" | "customApps" | "market" | "mcp" | "bots" = "model";
let activeStorageSection: "cleanup" | "sessions" | "cache" | "artifacts" | "runs" = "cleanup";
let activeScheduledSection: "tasks" | "runs" = "tasks";
type BotEditorSection = "basic" | "platform" | "delivery" | "skills" | "capabilities" | "commands" | "scheduled";
let activeBotEditorSection: BotEditorSection = "basic";
const pendingUiActions = new Set<string>();
let uiFeedback: { level: LogEntry["level"]; message: string; detail?: string; id: number } | null = null;
let preview: { title: string; body?: string; html?: string } | null = null;
let showSkillReviewRules = false;
const skillReviewResults: Record<string, SkillReviewResult> = {};
let editingBotId = "";
let editingModelProviderIndex: number | "new" | null = null;
let editingFastWorkflowId = "";
const draftFastWorkflowIds = new Set<string>();
let editingScheduledTaskId = "";
const draftScheduledTaskIds = new Set<string>();
let botEditorScrollTop = 0;
let helpTopicKey = "";
let showManual = false;
let sessionDetailForPreview: StorageSessionDetail | null = null;
let larkChatListStatus: Record<string, { level: LogEntry["level"]; text: string; result?: LarkChatListResult }> = {};
let larkUserOAuthStatus: Record<string, LarkUserOAuthStatus | { tokenStatus: "checking"; message?: string }> = {};
let selectedLarkChat: { botId: string; chatId: string } | null = null;
let larkChatSessionDetails: Record<string, StorageSessionDetail[]> = {};
let localBotChatSessionDetails: Record<string, StorageSessionDetail[]> = {};
let larkChatTimelineMode: "grouped" | "merged" = "grouped";
let larkChatEventFilter: "all" | SessionTranscriptEvent["type"] = "all";
let larkChatLevelFilter: "all" | LogEntry["level"] = "all";
let wecomInitStatus: Record<string, { level: LogEntry["level"]; text: string }> = {};
let wecomChatListStatus: Record<string, { level: LogEntry["level"]; text: string; result?: WeComChatListResult }> = {};
let officeAnimationRuntime: { dispose: () => void; refresh: (bots: BotConfig[]) => void } | null = null;
const officeBotMotionMemory = new Map<string, { x: number; y: number; state: ReturnType<typeof botVisualState>["state"] }>();
const systemThemeMedia = window.matchMedia("(prefers-color-scheme: dark)");
const WECOM_PROVIDER_CLOSED_MESSAGE = "企业微信 Provider 因官方能力限制暂时封闭。当前版本不会启动企业微信监听、轮询、聊天列表获取或结果投递；已填写配置会保留，后续方案明确后再开放。";
const LARK_CHAT_LIST_VIEWER_CAPABILITY_ID = "lark-chat-list-viewer";
const BROWSER_AGENT_CAPABILITY_ID = "browser-agent-automation";

function appendLocalLog(level: LogEntry["level"], message: string, detail?: string, botId?: string): void {
  logs = [...logs.slice(-499), {
    id: `ui-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    time: new Date().toISOString(),
    level,
    message,
    detail,
    botId
  }];
  setUiFeedback(level, message, detail);
}

function setUiFeedback(level: LogEntry["level"], message: string, detail?: string): void {
  const id = Date.now();
  uiFeedback = { level, message, detail, id };
  window.setTimeout(() => {
    if (uiFeedback?.id !== id) return;
    uiFeedback = null;
    render();
  }, level === "error" ? 7200 : 4200);
}

const helpTopics: Record<string, { title: string; body: string }> = {
  providerName: { title: "Provider 名称", body: "仅用于界面展示，方便区分当前配置的模型服务商。可以配置多个 Provider，由系统设置里的策略决定使用顺序。" },
  baseUrl: { title: "Claude Base URL", body: "兼容 Claude Messages API 的服务地址。当前 Agent SDK 需要 Claude/Anthropic 兼容接口和工具调用能力。" },
  model: { title: "模型", body: "发送给模型服务的模型名。复杂 Skill、飞书资料检索和多模态任务需要选择支持工具调用的模型。" },
  apiKey: { title: "API Key", body: "模型服务认证密钥，仅保存在本机配置文件，不提交到 Git。" },
  maxConcurrentTasks: { title: "最大并发任务数", body: "限制不同会话同时运行的 Agent 数量。同一会话始终串行处理，避免上下文交叉。" },
  maxAgentTurns: { title: "单次 Agent 最大步数", body: "限制一次消息处理中 Agent 可执行的工具调用轮数。复杂检索可适当调高，范围 10-100。" },
  browserAgentApprovalTtlMinutes: { title: "浏览器 Agent 授权周期", body: "Owner 通过浏览器 Agent 请求后，同一会话同类操作的免审批窗口和浏览器保活续期周期。单位分钟，默认 30。" },
  browserWorkflowGovernance: { title: "浏览器 Skill 扩展治理", body: "高级扩展配置。用于声明哪些浏览器后台类 Skill 必须交给 Browser Agent Runtime、默认禁用哪些工具、敏感动作和登录态触发词。具体客户系统仍应在 Skill 自己的 browser-workflow.json 中声明 triggers、excludeTriggers、入口、认证、敏感动作和终止条件。" },
  customAppArtifacts: { title: "自定义应用运行产物", body: "自定义应用执行时写入当前会话 workspace 的截图、临时 JSON 和调试文件。清理只删除运行产物，不删除自定义应用本体、Bot 配置或授权。" },
  customAppReplyProcessing: { title: "自定义应用回复后处理", body: "每个自定义应用可以分别配置原样返回或总结后返回。启用总结后，主进程会用当前模型配置对该应用输出做一次无工具文本总结，API Key 不会下放给自定义应用。" },
  multimodalEnabled: { title: "多模态视觉能力", body: "开启后图片消息和 PowerPoint 预览可作为视觉输入交给模型；关闭后只处理文本内容。" },
  modelProviderStrategy: { title: "MODEL PROVIDER 使用策略", body: "轮流会在多个完整 Provider 间按顺序切换；随机会每次随机选择一个完整 Provider。勾选失败切换后，当前 Provider 调用失败会继续尝试下一个候选。" },
  uiTheme: { title: "界面主题", body: "支持跟随系统、浅色和深色。跟随系统时会根据 macOS 当前外观自动切换。" },
  marketEnabled: { title: "启用技能市场", body: "启用后可从 HTTPS Git 仓库同步 Skill。同步后的 Skill 默认不授权给任何 Bot。" },
  marketRepositoryUrl: { title: "HTTPS Git 仓库", body: "Skill 市场仓库地址。当前只支持 HTTPS，不依赖系统 Git 或 SSH Key。" },
  marketBranch: { title: "分支", body: "同步 Skill 市场时使用的 Git 分支。" },
  marketToken: { title: "访问 Token", body: "私有 Skill 市场仓库的访问 Token。仅保存在本机配置中。" },
  mcpServers: { title: "MCP 服务", body: "MCP 服务是全局配置的工具能力。当前 stdio 可进入 Agent、命令和定时任务；HTTP/SSE 只保存 URL 并显示占位诊断，真实运行时接入后再开放。" },
  mcpTransport: { title: "MCP 传输方式", body: "stdio 会启动本机命令并可做协议探测；HTTP/SSE 当前先作为配置占位保存和诊断，运行时注入与真实探测待端到端验证后接入。" },
  mcpCommand: { title: "MCP 启动命令", body: "stdio MCP 的本机启动命令，例如 node、python 或绝对路径。应用会在 cwd 和 PATH 中解析命令，找不到时在能力页显示 ERROR。" },
  mcpUrl: { title: "HTTP/SSE URL", body: "HTTP 或 SSE MCP 的服务地址。当前版本只保存配置并提示占位诊断，不会注入 Claude Agent SDK。" },
  mcpEnv: { title: "MCP 环境变量", body: "每行一个 NAME=value。空值会被诊断为风险；不要把无关 Token 放进不需要它的 MCP。" },
  botList: { title: "Bot 列表", body: "每个 Bot 拥有独立 IM CLI 状态、Claude home、会话 workspace 和 Skill 授权。点击行可编辑详细配置。" },
  botName: { title: "机器人名称", body: "界面和日志中展示的名称，不影响飞书开放平台配置。" },
  botEnabled: { title: "启用", body: "停用后该 Bot 不会启动监听，也不会作为可运行机器人计入配置检查。" },
  imProvider: { title: "消息平台", body: "控制该 Bot 从哪个 IM 平台接收消息并默认回复。当前可用飞书；企业微信因官方能力限制暂时封闭，钉钉是建设中预留项，二者都不能启动监听。飞书知识库、文件和跨平台投递通过连接器与投递路由单独配置。" },
  wecomEventCommand: { title: "企业微信事件桥命令", body: "企业微信 Provider 当前暂时封闭，此配置只保留历史值，不会启动监听。后续如重新开放，会优先采用稳定的官方回调或明确可维护的事件桥方案。" },
  wecomPollChat: { title: "企业微信轮询会话", body: "企业微信轮询能力当前暂时封闭。已填写的 Chat ID 会保留，但当前版本不会调用 get_message 拉取消息。" },
  wecomPollWindow: { title: "企业微信轮询窗口", body: "企业微信轮询能力当前暂时封闭。该窗口配置只保留历史值，当前版本不会触发轮询。" },
  appId: { title: "App / Bot ID", body: "当前消息平台的应用或机器人 ID。飞书填写 App ID；企业微信填写智能机器人 Bot ID，不是企业 Corp ID。" },
  appSecret: { title: "App / Bot Secret", body: "当前消息平台的应用或机器人密钥。企业微信填写智能机器人 Bot Secret，仅保存在本机配置中。" },
  receiveIdentity: { title: "接收身份", body: "飞书事件监听使用的身份。一般使用 Bot；只有明确需要用户态事件时再切换。" },
  replyIdentity: { title: "回复身份", body: "机器人回复消息、表情和文件时使用的身份。Bot 态通常更稳定。" },
  pendingReaction: { title: "处理中表情", body: "收到消息后添加到原消息上的反应名称，任务结束后会移除，用于替代“正在查询”文本。" },
  ownerOpenId: { title: "Owner 飞书 open_id", body: "Agent 无法解决或需要人工处理时，会向该用户私聊发送处理卡片。" },
  longTaskNoticeSeconds: { title: "长任务提示时间", body: "单次消息处理超过该秒数仍未完成时，会先自动回复一段提示。填 0 表示关闭，开启时最终结果仍会继续正常回复。" },
  longTaskNoticeText: { title: "长任务提示文案", body: "长任务超过提示时间后自动回复给提问人的文案。只发送一次，不替代最终答案。" },
  oauthScopes: { title: "用户态 OAuth 额外权限", body: "默认会申请 search:docs:read。这里填写额外 scope 后，保存并重新点击用户态 OAuth 才会生效；飞书开放平台也必须先开通对应权限。" },
  larkConnector: { title: "飞书知识连接器", body: "当消息入口不是飞书时，仍可配置飞书连接器用于查找飞书文档、云盘文件、云 PPT 和向飞书群投递结果。未配置时微信 Bot 不会获得飞书资料能力。" },
  deliveryRoutes: { title: "结果投递路由", body: "最终回复先回到原消息平台；投递路由会把同一份最终结果复制发送到配置的目标平台 chat。跨平台投递需要对应 connector 可用。" },
  capabilityPolicy: { title: "能力运行策略", body: "控制已授权能力能否被 Agent 自主使用、命令调用、定时任务调用，或是否需要 Owner 审批。授权和运行策略是两层边界：勾选只表示可见，策略决定怎么用。" },
  showProgress: { title: "向用户展示工作过程", body: "开启后向用户展示工具调用、检索和重试等可观察进度，不展示模型隐藏推理或敏感参数。" },
  contextualReplyBetaEnabled: { title: "上下文免艾特回复 Beta", body: "关闭时群聊必须 @ 机器人。开启后，未 @ 的群消息会先让该机器人根据上下文和自身职责判断是否需要回复；不确定时应静默。该能力仍为 beta，建议只给确实需要主动承接上下文的单个机器人开启。" },
  maxBackfillMessages: { title: "历史补处理 Beta 上限", body: "运行台点击“补处理历史 Beta”时，该 Bot 最多从已记录游标后的历史消息中排队处理多少条。用于断网或长连接中断恢复后补处理漏掉的消息，范围 1-500；该能力依赖飞书历史消息接口和已记录游标，仍为 Beta。" },
  skillAccess: { title: "允许访问的 Skills", body: "Bot 只能看到明确勾选的 Skills。新增或导入的 Skill 默认不授权，避免能力范围意外扩大。" },
  mcpAccess: { title: "允许访问的 MCP", body: "MCP 服务是全局定义、Bot 局部授权的工具能力。未授权的 MCP 不会进入当前 Bot 的 Claude Agent 上下文。" },
  customAppAccess: { title: "允许访问的自定义应用", body: "自定义应用通过 app.json 导入，并作为 Bot 可治理能力授权。导入不等于授权；只有勾选后，后续命令或定时任务才能调用。当前 node 和受控 executable 可执行；webview、mcp-adapter、workflow 入口会显示建设中，不进入命令或定时目标。" },
  suiteAccess: { title: "允许访问的套件", body: "套件用于面向角色或行业组合 Skills、自定义应用、MCP 和工作流说明。当前支持导入、预览、Bot 挂载授权，并可作为命令目标向 Agent 注入套件上下文。" },
  commandBindings: { title: "命令映射", body: "将 /xxx 映射到某个 Skill、套件、Workflow 或自定义应用。保留命令 /new、/continue、/owner、/help 不能占用；命令名和别名建议使用小写字母、数字、短横线或下划线。" },
  scheduledTasks: { title: "定时任务", body: "定时任务属于单个 Bot，当前支持 interval、daily、weekly 和 cron 四种计划类型，目标可选 agent、command 或 capability，并把结果投递到指定 chat_id。cron 使用 5 段表达式：分钟 小时 日 月 周，例如 15 9 * * 1-5 表示工作日 09:15。可配置失败重试；超过上限后任务会暂停自动排期并显示暂停原因。" }
};

function closeReleaseNotes(): void {
  showReleaseNotes = false;
  render();
}

function closeManual(): void {
  showManual = false;
  render();
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function parseScopes(value: string): string[] {
  return [...new Set(value.split(/[\s,]+/).map((item) => item.trim()).filter(Boolean))];
}

function formatOAuthExpiry(value?: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function renderLarkUserOAuthStatus(bot: BotConfig): string {
  const status = larkUserOAuthStatus[bot.id];
  if (!status || status.tokenStatus === "checking") {
    return `<span class="oauth-status-badge checking" id="lark-oauth-status-${escapeHtml(bot.id)}">${status?.tokenStatus === "checking" ? "检测中" : "待检测"}</span>`;
  }
  if (status.tokenStatus === "valid") {
    const name = status.userName || status.userOpenId || "已授权用户";
    const expiry = formatOAuthExpiry(status.expiresAt);
    return `<span class="oauth-status-badge valid" id="lark-oauth-status-${escapeHtml(bot.id)}" title="${escapeHtml(expiry ? `Token 有效期：${expiry}` : "Token 当前有效")}">已授权 · ${escapeHtml(name)}${expiry ? `<small>有效期 ${escapeHtml(expiry)}</small>` : ""}</span>`;
  }
  if (status.tokenStatus === "expired") {
    return `<span class="oauth-status-badge expired" id="lark-oauth-status-${escapeHtml(bot.id)}" title="${escapeHtml(status.message ?? "")}">已过期，请重新授权</span>`;
  }
  return `<span class="oauth-status-badge missing" id="lark-oauth-status-${escapeHtml(bot.id)}" title="${escapeHtml(status.message ?? "")}">待授权</span>`;
}

function larkUserOAuthButtonLabel(bot: BotConfig): string {
  const status = larkUserOAuthStatus[bot.id];
  return status?.tokenStatus === "valid" || status?.tokenStatus === "expired" ? "重新授权" : "用户态 OAuth";
}

async function refreshLarkUserOAuthStatus(botId: string, options: { renderAfter?: boolean } = {}): Promise<void> {
  const bot = snapshot.config.bots.find((item) => item.id === botId);
  if (!bot || (bot.provider ?? "lark") !== "lark") return;
  larkUserOAuthStatus = { ...larkUserOAuthStatus, [botId]: { tokenStatus: "checking" } };
  if (options.renderAfter) render();
  try {
    larkUserOAuthStatus = { ...larkUserOAuthStatus, [botId]: await window.quarkfanTools.larkUserAuthStatus(botId) };
  } catch (error) {
    larkUserOAuthStatus = {
      ...larkUserOAuthStatus,
      [botId]: { tokenStatus: "unknown", message: error instanceof Error ? error.message : String(error) }
    };
  }
  if (options.renderAfter || editingBotId === botId) render();
}

async function refreshLarkChatListForBot(botId: string, options: { alertOnError?: boolean } = {}): Promise<void> {
  const bot = snapshot.config.bots.find((item) => item.id === botId);
  if (!bot || (bot.provider ?? "lark") !== "lark" || !botCanViewLarkChatList(bot)) {
    render();
    return;
  }
  await withUiPending(`lark-chat-list:${bot.id}`, async () => {
    larkChatListStatus = {
      ...larkChatListStatus,
      [bot.id]: { level: "info", text: "正在获取飞书对话列表..." }
    };
    try {
      const result = await window.quarkfanTools.larkChatList(bot.id);
      larkChatListStatus = {
        ...larkChatListStatus,
        [bot.id]: { level: "success", text: `获取 ${result.chats.length} 个对话，${new Date(result.fetchedAt).toLocaleString()}。`, result }
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      larkChatListStatus = {
        ...larkChatListStatus,
        [bot.id]: { level: "error", text: message }
      };
      if (options.alertOnError !== false) window.alert(message);
    }
  });
}

async function refreshLocalBotChatForBot(botId: string, scrollToBottom = false): Promise<void> {
  const bot = snapshot.config.bots.find((item) => item.id === botId);
  if (!bot) {
    render();
    return;
  }
  const key = localBotChatSessionKey(bot.id);
  localBotChatSessionDetails = {
    ...localBotChatSessionDetails,
    [key]: await window.quarkfanTools.storageChatSessionDetails(bot.id, "local:direct")
  };
  shouldScrollLocalBotChatToBottom = scrollToBottom;
  render();
}

function parseGovernanceList(value: FormDataEntryValue | null): string[] {
  return [...new Set(String(value ?? "").split(/[\n,]+/).map((item) => item.trim()).filter(Boolean))];
}

function governanceLines(items: string[] | undefined): string {
  return (items ?? []).join("\n");
}

function modelProviders(config: AppConfig): NonNullable<AppConfig["model"]["providers"]> {
  if (Array.isArray(config.model.providers) && config.model.providers.length > 0) return config.model.providers;
  return [{
    id: config.model.providerId || "anthropic",
    name: config.model.providerName || "Claude Compatible",
    baseUrl: config.model.baseUrl,
    model: config.model.model,
    apiKeyEnv: config.model.apiKeyEnv || "ANTHROPIC_AUTH_TOKEN",
    apiKey: config.model.apiKey,
    compatibilityMode: config.model.compatibilityMode === "openai" ? "openai" : "anthropic",
    multimodalEnabled: config.model.multimodalEnabled,
    enabled: true
  }];
}

function completeModelProviders(config: AppConfig): NonNullable<AppConfig["model"]["providers"]> {
  return modelProviders(config).filter((provider) => provider.enabled && provider.baseUrl && provider.model && provider.apiKey);
}

function syncLegacyModelProviderFields(config: AppConfig): void {
  const providers = modelProviders(config);
  const primaryProvider = providers.find((provider) => provider.enabled) ?? providers[0];
  config.model.providerId = primaryProvider?.id ?? "";
  config.model.providerName = primaryProvider?.name ?? "";
  config.model.baseUrl = primaryProvider?.baseUrl ?? "";
  config.model.model = primaryProvider?.model ?? "";
  config.model.apiKey = primaryProvider?.apiKey ?? "";
  config.model.apiKeyEnv = primaryProvider?.apiKeyEnv ?? "ANTHROPIC_AUTH_TOKEN";
  config.model.compatibilityMode = primaryProvider?.compatibilityMode ?? "anthropic";
  config.model.multimodalEnabled = primaryProvider?.multimodalEnabled ?? true;
}

function sanitizeModelProviderId(value: string, index: number): string {
  const id = value.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return id || `provider-${index + 1}`;
}

function configured(config: AppConfig): boolean {
  return Boolean(
    completeModelProviders(config).length > 0 &&
    config.bots.some((bot) => bot.enabled && (bot.provider ?? "lark") !== "dingtalk" && bot.appId && bot.appSecret)
  );
}

function botCanStart(bot: BotConfig): boolean {
  return botStartBlockReason(bot) === "";
}

function botStartBlockReason(bot: BotConfig): string {
  if (!bot.enabled) return "Bot 已停用";
  if ((bot.provider ?? "lark") === "dingtalk") return "钉钉 Provider 建设中，当前不能启动监听";
  if (!bot.appId.trim()) return (bot.provider ?? "lark") === "wecom" ? "未配置企业微信 Bot ID" : "未配置 App ID";
  if (!bot.appSecret.trim()) return (bot.provider ?? "lark") === "wecom" ? "未配置企业微信 Bot Secret" : "未配置 App Secret";
  if (completeModelProviders(snapshot.config).length === 0) return "未配置完整 MODEL PROVIDER";
  return "";
}

function statusDot(ok: boolean): string {
  return `<span class="status-dot ${ok ? "ok" : ""}"></span>`;
}

function actionPending(id: string): boolean {
  return pendingUiActions.has(id);
}

function pendingAttr(id: string, disabled = false): string {
  return disabled || actionPending(id) ? "disabled" : "";
}

function helpButton(topic: string): string {
  return `<button type="button" class="help-button" data-help="${escapeHtml(topic)}" aria-label="查看配置说明">?</button>`;
}

function pageTabs<T extends string>(items: Array<{ id: T; label: string; meta?: string }>, active: T, attr: string): string {
  return `<nav class="page-tabs" aria-label="页面分组">${items.map((item) => `
    <button type="button" class="${active === item.id ? "active" : ""}" ${attr}="${escapeHtml(item.id)}">
      <span>${escapeHtml(item.label)}</span>${item.meta ? `<small>${escapeHtml(item.meta)}</small>` : ""}
    </button>`).join("")}</nav>`;
}

function renderUiFeedback(): string {
  if (!uiFeedback) return "";
  return `<div class="ui-feedback ${escapeHtml(uiFeedback.level)}" role="status">
    <span>${escapeHtml(uiFeedback.level === "success" ? "OK" : uiFeedback.level === "error" ? "ERR" : uiFeedback.level === "warn" ? "WARN" : "RUN")}</span>
    <strong>${escapeHtml(uiFeedback.message)}</strong>
    ${uiFeedback.detail ? `<small>${escapeHtml(uiFeedback.detail)}</small>` : ""}
  </div>`;
}

function applyTheme(config: AppConfig): void {
  const preference = config.ui.theme;
  const effective = preference === "system"
    ? (systemThemeMedia.matches ? "dark" : "light")
    : preference;
  document.documentElement.dataset.themePreference = preference;
  document.documentElement.dataset.theme = effective;
}

const scrollRestoreSelectors = [
  "main",
  ".primary-nav",
  ".skill-list",
  ".logs",
  ".lark-chat-list",
  ".lark-chat-detail",
  ".local-bot-chat-messages",
  ".builder-chat-messages",
  ".builder-draft-list",
  ".builder-detail",
  ".model-provider-list",
  ".model-provider-modal-body",
  ".bot-editor-body",
  ".bot-editor-nav",
  ".capability-content",
  ".session-list",
  ".run-history-list",
  ".storage-list",
  ".manual-content",
  ".release-list",
  ".preview-content",
  ".help-content"
] as const;

function renderScrollScope(): string {
  if (activeView === "console") return `${activeView}:${activeConsoleSection}`;
  if (activeView === "skills") return `${activeView}:${marketSource}`;
  if (activeView === "capabilities") return `${activeView}:${activeCapabilitySection}`;
  if (activeView === "scheduled") return `${activeView}:${activeScheduledSection}`;
  if (activeView === "config") return `${activeView}:${activeConfigSection}`;
  if (activeView === "storage") return `${activeView}:${activeStorageSection}`;
  return activeView;
}

type NavTarget = {
  view: ActiveView;
  configSection?: typeof activeConfigSection;
  capabilitySection?: CapabilitySection;
  scheduledSection?: typeof activeScheduledSection;
  storageSection?: typeof activeStorageSection;
  marketSource?: MarketSource;
};

function viewLabel(): { title: string; kicker: string; description: string } {
  if (activeView === "config") {
    if (activeConfigSection === "bots") return { title: "机器人接入", kicker: "CONNECT / BOTS", description: "配置 Bot、平台凭据、OAuth、命令、能力授权和投递路由。" };
    if (activeConfigSection === "model") return { title: "模型内核", kicker: "MODEL / CORE", description: "管理 Claude / OpenAI 兼容 Provider、API Key、多模态和故障切换。" };
    if (activeConfigSection === "runtimeModel") return { title: "模型调度", kicker: "RUNTIME / MODEL", description: "调整模型 Provider 选择策略和失败切换。" };
    if (activeConfigSection === "runtimeAgent") return { title: "Agent 限制", kicker: "RUNTIME / AGENT", description: "控制并发、单次 Agent 步数和浏览器任务授权周期。" };
    if (activeConfigSection === "browserGovernance") return { title: "浏览器治理", kicker: "BROWSER / GOVERNANCE", description: "管理 Browser Workflow Kit 的 Runtime-only、工具禁用、触发词和审批策略。" };
    if (activeConfigSection === "appearance") return { title: "界面外观", kicker: "UI / APPEARANCE", description: "设置客户端界面主题和显示偏好。" };
    if (activeConfigSection === "mcp") return { title: "外部工具接入", kicker: "TOOLS / MCP", description: "维护 MCP Server、启动命令、环境变量、超时和诊断入口。" };
    if (activeConfigSection === "market") return { title: "能力市场源", kicker: "MARKET / SOURCE", description: "配置 Git Skill 市场仓库、分支、Token 和同步行为。" };
    return { title: "应用产物策略", kicker: "ARTIFACTS / RETENTION", description: "设置自定义应用产物的保留周期和自动清理策略。" };
  }
  if (activeView === "capabilities") {
    if (activeCapabilitySection === "fast-workflows") return { title: "高速工作流", kicker: "FAST / ROUTING", description: "用命令和关键词路由消息，优先模板化回复，必要时受控委派到已有命令。" };
    if (activeCapabilitySection === "apps") return { title: "自定义应用", kicker: "CUSTOM APPS", description: "管理自定义应用、回复后处理和受控投递能力。" };
    if (activeCapabilitySection === "suites") return { title: "能力套件", kicker: "SUITES", description: "查看和治理多能力编排套件及其依赖关系。" };
    if (activeCapabilitySection === "mcp") return { title: "MCP 能力", kicker: "MCP / CAPABILITY", description: "诊断外部工具能力是否可被 Bot 安全调用。" };
    if (activeCapabilitySection === "audit") return { title: "授权审计", kicker: "AUDIT", description: "查看 Bot 能力引用、审批策略和近期触发记录。" };
    return { title: "能力授权", kicker: "GOVERN / AUTHORIZE", description: "管理 Bot 可使用的命令、套件、自定义应用和能力引用关系。" };
  }
  if (activeView === "storage") {
    if (activeStorageSection === "sessions") return { title: "会话数据", kicker: "SESSIONS", description: "查看和清理 Bot 会话、飞书对话、本地直聊和浏览器会话数据。" };
    if (activeStorageSection === "cache") return { title: "文件缓存", kicker: "FILE CACHE", description: "查看、校验和清理附件、导出文件和资源预处理缓存。" };
    if (activeStorageSection === "artifacts") return { title: "应用产物", kicker: "APP ARTIFACTS", description: "管理自定义应用运行产生的截图、调试文件和临时产物。" };
    if (activeStorageSection === "runs") return { title: "运行历史", kicker: "RUN HISTORY", description: "按任务执行记录排查定时任务和补处理链路。" };
  }
  switch (activeView) {
    case "console":
      return { title: "运行与监控", kicker: "RUN / MONITOR", description: "看 Bot 在线状态、任务队列、运行日志和本地直聊，是日常值守入口。" };
    case "builder":
      return { title: "能力建设", kicker: "BUILD / REVISE", description: "用对话创建或修改 Skill、Browser Workflow Kit、认证探索和配置草稿。" };
    case "skills":
      return { title: "能力资产", kicker: "LIBRARY / MARKET", description: "查看本地、内置、导入和 Git 市场 Skill，决定哪些资产进入授权流程。" };
    case "scheduled":
      return activeScheduledSection === "runs"
        ? { title: "执行历史", kicker: "RUN HISTORY", description: "查看定时任务和手动触发任务的最近执行记录、状态、耗时和失败原因。" }
        : { title: "自动化任务", kicker: "SCHEDULE / TASKS", description: "配置定时任务、查看正在执行中的任务，并管理触发、投递和治理策略。" };
    case "storage":
      return { title: "数据与诊断", kicker: "DATA / DIAGNOSE", description: "管理会话、缓存、产物和诊断数据，适合排障与空间清理。" };
  }
}

function renderPrimaryNav(): string {
  const targetAttr = (target: NavTarget) => [
    `data-view="${target.view}"`,
    target.configSection ? `data-config-section="${target.configSection}"` : "",
    target.capabilitySection ? `data-capability-section="${target.capabilitySection}"` : "",
    target.scheduledSection ? `data-scheduled-section="${target.scheduledSection}"` : "",
    target.storageSection ? `data-storage-section="${target.storageSection}"` : "",
    target.marketSource ? `data-market-source-tab="${target.marketSource}"` : ""
  ].filter(Boolean).join(" ");
  const isActive = (target: NavTarget) => activeView === target.view
    && (!target.configSection || activeConfigSection === target.configSection)
    && (!target.capabilitySection || activeCapabilitySection === target.capabilitySection)
    && (!target.scheduledSection || activeScheduledSection === target.scheduledSection)
    && (!target.storageSection || activeStorageSection === target.storageSection)
    && (!target.marketSource || marketSource === target.marketSource);
  const groups: Array<{ title: string; items: Array<{ target: NavTarget; label: string; detail: string; meta: string }> }> = [
    {
      title: "运行",
      items: [
        { target: { view: "console" }, label: "运行监控", detail: "Bot 状态 / 日志 / 对话", meta: `${snapshot.runningBotIds.length} run` },
        { target: { view: "scheduled", scheduledSection: "tasks" }, label: "自动化任务", detail: "定时任务配置", meta: `${snapshot.scheduledTaskCount}` },
        { target: { view: "scheduled", scheduledSection: "runs" }, label: "执行历史", detail: "任务运行记录", meta: `${scheduledRuns.length}` }
      ]
    },
    {
      title: "接入",
      items: [
        { target: { view: "config", configSection: "bots" }, label: "机器人接入", detail: "Bot / OAuth / 命令", meta: `${snapshot.config.bots.length}` },
        { target: { view: "config", configSection: "model" }, label: "模型内核", detail: "Provider / API Key", meta: `${completeModelProviders(snapshot.config).length}` },
        { target: { view: "config", configSection: "runtimeModel" }, label: "模型调度", detail: "轮流 / 随机 / 失败切换", meta: snapshot.config.model.strategy?.mode === "random" ? "random" : "round" },
        { target: { view: "config", configSection: "runtimeAgent" }, label: "Agent 限制", detail: "并发 / 步数 / 审批周期", meta: `${snapshot.config.runtime.maxConcurrentTasks}` },
        { target: { view: "config", configSection: "browserGovernance" }, label: "浏览器治理", detail: "Workflow Kit / 触发词", meta: snapshot.config.runtime.browserWorkflowGovernance?.enabled === false ? "off" : "on" },
        { target: { view: "config", configSection: "appearance" }, label: "界面外观", detail: "主题 / 客户端显示", meta: snapshot.config.ui.theme },
        { target: { view: "config", configSection: "mcp" }, label: "外部工具", detail: "MCP Server 接入", meta: `${snapshot.config.mcpServers.length}` }
      ]
    },
    {
      title: "能力",
      items: [
        { target: { view: "builder" }, label: "能力建设", detail: "创建 / 修改 / 探索", meta: "Beta" },
        { target: { view: "skills" }, label: "Skill 资产", detail: "本地 / 内置 / Git", meta: `${snapshot.skills.length}` },
        { target: { view: "config", configSection: "market" }, label: "市场源", detail: "Git 仓库同步", meta: snapshot.config.skillMarket.enabled ? "on" : "off" },
        { target: { view: "capabilities", capabilitySection: "overview" }, label: "授权总览", detail: "Bot 可用能力", meta: `${snapshot.capabilities.length}` },
        { target: { view: "capabilities", capabilitySection: "fast-workflows" }, label: "高速工作流", detail: "消息路由 / 模板", meta: `${snapshot.config.fastWorkflows?.filter((item) => item.enabled).length ?? 0}` },
        { target: { view: "capabilities", capabilitySection: "apps" }, label: "自定义应用", detail: "应用 / 投递 / 后处理", meta: `${snapshot.customApps.length}` },
        { target: { view: "capabilities", capabilitySection: "suites" }, label: "能力套件", detail: "编排 / 依赖", meta: `${snapshot.suites.length}` }
      ]
    },
    {
      title: "数据",
      items: [
        { target: { view: "storage", storageSection: "sessions" }, label: "会话数据", detail: "上下文 / 浏览器会话", meta: `${storage?.sessions.length ?? 0}` },
        { target: { view: "storage", storageSection: "cache" }, label: "文件缓存", detail: "附件 / 导出缓存", meta: formatBytes(storage?.cacheBytes ?? 0) },
        { target: { view: "storage", storageSection: "artifacts" }, label: "应用产物", detail: "运行产物清理", meta: `${storage?.customAppArtifactCount ?? 0}` },
        { target: { view: "storage", storageSection: "cleanup" }, label: "清理中心", detail: "空间 / 游标 / 过期项", meta: formatBytes(storage?.totalBytes ?? 0) }
      ]
    }
  ];
  return `<nav class="primary-nav" aria-label="主功能区">
    ${groups.map((group) => `
      <div class="nav-group">
        <span>${escapeHtml(group.title)}</span>
        ${group.items.map((item) => `
          <button type="button" class="${isActive(item.target) ? "active" : ""}" ${targetAttr(item.target)}>
            <strong>${escapeHtml(item.label)}</strong>
            <small>${escapeHtml(item.detail)}</small>
            <em>${escapeHtml(item.meta)}</em>
          </button>
        `).join("")}
      </div>
    `).join("")}
  </nav>`;
}

function currentRenderedScrollScope(): string {
  return document.querySelector<HTMLElement>("main")?.dataset.scrollScope ?? renderScrollScope();
}

function scrollRestoreKey(scope: string, element: Element, selector: string, index: number): string {
  if (selector === ".primary-nav") return "global:primary-nav";
  const id = element.getAttribute("id");
  if (id) return `${scope}:id:${id}`;
  return `${scope}:${selector}:${index}`;
}

function captureScrollState(): Map<string, { top: number; left: number }> {
  const state = new Map<string, { top: number; left: number }>();
  const scope = currentRenderedScrollScope();
  for (const selector of scrollRestoreSelectors) {
    document.querySelectorAll<HTMLElement>(selector).forEach((element, index) => {
      if (element.scrollTop <= 0 && element.scrollLeft <= 0) return;
      state.set(scrollRestoreKey(scope, element, selector, index), {
        top: element.scrollTop,
        left: element.scrollLeft
      });
    });
  }
  return state;
}

function restoreScrollState(state: Map<string, { top: number; left: number }>): void {
  if (state.size === 0) return;
  requestAnimationFrame(() => {
    const scope = currentRenderedScrollScope();
    for (const selector of scrollRestoreSelectors) {
      document.querySelectorAll<HTMLElement>(selector).forEach((element, index) => {
        const position = state.get(scrollRestoreKey(scope, element, selector, index));
        if (!position) return;
        element.scrollTop = Math.min(position.top, Math.max(0, element.scrollHeight - element.clientHeight));
        element.scrollLeft = Math.min(position.left, Math.max(0, element.scrollWidth - element.clientWidth));
      });
    }
  });
}

function render(): void {
  const scrollState = captureScrollState();
  disposeOfficeAnimation();
  applyTheme(snapshot.config);
  const isConfigured = configured(snapshot.config);
  const enabledBotCount = snapshot.config.bots.filter((bot) => bot.enabled).length;
  const onlineBotCount = snapshot.connectedBotIds.length;
  const botStatus = enabledBotCount > 0 ? `BOTS ${onlineBotCount}/${enabledBotCount} ONLINE` : "NO BOT ENABLED";
  const viewMeta = viewLabel();
  const immersiveConsole = activeView === "console" && activeConsoleSection === "bots" && consoleViewMode === "animation";
  app.innerHTML = `
    <div class="window-drag-strip" title="拖动窗口"><span>QUARKFANTOOLS</span></div>
    <aside class="rail">
      <button type="button" class="brand brand-button" id="show-manual" title="打开使用手册">
        <span class="brand-lockup">
          <img class="brand-logo" src="${logoUrl}" alt="QuarkfanTools logo" />
          <span class="brand-wordmark"><span class="brand-line">QUARK<span class="brand-accent">FAN</span></span><span class="brand-line">TOOLS</span></span>
        </span>
      </button>
      <div class="rail-label">LOCAL SKILL AGENT</div>
      ${renderPrimaryNav()}
      <div class="rail-foot">
        <div>${statusDot(onlineBotCount > 0)}${botStatus}</div>
        <small>${snapshot.runningBotIds.length} listening / ${snapshot.queuedTasks} queued</small>
        <button class="version-button" id="show-release-notes">VERSION ${escapeHtml(applicationInfo.version)}</button>
      </div>
    </aside>
    <main class="${immersiveConsole ? "immersive-console" : ""}" data-scroll-scope="${escapeHtml(renderScrollScope())}">
      ${immersiveConsole ? "" : `<header>
        <div>
          <p class="eyebrow">${escapeHtml(viewMeta.kicker)}</p>
          <h1>${escapeHtml(viewMeta.title)}</h1>
          <p class="page-subtitle">${escapeHtml(viewMeta.description)}</p>
        </div>
        <div class="actions">
          ${pendingUiActions.size > 0 ? `<span class="app-activity-pill"><i></i>处理中 ${pendingUiActions.size}</span>` : ""}
          ${activeView === "skills" ? `<button class="ghost" id="import-skill" ${pendingAttr("import-skill")}>${actionPending("import-skill") ? "导入中" : "导入 Skill"}</button>` : ""}
        </div>
      </header>`}
      ${!immersiveConsole && !isConfigured ? `<div class="notice">至少配置一个启用的 IM 机器人，并填写 Claude 兼容模型连接信息。</div>` : ""}
      ${immersiveConsole ? "" : renderUiFeedback()}
      ${activeView === "console" ? renderConsole() : activeView === "builder" ? renderBuilder() : activeView === "skills" ? renderSkills() : activeView === "capabilities" ? renderCapabilities() : activeView === "scheduled" ? renderScheduledCenter() : activeView === "config" ? renderConfig() : renderStorage()}
    </main>
    ${showReleaseNotes ? renderReleaseNotes() : ""}
    ${preview ? renderPreview() : ""}
    ${editingFastWorkflowId ? renderFastWorkflowEditor() : ""}
    ${showSkillReviewRules ? renderSkillReviewRulesModal() : ""}
    ${editingModelProviderIndex !== null ? renderModelProviderEditor() : ""}
    ${editingBotId ? renderBotEditor() : ""}
    ${helpTopicKey ? renderHelpModal() : ""}
    ${showManual ? renderManual() : ""}
    ${localBotChatModalBotId ? renderLocalBotChatModal() : ""}
    ${activeView === "builder" && lastBuilderDraft ? renderBuilderReviewModal(lastBuilderDraft) : ""}
    ${renderSystemAssistantLauncher()}
    ${showSystemAssistant ? renderSystemAssistant() : ""}
  `;
  bindPrimaryNavEvents();
  bindEvents();
  filterMarketSkills();
  restoreScrollState(scrollState);
  requestAnimationFrame(() => mountOfficeAnimation());
  if (showSystemAssistant && shouldScrollSystemAssistantToBottom) {
    requestAnimationFrame(() => {
      scrollSystemAssistantToBottom();
      shouldScrollSystemAssistantToBottom = false;
    });
  }
  if (activeView === "builder" && shouldScrollBuilderToBottom) {
    requestAnimationFrame(() => {
      scrollBuilderChatToBottom();
      shouldScrollBuilderToBottom = false;
    });
  }
  if (localBotChatModalBotId && shouldScrollLocalBotChatToBottom) {
    requestAnimationFrame(() => {
      const messages = document.querySelector<HTMLElement>(".local-bot-chat-messages");
      if (messages) messages.scrollTop = messages.scrollHeight;
      shouldScrollLocalBotChatToBottom = false;
    });
  }
  if (editingBotId) {
    requestAnimationFrame(() => {
      const body = document.querySelector<HTMLElement>(".bot-editor-body");
      if (body) body.scrollTop = botEditorScrollTop;
    });
  }
}

async function navigateFromPrimaryNav(button: HTMLButtonElement): Promise<void> {
  const nextView = button.dataset.view as ActiveView | undefined;
  if (!nextView) return;
  activeView = nextView;
  if (activeView === "console") activeConsoleSection = "bots";
  if (button.dataset.configSection) activeConfigSection = button.dataset.configSection as typeof activeConfigSection;
  if (button.dataset.capabilitySection) activeCapabilitySection = button.dataset.capabilitySection as CapabilitySection;
  if (button.dataset.scheduledSection) activeScheduledSection = button.dataset.scheduledSection as typeof activeScheduledSection;
  if (button.dataset.storageSection) activeStorageSection = button.dataset.storageSection as typeof activeStorageSection;
  if (button.dataset.marketSourceTab) marketSource = normalizeMarketSource(button.dataset.marketSourceTab);
  try {
    if (activeView === "builder") {
      builder = await window.quarkfanTools.builderState();
      shouldScrollBuilderToBottom = true;
    }
    if (activeView === "storage") storage = await window.quarkfanTools.storageStats();
    if (activeView === "scheduled") scheduledRuns = await window.quarkfanTools.scheduledRuns();
    if (activeView === "capabilities") {
      [capabilityAudit, platformDiagnostics] = await Promise.all([
        window.quarkfanTools.capabilityAudit(),
        window.quarkfanTools.platformDiagnostics()
      ]);
    }
  } catch (error) {
    appendLocalLog("error", "切换功能区失败", error instanceof Error ? error.message : String(error));
  }
  render();
}

function bindPrimaryNavEvents(): void {
  document.querySelectorAll<HTMLButtonElement>(".primary-nav [data-view]").forEach((button) => {
    button.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      void navigateFromPrimaryNav(button);
    };
  });
}

document.addEventListener("click", (event) => {
  const button = (event.target as Element | null)?.closest<HTMLButtonElement>(".primary-nav [data-view]");
  if (!button) return;
  event.preventDefault();
  event.stopPropagation();
  void navigateFromPrimaryNav(button);
}, true);

function skillSourceLabel(source: RuntimeSnapshot["skills"][number]["source"]): string {
  return source === "local" ? "本地/外部导入" : source === "market" ? "Git 市场" : "应用内置";
}

function capabilitySourceLabel(source: "local" | "builtin"): string {
  return source === "builtin" ? "内置模板" : "本地导入";
}

function imProviderLabel(provider: BotConfig["provider"]): string {
  if (provider === "wecom") return "企业微信";
  if (provider === "dingtalk") return "钉钉（建设中）";
  return "飞书";
}

function botHasCapability(bot: BotConfig, kind: string, id: string): boolean {
  return Boolean(bot.capabilityRefs?.some((ref) => ref.kind === kind && ref.id === id && ref.enabled));
}

function botCanViewLarkChatList(bot: BotConfig): boolean {
  return (bot.provider ?? "lark") === "lark" && botHasCapability(bot, "runtime", LARK_CHAT_LIST_VIEWER_CAPABILITY_ID);
}

function botCapabilityPolicy(bot: BotConfig, kind: string, id: string): NonNullable<BotConfig["capabilityRefs"]>[number]["policy"] | undefined {
  return bot.capabilityRefs?.find((ref) => ref.kind === kind && ref.id === id && ref.enabled)?.policy;
}

function customAppExecutable(customApp: RuntimeSnapshot["customApps"][number]): boolean {
  return customApp.entry.type === "node" || customApp.entry.type === "executable";
}

function customAppAvailabilityLabel(customApp: RuntimeSnapshot["customApps"][number]): string {
  if (customApp.entry.type === "node") return "可执行";
  if (customApp.entry.type === "executable") return "高风险可执行";
  if (customApp.entry.type === "webview") return "UI 建设中";
  if (customApp.entry.type === "mcp-adapter") return "MCP 适配建设中";
  if (customApp.entry.type === "workflow") return "请使用套件 Workflow";
  return "建设中";
}

function commandTargetOptions(bot: BotConfig): Array<{ label: string; value: string }> {
  return [
    ...snapshot.skills
      .filter((skill) => bot.skillNames.includes(skill.name))
      .map((skill) => ({ label: `Skill / ${skill.name}`, value: `skill:${skill.name}` })),
    ...snapshot.config.mcpServers
      .filter((server) => server.enabled && server.transport === "stdio" && server.command.trim() && botHasCapability(bot, "mcp", server.id))
      .map((server) => ({ label: `MCP / ${server.name}`, value: `mcp:${server.id}` })),
    ...snapshot.suites
      .filter((suite) => botHasCapability(bot, "suite", suite.id))
      .map((suite) => ({ label: `Suite / ${suite.name}`, value: `suite:${suite.id}` })),
    ...snapshot.suites
      .filter((suite) => botHasCapability(bot, "suite", suite.id))
      .flatMap((suite) => suite.workflows.map((workflow) => ({
        label: `Workflow / ${suite.name} / ${workflow.name}`,
        value: `workflow:${suite.id}/${workflow.id}`
      }))),
    ...snapshot.customApps
      .filter((customApp) => botHasCapability(bot, "app", customApp.id) && customApp.capabilities.commandCallable && customAppExecutable(customApp))
      .map((customApp) => ({ label: `App / ${customApp.name}`, value: `app:${customApp.id}` }))
  ];
}

function scheduledCapabilityOptions(bot: BotConfig): Array<{ label: string; value: string }> {
  return [
    ...snapshot.skills
      .filter((skill) => bot.skillNames.includes(skill.name))
      .map((skill) => ({ label: `Skill / ${skill.name}`, value: `skill:${skill.name}` })),
    ...snapshot.config.mcpServers
      .filter((server) => server.enabled && server.transport === "stdio" && server.command.trim() && botHasCapability(bot, "mcp", server.id))
      .map((server) => ({ label: `MCP / ${server.name}`, value: `mcp:${server.id}` })),
    ...snapshot.suites
      .filter((suite) => botHasCapability(bot, "suite", suite.id))
      .map((suite) => ({ label: `Suite / ${suite.name}`, value: `suite:${suite.id}` })),
    ...snapshot.suites
      .filter((suite) => botHasCapability(bot, "suite", suite.id))
      .flatMap((suite) => suite.workflows.map((workflow) => ({
        label: `Workflow / ${suite.name} / ${workflow.name}`,
        value: `workflow:${suite.id}/${workflow.id}`
      }))),
    ...snapshot.customApps
      .filter((customApp) => botHasCapability(bot, "app", customApp.id) && customApp.capabilities.scheduledCallable && customAppExecutable(customApp))
      .map((customApp) => ({ label: `App / ${customApp.name}`, value: `app:${customApp.id}` }))
  ];
}

function commandBindingConflicts(bot: BotConfig): string[] {
  const reserved = new Set(["new", "continue", "owner", "help"]);
  const seen = new Map<string, string>();
  const conflicts: string[] = [];
  for (const binding of bot.commandBindings ?? []) {
    const tokens = [binding.name, ...(binding.aliases ?? [])].map((item) => item.trim().toLowerCase()).filter(Boolean);
    for (const token of tokens) {
      if (reserved.has(token)) {
        conflicts.push(`/${token} 是系统保留命令，不能作为命令名或别名。`);
        continue;
      }
      const previous = seen.get(token);
      if (previous) {
        conflicts.push(`/${token} 同时出现在 ${previous} 和 /${binding.name}，保存时后者可能不可用。`);
        continue;
      }
      seen.set(token, `/${binding.name}`);
    }
  }
  return [...new Set(conflicts)];
}

function policyPresetValue(policy: NonNullable<BotConfig["capabilityRefs"]>[number]["policy"] | undefined): string {
  if (policy?.requireOwnerApproval) return "approval";
  if (policy?.allowAgentUse === false && policy?.allowCommandUse === false && policy?.allowScheduledUse === false) return "blocked";
  if (policy?.allowAgentUse === true && policy?.allowCommandUse === false && policy?.allowScheduledUse === false) return "agent";
  if (policy?.allowAgentUse === true && policy?.allowCommandUse === true && policy?.allowScheduledUse === false) return "agent-command";
  if (policy?.allowAgentUse === true && policy?.allowCommandUse === false && policy?.allowScheduledUse === true) return "agent-scheduled";
  return "all";
}

function policyFromPreset(preset: string): NonNullable<NonNullable<BotConfig["capabilityRefs"]>[number]["policy"]> {
  if (preset === "direct") return { allowAgentUse: false, allowCommandUse: true, allowScheduledUse: false, requireOwnerApproval: false };
  if (preset === "approval") return { allowAgentUse: true, allowCommandUse: true, allowScheduledUse: true, requireOwnerApproval: true };
  if (preset === "blocked") return { allowAgentUse: false, allowCommandUse: false, allowScheduledUse: false, requireOwnerApproval: false };
  if (preset === "agent") return { allowAgentUse: true, allowCommandUse: false, allowScheduledUse: false, requireOwnerApproval: false };
  if (preset === "agent-command") return { allowAgentUse: true, allowCommandUse: true, allowScheduledUse: false, requireOwnerApproval: false };
  if (preset === "agent-scheduled") return { allowAgentUse: true, allowCommandUse: false, allowScheduledUse: true, requireOwnerApproval: false };
  return { allowAgentUse: true, allowCommandUse: true, allowScheduledUse: true, requireOwnerApproval: false };
}

function capabilityPolicySelect(bot: BotConfig, kind: "mcp" | "app" | "suite", id: string): string {
  const directCommand = kind === "app" && snapshot.customApps.some((app) => app.id === id && app.permissions.commandApproval === "direct" && !app.permissions.requiresOwnerApproval);
  if (directCommand) {
    const blocked = botCapabilityPolicy(bot, kind, id)?.allowCommandUse === false;
    return `<span class="capability-policy-control">${helpButton("capabilityPolicy")}<select class="capability-policy-select" data-edit-bot-capability-policy="${kind}:${escapeHtml(id)}" title="该应用由管理员完成写入配置后，命令会直接执行，不进行逐次 Owner 审批；仍可明确禁用运行。"><option value="direct" ${blocked ? "" : "selected"}>命令直接执行</option><option value="blocked" ${blocked ? "selected" : ""}>已授权但禁用运行</option></select></span>`;
  }
  const value = policyPresetValue(botCapabilityPolicy(bot, kind, id));
  return `<span class="capability-policy-control">${helpButton("capabilityPolicy")}<select class="capability-policy-select" data-edit-bot-capability-policy="${kind}:${escapeHtml(id)}">
    <option value="all" ${value === "all" ? "selected" : ""}>Agent + 命令 + 定时</option>
    <option value="agent" ${value === "agent" ? "selected" : ""}>仅 Agent</option>
    <option value="agent-command" ${value === "agent-command" ? "selected" : ""}>Agent + 命令</option>
    <option value="agent-scheduled" ${value === "agent-scheduled" ? "selected" : ""}>Agent + 定时</option>
    <option value="approval" ${value === "approval" ? "selected" : ""}>使用前 Owner 审批</option>
    <option value="blocked" ${value === "blocked" ? "selected" : ""}>已授权但禁用运行</option>
  </select></span>`;
}

function scheduledCommandOptions(bot: BotConfig): string[] {
  return (bot.commandBindings ?? []).filter((binding) => binding.enabled).map((binding) => binding.name);
}

function appInUseBy(appId: string): string {
  return snapshot.config.bots
    .filter((bot) => botHasCapability(bot, "app", appId))
    .map((bot) => bot.name)
    .join("、");
}

function suiteInUseBy(suiteId: string): string {
  return snapshot.config.bots
    .filter((bot) => botHasCapability(bot, "suite", suiteId))
    .map((bot) => bot.name)
    .join("、");
}

function mcpInUseBy(mcpId: string): string {
  return snapshot.config.bots
    .filter((bot) => botHasCapability(bot, "mcp", mcpId))
    .map((bot) => bot.name)
    .join("、");
}

function mcpDiagnostic(serverId: string): McpServerDiagnostic | undefined {
  return mcpDiagnostics.find((item) => item.id === serverId);
}

function protocolFailureText(protocol: NonNullable<McpServerDiagnostic["protocol"]>): string {
  return [
    protocol.error || "未知错误",
    protocol.exitCode !== undefined ? `exit=${protocol.exitCode ?? ""}` : "",
    protocol.signal ? `signal=${protocol.signal}` : "",
    protocol.stderrTail ? `stderr=${protocol.stderrTail}` : ""
  ].filter(Boolean).join(" / ");
}

function lastMcpProbeText(diagnostic: McpServerDiagnostic): string {
  if (!diagnostic.lastProbe) return "";
  const probe = diagnostic.lastProbe;
  const parts = [
    new Date(probe.probedAt).toLocaleString(),
    probe.status === "ok" ? "OK" : "FAILED",
    probe.durationMs !== undefined ? `${probe.durationMs}ms` : "",
    probe.status === "ok" ? `tools: ${probe.tools.join("、") || "无"}` : probe.error || probe.stderrTail || ""
  ].filter(Boolean);
  return parts.join(" / ");
}

function diagnosticLabel(status: McpServerDiagnostic["status"]): string {
  return status === "ok" ? "OK" : status === "warn" ? "WARN" : "ERROR";
}

function riskLabel(risk: NonNullable<RuntimeSnapshot["capabilityDiagnostics"]>[number]["risk"]): string {
  return risk === "high" ? "高风险" : risk === "medium" ? "中风险" : "低风险";
}

function capabilityDiagnosticKindLabel(kind: NonNullable<RuntimeSnapshot["capabilityDiagnostics"]>[number]["kind"]): string {
  return kind === "app" ? "自定义应用" : kind === "suite" ? "套件" : "Workflow";
}

function auditStatusLabel(status: CapabilityAuditSummary["lastStatus"]): string {
  if (status === "success") return "成功";
  if (status === "failed") return "失败";
  if (status === "blocked") return "阻断";
  return "待审批";
}

function auditTriggerLabel(trigger: CapabilityAuditSummary["trigger"]): string {
  return trigger === "scheduled" ? "定时" : trigger === "agent" ? "Agent" : "命令";
}

function capabilityPolicyText(policy: NonNullable<BotConfig["capabilityRefs"]>[number]["policy"] | undefined): string {
  const values = [
    policy?.allowAgentUse === false ? "Agent 禁用" : "Agent 可用",
    policy?.allowCommandUse === false ? "命令禁用" : "命令可用",
    policy?.allowScheduledUse === false ? "定时禁用" : "定时可用",
    policy?.requireOwnerApproval ? "需 Owner 审批" : ""
  ].filter(Boolean);
  return values.join(" / ");
}

function botGovernanceRefs(bot: BotConfig): NonNullable<BotConfig["capabilityRefs"]> {
  const refs = [...(bot.capabilityRefs ?? [])];
  const seen = new Set(refs.map((ref) => `${ref.kind}:${ref.id}`));
  for (const skillName of bot.skillNames) {
    const key = `skill:${skillName}`;
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push({
      kind: "skill",
      id: skillName,
      enabled: true,
      policy: { allowAgentUse: true, allowCommandUse: true, allowScheduledUse: true }
    });
  }
  return refs;
}

function auditSummaryFor(botId: string, kind: string, id: string): CapabilityAuditSummary[] {
  return capabilityAudit.summaries.filter((summary) => summary.botId === botId && summary.capability.kind === kind && summary.capability.id === id);
}

function resourceOpenButton(kind: "skill" | "app" | "suite", id: string): string {
  return `<button type="button" class="ghost resource-open-folder" data-resource-kind="${kind}" data-resource-id="${escapeHtml(id)}">打开目录</button>`;
}

type CapabilitySection = typeof activeCapabilitySection;

function capabilityHealthCounts(): { ok: number; warn: number; error: number } {
  const statuses = [
    ...snapshot.capabilityDiagnostics.map((item) => item.status),
    ...platformDiagnostics.map((item) => item.status),
    ...mcpDiagnostics.map((item) => item.status)
  ];
  return {
    ok: statuses.filter((status) => status === "ok").length,
    warn: statuses.filter((status) => status === "warn").length,
    error: statuses.filter((status) => status === "error").length
  };
}

function renderCapabilityGuide(): string {
  const health = capabilityHealthCounts();
  return `
    <section class="capability-guide">
      <article>
        <span>第一步</span>
        <strong>先看治理总览</strong>
        <p>确认每个 Bot 授权了哪些能力，以及这些能力是否允许 Agent、命令或定时任务调用。</p>
      </article>
      <article>
        <span>第二步</span>
        <strong>处理诊断</strong>
        <p>ERROR 代表授权或运行前必须修；WARN 代表可继续配置，但需要理解风险或建设中边界。</p>
      </article>
      <article>
        <span>第三步</span>
        <strong>再进资源层</strong>
        <p>MCP、套件和自定义应用分开管理。模板先复制为本地副本，再进入 Manifest 编辑。</p>
      </article>
      <article>
        <span>健康度</span>
        <strong>${health.error} ERROR / ${health.warn} WARN / ${health.ok} OK</strong>
        <p>这里汇总扩展、IM 连接器和 MCP 诊断；真实 IM 收发仍以端到端验证为准。</p>
      </article>
    </section>
  `;
}

function renderCapabilityOverview(): string {
  return `
    ${renderCapabilityGuide()}
    <section class="panel market-panel governance-console-panel">
      <div class="panel-title"><span>BOT GOVERNANCE CONSOLE</span><small>${snapshot.config.bots.length} bots / ${capabilityAudit.summaries.length} audited targets</small></div>
      <div class="capability-note">治理控制台按 Bot 汇总已授权能力、policy、命令/定时绑定和最近使用审计。审计来自各 Bot 状态目录的 <code>capability-audit.jsonl</code>，只读展示，不作为授权来源。</div>
      <div class="governance-list">
        ${snapshot.config.bots.map((bot) => {
          const refs = botGovernanceRefs(bot);
          const commandCount = bot.commandBindings?.filter((binding) => binding.enabled).length ?? 0;
          const scheduledCount = bot.scheduledTasks?.filter((task) => task.enabled).length ?? 0;
          return `<article class="governance-bot">
            <div class="governance-bot-head">
              <div><strong>${escapeHtml(bot.name || bot.id)}</strong><small>${escapeHtml(bot.enabled ? "启用" : "停用")} / ${commandCount} commands / ${scheduledCount} scheduled</small></div>
              <span class="source-badge">${refs.filter((ref) => ref.enabled).length} refs</span>
            </div>
            <div class="governance-ref-list">
              ${refs.map((ref) => {
                const summaries = auditSummaryFor(bot.id, ref.kind, ref.id);
                const total = summaries.reduce((sum, item) => sum + item.total, 0);
                const failed = summaries.reduce((sum, item) => sum + item.failed + item.blocked + item.approvalRequired, 0);
                return `<div class="governance-ref-row ${ref.enabled ? "" : "disabled"}">
                  <span class="run-status cache">${escapeHtml(ref.kind.toUpperCase().slice(0, 3))}</span>
                  <div>
                    <strong>${escapeHtml(ref.id)}</strong>
                    <small>${escapeHtml(ref.enabled ? "已授权" : "已停用")} / ${escapeHtml(capabilityPolicyText(ref.policy))}</small>
                  </div>
                  <small>${total > 0 ? `${total} 次 / ${failed} 异常` : "暂无审计"}</small>
                </div>`;
              }).join("") || `<div class="empty">该 Bot 当前没有授权能力。</div>`}
            </div>
          </article>`;
        }).join("") || `<div class="empty">当前没有 Bot。</div>`}
      </div>
    </section>
  `;
}

function renderCapabilityDiagnostics(): string {
  return `
    <section class="capability-two-column">
      <section class="panel market-panel">
        <div class="panel-title"><span>EXTENSIBILITY GOVERNANCE</span><small>${snapshot.capabilityDiagnostics.length} diagnostics</small></div>
        <div class="capability-note">扩展治理集中检查自定义应用权限风险、套件缺失依赖和 Workflow 步骤引用。导入资源不等于授权给 Bot；授权前应先处理 ERROR/WARN 项。</div>
        <div class="market-skill-list compact-list">
          ${snapshot.capabilityDiagnostics.map((diagnostic) => `
            <article class="market-skill-row">
              <div class="skill-glyph">${escapeHtml(capabilityDiagnosticKindLabel(diagnostic.kind).slice(0, 2).toUpperCase())}</div>
              <div>
                <strong>${escapeHtml(diagnostic.name)}</strong>
                <p>${escapeHtml(`${capabilityDiagnosticKindLabel(diagnostic.kind)} / ${diagnostic.id} / ${riskLabel(diagnostic.risk)}`)}</p>
                ${diagnostic.issues.length ? `<small class="diagnostic-issues">${escapeHtml(diagnostic.issues.join("；"))}</small>` : `<small>未发现阻断性问题。</small>`}
                ${diagnostic.recommendations.length ? `<small>${escapeHtml(diagnostic.recommendations.join("；"))}</small>` : ""}
              </div>
              <span class="source-badge diagnostic-badge ${diagnostic.status}">${escapeHtml(diagnosticLabel(diagnostic.status))}</span>
            </article>
          `).join("") || `<div class="empty">当前没有需要治理的扩展能力。</div>`}
        </div>
      </section>
      <section class="panel market-panel">
        <div class="panel-title"><span>IM / CONNECTORS</span><small>${platformDiagnostics.length} bots</small></div>
        <div class="capability-note">连接器诊断检查消息平台、企业微信事件桥、飞书知识连接器和结果投递路由是否具备启动条件。OK 只代表本机配置完整，真实收发仍需端到端验证。</div>
        <div class="market-skill-list compact-list">
          ${platformDiagnostics.map((diagnostic) => `
            <article class="market-skill-row">
              <div class="skill-glyph">${escapeHtml(diagnostic.provider.slice(0, 2).toUpperCase())}</div>
              <div>
                <strong>${escapeHtml(diagnostic.botName)}</strong>
                <p>${escapeHtml(diagnostic.provider === "wecom" ? "企业微信主通道" : diagnostic.provider === "lark" ? "飞书主通道" : "钉钉预留通道")}</p>
                ${diagnostic.issues.length ? `<small class="diagnostic-issues">${escapeHtml(diagnostic.issues.join("；"))}</small>` : `<small>配置完整，等待真实环境验证。</small>`}
                ${diagnostic.recommendations.length ? `<small>${escapeHtml(diagnostic.recommendations.join("；"))}</small>` : ""}
              </div>
              <span class="source-badge diagnostic-badge ${diagnostic.status}">${escapeHtml(diagnosticLabel(diagnostic.status))}</span>
            </article>
          `).join("") || `<div class="empty">当前没有 Bot。</div>`}
        </div>
      </section>
    </section>
  `;
}

function renderCapabilityMcp(): string {
  return `
    <section class="panel market-panel">
      <div class="panel-title"><span>MCP SERVERS</span><small>${snapshot.config.mcpServers.length} configured</small></div>
      <div class="capability-note">MCP 服务是全局配置的工具能力。当前只有 stdio 可在 Bot 授权后进入 Claude Agent SDK、命令和定时任务；HTTP/SSE 会显示建设中诊断，不会被注入运行时。</div>
      <div class="capability-actions"><button type="button" class="ghost" id="refresh-mcp-diagnostics" ${pendingAttr("refresh-mcp-diagnostics", snapshot.config.mcpServers.length === 0)}>${actionPending("refresh-mcp-diagnostics") ? "诊断中" : "刷新 MCP 诊断"}</button></div>
      <div class="market-skill-list">
        ${snapshot.config.mcpServers.map((server) => {
          const diagnostic = mcpDiagnostic(server.id);
          return `
          <article class="market-skill-row">
            <div class="skill-glyph">${escapeHtml(server.name.slice(0, 2).toUpperCase())}</div>
            <div>
              <strong>${escapeHtml(server.name)}</strong>
              <p>${escapeHtml(server.description || (server.transport === "stdio" ? `${server.command} ${server.args.join(" ")}`.trim() : server.url) || "未提供描述")}</p>
              <small>${escapeHtml(server.id)} / ${escapeHtml(server.transport)} / ${escapeHtml(server.enabled ? "已启用" : "已停用")} / ${escapeHtml(mcpInUseBy(server.id) || "未授权给任何 Bot")}</small>
              ${diagnostic ? `<small>${server.transport === "stdio" ? `命令: ${escapeHtml(diagnostic.commandResolved || "未解析")}` : `URL: ${escapeHtml(server.url || "未配置")}`} / 授权: ${escapeHtml(diagnostic.authorizedBotNames.join("、") || "无")}</small>` : ""}
              ${diagnostic?.protocol?.status === "ok" ? `<small class="mcp-tools">协议: OK / ${escapeHtml(String(diagnostic.protocol.durationMs ?? 0))}ms / tools: ${escapeHtml(diagnostic.protocol.tools.join("、") || "无")}</small>` : ""}
              ${diagnostic?.protocol?.status === "failed" ? `<small class="mcp-tools failed">协议: FAILED / ${escapeHtml(protocolFailureText(diagnostic.protocol))}</small>` : ""}
              ${server.transport === "stdio" && diagnostic?.protocol?.status === "not-run" ? `<small class="mcp-tools">协议: 未探测，点击刷新诊断后执行短生命周期握手。</small>` : ""}
              ${server.transport !== "stdio" ? `<small class="mcp-tools failed">建设中: ${escapeHtml(server.transport.toUpperCase())} MCP 当前仅保存 URL 和诊断，不进入 Agent、命令或定时任务。</small>` : ""}
              ${diagnostic?.lastProbe ? `<small class="mcp-tools">最近探测: ${escapeHtml(lastMcpProbeText(diagnostic))}</small>` : ""}
              ${diagnostic?.issues.length ? `<small class="diagnostic-issues">${escapeHtml(diagnostic.issues.join("；"))}</small>` : ""}
            </div>
            <span class="source-badge diagnostic-badge ${diagnostic?.status ?? "warn"}">${escapeHtml(diagnostic ? diagnosticLabel(diagnostic.status) : "CHECK")}</span>
          </article>`;
        }).join("") || `<div class="empty">当前没有 MCP 服务。前往配置页新增。</div>`}
      </div>
    </section>
  `;
}

function renderCapabilitySuites(): string {
  return `
    <section class="panel market-panel">
      <div class="panel-title">
        <span>SUITES</span>
        <div class="panel-title-actions">
          <small>${snapshot.suites.length} imported</small>
          <button class="ghost compact" id="import-suite" ${pendingAttr("import-suite")}>${actionPending("import-suite") ? "导入中" : "导入套件"}</button>
        </div>
      </div>
      <div class="capability-note">套件用于把行业或角色相关的 Skill、自定义应用、MCP 和工作流说明组织成一个可挂载能力包。当前支持导入、预览、Bot 挂载授权、版本可信信息、升级和卸载。</div>
      <div class="market-skill-list">
        ${snapshot.suites.map((suite) => {
          const inUseBy = suiteInUseBy(suite.id);
          const flags = [
            suite.skills.length ? `${suite.skills.length} Skills` : "",
            suite.apps.length ? `${suite.apps.length} Apps` : "",
            suite.mcpServers.length ? `${suite.mcpServers.length} MCPs` : "",
            suite.workflows.length ? `${suite.workflows.length} Workflows` : ""
          ].filter(Boolean).join(" / ") || "空套件";
          const diagnostics = suite.diagnostics ?? [];
          const worstDiagnostic = diagnostics.some((item) => item.status === "error") ? "error" : diagnostics.some((item) => item.status === "warn") ? "warn" : "ok";
          const lifecycle = suite.source === "builtin" ? "内置模板" : suite.lifecycle?.status === "upgraded" ? "已升级" : suite.lifecycle?.status === "installed" ? "已安装" : "旧版导入";
          const trust = suite.trusted ? "可信" : "未标记可信";
          return `
          <article class="market-skill-row" data-preview-suite="${escapeHtml(suite.id)}">
            <div class="skill-glyph">${escapeHtml(suite.name.slice(0, 2).toUpperCase())}</div>
            <div>
              <strong>${escapeHtml(suite.name)}</strong>
              <p>${escapeHtml(suite.description || "未提供描述")}</p>
              <small>${escapeHtml(suite.id)} / v${escapeHtml(suite.version)} / ${escapeHtml(flags)} / ${escapeHtml(trust)} / ${escapeHtml(lifecycle)} / ${escapeHtml(inUseBy || "未授权给任何 Bot")}</small>
              <small class="diagnostic-line ${escapeHtml(worstDiagnostic)}">${escapeHtml(diagnostics.map((item) => item.message).join("；") || "manifest 校验通过")}</small>
            </div>
            <div class="resource-actions">
              <span class="source-badge ${suite.source}">${escapeHtml(capabilitySourceLabel(suite.source))}</span>
              ${resourceOpenButton("suite", suite.id)}
              ${suite.source === "local" ? `<button type="button" class="ghost compact upgrade-suite" data-suite-id="${escapeHtml(suite.id)}" ${pendingAttr(`upgrade-suite:${suite.id}`)}>${actionPending(`upgrade-suite:${suite.id}`) ? "升级中" : "升级"}</button>` : ""}
              ${suite.source === "local" ? `<button type="button" class="danger compact remove-suite" data-suite-id="${escapeHtml(suite.id)}" ${pendingAttr(`remove-suite:${suite.id}`, Boolean(inUseBy))}>${actionPending(`remove-suite:${suite.id}`) ? "卸载中" : "卸载"}</button>` : ""}
            </div>
          </article>`;
        }).join("") || `<div class="empty">当前没有套件。点击本页顶部按钮导入包含 suite.json 的目录。</div>`}
      </div>
    </section>
  `;
}

function renderCapabilityApps(): string {
  return `
    <section class="panel market-panel">
      <div class="panel-title">
        <span>CUSTOM APPS</span>
        <div class="panel-title-actions">
          <small>${snapshot.customApps.length} imported</small>
          <button class="ghost compact" id="import-custom-app" ${pendingAttr("import-custom-app")}>${actionPending("import-custom-app") ? "导入中" : "导入自定义应用"}</button>
        </div>
      </div>
      <div class="capability-note">自定义应用通过 <code>app.json</code> 导入，进入统一能力目录后仍需在 Bot 编辑器中显式授权。后续命令和定时任务会引用这些 capability，而不是直接执行任意命令。</div>
      <div class="market-skill-list">
        ${snapshot.customApps.map((customApp) => {
          const inUseBy = appInUseBy(customApp.id);
          const flags = [
            customApp.capabilities.agentCallable ? "Agent" : "",
            customApp.capabilities.commandCallable ? "命令" : "",
            customApp.capabilities.scheduledCallable ? "定时" : "",
            customApp.capabilities.hasUi ? "UI" : ""
          ].filter(Boolean).join(" / ") || "未声明调用面";
          const diagnostics = customApp.diagnostics ?? [];
          const worstDiagnostic = diagnostics.some((item) => item.status === "error") ? "error" : diagnostics.some((item) => item.status === "warn") ? "warn" : "ok";
          const availableUpgrade = customApp.availableUpgrades?.[0];
          const lifecycle = customApp.source === "builtin" ? "内置模板" : customApp.lifecycle?.status === "upgraded" ? "已升级" : customApp.lifecycle?.status === "installed" ? "已安装" : "旧版导入";
          return `
          <article class="market-skill-row" data-preview-custom-app="${escapeHtml(customApp.id)}">
            <div class="skill-glyph">${escapeHtml(customApp.name.slice(0, 2).toUpperCase())}</div>
            <div>
              <strong>${escapeHtml(customApp.name)}</strong>
              <p>${escapeHtml(customApp.description || "未提供描述")}</p>
              <small>${escapeHtml(customApp.id)} / v${escapeHtml(customApp.version)} / ${escapeHtml(customApp.entry.type)} / ${escapeHtml(customAppAvailabilityLabel(customApp))} / ${escapeHtml(flags)} / ${escapeHtml(lifecycle)}${customApp.lifecycle?.templateOrigin ? ` / 模板 ${escapeHtml(customApp.lifecycle.templateOrigin.id)}@${escapeHtml(customApp.lifecycle.templateOrigin.version)}` : ""} / ${escapeHtml(inUseBy || "未授权给任何 Bot")}</small>
              <small class="diagnostic-line ${escapeHtml(worstDiagnostic)}">${escapeHtml(diagnostics.map((item) => item.message).join("；") || "manifest 校验通过")}</small>
            </div>
            <div class="resource-actions">
              ${availableUpgrade ? `<span class="source-badge upgrade-available" title="${escapeHtml(availableUpgrade.description)}">可升级</span>` : ""}
              <span class="source-badge ${customApp.source}">${escapeHtml(capabilitySourceLabel(customApp.source))}</span>
              ${customApp.source === "builtin" ? `<button type="button" class="primary compact copy-builtin-custom-app" data-template-app-id="${escapeHtml(customApp.id)}">${customApp.id === "template.hotel-checkin" ? "创建签到应用" : "复制并配置"}</button>` : resourceOpenButton("app", customApp.id)}
              ${availableUpgrade ? `<button type="button" class="primary compact apply-custom-app-upgrade" data-app-id="${escapeHtml(customApp.id)}" data-upgrade-id="${escapeHtml(availableUpgrade.id)}" data-upgrade-title="${escapeHtml(availableUpgrade.title)}" title="${escapeHtml(availableUpgrade.description)}" ${pendingAttr(`apply-custom-app-upgrade:${customApp.id}`)}>${actionPending(`apply-custom-app-upgrade:${customApp.id}`) ? "升级中" : "立即升级"}</button>` : ""}
              ${customApp.source === "local" ? `<button type="button" class="ghost compact upgrade-custom-app" data-app-id="${escapeHtml(customApp.id)}" ${pendingAttr(`upgrade-custom-app:${customApp.id}`)}>${actionPending(`upgrade-custom-app:${customApp.id}`) ? "升级中" : "从文件升级"}</button>` : ""}
              ${customApp.source === "local" ? `<button type="button" class="danger compact remove-custom-app" data-app-id="${escapeHtml(customApp.id)}" ${pendingAttr(`remove-custom-app:${customApp.id}`, Boolean(inUseBy))}>${actionPending(`remove-custom-app:${customApp.id}`) ? "卸载中" : "卸载"}</button>` : ""}
            </div>
          </article>`;
        }).join("") || `<div class="empty">当前没有自定义应用。点击本页顶部按钮导入包含 app.json 的目录。</div>`}
      </div>
    </section>
  `;
}

function renderCapabilityAudit(): string {
  return `
    <section class="panel market-panel governance-console-panel">
      <div class="panel-title"><span>CAPABILITY USAGE AUDIT</span><small>${capabilityAudit.recent.length} recent records</small></div>
      <div class="capability-note">这里展示最近能力调用，不承担授权职责。要修改授权和运行策略，请回到配置页的 Bot 编辑弹窗。</div>
      <div class="run-history-list">
        ${capabilityAudit.recent.map((record) => `
          <article class="run-history-row ${record.status === "success" ? "success" : record.status === "failed" ? "failed" : "skipped"}">
            <div class="run-status ${record.status === "success" ? "success" : record.status === "failed" ? "failed" : "skipped"}">${escapeHtml(auditStatusLabel(record.status))}</div>
            <div>
              <strong>${escapeHtml(record.capability.name || record.capability.id)}</strong>
              <p>${escapeHtml(snapshot.config.bots.find((bot) => bot.id === record.botId)?.name || record.botId)} / ${escapeHtml(auditTriggerLabel(record.trigger))} / ${escapeHtml(record.source)} / ${new Date(record.at).toLocaleString()}</p>
              <small>${escapeHtml(`${record.capability.kind}:${record.capability.id}`)}${record.durationMs !== undefined ? ` / ${record.durationMs}ms` : ""}${record.detail ? ` / ${escapeHtml(record.detail)}` : ""}</small>
            </div>
          </article>`).join("") || `<div class="empty">还没有能力使用审计。命令、定时任务和审批阻断发生后会写入这里。</div>`}
      </div>
    </section>
  `;
}

function renderFastWorkflows(): string {
  const workflows = snapshot.config.fastWorkflows ?? [];
  return `<section class="panel market-panel fast-workflows-panel">
    <div class="panel-title"><span>MESSAGE FAST WORKFLOWS</span><small>${workflows.filter((item) => item.enabled).length} enabled / ${workflows.length} total</small></div>
    <div class="capability-note">显式 <code>/命令</code> 优先于关键词。相同优先级的多个命中会停止执行并提示用户，不会猜测。模板回复不会进入 Agent；“委派命令”会复用现有命令目标，是否进入内核取决于该命令。</div>
    <div class="capability-actions"><button type="button" class="ghost" id="add-checkin-fast-workflow">新增签到入口</button><button type="button" class="primary" id="add-fast-workflow">新增高速工作流</button></div>
    <div class="fast-workflow-list">
      ${workflows.map((workflow) => {
        const botNames = workflow.botIds.map((id) => snapshot.config.bots.find((bot) => bot.id === id)?.name || id).join("、") || "未绑定 Bot";
        const triggers = [...(workflow.triggers.commands ?? []).map((item) => `/${item}`), ...(workflow.triggers.keywords ?? [])].join(" · ") || "未设置触发词";
        const action = workflow.action.type === "command" ? `委派 /${workflow.action.commandName || "未选择"}` : "模板回复";
        return `<article class="market-skill-row fast-workflow-list-row">
          <div class="skill-glyph">${escapeHtml(workflow.name.slice(0, 2).toUpperCase() || "FW")}</div>
          <div>
            <strong>${escapeHtml(workflow.name)}</strong>
            <p>${escapeHtml(triggers)}</p>
            <small>${escapeHtml(botNames)} / ${escapeHtml(action)} / 优先级 ${workflow.priority}</small>
          </div>
          <div class="resource-actions"><span class="source-badge ${workflow.enabled ? "local" : "market"}">${workflow.enabled ? "已启用" : "已停用"}</span><button type="button" class="ghost compact edit-fast-workflow" data-fast-workflow-id="${escapeHtml(workflow.id)}">编辑</button></div>
        </article>`;
      }).join("") || `<div class="empty">还没有高速工作流。可从“新增签到入口”开始，先用模板收集图片与房号，再连接受控签到应用。</div>`}
    </div>
  </section>`;
}

function fastWorkflowCommandOptions(selected: string): string {
  return snapshot.config.bots
    .flatMap((bot) => (bot.commandBindings ?? []).filter((binding) => binding.enabled).map((binding) => ({
      value: binding.name,
      label: `${bot.name} /${binding.name}`
    })))
    .filter((item, index, all) => all.findIndex((other) => other.value === item.value) === index)
    .map((item) => `<option value="${escapeHtml(item.value)}" ${item.value === selected ? "selected" : ""}>${escapeHtml(item.label)}</option>`).join("");
}

function renderFastWorkflowEditor(): string {
  const workflow = (snapshot.config.fastWorkflows ?? []).find((item) => item.id === editingFastWorkflowId);
  if (!workflow) return "";
  return `<div class="modal-backdrop" id="fast-workflow-editor-backdrop">
    <section class="release-modal fast-workflow-editor-modal" role="dialog" aria-modal="true" aria-labelledby="fast-workflow-editor-title">
      <div class="release-modal-header"><div><p class="eyebrow">FAST / ROUTING</p><h2 id="fast-workflow-editor-title">${escapeHtml(workflow.name || "高速工作流")}</h2></div><button type="button" class="ghost" id="close-fast-workflow-editor">关闭</button></div>
      <div class="fast-workflow-editor-body">
        <div class="config-callout"><strong>规则会优先于 Agent 匹配</strong><small>显式命令优先于关键词；相同最高优先级的多条规则会停止并提示，不会随机选择。</small></div>
        <div class="command-binding-row fast-workflow-editor-grid">
          <label><span>名称</span><input id="fast-workflow-name" value="${escapeHtml(workflow.name)}" /></label>
          <label><span>稳定 ID</span><input id="fast-workflow-id" value="${escapeHtml(workflow.id)}" /></label>
          <label><span>状态</span><select id="fast-workflow-enabled"><option value="true" ${workflow.enabled ? "selected" : ""}>启用</option><option value="false" ${!workflow.enabled ? "selected" : ""}>停用</option></select></label>
          <label><span>优先级</span><input id="fast-workflow-priority" type="number" min="0" max="1000" value="${workflow.priority}" /></label>
          <label class="command-wide"><span>适用 Bot</span><div class="skill-check-list compact-check-list">${snapshot.config.bots.map((bot) => `<label class="check"><input data-fast-editor-bot type="checkbox" value="${escapeHtml(bot.id)}" ${workflow.botIds.includes(bot.id) ? "checked" : ""}/><span>${escapeHtml(bot.name || bot.id)}</span></label>`).join("") || "<small>请先新增 Bot。</small>"}</div></label>
          <label><span>命令</span><input id="fast-workflow-commands" value="${escapeHtml((workflow.triggers.commands ?? []).join(", "))}" placeholder="签到, checkin" /></label>
          <label><span>关键词</span><input id="fast-workflow-keywords" value="${escapeHtml((workflow.triggers.keywords ?? []).join(", "))}" placeholder="签到, 办理入住" /></label>
          <label><span>触发范围</span><select id="fast-workflow-chat-type"><option value="" ${!workflow.scope?.chatTypes?.length ? "selected" : ""}>所有会话</option><option value="group" ${workflow.scope?.chatTypes?.includes("group") ? "selected" : ""}>仅群聊</option><option value="p2p" ${workflow.scope?.chatTypes?.includes("p2p") ? "selected" : ""}>仅私聊</option></select></label>
          <label><span>限定 Chat ID</span><input id="fast-workflow-chat-ids" value="${escapeHtml((workflow.scope?.chatIds ?? []).join(", "))}" placeholder="留空表示全部群或私聊" /></label>
          <label class="check command-wide"><input id="fast-workflow-require-mention" type="checkbox" ${workflow.scope?.requireMention ? "checked" : ""}/><span><strong>必须 @ Bot</strong><small>命令和关键词只在明确艾特后路由。</small></span></label>
          <label><span>动作</span><select id="fast-workflow-action"><option value="reply" ${workflow.action.type === "reply" ? "selected" : ""}>模板回复（高速）</option><option value="command" ${workflow.action.type === "command" ? "selected" : ""}>委派命令</option></select></label>
          <label><span>委派命令</span><select id="fast-workflow-command-target"><option value="">选择已启用命令</option>${fastWorkflowCommandOptions(workflow.action.commandName ?? "")}</select></label>
          <label class="command-wide"><span>模板回复</span><textarea id="fast-workflow-template" rows="4" placeholder="可用变量：{{botName}} {{workflowName}} {{commandArgs}} {{resourceCount}}">${escapeHtml(workflow.action.replyTemplate ?? "")}</textarea></label>
          <label class="command-wide"><span>说明</span><textarea id="fast-workflow-description" rows="3" placeholder="例如：活动酒店签到入口，后续交由受控签到应用处理">${escapeHtml(workflow.description ?? "")}</textarea></label>
        </div>
      </div>
      <div class="fast-workflow-editor-footer"><button type="button" class="danger" id="delete-fast-workflow">删除</button><div class="form-actions"><button type="button" class="ghost" id="cancel-fast-workflow-editor">取消</button><button type="button" class="primary" id="save-fast-workflow">保存工作流</button></div></div>
    </section>
  </div>`;
}

function renderCapabilities(): string {
  const appCount = snapshot.customApps.length;
  const skillCount = snapshot.skills.length;
  const suiteCount = snapshot.suites.length;
  const mcpCount = snapshot.config.mcpServers.length;
  const mountedRefs = snapshot.config.bots.reduce((count, bot) => count + (bot.capabilityRefs?.filter((ref) => ref.enabled).length ?? 0) + bot.skillNames.length, 0);
  const diagnosticIssues = snapshot.capabilityDiagnostics.filter((item) => item.status !== "ok").length
    + platformDiagnostics.filter((item) => item.status !== "ok").length
    + mcpDiagnostics.filter((item) => item.status !== "ok").length;
  if (activeCapabilitySection === "apps") {
    return `
      <section class="metrics">
        <article><span>自定义应用</span><strong>${appCount}</strong></article>
        <article><span>可命令调用</span><strong>${snapshot.customApps.filter((app) => app.capabilities.commandCallable).length}</strong></article>
        <article><span>可定时调用</span><strong>${snapshot.customApps.filter((app) => app.capabilities.scheduledCallable).length}</strong></article>
        <article><span>诊断问题</span><strong>${snapshot.capabilityDiagnostics.filter((item) => item.kind === "app" && item.status !== "ok").length}</strong></article>
      </section>
      <section class="capability-content single-page-content">
        ${renderCapabilityApps()}
      </section>
    `;
  }
  if (activeCapabilitySection === "fast-workflows") {
    const workflows = snapshot.config.fastWorkflows ?? [];
    return `<section class="metrics"><article><span>高速工作流</span><strong>${workflows.length}</strong></article><article><span>已启用</span><strong>${workflows.filter((item) => item.enabled).length}</strong></article><article><span>模板直达</span><strong>${workflows.filter((item) => item.action.type === "reply").length}</strong></article><article><span>命令委派</span><strong>${workflows.filter((item) => item.action.type === "command").length}</strong></article></section><section class="capability-content single-page-content fast-workflows-content">${renderFastWorkflows()}</section>`;
  }
  if (activeCapabilitySection === "suites") {
    return `
      <section class="metrics">
        <article><span>能力套件</span><strong>${suiteCount}</strong></article>
        <article><span>Workflow</span><strong>${snapshot.suites.reduce((count, suite) => count + suite.workflows.length, 0)}</strong></article>
        <article><span>依赖能力</span><strong>${snapshot.suites.reduce((count, suite) => count + suite.skills.length + suite.apps.length + suite.mcpServers.length, 0)}</strong></article>
        <article><span>诊断问题</span><strong>${snapshot.capabilityDiagnostics.filter((item) => item.kind === "suite" && item.status !== "ok").length}</strong></article>
      </section>
      <section class="capability-content single-page-content">
        ${renderCapabilitySuites()}
      </section>
    `;
  }
  if (activeCapabilitySection === "mcp") {
    return `
      <section class="metrics">
        <article><span>MCP 服务</span><strong>${mcpCount}</strong></article>
        <article><span>stdio</span><strong>${snapshot.config.mcpServers.filter((server) => server.transport === "stdio").length}</strong></article>
        <article><span>已启用</span><strong>${snapshot.config.mcpServers.filter((server) => server.enabled).length}</strong></article>
        <article><span>诊断问题</span><strong>${mcpDiagnostics.filter((item) => item.status !== "ok").length}</strong></article>
      </section>
      <section class="capability-content single-page-content">
        ${renderCapabilityMcp()}
      </section>
    `;
  }
  if (activeCapabilitySection === "diagnostics") {
    return `
      <section class="metrics">
        <article><span>扩展诊断</span><strong>${snapshot.capabilityDiagnostics.length}</strong></article>
        <article><span>连接器诊断</span><strong>${platformDiagnostics.length}</strong></article>
        <article><span>MCP 诊断</span><strong>${mcpDiagnostics.length}</strong></article>
        <article><span>待处理问题</span><strong>${diagnosticIssues}</strong></article>
      </section>
      <section class="capability-content single-page-content">
        ${renderCapabilityDiagnostics()}
      </section>
    `;
  }
  if (activeCapabilitySection === "audit") {
    return `
      <section class="metrics">
        <article><span>最近审计</span><strong>${capabilityAudit.recent.length}</strong></article>
        <article><span>审计目标</span><strong>${capabilityAudit.summaries.length}</strong></article>
        <article><span>失败/阻断</span><strong>${capabilityAudit.recent.filter((record) => record.status === "failed" || record.status === "approval-required" || record.status === "blocked").length}</strong></article>
        <article><span>Bot 挂载引用</span><strong>${mountedRefs}</strong></article>
      </section>
      <section class="capability-content single-page-content">
        ${renderCapabilityAudit()}
      </section>
    `;
  }
  return `
    <section class="metrics">
      <article><span>能力目录</span><strong>${snapshot.capabilities.length}</strong></article>
      <article><span>Skills</span><strong>${skillCount}</strong></article>
      <article><span>自定义应用 / 套件 / MCP</span><strong>${appCount} / ${suiteCount} / ${mcpCount}</strong></article>
      <article><span>Bot 挂载引用</span><strong>${mountedRefs}</strong></article>
    </section>
    <section class="capability-content single-page-content">
      ${renderCapabilityOverview()}
    </section>
  `;
}

function renderSkills(): string {
  const localCount = snapshot.skills.filter((skill) => skill.source === "local").length;
  const marketCount = snapshot.skills.filter((skill) => skill.source === "market").length;
  const builtinCount = snapshot.skills.filter((skill) => skill.source === "builtin").length;
  const visibleSkills = snapshot.skills.filter((skill) => marketSkillMatches(skill));
  const reviewRules = snapshot.config.runtime.skillReviewRules ?? [];
  return `
    <section class="metrics">
      <article><span>全部 Skills</span><strong>${snapshot.skills.length}</strong></article>
      <article><span>本地导入</span><strong>${localCount}</strong></article>
      <article><span>Git 市场</span><strong>${marketCount}</strong></article>
      <article><span>应用内置</span><strong>${builtinCount}</strong></article>
    </section>
    ${pageTabs([
      { id: "all", label: "全部", meta: `${snapshot.skills.length}` },
      { id: "local", label: "本地导入", meta: `${localCount}` },
      { id: "market", label: "Git 市场", meta: `${marketCount}` },
      { id: "builtin", label: "应用内置", meta: `${builtinCount}` },
      { id: "unused", label: "未授权", meta: `${snapshot.skills.filter((skill) => !snapshot.config.bots.some((bot) => bot.skillNames.includes(skill.name))).length}` }
    ], marketSource, "data-market-source-tab")}
    <section class="panel market-panel">
      <div class="panel-title">
        <span>LOCAL SKILL MARKET</span>
        <div class="panel-title-actions">
          <small>${snapshot.skills.length} available</small>
          <button type="button" class="ghost compact" id="open-skill-review-rules">规则校验</button>
        </div>
      </div>
      <div class="market-toolbar">
        <input id="market-search" type="search" value="${escapeHtml(marketSearch)}" placeholder="搜索 Skill 名称或描述" />
        <select id="market-source">
          <option value="all" ${marketSource === "all" ? "selected" : ""}>全部来源</option>
          <option value="local" ${marketSource === "local" ? "selected" : ""}>本地导入</option>
          <option value="market" ${marketSource === "market" ? "selected" : ""}>Git 市场</option>
          <option value="builtin" ${marketSource === "builtin" ? "selected" : ""}>应用内置</option>
          <option value="unused" ${marketSource === "unused" ? "selected" : ""}>未授权给任何 Bot</option>
        </select>
        <button class="ghost" id="market-sync" ${pendingAttr("market-sync", !(snapshot.config.skillMarket.enabled && snapshot.config.skillMarket.repositoryUrl))}>${actionPending("market-sync") ? "同步中" : "同步 Git 市场"}</button>
      </div>
      <div class="market-skill-list">
        ${visibleSkills.map((skill) => {
          const inUseBy = snapshot.config.bots.filter((bot) => bot.skillNames.includes(skill.name)).map((bot) => bot.name).join("、");
          const review = skillReviewResults[skill.name];
          const fixableRuleIds = review?.findings.filter((finding) => finding.status === "failed" && finding.autoFixAvailable).map((finding) => finding.ruleId) ?? [];
          return `
          <article class="market-skill-row" data-preview-skill="${escapeHtml(skill.name)}" data-market-search="${escapeHtml(`${skill.name} ${skill.description}`.toLowerCase())}" data-market-source="${skill.source}" data-market-unused="${snapshot.config.bots.some((bot) => bot.skillNames.includes(skill.name)) ? "false" : "true"}">
            <div class="skill-glyph">${escapeHtml(skill.name.slice(0, 2).toUpperCase())}</div>
            <div>
              <strong>${escapeHtml(skill.name)}</strong>
              <p>${escapeHtml(skill.description || "未提供描述")}</p>
              <small>${escapeHtml(inUseBy || "未授权给任何 Bot")}</small>
              ${review ? `<small class="skill-review-status ${review.status}">规则校验：${escapeHtml(review.summary)}</small>` : ""}
            </div>
            <div class="resource-actions">
              <span class="source-badge ${skill.source}">${skillSourceLabel(skill.source)}</span>
              <button type="button" class="ghost compact review-skill" data-name="${escapeHtml(skill.name)}" ${pendingAttr(`review-skill:${skill.name}`)}>${actionPending(`review-skill:${skill.name}`) ? "校验中" : "规则校验"}</button>
              ${fixableRuleIds.length > 0 ? `<button type="button" class="primary compact apply-skill-review-fix" data-name="${escapeHtml(skill.name)}" data-rule-ids="${escapeHtml(fixableRuleIds.join(","))}" ${pendingAttr(`apply-skill-review-fix:${skill.name}`, skill.source !== "local")}>${actionPending(`apply-skill-review-fix:${skill.name}`) ? "修改中" : "一键修改"}</button>` : ""}
              ${resourceOpenButton("skill", skill.name)}
              ${skill.source === "local" ? `<button class="danger remove-local-skill" data-name="${escapeHtml(skill.name)}" ${pendingAttr(`remove-local-skill:${skill.name}`, Boolean(inUseBy))} title="${inUseBy ? `正在被 ${escapeHtml(inUseBy)} 使用，先取消 Bot 授权后才能删除` : "删除本地 Skill"}">${actionPending(`remove-local-skill:${skill.name}`) ? "删除中" : "删除"}</button>` : ""}
            </div>
          </article>`;
        }).join("") || `<div class="empty">${snapshot.skills.length === 0 ? "当前没有可用 Skill。" : "当前筛选条件下没有 Skill。"}</div>`}
      </div>
    </section>
  `;
}

function renderSkillReviewRulesModal(): string {
  const reviewRules = snapshot.config.runtime.skillReviewRules ?? [];
  return `<div class="modal-backdrop" id="skill-review-rules-backdrop">
    <section class="release-modal skill-review-modal" role="dialog" aria-modal="true" aria-labelledby="skill-review-rules-title">
      <div class="release-modal-header">
        <div>
          <p class="eyebrow">SKILL REVIEW</p>
          <h2 id="skill-review-rules-title">Skill 规则校验</h2>
        </div>
        <button class="ghost" id="close-skill-review-rules">关闭</button>
      </div>
      <div class="skill-review-rules">
        <div>
          <strong>规则开关</strong>
          <small>导入本地 Skill 后自动校验；列表中也可对单个 Skill 手动触发。规则以自然语言保存，勾选即生效。</small>
        </div>
        <div class="skill-review-rule-list">
          ${reviewRules.map((rule) => `
            <label class="skill-review-rule">
              <input type="checkbox" data-skill-review-rule="${escapeHtml(rule.id)}" ${rule.enabled ? "checked" : ""} />
              <span><strong>${escapeHtml(rule.title)}</strong><small>${escapeHtml(rule.rule)}</small></span>
            </label>
          `).join("") || `<div class="empty compact-empty">当前没有 Skill 校验规则。</div>`}
        </div>
      </div>
    </section>
  </div>`;
}

function renderPreview(): string {
  return `<div class="modal-backdrop" id="preview-backdrop"><section class="release-modal preview-modal" role="dialog" aria-modal="true">
    <div class="release-modal-header"><h2>${escapeHtml(preview?.title)}</h2><button class="ghost" id="close-preview">关闭</button></div>
    ${preview?.html ?? `<pre class="preview-content">${escapeHtml(preview?.body)}</pre>`}
  </section></div>`;
}

function renderCustomAppManifestEditor(value: CustomAppPreview): string {
  const app = value.app;
  const canEdit = app.source === "local";
  const suggestedId = `${app.id.replace(/^template[._-]/, "")}-local`;
  const processing = snapshot.config.runtime.customAppReplyProcessingByApp?.[app.id]
    ?? snapshot.config.runtime.customAppReplyProcessing
    ?? { mode: "raw", prompt: "", maxInputChars: 12000 };
  return `<div class="manifest-editor-content" data-editor-kind="app" data-editor-id="${escapeHtml(app.id)}">
    <section class="manifest-guide">
      <div>
        <h3>这个自定义应用是什么</h3>
        <p>自定义应用是一个可被 Bot 授权的本地能力，必须用 <code>app.json</code> 声明入口、调用面和权限。导入或复制模板后不会自动授权给 Bot，需要在 Bot 编辑弹窗中勾选。</p>
        <p><strong>当前状态：</strong>${escapeHtml(capabilitySourceLabel(app.source))} / ${escapeHtml(customAppAvailabilityLabel(app))} / ${escapeHtml(app.capabilities.commandCallable ? "可作为命令目标" : "不可作为命令目标")} / ${escapeHtml(app.capabilities.scheduledCallable ? "可作为定时目标" : "不可作为定时目标")}</p>
      </div>
      <div>
        <h3>怎么改</h3>
        <ol>
          <li>内置模板先复制为本地副本，再编辑。</li>
          <li><code>id</code> 是能力 ID，编辑现有本地应用时不能改；需要新 ID 时复制模板或重新导入。</li>
          <li><code>entry.command</code> 和 <code>entry.args</code> 决定实际执行入口；Node 模板通常保留 <code>node</code> 和 <code>index.js</code>。</li>
          <li><code>capabilities</code> 决定是否进入 Agent、命令、定时或 UI 入口；建设中的入口不会进入命令/定时目标。</li>
          <li><code>permissions.requiresOwnerApproval</code> 建议用于 executable、网络访问或高风险应用。</li>
        </ol>
      </div>
    </section>
    ${renderHotelCheckinConfiguration(value, canEdit)}
    <section class="manifest-editor-panel">
      <div class="skill-access-heading"><span>回复后处理${helpButton("customAppReplyProcessing")}</span><small>${processing.mode === "summarize" ? "summarize" : "raw"}</small></div>
      <small>这里的配置只作用于当前自定义应用。启用总结时，主进程使用当前模型配置做一次无工具文本总结，不把 API Key 下放给应用脚本。</small>
      <div class="command-binding-row">
        <label><span>处理方式</span><select id="custom-app-processing-mode"><option value="raw" ${processing.mode !== "summarize" ? "selected" : ""}>原样返回</option><option value="summarize" ${processing.mode === "summarize" ? "selected" : ""}>交给大模型总结后返回</option></select></label>
        <label><span>总结输入上限</span><input id="custom-app-processing-max-input" type="number" min="1000" max="60000" value="${processing.maxInputChars ?? 12000}" /></label>
        <label class="command-wide"><span>总结提示词</span><textarea id="custom-app-processing-prompt" rows="3">${escapeHtml(processing.prompt ?? "")}</textarea></label>
      </div>
      <div class="form-actions inline-actions">
        <button type="button" class="primary" id="save-custom-app-processing" ${pendingAttr(`save-custom-app-processing:${preview.app.id}`)}>${actionPending(`save-custom-app-processing:${preview.app.id}`) ? "保存中" : "保存回复处理配置"}</button>
      </div>
    </section>
    <section class="manifest-editor-panel">
      <div class="session-meta">
        <span><strong>ID</strong>${escapeHtml(app.id)}</span>
        <span><strong>版本</strong>${escapeHtml(app.version)}</span>
        <span><strong>入口</strong>${escapeHtml(app.entry.type)}</span>
        <span><strong>文件</strong>${value.files.length} files</span>
      </div>
      ${canEdit ? "" : `<label class="manifest-copy-control"><span>复制为本地应用 ID</span><input id="manifest-copy-id" value="${escapeHtml(suggestedId)}" /><button type="button" class="ghost" id="copy-custom-app-template" ${pendingAttr(`copy-custom-app-template:${preview.app.id}`)}>${actionPending(`copy-custom-app-template:${preview.app.id}`) ? "复制中" : "复制模板"}</button></label>`}
      <label><span>app.json</span><textarea id="manifest-editor-text" spellcheck="false">${escapeHtml(value.manifest)}</textarea></label>
      <div class="form-actions inline-actions">
        ${canEdit ? `<button type="button" class="primary" id="save-custom-app-manifest" ${pendingAttr(`save-custom-app-manifest:${preview.app.id}`)}>${actionPending(`save-custom-app-manifest:${preview.app.id}`) ? "保存中" : "保存 manifest"}</button>` : `<button type="button" class="primary" id="save-custom-app-manifest" disabled>内置模板需先复制</button>`}
        ${resourceOpenButton("app", app.id)}
      </div>
      <details>
        <summary>文件清单</summary>
        <pre class="preview-content">${escapeHtml(value.files.join("\n") || "无文件")}</pre>
      </details>
    </section>
  </div>`;
}

function renderHotelCheckinConfiguration(value: CustomAppPreview, canEdit: boolean): string {
  let manifest: Record<string, unknown>;
  try {
    manifest = JSON.parse(value.manifest) as Record<string, unknown>;
  } catch {
    return "";
  }
  const raw = manifest.hotelCheckin;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "";
  const config = raw as Record<string, unknown>;
  const sheets = config.sheets && typeof config.sheets === "object" && !Array.isArray(config.sheets) ? config.sheets as Record<string, unknown> : {};
  const registration = sheets.registration && typeof sheets.registration === "object" && !Array.isArray(sheets.registration) ? sheets.registration as Record<string, unknown> : {};
  const room = sheets.room && typeof sheets.room === "object" && !Array.isArray(sheets.room) ? sheets.room as Record<string, unknown> : {};
  const fieldValue = (record: Record<string, unknown>, key: string, fallback: string) => String(record[key] ?? fallback);
  return `<section class="manifest-editor-panel hotel-checkin-config">
    <div class="skill-access-heading"><span>酒店签到写表配置</span><small>报名 + 分房原子同步</small></div>
    <small>应用按身份证精确匹配报名人员和床位，检查实际房号冲突后，把报名状态、床位状态和实际房号放入同一个飞书批量事务；任一项失败都会整体回滚。</small>
    <div class="command-binding-row">
      <label class="command-wide"><span>电子表格地址或 Token</span><input id="hotel-checkin-spreadsheet" value="${escapeHtml(String(config.spreadsheetToken ?? ""))}" ${canEdit ? "" : "disabled"} /></label>
      <label><span>写入状态</span><select id="hotel-checkin-write-enabled" ${canEdit ? "" : "disabled"}><option value="false" ${config.writeEnabled === true ? "" : "selected"}>关闭（先核对表头）</option><option value="true" ${config.writeEnabled === true ? "selected" : ""}>开启</option></select></label>
      <label><span>签到状态值</span><input id="hotel-checkin-status" value="${escapeHtml(String(config.statusValue ?? "已签到"))}" ${canEdit ? "" : "disabled"} /></label>
      <label><span>报名人员 Sheet ID</span><input id="hotel-checkin-registration-sheet" value="${escapeHtml(fieldValue(registration, "sheetId", "b2db95"))}" ${canEdit ? "" : "disabled"} /></label>
      <label><span>报名读取范围</span><input id="hotel-checkin-registration-range" value="${escapeHtml(fieldValue(registration, "range", "A2:O80"))}" ${canEdit ? "" : "disabled"} /></label>
      <label><span>姓名 / 状态列</span><input id="hotel-checkin-registration-name-status" value="${escapeHtml(`${fieldValue(registration, "nameColumn", "A")}, ${fieldValue(registration, "statusColumn", "B")}`)}" ${canEdit ? "" : "disabled"} /></label>
      <label><span>证件 / 尺码列</span><input id="hotel-checkin-registration-id-size" value="${escapeHtml(`${fieldValue(registration, "idColumn", "G")}, ${fieldValue(registration, "sizeColumn", "O")}`)}" ${canEdit ? "" : "disabled"} /></label>
      <label><span>分房信息 Sheet ID</span><input id="hotel-checkin-room-sheet" value="${escapeHtml(fieldValue(room, "sheetId", "mODdYl"))}" ${canEdit ? "" : "disabled"} /></label>
      <label><span>分房读取范围</span><input id="hotel-checkin-room-range" value="${escapeHtml(fieldValue(room, "range", "A1:N50"))}" ${canEdit ? "" : "disabled"} /></label>
      <label class="command-wide"><span>住客 1 姓名 / 状态 / 证件列</span><input id="hotel-checkin-room-guest-1" value="${escapeHtml(`${fieldValue(room, "guest1NameColumn", "B")}, ${fieldValue(room, "guest1StatusColumn", "C")}, ${fieldValue(room, "guest1IdColumn", "F")}`)}" ${canEdit ? "" : "disabled"} /></label>
      <label class="command-wide"><span>住客 2 姓名 / 状态 / 证件列</span><input id="hotel-checkin-room-guest-2" value="${escapeHtml(`${fieldValue(room, "guest2NameColumn", "G")}, ${fieldValue(room, "guest2StatusColumn", "H")}, ${fieldValue(room, "guest2IdColumn", "K")}`)}" ${canEdit ? "" : "disabled"} /></label>
      <label><span>实际房号列</span><input id="hotel-checkin-actual-room" value="${escapeHtml(fieldValue(room, "actualRoomColumn", "N"))}" ${canEdit ? "" : "disabled"} /></label>
    </div>
    <div class="form-actions inline-actions">
      <button type="button" class="primary" id="save-hotel-checkin-config" ${pendingAttr(`save-hotel-checkin-config:${value.app.id}`, !canEdit)}>${actionPending(`save-hotel-checkin-config:${value.app.id}`) ? "保存中" : canEdit ? "保存签到配置" : "复制后配置"}</button>
    </div>
  </section>`;
}

function renderSuiteManifestEditor(value: SuitePreview): string {
  const suite = value.suite;
  const canEdit = suite.source === "local";
  const suggestedId = `${suite.id.replace(/^template[._-]/, "")}-local`;
  return `<div class="manifest-editor-content" data-editor-kind="suite" data-editor-id="${escapeHtml(suite.id)}">
    <section class="manifest-guide">
      <div>
        <h3>这个套件是什么</h3>
        <p>套件用于把某个角色、行业或流程需要的 Skill、自定义应用、MCP 和 Workflow 组织成一个可挂载能力包。挂载套件不会自动授予底层能力，Bot 仍需显式授权相关 Skill/App/MCP。</p>
        <p><strong>当前状态：</strong>${escapeHtml(capabilitySourceLabel(suite.source))} / ${escapeHtml(suite.trusted ? "可信来源" : "未标记可信")} / ${suite.workflows.length} Workflows / ${suite.skills.length} Skills / ${suite.apps.length} Apps / ${suite.mcpServers.length} MCPs</p>
      </div>
      <div>
        <h3>怎么改</h3>
        <ol>
          <li>内置模板先复制为本地副本，再编辑。</li>
          <li><code>id</code> 是套件 ID，编辑现有本地套件时不能改；需要新 ID 时复制模板或重新导入。</li>
          <li><code>instructions</code> 会进入 Agent 上下文，用于说明这个套件适合什么场景。</li>
          <li><code>skills</code>、<code>apps</code>、<code>mcpServers</code> 是推荐依赖，不会自动授权。</li>
          <li><code>workflows.steps</code> 可声明 prompt 步骤或 capability 步骤，支持 input、condition、repeat、continueOnError、timeoutSeconds 和 retry。</li>
        </ol>
      </div>
    </section>
    <section class="manifest-editor-panel">
      <div class="session-meta">
        <span><strong>ID</strong>${escapeHtml(suite.id)}</span>
        <span><strong>版本</strong>${escapeHtml(suite.version)}</span>
        <span><strong>发布者</strong>${escapeHtml(suite.publisher || "未声明")}</span>
        <span><strong>标签</strong>${escapeHtml(suite.tags.join("、") || "无")}</span>
      </div>
      ${canEdit ? "" : `<label class="manifest-copy-control"><span>复制为本地套件 ID</span><input id="manifest-copy-id" value="${escapeHtml(suggestedId)}" /><button type="button" class="ghost" id="copy-suite-template" ${pendingAttr(`copy-suite-template:${preview.suite.id}`)}>${actionPending(`copy-suite-template:${preview.suite.id}`) ? "复制中" : "复制模板"}</button></label>`}
      <label><span>suite.json</span><textarea id="manifest-editor-text" spellcheck="false">${escapeHtml(value.manifest)}</textarea></label>
      <div class="form-actions inline-actions">
        ${canEdit ? `<button type="button" class="primary" id="save-suite-manifest" ${pendingAttr(`save-suite-manifest:${preview.suite.id}`)}>${actionPending(`save-suite-manifest:${preview.suite.id}`) ? "保存中" : "保存 manifest"}</button>` : `<button type="button" class="primary" id="save-suite-manifest" disabled>内置模板需先复制</button>`}
        ${resourceOpenButton("suite", suite.id)}
      </div>
      <details>
        <summary>文件清单</summary>
        <pre class="preview-content">${escapeHtml(value.files.join("\n") || "无文件")}</pre>
      </details>
    </section>
  </div>`;
}

function renderSessionDetail(value: StorageSessionDetail): string {
  const botName = snapshot.config.bots.find((bot) => bot.id === value.botId)?.name || value.botId;
  const turns = value.transcript.length > 0
    ? value.transcript.map((turn, index) => {
      const events = (turn.events?.length ? turn.events : [
        { time: turn.time, type: "received" as const, title: "接收消息", body: turn.user },
        { time: turn.time, type: "reply" as const, title: "最终回复", body: turn.assistant }
      ]).map((event) => `
        <article class="session-event ${escapeHtml(event.type)}" data-session-event-type="${escapeHtml(event.type)}">
          <div class="session-event-head">
            <strong>${escapeHtml(event.title)}</strong>
            <time>${escapeHtml(new Date(event.time).toLocaleString())}</time>
          </div>
          <pre>${escapeHtml(event.body)}</pre>
        </article>`).join("");
      return `
        <section class="session-turn">
          <div class="session-turn-head">
            <strong>#${index + 1} ${escapeHtml(turn.messageId)}</strong>
            <time>${escapeHtml(new Date(turn.time).toLocaleString())}</time>
          </div>
          ${events}
        </section>`;
    }).join("")
    : `<div class="empty">暂无可回放对话记录。旧版本会话只保存消息 ID：${escapeHtml(value.messageIds.join(", ") || "无")}</div>`;
  const files = value.files.length > 0
    ? value.files.map((file) => `<li><span>${escapeHtml(file.path)}</span><small>${formatBytes(file.bytes)}</small></li>`).join("")
    : `<li><span>无</span><small>0 B</small></li>`;
  return `<div class="session-detail-content">
    <div class="session-detail-toolbar">
      <select id="session-event-filter">
        <option value="all">全部事件</option>
        <option value="received">接收消息</option>
        <option value="progress">Agent 过程</option>
        <option value="notice">提示</option>
        <option value="reply">最终回复</option>
        <option value="error">错误</option>
      </select>
      <button type="button" class="ghost compact" id="export-session-detail">导出 JSON</button>
    </div>
    <div class="session-meta">
      <span><strong>Bot</strong>${escapeHtml(botName)}</span>
      <span><strong>Claude session</strong>${escapeHtml(value.sessionId)}</span>
      <span><strong>更新时间</strong>${escapeHtml(new Date(value.updatedAt).toLocaleString())}</span>
      <span><strong>会话键</strong>${escapeHtml(value.conversationKey)}</span>
    </div>
    <div class="session-detail-grid">
      <div class="session-timeline">${turns}</div>
      <aside class="session-files">
        <h3>Workspace files</h3>
        <ul>${files}</ul>
      </aside>
    </div>
  </div>`;
}

function renderScheduledRunDetail(run: ScheduledTaskRunSummary): string {
  return `<div class="run-detail-content">
    <div class="session-meta">
      <span><strong>任务</strong>${escapeHtml(run.taskName)}</span>
      <span><strong>Bot</strong>${escapeHtml(run.botName)}</span>
      <span><strong>状态</strong>${escapeHtml(runStatusLabel(run.status))}</span>
      <span><strong>耗时</strong>${escapeHtml(formatDuration(runDurationMs(run)))}</span>
      <span><strong>开始</strong>${escapeHtml(new Date(run.startedAt).toLocaleString())}</span>
      <span><strong>结束</strong>${escapeHtml(new Date(run.finishedAt).toLocaleString())}</span>
    </div>
    <pre class="run-detail-body">${escapeHtml(run.detail || "无运行详情。")}</pre>
  </div>`;
}

function renderScheduledTaskVisibility(bot: BotConfig, task: ScheduledTask): string {
  const runs = scheduledTaskRuns(bot.id, task.id, 6);
  const lastRun = runs[0];
  const nextRunAt = task.nextRunAt ? Date.parse(task.nextRunAt) : NaN;
  const nextText = !task.enabled
    ? "任务已停用"
    : task.pausedReason
      ? "已暂停自动排期"
      : task.nextRunAt
        ? Number.isFinite(nextRunAt) && nextRunAt <= Date.now()
          ? `${new Date(task.nextRunAt).toLocaleString()}（已到期，等待调度器追赶）`
          : new Date(task.nextRunAt).toLocaleString()
        : "未计划";
  const lastText = task.lastRunAt
    ? `${new Date(task.lastRunAt).toLocaleString()} / ${task.lastStatus ? runStatusLabel(task.lastStatus) : "未知"}`
    : lastRun
      ? `${new Date(lastRun.startedAt).toLocaleString()} / ${runStatusLabel(lastRun.status)}`
      : "未运行";
  const retryText = task.retryAt ? new Date(task.retryAt).toLocaleString() : "无";
  const running = scheduledTaskIsRunning(bot.id, task.id);
  return `<div class="run-detail-content">
    <div class="task-quick-actions">
      <button type="button" class="primary compact run-scheduled-task" data-bot-id="${escapeHtml(bot.id)}" data-task-id="${escapeHtml(task.id)}" ${task.enabled && !running ? "" : "disabled"}>${running ? "执行中" : "立即执行已保存任务"}</button>
      <small>${task.enabled ? "执行当前已保存配置；未保存的编辑内容不会参与本次运行。" : "任务停用时不能立即执行。"}</small>
    </div>
    <div class="session-meta task-visibility-meta">
      <span><strong>任务</strong>${escapeHtml(task.name)}</span>
      <span><strong>Bot</strong>${escapeHtml(bot.name || bot.id)}</span>
      <span><strong>启用</strong>${task.enabled ? "启用" : "停用"}</span>
      <span><strong>计划</strong>${escapeHtml(scheduledTaskScheduleText(task))}</span>
      <span><strong>目标</strong>${escapeHtml(scheduledTaskTargetText(task))}</span>
      <span><strong>投递</strong>${escapeHtml(scheduledTaskDeliveryLabel(bot, task))}</span>
      <span><strong>下次执行</strong>${escapeHtml(nextText)}</span>
      <span><strong>上次执行</strong>${escapeHtml(lastText)}</span>
      <span><strong>失败计数</strong>${escapeHtml(String(task.failureCount ?? 0))}</span>
      <span><strong>重试时间</strong>${escapeHtml(retryText)}</span>
      <span><strong>暂停原因</strong>${escapeHtml(task.pausedReason || "无")}</span>
    </div>
    <h3 class="detail-subtitle">Prompt</h3>
    <pre class="run-detail-body">${escapeHtml(task.target.prompt || "无 Prompt。")}</pre>
    <h3 class="detail-subtitle">最近运行日志</h3>
    <div class="task-run-log-list">
      ${runs.map((run) => `<article class="task-run-log-row ${escapeHtml(run.status)}">
        <div class="run-status ${escapeHtml(run.status)}">${runStatusLabel(run.status)}</div>
        <div>
          <strong>${escapeHtml(new Date(run.startedAt).toLocaleString())} / ${escapeHtml(formatDuration(runDurationMs(run)))}</strong>
          <pre>${escapeHtml(run.detail || "无运行详情。")}</pre>
        </div>
      </article>`).join("") || `<div class="empty">当前任务还没有运行记录。保存并启用后，可等计划触发或点击“立即执行”。</div>`}
    </div>
  </div>`;
}

function renderHelpModal(): string {
  const topic = helpTopics[helpTopicKey];
  if (!topic) return "";
  return `<div class="modal-backdrop" id="help-backdrop"><section class="release-modal help-modal" role="dialog" aria-modal="true">
    <div class="release-modal-header"><h2>${escapeHtml(topic.title)}</h2><button class="ghost" id="close-help">关闭</button></div>
    <div class="help-content">${escapeHtml(topic.body)}</div>
  </section></div>`;
}

function renderReleaseNotes(): string {
  return `
    <div class="modal-backdrop" id="release-notes-backdrop">
      <section class="release-modal" role="dialog" aria-modal="true" aria-labelledby="release-notes-title">
        <div class="release-modal-header">
          <div>
            <p class="eyebrow">QUARKFANTOOLS / VERSION ${escapeHtml(applicationInfo.version)}</p>
            <h2 id="release-notes-title">更新记录</h2>
          </div>
          <button class="ghost release-close" id="close-release-notes">关闭</button>
        </div>
        <div class="release-list">
          ${applicationInfo.releases.map((release, index) => `
            <article class="release-entry ${index === 0 ? "current" : ""}">
              <div class="release-version"><strong>v${escapeHtml(release.version)}</strong><time>${escapeHtml(release.date)}</time></div>
              <ul>${release.highlights.map((highlight) => `<li>${escapeHtml(highlight)}</li>`).join("")}</ul>
            </article>`).join("")}
        </div>
      </section>
    </div>
  `;
}

function renderManual(): string {
  return `
    <div class="modal-backdrop" id="manual-backdrop">
      <section class="release-modal manual-modal" role="dialog" aria-modal="true" aria-labelledby="manual-title">
        <div class="release-modal-header">
          <div>
            <p class="eyebrow">QUARKFANTOOLS / USER MANUAL</p>
            <h2 id="manual-title">使用手册</h2>
          </div>
          <button class="ghost release-close" id="close-manual">关闭</button>
        </div>
        <div class="manual-content">
          <section>
            <h3>快速开始</h3>
            <ol>
              <li>进入“配置”，填写模型服务的 Base URL、模型名和 API Key。</li>
              <li>在 Bot 列表中新增机器人，选择飞书消息平台并填写对应 App ID / App Secret。企业微信入口当前暂时封闭。</li>
              <li>按需点击“用户态 OAuth”，完成文档搜索、导出和读取所需的用户授权。</li>
              <li>给 Bot 勾选允许访问的 Skills，保存后到“运行台”启动监听。</li>
            </ol>
          </section>
          <section>
            <h3>场景一：飞书群里问资料</h3>
            <ol>
              <li>在飞书开放平台确认应用已发布，且群成员在应用可用范围内。</li>
              <li>配置飞书 Bot 的 App ID、App Secret，接收和回复身份优先使用 Bot。</li>
              <li>给 Bot 授权需要的 Skills，例如 Office、文档问答或业务知识 Skill。</li>
              <li>如果要搜索飞书文档，点击“用户态 OAuth”；缺少导出或云盘权限时，把 scope 加到“用户态 OAuth 额外权限”后重新授权。</li>
              <li>在运行台启动 Bot。群里 @ 机器人并提问，应用会添加处理中表情，完成后回复并移除表情。</li>
            </ol>
          </section>
          <section>
            <h3>场景二：企业微信能力暂时封闭</h3>
            <ol>
              <li>由于企业微信官方 CLI 不提供稳定的事件长连接，指定会话轮询体验和稳定性不足，当前版本暂时封闭企业微信 Provider。</li>
              <li>Bot 编辑弹窗会保留企业微信历史配置，但消息平台选项、CLI 缓存初始化、聊天列表获取、事件桥和轮询配置均不可操作。</li>
              <li>运行台启动旧企业微信 Bot 时会显示“企业微信 Provider 因官方能力限制暂时封闭”，不会启动监听、轮询或投递。</li>
              <li>当前需要上线的机器人请先选择飞书作为消息平台。企业微信后续会在有稳定回调或事件桥方案后再开放。</li>
            </ol>
          </section>
          <section>
            <h3>场景三：配置 /日报 命令</h3>
            <ol>
              <li>先授权目标能力，可以是 Skill、MCP、套件、Workflow 或声明 commandCallable 的自定义应用。</li>
              <li>在 Bot 编辑弹窗的“命令映射”新增命令，例如 <code>daily</code>，可增加别名 <code>日报, report</code>。</li>
              <li>选择目标能力，填写说明，必要时用 Prompt 模板固定格式。模板里用 <code>{{args}}</code> 引用用户在命令后的参数。</li>
              <li>保存后，用户发送 <code>/daily 今天质量异常</code> 即会优先走该命令；发送 <code>/help</code> 可查看当前 Bot 已启用命令。</li>
            </ol>
          </section>
          <section>
            <h3>场景四：配置高速消息路由</h3>
            <ol>
              <li>进入左侧“能力 → 高速工作流”，点击“新增高速工作流”，或使用“新增签到入口”创建默认停用的活动签到模板。</li>
              <li>选择适用 Bot，填写稳定 ID、命令和关键词；不需要的关键词直接删除，关闭“启用”即可立即停止命中。</li>
              <li>设置优先级和范围。显式 <code>/命令</code> 优先于关键词；两个规则同优先级命中时，机器人会停止并提示使用明确命令。</li>
              <li>简单确认、帮助和状态查询使用“模板回复（高速）”，不会进入 Agent。需要后续处理时，先在 Bot 编辑弹窗配置并启用目标命令，再选择“委派命令”。</li>
              <li>涉及身份证、验证码、密码或客户敏感附件时，不要把图片直接发送给外部模型；应通过已审批的本地/企业受控 OCR 和专用应用处理。</li>
            </ol>
          </section>
          <section>
            <h3>场景五：定时推送日报</h3>
            <ol>
              <li>先确认投递 chat_id，定时任务只会投递到配置的 chat。</li>
              <li>在 Bot 编辑弹窗新增定时任务，选择 interval、daily、weekly 或 5 段 cron。</li>
              <li>目标选 Agent 时走 Bot 默认授权能力；目标选 command 时复用已启用命令；目标选 capability 时直接调用某个已授权能力。</li>
              <li>配置失败重试次数和延迟。连续失败超过上限后任务会暂停自动排期，并在任务中心显示暂停原因。</li>
              <li>保存后可在 Bot 编辑弹窗或“定时任务”页点击“立即执行”，确认运行历史和投递结果。</li>
            </ol>
          </section>
          <section>
            <h3>场景六：用套件和 Workflow 固化流程</h3>
            <ol>
              <li>准备包含 <code>suite.json</code> 的目录，声明套件 ID、版本、发布者、可信标记、依赖能力和 workflows。</li>
              <li>在“能力”页导入套件，先看 manifest 诊断和缺失依赖。</li>
              <li>在 Bot 编辑弹窗授权套件，同时确认套件引用的 Skill、自定义应用或 MCP 也已按需授权。</li>
              <li>Workflow steps 可使用输入模板、条件跳过、循环、失败恢复、超时和重试；定时触发时步骤摘要会写入运行历史。</li>
              <li>如果套件仍被 Bot、命令或定时任务引用，卸载会被阻止，需要先取消引用。</li>
            </ol>
          </section>
          <section>
            <h3>场景六：接入 MCP 工具</h3>
            <ol>
              <li>stdio MCP：填写命令、参数、cwd 和环境变量；点击“刷新 MCP 诊断”会做短生命周期 initialize 和 tools/list 探测。</li>
              <li>HTTP/SSE MCP：当前可保存 URL 并做占位诊断，但暂不注入 Claude Agent SDK，真实运行待后续端到端验证。</li>
              <li>到 Bot 编辑弹窗显式勾选 MCP，并用运行策略决定是否允许 Agent、命令或定时任务使用。</li>
              <li>命令目标选择 MCP 时，Agent 会聚焦该 MCP；如果工具不可用，需要在回复中说明原因。</li>
            </ol>
          </section>
          <section>
            <h3>场景七：升级和恢复</h3>
            <ol>
              <li>后续安装包默认只面向 Apple Silicon / arm64。升级前建议先退出旧应用。</li>
              <li>从旧 <code>qah</code> 数据目录迁移时，应用会先创建 <code>backups/legacy-qah-&lt;timestamp&gt;/</code>，再迁移配置、workspace 和状态。</li>
              <li>升级后若用户态飞书资料读取失败，需要在对应 Bot 配置页重新完成用户态 OAuth。</li>
              <li>如果升级后配置或状态异常，先不要删除备份目录；可按备份中的 config、workspace、state 人工恢复。</li>
            </ol>
          </section>
          <section>
            <h3>模型配置</h3>
            <p><strong>Provider 名称</strong>只用于界面展示。<strong>Claude Base URL</strong> 必须兼容 Claude Messages API 和工具调用。<strong>模型</strong>要填写服务商提供的模型名。<strong>API Key</strong>只保存在本机。</p>
            <p><strong>最大并发任务数</strong>控制不同会话同时运行的 Agent 数量；同一会话仍串行。<strong>单次 Agent 最大步数</strong>用于复杂检索，默认 60。<strong>多模态视觉能力</strong>影响图片和 PPT 视觉预览是否传给模型。</p>
            <p><strong>界面主题</strong>支持跟随系统、浅色和深色。跟随系统时会随 macOS 外观切换，不影响 Bot、会话或权限配置。</p>
          </section>
          <section>
            <h3>MCP 服务</h3>
            <p>“配置”页支持新增全局 MCP 服务。<code>stdio</code> 需要填写命令、参数和可选环境变量，可进入 Agent、命令和定时任务；HTTP/SSE 当前只保存 URL 并显示建设中诊断。</p>
            <p>当前版本会对当前 Bot 启用严格 MCP 配置模式，只把已授权且传输类型为 <code>stdio</code> 的 MCP 传给 Claude Agent SDK，不读取其他磁盘上的 MCP 配置来源。“能力”页会展示 MCP 诊断状态，包括命令或 URL、cwd、环境变量、Bot 授权、stdio 协议握手和工具列表预览。</p>
          </section>
          <section>
            <h3>机器人配置</h3>
            <p>配置页中的 Bot 以列表展示，点击行打开编辑弹窗。每个 Bot 拥有独立 IM CLI 状态、连接器状态、Claude home、会话 workspace 和 Skill 授权。</p>
            <p><strong>消息平台</strong>控制从哪个 IM 接收消息并默认回复。当前正式开放飞书，填写 <strong>App ID / App Secret</strong>；企业微信因官方能力限制暂时封闭，历史 Bot ID / Secret 会保留但不会启动。</p>
            <p><strong>企业微信事件桥命令</strong>、<strong>企业微信轮询会话</strong>和<strong>获取聊天列表</strong>当前均不可操作，只保留历史配置。应用不会调用 <code>wecom-cli msg get_message</code> 或 <code>get_msg_chat_list</code>。</p>
            <p><strong>飞书知识连接器</strong>用于后续非飞书入口恢复时读取飞书文档、Wiki、云盘和云 PPT。<strong>结果投递路由</strong>可把最终回复复制发送到另一个平台 chat；当前企业微信投递目标暂时封闭。</p>
            <p><strong>用户态 OAuth 额外权限</strong>用于补充飞书 scope，例如 <code>drive:export:readonly</code>、<code>docs:document:export</code>。保存后需要重新点击“用户态 OAuth”，并且飞书开放平台也必须先开通对应应用权限。</p>
            <p>用户态 OAuth 只授权当前用户用于搜索、读取或导出飞书资料，不会把机器人开放给群内所有成员。若其他成员 @ 机器人时看到“暂时还无法与我对话，需要机器人主人的允许”，需要到飞书开放平台检查该应用的发布状态和可用范围。</p>
            <p><strong>Owner open_id</strong>用于人工协助卡片。<strong>向用户展示工作过程</strong>只展示工具调用和检索进度，不展示模型隐藏推理。</p>
          </section>
          <section>
            <h3>Skill 与技能市场</h3>
            <p>Skill 必须包含 <code>SKILL.md</code>。本地导入或 Git 市场同步后默认不会授权给任何 Bot，需要在 Bot 编辑弹窗里显式勾选。</p>
            <p>Git 技能市场只支持 HTTPS 仓库。仓库根目录、一级子目录、二级子目录中的 <code>SKILL.md</code> 会被发现；更深层级当前不会扫描。</p>
            <p>技能市场列表可按来源筛选，点击 Skill 可预览说明和文件清单。正在被 Bot 使用的本地 Skill 不能直接删除，需要先取消授权。</p>
            <p><strong>Skill 规则校验</strong>位于技能市场顶部。规则用自然语言描述，可勾选启用；导入本地 Skill 后会自动评审，也可手动点击“规则校验”。专业知识问答默认要求区分内部知识和外部知识来源；Browser Workflow Kit 默认要求拆分结构化流程、认证 flow、敏感动作确认、终止条件、结果脱敏和受控脚本边界。本地导入 Skill 命中可修复问题时，可点击“一键修改”。</p>
            <p><strong>Browser Workflow Kit：</strong>新增客户后台、政务查询或业务系统 Skill 时，建议在 Skill 目录提供 <code>browser-workflow.json</code>，声明 <code>triggers</code>、<code>excludeTriggers</code>、业务 <code>sessionKey</code>、入口、登录后页面、<code>authentication.type</code>、<code>authentication.flow</code>、敏感动作和终止条件。<code>sessionKey</code> 应是业务工作台标识，域名和跳转 URL 只作为入口或恢复线索。可选 <code>scripts/</code> 只能作为受控辅助脚本，不承载点击、提交或绕过审批的主流程。系统设置里的“浏览器 Skill 扩展治理”可配置默认 <code>runtimeOnly</code>、禁用工具、审批模式，以及通用后台、操作意图、人工认证和敏感动作触发词。命中后应用会禁用默认 Playwright MCP，改由 Browser Agent Runtime 承接。</p>
          </section>
          <section>
            <h3>浏览器 Agent 与业务后台</h3>
            <p>浏览器 Agent 用于网页查询、网页操作、生成操作手册、扫码登录后的继续任务，以及客户后台类流程。普通用户不需要安装 Python、browser-use、Playwright 或 ffmpeg；安装包会内置这些运行时。客户机器需要安装 Google Chrome，这是当前唯一允许的外部前置条件。</p>
            <p>使用前需要在 Bot 编辑弹窗的“能力”分组显式勾选“浏览器 Agent 自动化”，并按需授权 <code>browser-tools</code> 或具体业务 Skill。赢丽多 OMS 使用内置 <code>yld365-oms-assistant</code>；魔表使用内置 <code>yld365-mobiao-assistant</code>。这些业务后台 Skill 都需要显式授权给对应 Bot，并建议配置 Owner open_id，便于可见浏览器和敏感动作审批。</p>
            <p>默认模式是 <code>isolated</code>：应用使用本机 Chrome 的无头隔离 profile，不会打开用户看得见的 Chrome 窗口，也不会读取用户日常 Chrome 登录态。同一 Bot、同一飞书会话、同一发送者和同一业务工作台 <code>sessionKey</code> 会复用稳定浏览器会话，扫码、OAuth 或 SSO 登录态会保存在受控 profile 中，下一轮继续任务优先复用。</p>
            <p>只有用户明确说“拉起浏览器”“打开可见浏览器”“用我的 Chrome”“使用已有浏览器状态”等，才会进入可见浏览器链路，并先向 Owner 请求确认。Owner 拒绝可见浏览器不等于拒绝任务，应用会降级为无头隔离模式继续尝试。可见浏览器执行期间，用户不要操作电脑、鼠标、键盘或浏览器窗口，避免影响自动化点击和填写。</p>
            <p>OMS 扫码登录时，Agent 会打开 <code>https://a.yld365.cn/login/login</code>，确认二维码后把截图回复到原飞书会话并停留等待。用户扫码完成后回复“好了”“已登录”“认证成功”即可继续同一任务；如果二维码过期，回复“超时了”或重新发起任务，Agent 会重新打开登录页截图。</p>
            <p>魔表登录时，Agent 会打开 <code>https://f-admin.yld365.cn/login</code>，使用用户当次提供的用户名和密码，并从当前页面可见验证码截图中识别验证码。用户名和密码不会写入 Skill、知识库或文档；验证码不会通过单独访问图片地址、新开标签页或刷新页面取码。验证码错误后可基于页面自动刷新的新验证码有限重试，最多 3 次；如果识别明显不可靠，会把验证码近景截图发给原始用户，请用户输入本次页面看到的验证码后继续。</p>
            <p>涉及提交、付款、删除、发布、发送消息、权限、密钥、会员等级调整等敏感动作时，Agent 必须先截图展示将要操作的页面和关键字段，暂停等待 Owner 交互卡片确认。需要过程视频的 workflow 会先把视频返回原会话；Owner 通过后 Runtime 会复用同一浏览器会话和当前标签页状态，只核对并执行一次确认/提交，不会重新打开暂停页 URL；拒绝则不会继续提交。同一会话同类浏览器任务的启动授权周期可在系统设置中配置，默认 30 分钟。</p>
            <p>浏览器工作台默认保留到 Owner 明确终止。授权周期到期前会向 Owner 请求续期；通过后继续保活，拒绝才关闭会话。Owner 暂不处理时只是免审批窗口过期，登录 profile 和业务工作台仍保留，后续任务重新审批后复用。</p>
            <p>扩展同类后台 Skill 时，不需要修改 Runtime 代码。按 Browser Workflow Kit 将具体系统的菜单、字段、搜索策略、登录后继续目标、认证 flow、业务 <code>sessionKey</code> 和停止条件写入 Skill 自己的 <code>SKILL.md</code>、<code>knowledge/</code>、<code>references/</code> 和 <code>browser-workflow.json</code>；确需本地预处理时再声明受控 <code>scripts/</code>。全局扩展点在系统设置中配置，并会随完整配置导出 / 导入一起迁移。</p>
            <p>客户侧结果应包含结论、实际菜单路径、关键步骤摘要和必要截图；是否发送操作过程视频由具体 workflow 的 <code>output.sendSummaryVideo</code> 控制。普通回复不展示本机产物目录、截图绝对路径或视频文件路径；这些路径只保留在本机日志和排障包中。</p>
          </section>
          <section>
            <h3>能力与自定义应用</h3>
            <p>“能力”页展示 Bot 可治理能力目录。自定义应用必须包含 <code>app.json</code>，导入后会复制到应用受管目录，并以 <code>kind=app</code> 进入能力目录。</p>
            <p>导入自定义应用不会自动授权给任何 Bot。需要在 Bot 编辑弹窗里勾选后，后续命令、定时任务或 Agent 才能在该 Bot 的权限边界内使用。</p>
            <p><code>app.json</code> 会声明入口、输入输出协议、可调用面和权限需求。当前 <code>node</code> 和受控 <code>executable</code> 可执行；<code>webview</code>、<code>mcp-adapter</code> 和 <code>workflow</code> 会显示建设中说明，不会出现在命令或定时任务目标里。能力页会展示 manifest 诊断、生命周期状态，并支持升级和卸载；卸载前必须没有 Bot 授权或套件依赖。授权前应确认入口和权限风险；自定义应用默认不能访问其他 Bot 的状态或 workspace。</p>
            <p><strong>从模板开始：</strong>能力页内置“日报生成器模板”和“审批摘要模板”。点击卡片后先阅读左侧说明，内置模板不能直接编辑；填写新的本地应用 ID 后点击“复制模板”，再在 manifest 编辑器里修改名称、说明、入口和调用面。</p>
            <p><strong>常用字段：</strong><code>id</code> 是稳定能力 ID；<code>entry.type</code> 当前建议用 <code>node</code> 或 <code>executable</code>；<code>entry.command</code>/<code>entry.args</code> 是执行入口；<code>capabilities.commandCallable</code> 控制是否能配置成 <code>/xxx</code> 命令；<code>capabilities.scheduledCallable</code> 控制是否能被定时任务调用；<code>permissions.requiresOwnerApproval</code> 用于高风险能力审批。</p>
            <p><strong>保存和验证：</strong>本地应用可在弹窗中直接编辑 <code>app.json</code> 并保存。保存时应用会先校验 manifest；如果 JSON 错误、缺少入口或权限字段不合法，会回滚到保存前内容并提示错误。</p>
          </section>
          <section>
            <h3>套件</h3>
            <p>套件目录必须包含 <code>suite.json</code>。套件用于组合 Skills、自定义应用、MCP 和工作流说明，适合按角色或行业分发一组能力。</p>
            <p>当前版本支持导入、预览、Bot 挂载授权、版本和可信来源展示、升级和卸载。挂载套件不会自动扩大该 Bot 的底层 Skill、自定义应用或 MCP 权限；命令和普通 Agent 执行仍会按具体能力授权再校验。</p>
            <p>Workflow steps 支持输入模板、步骤输出变量、条件跳过、循环、失败恢复、超时和重试；定时任务触发时会把步骤摘要写入运行历史。</p>
            <p><strong>从模板开始：</strong>能力页内置“质量复盘套件模板”和“门店日报套件模板”。点击卡片后可查看套件说明、依赖、Workflow 和文件清单；内置模板先复制为本地套件，再编辑 <code>suite.json</code>。</p>
            <p><strong>常用字段：</strong><code>instructions</code> 会进入 Agent 上下文，用于说明套件适用场景；<code>skills</code>、<code>apps</code>、<code>mcpServers</code> 是推荐依赖，不会自动授权；<code>workflows</code> 可定义可命令调用或定时调用的流程；<code>trusted</code> 用于提醒用户是否确认来源。</p>
            <p><strong>Workflow 写法：</strong><code>prompt</code> 步骤用于让 Agent 处理一段提示；<code>capability</code> 步骤用于调用已授权 Skill、stdio MCP、套件或自定义应用。步骤可加 <code>input</code> 模板引用 <code>{{input}}</code>、<code>{{previous}}</code> 和 <code>{{steps.stepId}}</code>，也可配置 <code>condition</code>、<code>repeat</code>、<code>continueOnError</code>、<code>timeoutSeconds</code> 和 <code>retry.maxAttempts</code>。</p>
            <p><strong>保存和验证：</strong>本地套件可在弹窗中直接编辑 <code>suite.json</code> 并保存。保存时会校验 JSON、Workflow 步骤 ID、capability 引用格式和导入阻断项；失败会回滚并提示错误。</p>
          </section>
          <section>
            <h3>MCP</h3>
            <p>MCP 服务在“配置”页按全局方式维护。<code>stdio</code> 配置完成后，还需要在 Bot 编辑弹窗里显式勾选授权，并用同一行策略控制是否开放给 Agent、命令和定时任务。</p>
            <p>当前版本只会把已授权的 <code>stdio</code> MCP 注入 Claude Agent SDK，并启用严格 MCP 配置模式，不读取其他磁盘上的 MCP 配置来源。HTTP/SSE MCP 只作为 URL 占位和诊断项保存，能力页会明确标记建设中。MCP 卡片会显示 OK/WARN/ERROR 诊断结果，并支持对 stdio 手动刷新静态诊断、协议握手和工具列表预览。</p>
          </section>
          <section>
            <h3>命令映射</h3>
            <p>Bot 编辑弹窗中的“命令映射”可新增 <code>/xxx</code>，并绑定到某个 Skill、stdio MCP、套件、Workflow 或可执行自定义应用。命令名只建议使用小写字母、数字、短横线和下划线。</p>
            <p>Skill 命令会把请求路由给目标 Skill；MCP 命令会聚焦调用目标 stdio MCP；套件命令会把对应套件说明和工作流注入 Agent；Workflow 命令会按选定工作流执行，声明了 steps 时会顺序执行各步骤；自定义应用命令会直接执行 <code>node</code> 或受控 <code>executable</code> 应用。HTTP/SSE MCP 和建设中的自定义应用入口不会出现在目标列表中。保留命令 <code>/new</code>、<code>/continue</code>、<code>/owner</code> 和 <code>/help</code> 不能占用，命令配置区会提示命令名和别名冲突。</p>
            <p><strong>Prompt 模板</strong>可选，使用 <code>{{args}}</code> 引用命令参数，例如把 <code>/ppt 周报</code> 转成固定格式 prompt。</p>
          </section>
          <section>
            <h3>定时任务</h3>
            <p>Bot 编辑弹窗中的“定时任务”支持按 Bot 配置本机调度任务。当前支持 <code>interval</code>、<code>daily</code>、<code>weekly</code> 和 <code>cron</code> 四种计划类型。</p>
            <p><code>cron</code> 使用 5 段表达式：分钟 小时 日 月 周，支持 <code>*</code>、列表、范围和步进，例如 <code>15 9 * * 1-5</code> 表示工作日 09:15，<code>*/30 8-20 * * *</code> 表示每天 08:00 到 20:59 每 30 分钟。</p>
            <p>任务目标可选 <code>agent</code>、<code>command</code>、<code>capability</code>。命令目标会复用该 Bot 已启用的命令映射；能力目标当前支持 Skill、stdio MCP、套件、Workflow，以及声明 <code>scheduledCallable</code> 且入口可执行的自定义应用。</p>
            <p>定时任务结果会投递到指定 <code>chat_id</code>。任务只在应用运行期间触发，并与普通消息共享并发上限；应用启动后发现已到期任务会尽快触发一次。已保存且启用的任务可在 Bot 编辑弹窗或“定时任务”页立即运行；计划触发失败时可按配置重试并向投递 chat 发送失败告警，超过上限后会暂停自动排期并展示暂停原因；最近运行结果可在“定时任务”页和“存储管理”的定时任务运行历史中查看，并可按 Bot 和状态筛选。</p>
          </section>
          <section>
            <h3>运行台</h3>
            <p>运行台默认直接展示 Bot 列表、在线 Bot、可用 Skills、运行中任务和排队任务。每个 Bot 行都有“日志”和“对话”按钮，点击后进入该 Bot 的专属日志页或飞书对话列表页，页面标题会显示机器人名称。</p>
            <p>“对话”入口需要先在 Bot 编辑弹窗的“能力”分组显式授权“飞书对话列表诊断”。授权后，运行台会用该 Bot 的 bot 身份获取飞书群聊和私聊列表；选中对话后只按 <code>chat_id</code> 关联本机已有会话记录，不会额外拉取远端消息正文。群聊可按发送者分组，也可合并为时间线。</p>
            <p>运行台、日志、对话、存储和手册等页面会随运行状态自动刷新，应用会尽量保留当前页面或列表的滚动位置；主动切换页面、切换 Bot 或进入新的详情页时，会按新的上下文重新展示。</p>
            <p>收到 IM 消息后，应用会尽量给原消息添加处理中标记；平台不支持时会静默跳过。处理完成后回复结果。多人同时提问时，超出并发上限的任务会排队。</p>
            <p>如果某个群成员 @ 飞书机器人后只看到平台提示“需要机器人主人的允许”，且运行台没有“收到飞书消息”，说明消息未到达 QuarkfanTools，本地监听和模型不会参与处理。请检查飞书应用是否已发布，且可用范围包含该群成员或所在组织。</p>
          </section>
          <section>
            <h3>飞书资料与文件</h3>
            <p>搜索、读取飞书文档、Wiki、云盘和云 PPT 使用用户态授权。云 PPT 属于 slides 文档，需要导出为 PPTX 后再预览或分析。</p>
            <p>如果日志或回复提示缺少 scope，把缺少的权限加入 Bot 的“用户态 OAuth 额外权限”，保存后重新授权；同时确认飞书开放平台已经给应用开通该权限。</p>
            <p>当 Agent 需要下载云盘文件或导出云文档继续分析时，应通过受控缓存协议交给主进程处理。主进程会先查应用级文件缓存，未命中才调用飞书下载或导出，并把当前会话可访问的本地文件路径交回 Agent。运行时会拦截裸调 <code>lark-cli drive +download</code> 或 <code>drive +export</code> 的 Bash 操作。</p>
          </section>
          <section>
            <h3>存储管理</h3>
            <p>存储管理将会话上下文和文件缓存分开。会话数据包含连续会话 workspace、Claude 会话记录和消息附件；点击会话可查看 Claude session、接收消息、Agent 可观察工作过程、长任务提示、最终回复和文件清单。</p>
            <p>文件缓存位于应用级内容哈希缓存中，用于复用飞书消息附件、受控 helper 下载或导出的飞书文件，以及 Agent 生成文件。存储管理会只读展示缓存索引、新鲜度状态，可按 Bot 和来源筛选，并提供索引校验修复，但不会暴露全局缓存目录路径。带缓存时间的索引超过 90 天会自动失效；清理缓存不会删除会话记录，清理会话也不会删除应用配置、飞书授权、Skill 市场配置或用户导入 Skills。</p>
            <p>定时任务运行历史读取各 Bot 的 <code>scheduled-runs.jsonl</code>，展示最近运行状态、耗时和详情。它是只读审计信息，不会被会话清理或文件缓存清理删除。</p>
          </section>
          <section>
            <h3>版本与帮助</h3>
            <p>左下角版本号可查看更新记录。配置项旁边的 <code>?</code> 可打开单项说明。左上角 Logo 可随时重新打开本手册。</p>
          </section>
          <section class="danger-zone manual-support-transfer">
            <h3>支持排查：完整配置导出 / 导入</h3>
            <p>这里的完整配置导出用于用户明确授权后的深度排查和复现。导出的 JSON 不做脱敏，会包含 MODEL PROVIDER API Key、飞书 App Secret、企业微信 Bot Secret、Skill 市场 Token、MCP 环境变量等配置中的敏感值。</p>
            <p>导出内容覆盖当前完整配置：模型 Provider、Bot、飞书/企业微信历史配置、飞书知识连接器、投递路由、Skill 授权、能力授权、命令映射、定时任务定义、MCP 服务、Skill 市场、界面与运行时设置等都会一并导出。导入后会覆盖本机当前配置，并让你这边能按同一配置排查问题。</p>
            <p>导出不包含飞书用户态 OAuth 状态、lark-cli HOME、Keychain 降级密钥、会话 workspace、文件缓存、日志、Skill/自定义应用/套件目录内容。导入后如需读取飞书资料，仍可能要在目标机器重新完成用户态 OAuth 或补齐本地资源目录。</p>
            <div class="config-warning">
              <strong>高风险提醒</strong>
              <small>该文件可被他人用于复现或冒用配置、消耗模型额度、连接对应 IM / MCP / Skill 市场服务。只通过可信渠道发给明确可信的支持人员；排查完成后删除文件，必要时轮换相关密钥。</small>
            </div>
            <div class="form-actions inline-actions">
              <button type="button" class="danger" id="export-full-config">导出完整配置</button>
              <button type="button" class="ghost" id="import-full-config">导入完整配置</button>
            </div>
          </section>
        </div>
      </section>
    </div>
  `;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

function runStatusLabel(status: ScheduledTaskRunSummary["status"]): string {
  return status === "success" ? "成功" : status === "failed" ? "失败" : "跳过";
}

function runDurationMs(run: ScheduledTaskRunSummary): number {
  const started = Date.parse(run.startedAt);
  const finished = Date.parse(run.finishedAt);
  return Number.isFinite(started) && Number.isFinite(finished) ? Math.max(0, finished - started) : 0;
}

function scheduledTaskRuns(botId: string, taskId: string, limit = 6): ScheduledTaskRunSummary[] {
  return scheduledRuns
    .filter((run) => run.botId === botId && run.taskId === taskId)
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
    .slice(0, limit);
}

function scheduledTaskIsRunning(botId: string, taskId: string): boolean {
  return (snapshot.activeScheduledTasks ?? []).some((run) => run.botId === botId && run.taskId === taskId)
    || actionPending(`scheduled-run:${botId}:${taskId}`);
}

function scheduledTaskDeliveryLabel(bot: BotConfig, task: ScheduledTask): string {
  const raw = task.delivery.chatId.trim();
  const route = (bot.deliveryRoutes ?? []).find((item) => item.enabled && (item.id === raw || item.name === raw));
  if (route?.chatId.trim()) return `${route.id} -> ${route.chatId.trim()}`;
  return raw || "未配置";
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.round(ms / 60_000)} min`;
}

function filteredScheduledRuns(): ScheduledTaskRunSummary[] {
  return scheduledRuns.filter((run) => (
    (runHistoryBotFilter === "all" || run.botId === runHistoryBotFilter) &&
    (runHistoryStatusFilter === "all" || run.status === runHistoryStatusFilter)
  ));
}

function filteredCacheEntries(): StorageStats["cacheEntries"] {
  return storage.cacheEntries.filter((entry) => (
    (cacheBotFilter === "all" || entry.botIds.includes(cacheBotFilter)) &&
    (cacheSourceFilter === "all" || entry.sourceType === cacheSourceFilter)
  ));
}

function renderStorage(): string {
  const visibleRuns = filteredScheduledRuns();
  const visibleCacheEntries = filteredCacheEntries();
  if (activeStorageSection === "sessions") {
    return `
      <section class="metrics">
        <article><span>会话数据</span><strong>${formatBytes(storage.conversationBytes)}</strong></article>
        <article><span>会话数量</span><strong>${storage.sessions.length}</strong></article>
        <article><span>过期会话</span><strong>${storage.expiredSessionCount}</strong></article>
        <article><span>总占用</span><strong>${formatBytes(storage.totalBytes)}</strong></article>
      </section>
      <section class="panel scheduled-runs-panel">
        <div class="panel-title"><span>SESSION DATA</span><small>${storage.sessions.length} sessions</small></div>
        <div class="run-history-toolbar">
          <button type="button" class="ghost compact" id="select-visible-sessions" ${storage.sessions.length === 0 ? "disabled" : ""}>全选当前列表</button>
          <button class="ghost compact" id="clear-selected" ${pendingAttr("clear-selected", storage.sessions.length === 0)}>${actionPending("clear-selected") ? "清理中" : "清理所选会话"}</button>
        </div>
        <div class="session-list">
          ${storage.sessions.map((session) => `
            <div class="check session-row" data-view-session="${escapeHtml(session.id)}">
              <input type="checkbox" data-session-id="${escapeHtml(session.id)}" />
              <span><strong>${escapeHtml(snapshot.config.bots.find((bot) => bot.id === session.botId)?.name || session.botId)}</strong><small>${escapeHtml(session.conversationKey)} / ${new Date(session.updatedAt).toLocaleString()} / ${formatBytes(session.bytes)}${session.expired ? " / 已过期" : ""}</small></span>
              <button class="ghost session-view" data-id="${escapeHtml(session.id)}">查看</button>
            </div>`).join("") || `<div class="empty">当前没有连续会话存储。</div>`}
        </div>
      </section>
    `;
  }
  if (activeStorageSection === "cache") {
    return `
      <section class="metrics">
        <article><span>文件缓存</span><strong>${formatBytes(storage.cacheBytes)}</strong></article>
        <article><span>索引条目</span><strong>${storage.cacheEntries.length}</strong></article>
        <article><span>当前筛选</span><strong>${visibleCacheEntries.length}</strong></article>
        <article><span>总占用</span><strong>${formatBytes(storage.totalBytes)}</strong></article>
      </section>
      <section class="panel scheduled-runs-panel">
        <div class="panel-title"><span>FILE CACHE INDEX</span><small>${visibleCacheEntries.length} / ${storage.cacheEntries.length} entries</small></div>
        <div class="run-history-toolbar">
          <select id="cache-bot-filter">
            <option value="all" ${cacheBotFilter === "all" ? "selected" : ""}>全部 Bot</option>
            ${snapshot.config.bots.map((bot) => `<option value="${escapeHtml(bot.id)}" ${cacheBotFilter === bot.id ? "selected" : ""}>${escapeHtml(bot.name || bot.id)}</option>`).join("")}
          </select>
          <select id="cache-source-filter">
            <option value="all" ${cacheSourceFilter === "all" ? "selected" : ""}>全部来源</option>
            <option value="lark-message-resource" ${cacheSourceFilter === "lark-message-resource" ? "selected" : ""}>消息附件</option>
            <option value="lark-drive-file" ${cacheSourceFilter === "lark-drive-file" ? "selected" : ""}>云盘文件</option>
            <option value="lark-drive-export" ${cacheSourceFilter === "lark-drive-export" ? "selected" : ""}>云文档导出</option>
          </select>
          <button type="button" class="ghost compact" id="select-visible-cache-entries" ${visibleCacheEntries.length === 0 ? "disabled" : ""}>全选当前列表</button>
          <button type="button" class="danger compact" id="clear-selected-cache-entries" ${pendingAttr("clear-selected-cache-entries", visibleCacheEntries.length === 0)}>${actionPending("clear-selected-cache-entries") ? "删除中" : "删除所选缓存"}</button>
        </div>
        <div class="run-history-list cache-entry-list">
          ${visibleCacheEntries.map((entry) => `
            <article class="run-history-row cache-entry-row selectable-cache-entry-row">
              <input type="checkbox" data-cache-entry-key="${escapeHtml(entry.cacheKey)}" aria-label="选择文件缓存 ${escapeHtml(entry.fileName)}" />
              <div class="run-status cache">${escapeHtml(cacheSourceShortLabel(entry.sourceType))}</div>
              <div>
                <strong>${escapeHtml(entry.fileName)}</strong>
                <p>${escapeHtml(cacheSourceLabel(entry.sourceType))} / ${formatBytes(entry.bytes)} / ${escapeHtml(entry.botIds.map((botId) => snapshot.config.bots.find((bot) => bot.id === botId)?.name || botId).join("、") || "未关联 Bot")}</p>
                <small>${escapeHtml(entry.label)}${entry.freshnessKey ? ` / ${escapeHtml(entry.freshnessKey)}` : ""}${entry.cachedAt ? ` / cached ${escapeHtml(new Date(entry.cachedAt).toLocaleDateString())}` : ""}</small>
                <small class="diagnostic-line ${escapeHtml(entry.freshness.status)}">${escapeHtml(cacheFreshnessLabel(entry.freshness))}</small>
              </div>
              <button type="button" class="danger compact remove-cache-entry" data-cache-key="${escapeHtml(entry.cacheKey)}" ${pendingAttr(`remove-cache-entry:${entry.cacheKey}`)}>${actionPending(`remove-cache-entry:${entry.cacheKey}`) ? "删除中" : "删除缓存"}</button>
            </article>`).join("") || `<div class="empty">${storage.cacheEntries.length === 0 ? "当前没有可展示的文件缓存索引。消息附件或受控文件 helper 命中后会在这里出现。" : "当前筛选条件下没有缓存索引。"}</div>`}
        </div>
      </section>
    `;
  }
  if (activeStorageSection === "artifacts") {
    return `
      <section class="metrics">
        <article><span>应用产物</span><strong>${formatBytes(storage.customAppArtifactBytes)}</strong></article>
        <article><span>工作区</span><strong>${storage.customAppArtifactCount}</strong></article>
        <article><span>过期</span><strong>${storage.expiredCustomAppArtifactCount}</strong></article>
        <article><span>总占用</span><strong>${formatBytes(storage.totalBytes)}</strong></article>
      </section>
      <section class="panel scheduled-runs-panel">
        <div class="panel-title"><span>CUSTOM APP ARTIFACT INDEX</span><small>${storage.customAppArtifactCount} app workspaces</small></div>
        <div class="run-history-toolbar">
          <button type="button" class="ghost compact" id="select-visible-custom-app-artifacts" ${storage.customAppArtifactCount === 0 ? "disabled" : ""}>全选当前列表</button>
          <button type="button" class="danger compact" id="clear-selected-custom-app-artifacts" ${pendingAttr("clear-selected-custom-app-artifacts", storage.customAppArtifactCount === 0)}>${actionPending("clear-selected-custom-app-artifacts") ? "清理中" : "清理所选产物"}</button>
        </div>
        <div class="run-history-list cache-entry-list">
          ${storage.customAppArtifacts.slice(0, 50).map((entry) => `
            <article class="run-history-row cache-entry-row selectable-cache-entry-row">
              <input type="checkbox" data-custom-app-artifact-id="${escapeHtml(entry.id)}" aria-label="选择应用产物 ${escapeHtml(entry.appId)}" />
              <div class="run-status cache">${entry.expired ? "EXPIRED" : "APP"}</div>
              <div>
                <strong>${escapeHtml(entry.appId)}</strong>
                <p>${escapeHtml(snapshot.config.bots.find((bot) => bot.id === entry.botId)?.name || entry.botId)} / ${escapeHtml(entry.conversationKey)} / ${formatBytes(entry.bytes)} / ${entry.fileCount} files</p>
                <small>${entry.updatedAt ? `updated ${escapeHtml(new Date(entry.updatedAt).toLocaleString())}` : "unknown update time"}${entry.expired ? " / 已过期" : ""}</small>
              </div>
            </article>`).join("") || `<div class="empty">当前没有自定义应用运行产物。微信截图和自定义应用临时文件会在执行后显示在这里。</div>`}
        </div>
      </section>
    `;
  }
  if (activeStorageSection === "runs") {
    return `
      <section class="metrics">
        <article><span>定时历史</span><strong>${scheduledRuns.length}</strong></article>
        <article><span>当前筛选</span><strong>${visibleRuns.length}</strong></article>
        <article><span>失败</span><strong>${scheduledRuns.filter((run) => run.status === "failed").length}</strong></article>
        <article><span>总占用</span><strong>${formatBytes(storage.totalBytes)}</strong></article>
      </section>
      ${renderScheduledRunHistory(visibleRuns)}
    `;
  }
  return `
    <section class="metrics">
      <article><span>总存储占用</span><strong>${formatBytes(storage.totalBytes)}</strong></article>
      <article><span>会话数据</span><strong>${formatBytes(storage.conversationBytes)}</strong></article>
      <article><span>文件缓存</span><strong>${formatBytes(storage.cacheBytes)}</strong></article>
      <article><span>补处理 Beta 游标 / 应用产物</span><strong>${formatBytes(storage.messageCursorBytes)} / ${formatBytes(storage.customAppArtifactBytes)}</strong></article>
    </section>
    <section class="storage-grid">
      <div class="panel storage-card">
        <div class="panel-title storage-card-head">
          <span>EXPIRED SESSION CLEANUP</span>
          <div class="storage-card-actions">
            <small>24 小时无活动</small>
            <button class="ghost compact" id="clear-expired" ${pendingAttr("clear-expired", storage.expiredSessionCount === 0)}>${actionPending("clear-expired") ? "清理中" : `清理 ${storage.expiredSessionCount} 个过期会话`}</button>
          </div>
        </div>
        <p>清理已过期会话的独立 workspace、消息附件和 Claude 会话记录。不会删除机器人配置、飞书授权或用户导入的 Skills。</p>
      </div>
      <div class="panel storage-card">
        <div class="panel-title storage-card-head">
          <span>BACKFILL CURSORS</span>
          <div class="storage-card-actions">
            <small>${formatBytes(storage.messageCursorBytes)}</small>
            <button class="ghost compact" id="clear-message-cursors" ${pendingAttr("clear-message-cursors", storage.messageCursorBytes === 0)}>${actionPending("clear-message-cursors") ? "清理中" : "清理补处理 Beta 游标"}</button>
          </div>
        </div>
        <p>历史补处理 Beta 游标记录每个 Bot 最后看到的飞书 chat 消息位置。清理后不会删除会话或缓存，但断网恢复补处理会失去起点，需要重新收到消息后再建立游标。</p>
      </div>
      <div class="panel storage-card">
        <div class="panel-title storage-card-head">
          <span>CUSTOM APP ARTIFACTS</span>
          <div class="storage-card-actions">
            <small>${storage.customAppArtifactCount} workspaces</small>
            <button class="ghost compact" id="clear-expired-custom-app-artifacts" ${pendingAttr("clear-expired-custom-app-artifacts", storage.expiredCustomAppArtifactCount === 0)}>${actionPending("clear-expired-custom-app-artifacts") ? "清理中" : `清理 ${storage.expiredCustomAppArtifactCount} 个过期产物`}</button>
            <button class="ghost compact" id="clear-custom-app-artifacts" ${pendingAttr("clear-custom-app-artifacts", storage.customAppArtifactCount === 0)}>${actionPending("clear-custom-app-artifacts") ? "清理中" : "清理全部应用产物"}</button>
          </div>
        </div>
        <p>清理自定义应用运行产物，例如微信读取流程生成的窗口截图和临时识别文件。清理不会删除本地自定义应用、内置模板、Bot 配置或能力授权。</p>
      </div>
      <div class="panel storage-card danger-zone">
        <div class="panel-title storage-card-head">
          <span>ALL SESSION DATA</span>
          <div class="storage-card-actions">
            <small>不可恢复</small>
            <button class="danger compact" id="clear-all-storage" ${pendingAttr("clear-all-storage")}>${actionPending("clear-all-storage") ? "清理中" : "清理全部会话数据"}</button>
          </div>
        </div>
        <p>清理全部会话上下文、workspace 和已下载消息附件。文件缓存需单独清理；机器人配置、飞书授权与用户 Skills 会保留。</p>
      </div>
    </section>
  `;
}

function renderScheduledRunHistory(visibleRuns = filteredScheduledRuns()): string {
  return `
    <section class="panel scheduled-runs-panel">
      <div class="panel-title"><span>SCHEDULED RUN HISTORY</span><small>${visibleRuns.length} / ${scheduledRuns.length} recent runs</small></div>
      <div class="run-history-toolbar">
        <select id="run-history-bot">
          <option value="all" ${runHistoryBotFilter === "all" ? "selected" : ""}>全部 Bot</option>
          ${snapshot.config.bots.map((bot) => `<option value="${escapeHtml(bot.id)}" ${runHistoryBotFilter === bot.id ? "selected" : ""}>${escapeHtml(bot.name || bot.id)}</option>`).join("")}
        </select>
        <select id="run-history-status">
          <option value="all" ${runHistoryStatusFilter === "all" ? "selected" : ""}>全部状态</option>
          <option value="success" ${runHistoryStatusFilter === "success" ? "selected" : ""}>成功</option>
          <option value="failed" ${runHistoryStatusFilter === "failed" ? "selected" : ""}>失败</option>
          <option value="skipped" ${runHistoryStatusFilter === "skipped" ? "selected" : ""}>跳过</option>
        </select>
      </div>
      <div class="run-history-list">
        ${visibleRuns.map((run, index) => `
          <article class="run-history-row ${escapeHtml(run.status)}">
            <div class="run-status ${escapeHtml(run.status)}">${runStatusLabel(run.status)}</div>
            <div>
              <strong>${escapeHtml(run.taskName)}</strong>
              <p>${escapeHtml(run.botName)} / ${new Date(run.startedAt).toLocaleString()} / ${formatDuration(runDurationMs(run))}</p>
              <small>${escapeHtml(run.detail ? run.detail.replace(/\s+/g, " ").slice(0, 140) : "无运行详情。")}${run.detail && run.detail.length > 140 ? "..." : ""}</small>
            </div>
            <button type="button" class="ghost compact run-detail-view" data-run-index="${index}">详情</button>
          </article>`).join("") || `<div class="empty">${scheduledRuns.length === 0 ? "当前没有定时任务运行记录。任务触发后会显示最近运行状态和 Workflow 步骤摘要。" : "当前筛选条件下没有运行记录。"}</div>`}
      </div>
    </section>
  `;
}

function renderScheduledCenter(): string {
  const tasks = snapshot.config.bots.flatMap((bot) => (bot.scheduledTasks ?? []).map((task) => ({ bot, task })));
  const enabled = tasks.filter((item) => item.task.enabled).length;
  const paused = tasks.filter((item) => item.task.pausedReason).length;
  const activeScheduledTasks = snapshot.activeScheduledTasks ?? [];
  if (activeScheduledSection === "runs") {
    return `
      <section class="metrics">
        <article><span>最近运行</span><strong>${scheduledRuns.length}</strong></article>
        <article><span>成功</span><strong>${scheduledRuns.filter((run) => run.status === "success").length}</strong></article>
        <article><span>失败</span><strong>${scheduledRuns.filter((run) => run.status === "failed").length}</strong></article>
        <article><span>跳过</span><strong>${scheduledRuns.filter((run) => run.status === "skipped").length}</strong></article>
      </section>
      ${renderScheduledRunHistory()}
    `;
  }
  return `
    <section class="metrics">
      <article><span>定时任务</span><strong>${tasks.length}</strong></article>
      <article><span>启用</span><strong>${enabled}</strong></article>
      <article><span>正在执行中</span><strong>${activeScheduledTasks.length}</strong></article>
      <article><span>暂停</span><strong>${paused}</strong></article>
    </section>
    <section class="panel scheduled-runs-panel">
      <div class="panel-title"><span>SCHEDULED TASKS</span><small>${enabled} enabled</small></div>
      <div class="scheduled-task-list">
        ${tasks.map(({ bot, task }, index) => {
          const activeRun = activeScheduledTasks.find((run) => run.botId === bot.id && run.taskId === task.id);
          const running = Boolean(activeRun);
          const pending = actionPending(`scheduled-run:${bot.id}:${task.id}`);
          return `
          <article class="scheduled-task-list-row ${running || pending ? "is-running" : ""}">
            <div>
              <strong>${escapeHtml(task.name)}${running || pending ? `<span class="task-running-badge">执行中</span>` : ""}</strong>
              <small>${escapeHtml(bot.name || bot.id)} / ${task.enabled ? "启用" : "停用"} / ${escapeHtml(scheduledTaskScheduleText(task))} / ${escapeHtml(scheduledTaskTargetText(task))}</small>
              <small>投递：${escapeHtml(task.delivery.chatId || "未配置")} / 下次：${escapeHtml(task.nextRunAt ? new Date(task.nextRunAt).toLocaleString() : "未计划")} / 上次：${escapeHtml(task.lastStatus ? runStatusLabel(task.lastStatus) : "未运行")}</small>
              ${activeRun ? `<small class="task-running-line">${activeRun.trigger === "manual" ? "手动触发" : "计划触发"} / ${escapeHtml(new Date(activeRun.startedAt).toLocaleString())}</small>` : ""}
              ${(task.failureCount ?? 0) > 0 || task.retryAt || task.pausedReason ? `<small>治理：失败 ${escapeHtml(String(task.failureCount ?? 0))} 次${task.retryAt ? ` / 重试 ${escapeHtml(new Date(task.retryAt).toLocaleString())}` : ""}${task.pausedReason ? ` / 暂停：${escapeHtml(task.pausedReason)}` : ""}</small>` : ""}
            </div>
            <div class="scheduled-task-list-actions">
              <button type="button" class="ghost compact scheduled-task-observability" data-bot-id="${escapeHtml(bot.id)}" data-task-id="${escapeHtml(task.id)}">状态/日志</button>
              <button type="button" class="ghost compact run-scheduled-task" data-bot-id="${escapeHtml(bot.id)}" data-task-id="${escapeHtml(task.id)}" ${task.enabled && !running && !pending ? "" : "disabled"}>${running || pending ? "执行中" : "立即执行"}</button>
              <button type="button" class="ghost compact scheduled-edit-bot" data-bot-id="${escapeHtml(bot.id)}" data-task-id="${escapeHtml(task.id)}" data-task-index="${index}">编辑</button>
            </div>
          </article>`;
        }).join("") || `<div class="empty">当前没有定时任务。进入配置页打开 Bot 后可以新增。</div>`}
      </div>
    </section>
  `;
}

function cacheSourceLabel(sourceType: StorageStats["cacheEntries"][number]["sourceType"]): string {
  if (sourceType === "lark-message-resource") return "消息附件";
  if (sourceType === "lark-drive-export") return "云文档导出";
  return "云盘文件";
}

function cacheSourceShortLabel(sourceType: StorageStats["cacheEntries"][number]["sourceType"]): string {
  if (sourceType === "lark-message-resource") return "MSG";
  if (sourceType === "lark-drive-export") return "EXP";
  return "DRV";
}

function cacheFreshnessLabel(freshness: StorageStats["cacheEntries"][number]["freshness"]): string {
  const prefix = freshness.status === "fresh" ? "新鲜度 OK" : freshness.status === "stale" ? "可能过期" : "新鲜度未知";
  return `${prefix} / ${freshness.reason}`;
}

function larkChatTypeLabel(type: LarkChatListItem["type"]): string {
  if (type === "group") return "群聊";
  if (type === "p2p") return "私聊";
  return "未知";
}

function larkChatSessionKey(botId: string, chatId: string): string {
  return `${botId}:${chatId}`;
}

function localBotChatSessionKey(botId: string): string {
  return `${botId}:local:direct`;
}

function sessionSenderLabel(conversationKey: string): string {
  const index = conversationKey.indexOf(":");
  return index >= 0 ? conversationKey.slice(index + 1) || "unknown" : "私聊";
}

function eventLevel(event: SessionTranscriptEvent): LogEntry["level"] {
  if (event.type === "error") return "error";
  if (event.type === "reply") return "success";
  return "info";
}

function sessionEvents(detail: StorageSessionDetail): Array<SessionTranscriptEvent & { messageId: string; conversationKey: string }> {
  return detail.transcript.flatMap((turn) => {
    const events = turn.events?.length ? turn.events : [
      { time: turn.time, type: "received" as const, title: "接收消息", body: turn.user },
      { time: turn.time, type: "reply" as const, title: "最终回复", body: turn.assistant }
    ];
    return events.map((event) => ({ ...event, messageId: turn.messageId, conversationKey: detail.conversationKey }));
  });
}

function visibleChatEvents(detail: StorageSessionDetail): Array<SessionTranscriptEvent & { messageId: string; conversationKey: string }> {
  return sessionEvents(detail).filter((event) =>
    (larkChatEventFilter === "all" || event.type === larkChatEventFilter) &&
    (larkChatLevelFilter === "all" || eventLevel(event) === larkChatLevelFilter)
  );
}

function renderChatEvent(event: SessionTranscriptEvent & { messageId: string; conversationKey: string }): string {
  const level = eventLevel(event);
  return `<article class="session-event ${escapeHtml(event.type)}" data-log-level="${escapeHtml(level)}">
    <div class="session-event-head">
      <strong>${escapeHtml(event.title)}</strong>
      <time>${escapeHtml(new Date(event.time).toLocaleString())}</time>
    </div>
    <small class="session-event-meta">${escapeHtml(event.conversationKey)} / ${escapeHtml(event.messageId)} / ${escapeHtml(level)}</small>
    <pre>${escapeHtml(event.body)}</pre>
  </article>`;
}

function renderLarkChatTimeline(details: StorageSessionDetail[]): string {
  if (details.length === 0) return `<div class="empty">该对话暂未匹配到本地会话记录。只有 Bot 实际处理过的消息才会出现在这里。</div>`;
  if (larkChatTimelineMode === "merged") {
    const events = details.flatMap(sessionEvents)
      .filter((event) => (larkChatEventFilter === "all" || event.type === larkChatEventFilter) && (larkChatLevelFilter === "all" || eventLevel(event) === larkChatLevelFilter))
      .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
    return `<div class="session-timeline merged-chat-timeline">
      ${events.map(renderChatEvent).join("") || `<div class="empty">当前筛选条件下没有时间线事件。</div>`}
    </div>`;
  }
  return `<div class="chat-session-groups">
    ${details.map((detail) => {
      const events = visibleChatEvents(detail);
      return `<section class="chat-session-group">
        <div class="session-turn-head">
          <strong>${escapeHtml(sessionSenderLabel(detail.conversationKey))}</strong>
          <time>${escapeHtml(new Date(detail.updatedAt).toLocaleString())}</time>
        </div>
        <small class="session-event-meta">${escapeHtml(detail.conversationKey)} / Claude ${escapeHtml(detail.sessionId)}</small>
        ${events.map(renderChatEvent).join("") || `<div class="empty">当前筛选条件下没有该发送者的事件。</div>`}
      </section>`;
    }).join("")}
  </div>`;
}

function renderLarkChatPanel(selectedBot: BotConfig | undefined): string {
  if (!selectedBot) return `<div class="empty">请先配置机器人。</div>`;
  if ((selectedBot.provider ?? "lark") !== "lark") return `<div class="empty">当前只支持飞书 Bot 的对话列表诊断。</div>`;
  if (!botCanViewLarkChatList(selectedBot)) {
    return `<div class="empty">该 Bot 未授权“飞书对话列表诊断”。请到 Bot 编辑弹窗的“能力”分组中显式勾选后再使用。</div>`;
  }
  const status = larkChatListStatus[selectedBot.id];
  const chats = status?.result?.chats ?? [];
  const selected = selectedLarkChat?.botId === selectedBot.id
    ? chats.find((chat) => chat.chatId === selectedLarkChat?.chatId)
    : undefined;
  const details = selected ? larkChatSessionDetails[larkChatSessionKey(selectedBot.id, selected.chatId)] ?? [] : [];
  return `
    <div class="lark-chat-console">
      <div class="run-history-toolbar">
        <button type="button" class="ghost" id="refresh-lark-chat-list" ${pendingAttr(`lark-chat-list:${selectedBot.id}`)}>${actionPending(`lark-chat-list:${selectedBot.id}`) ? "获取中" : "刷新对话列表"}</button>
        <small>${status ? escapeHtml(status.text) : "使用 bot 身份调用 lark-cli im +chat-list；只展示 Bot 可见对话。"}</small>
      </div>
      <div class="lark-chat-layout">
        <div class="lark-chat-list">
          ${chats.map((chat) => `
            <button type="button" class="lark-chat-row ${selected?.chatId === chat.chatId ? "active" : ""}" data-lark-chat-id="${escapeHtml(chat.chatId)}">
              <strong>${escapeHtml(chat.name)}</strong>
              <small>${escapeHtml(larkChatTypeLabel(chat.type))} / ${escapeHtml(chat.chatId)}</small>
              <time>${escapeHtml(chat.lastMessageAt ? new Date(chat.lastMessageAt).toLocaleString() : "无最近消息时间")}</time>
            </button>`).join("") || `<div class="empty">${status ? "当前没有获取到飞书对话。" : "点击刷新后获取当前 Bot 所在对话。"}</div>`}
        </div>
        <div class="lark-chat-detail">
          ${selected ? `
            <div class="session-detail-toolbar">
              <select id="lark-chat-mode">
                <option value="grouped" ${larkChatTimelineMode === "grouped" ? "selected" : ""}>按发送者分组</option>
                <option value="merged" ${larkChatTimelineMode === "merged" ? "selected" : ""}>合并时间线</option>
              </select>
              <select id="lark-chat-event-filter">
                <option value="all" ${larkChatEventFilter === "all" ? "selected" : ""}>全部事件</option>
                <option value="received" ${larkChatEventFilter === "received" ? "selected" : ""}>接收消息</option>
                <option value="progress" ${larkChatEventFilter === "progress" ? "selected" : ""}>Agent 过程</option>
                <option value="notice" ${larkChatEventFilter === "notice" ? "selected" : ""}>提示</option>
                <option value="reply" ${larkChatEventFilter === "reply" ? "selected" : ""}>最终回复</option>
                <option value="error" ${larkChatEventFilter === "error" ? "selected" : ""}>错误</option>
              </select>
              <select id="lark-chat-level-filter">
                <option value="all" ${larkChatLevelFilter === "all" ? "selected" : ""}>全部等级</option>
                <option value="info" ${larkChatLevelFilter === "info" ? "selected" : ""}>信息</option>
                <option value="success" ${larkChatLevelFilter === "success" ? "selected" : ""}>成功</option>
                <option value="warn" ${larkChatLevelFilter === "warn" ? "selected" : ""}>警告</option>
                <option value="error" ${larkChatLevelFilter === "error" ? "selected" : ""}>错误</option>
              </select>
            </div>
            <div class="session-meta">
              <span><strong>对话</strong>${escapeHtml(selected.name)}</span>
              <span><strong>类型</strong>${escapeHtml(larkChatTypeLabel(selected.type))}</span>
              <span><strong>Chat ID</strong>${escapeHtml(selected.chatId)}</span>
              <span><strong>本地会话</strong>${details.length}</span>
            </div>
            ${renderLarkChatTimeline(details)}
          ` : `<div class="empty">选择左侧对话后，会按 chat_id 关联展示本地会话时间线。</div>`}
        </div>
      </div>
    </div>`;
}

function renderLocalBotChatPanel(selectedBot: BotConfig | undefined): string {
  if (!selectedBot) return `<div class="empty">请先配置机器人。</div>`;
  const key = localBotChatSessionKey(selectedBot.id);
  const details = localBotChatSessionDetails[key] ?? [];
  const events = details.flatMap(sessionEvents).sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const disabled = actionPending(`local-bot-chat:${selectedBot.id}`);
  return `
    <div class="local-bot-chat-console">
      <div class="session-meta">
        <span><strong>Bot</strong>${escapeHtml(selectedBot.name)}</span>
        <span><strong>通道</strong>本地直聊</span>
        <span><strong>会话键</strong>local:direct</span>
        <span><strong>历史轮次</strong>${details.reduce((sum, detail) => sum + detail.transcript.length, 0)}</span>
      </div>
      <div class="local-bot-chat-messages">
        ${events.map(renderChatEvent).join("") || `<div class="empty">还没有本地直聊记录。可以输入问题，也可以附加图片、PDF、Office、CSV 或文本文件，让该 Bot 按真实消息资源链路处理。</div>`}
      </div>
      <form class="local-bot-chat-form">
        <div class="local-bot-chat-attachments">
          ${localBotChatAttachments.map((attachment, index) => `
            <button type="button" class="local-attachment-chip" data-remove-local-attachment="${index}" title="${escapeHtml(attachment.name || "本地附件")}">
              <span>${attachment.type === "image" ? "IMG" : "FILE"}</span>${escapeHtml(attachment.name || attachment.path.split(/[\\/]/).pop() || "attachment")}
            </button>`).join("") || `<small>支持图片、PDF、Office、CSV、文本和 JSON 等本地附件</small>`}
        </div>
        <div class="local-bot-chat-composer">
          <button type="button" class="ghost local-chat-attach" ${disabled ? "disabled" : ""}>附件</button>
          <textarea id="local-bot-chat-input" rows="3" placeholder="在本地直接问这个机器人；Enter 发送，Shift+Enter 换行" ${disabled ? "disabled" : ""}></textarea>
          <button type="submit" class="primary" ${disabled ? "disabled" : ""}>${disabled ? "发送中" : "发送"}</button>
        </div>
      </form>
    </div>`;
}

function renderLocalBotChatModal(): string {
  const bot = snapshot.config.bots.find((item) => item.id === localBotChatModalBotId);
  return `
    <div class="modal-backdrop local-chat-backdrop" data-close-local-chat="true">
      <section class="local-chat-modal" role="dialog" aria-modal="true" aria-label="本地直聊">
        <header class="local-chat-modal-head">
          <div>
            <p class="eyebrow">LOCAL BOT CHANNEL</p>
            <h2>${bot ? `${escapeHtml(bot.name)} 的本地直聊` : "本地直聊"}</h2>
          </div>
          <button type="button" class="ghost compact close-local-chat">关闭</button>
        </header>
        ${renderLocalBotChatPanel(bot)}
      </section>
    </div>`;
}

function botVisualSeed(botId: string): number {
  return [...botId].reduce((sum, char, index) => sum + char.charCodeAt(0) * (index + 7), 17);
}

function botRecentLogs(botId: string, count = 5): LogEntry[] {
  return logs.filter((entry) => entry.botId === botId).slice(-count).reverse();
}

function botActivitySummary(bot: BotConfig): string {
  const activeScheduled = snapshot.activeScheduledTasks.find((task) => task.botId === bot.id);
  if (activeScheduled) return `定时任务：${activeScheduled.taskName}`;
  const recent = botRecentLogs(bot.id, 1)[0];
  if (!recent) return snapshot.connectedBotIds.includes(bot.id) ? "监听中，等待新消息" : "休眠中";
  if (/Agent 工作过程|Browser Agent|命令|资源准备|正在|收到/.test(recent.message)) {
    return recent.detail || recent.message;
  }
  return recent.message;
}

function botVisualState(bot: BotConfig): { state: "blocked" | "sleeping" | "idle" | "busy" | "queued" | "error"; label: string; detail: string } {
  if (!botCanStart(bot) && !snapshot.runningBotIds.includes(bot.id)) {
    return { state: "blocked", label: "待配置", detail: botStartBlockReason(bot) };
  }
  if (!snapshot.runningBotIds.includes(bot.id)) {
    return { state: "sleeping", label: "休眠", detail: "监听未启动" };
  }
  const recent = botRecentLogs(bot.id, 1)[0];
  const activeScheduled = snapshot.activeScheduledTasks.some((task) => task.botId === bot.id);
  if (recent?.level === "error") return { state: "error", label: "异常", detail: recent.message };
  if (activeScheduled || /Agent 工作过程|Browser Agent|命令执行|资源准备|收到.*消息|正在/.test(recent?.message ?? "")) {
    return { state: "busy", label: "忙碌", detail: botActivitySummary(bot) };
  }
  return { state: snapshot.connectedBotIds.includes(bot.id) ? "idle" : "sleeping", label: snapshot.connectedBotIds.includes(bot.id) ? "空闲" : "连接中", detail: botActivitySummary(bot) };
}

function botWorkflowHud(bot: BotConfig): string {
  const visual = botVisualState(bot);
  const recent = botRecentLogs(bot.id, 3);
  const capabilities = bot.capabilityRefs?.filter((ref) => ref.enabled).length ?? 0;
  return `
    <div class="office-hud">
      <div class="office-hud-head">
        <strong>${escapeHtml(bot.name)}</strong>
        <span>${escapeHtml(visual.label)}</span>
      </div>
      <div class="office-hud-grid">
        <small>Provider</small><b>${escapeHtml(imProviderLabel(bot.provider ?? "lark"))}</b>
        <small>Skills</small><b>${bot.skillNames.length}</b>
        <small>能力</small><b>${capabilities}</b>
        <small>任务</small><b>${escapeHtml(visual.detail)}</b>
      </div>
      <div class="office-hud-flow">
        ${recent.map((entry) => `<article class="${escapeHtml(entry.level)}"><span>${escapeHtml(entry.message)}</span><small>${escapeHtml(entry.detail || new Date(entry.time).toLocaleTimeString())}</small></article>`).join("") || `<article><span>暂无近期工作流事件</span><small>等待 Runtime 记录新日志</small></article>`}
      </div>
      <div class="office-hud-actions">
        <button type="button" class="ghost compact bot-logs" data-id="${escapeHtml(bot.id)}">日志</button>
        <button type="button" class="ghost compact bot-local-chat" data-id="${escapeHtml(bot.id)}">本地直聊</button>
        <button type="button" class="ghost compact bot-chats" data-id="${escapeHtml(bot.id)}">飞书对话</button>
        ${snapshot.runningBotIds.includes(bot.id)
          ? `<button type="button" class="danger compact bot-stop" data-id="${escapeHtml(bot.id)}">停止</button>`
          : `<button type="button" class="primary compact bot-start" data-id="${escapeHtml(bot.id)}" ${botCanStart(bot) ? "" : "disabled"}>启动</button>`}
      </div>
    </div>`;
}

type OfficePhaserBot = {
  bot: BotConfig;
  visual: ReturnType<typeof botVisualState>;
  seed: number;
  hue: number;
  homeX: number;
  homeY: number;
  destinationKey: string;
  x: number;
  y: number;
  moving?: boolean;
  carryingTask?: boolean;
  entering?: boolean;
  currentRouteKey?: string;
  routeLine?: Phaser.GameObjects.Graphics;
  destinationMarker?: Phaser.GameObjects.Graphics;
  trail?: Phaser.GameObjects.Graphics;
  unit?: Phaser.GameObjects.Container;
  sprite?: Phaser.GameObjects.Container;
  taskCrate?: Phaser.GameObjects.Container;
  body?: Phaser.GameObjects.Graphics;
  ring?: Phaser.GameObjects.Graphics;
  signal?: Phaser.GameObjects.Graphics;
  bubble?: Phaser.GameObjects.Container;
  label?: Phaser.GameObjects.Text;
  pickupFx?: Phaser.GameObjects.Graphics;
  pickupGhostCrate?: Phaser.GameObjects.Container;
  slotIndex?: number;
};

type OfficePoint = { x: number; y: number };
type OfficeVisualState = ReturnType<typeof botVisualState>["state"];
type OfficeTaskCourier = {
  id: string;
  label: string;
  kind: "inbound" | "active" | "exception";
  targetBotId?: string;
  unit?: Phaser.GameObjects.Container;
  routeLine?: Phaser.GameObjects.Graphics;
};
type OfficeNavNodeKey =
  | "entry"
  | "pickup-west"
  | "pickup"
  | "pickup-east"
  | "queue-bottom"
  | "queue-low"
  | "queue-mid"
  | "queue-high"
  | "queue-top"
  | "active-door"
  | "active-hub"
  | "active-left"
  | "active-top"
  | "active-right"
  | "rest-door"
  | "rest-hub"
  | "rest-low"
  | "rest-high"
  | "alert-door"
  | "alert-hub"
  | "alert-low"
  | "alert-high";

const officeNavNodes: Record<OfficeNavNodeKey, OfficePoint> = {
  entry: { x: 196, y: 844 },
  "pickup-west": { x: 362, y: 844 },
  pickup: { x: 682, y: 738 },
  "pickup-east": { x: 682, y: 604 },
  "queue-bottom": { x: 362, y: 604 },
  "queue-low": { x: 682, y: 604 },
  "queue-mid": { x: 926, y: 604 },
  "queue-high": { x: 1032, y: 604 },
  "queue-top": { x: 1032, y: 390 },
  "active-door": { x: 692, y: 308 },
  "active-hub": { x: 692, y: 604 },
  "active-left": { x: 190, y: 448 },
  "active-top": { x: 430, y: 224 },
  "active-right": { x: 560, y: 448 },
  "rest-door": { x: 1032, y: 604 },
  "rest-hub": { x: 1032, y: 700 },
  "rest-low": { x: 1240, y: 778 },
  "rest-high": { x: 1470, y: 650 },
  "alert-door": { x: 1138, y: 390 },
  "alert-hub": { x: 1215, y: 390 },
  "alert-low": { x: 1220, y: 500 },
  "alert-high": { x: 1430, y: 222 }
};

const officeRobotMoveSpeed = 210;
const officeTaskMoveSpeed = 175;

function disposeOfficeAnimation(): void {
  officeAnimationRuntime?.dispose();
  officeAnimationRuntime = null;
}

function statusColor(state: OfficeVisualState | "moving"): number {
  if (state === "moving") return 0x7ffde8;
  if (state === "busy") return 0xf0bd58;
  if (state === "queued") return 0x78a8ff;
  if (state === "error") return 0xff6b75;
  if (state === "sleeping") return 0x8aa0b8;
  if (state === "blocked") return 0x9aa09c;
  return 0x68d19b;
}

function officeBotHomePosition(visual: ReturnType<typeof botVisualState>, index: number): { x: number; y: number; key: string } {
  const activeWorkSlots = [
    { x: 195, y: 462 },
    { x: 430, y: 462 },
    { x: 560, y: 462 },
    { x: 195, y: 302 },
    { x: 430, y: 302 },
    { x: 560, y: 302 }
  ];
  const restSlots = [
    { x: 1190, y: 630 },
    { x: 1320, y: 630 },
    { x: 1450, y: 630 },
    { x: 1560, y: 630 },
    { x: 1190, y: 780 },
    { x: 1320, y: 780 },
    { x: 1450, y: 780 },
    { x: 1560, y: 780 }
  ];
  if (visual.state === "error") return { ...restSlots[index % restSlots.length], key: "rest-error" };
  if (visual.state === "sleeping" || visual.state === "blocked") return { ...restSlots[index % restSlots.length], key: "rest" };
  if (visual.state === "busy") return { ...activeWorkSlots[index % activeWorkSlots.length], key: "active-work" };
  return { ...restSlots[index % restSlots.length], key: "rest" };
}

function createOfficePhaserBot(bot: BotConfig, visual: ReturnType<typeof botVisualState>, seed: number, index: number, enterFromDoor = false): OfficePhaserBot {
  const hue = seed % 360;
  const home = officeBotHomePosition(visual, index);
  const remembered = officeBotMotionMemory.get(bot.id);
  const rememberedUsable = remembered && remembered.x >= 90 && remembered.x <= 1585 && remembered.y >= 105 && remembered.y <= 850;
  return {
    bot,
    visual,
    seed,
    hue,
    homeX: home.x,
    homeY: home.y,
    destinationKey: home.key,
    x: enterFromDoor ? officeNavNodes.entry.x : rememberedUsable ? remembered.x : home.x,
    y: enterFromDoor ? officeNavNodes.entry.y : rememberedUsable ? remembered.y : home.y,
    entering: enterFromDoor,
    slotIndex: index
  };
}

function officeBotDisplayState(item: OfficePhaserBot): OfficeVisualState | "moving" {
  return item.moving ? "moving" : item.visual.state;
}

function officeBotDisplayLabel(item: OfficePhaserBot): string {
  if (item.moving && item.entering) return "启动自检中";
  return item.moving ? "移动中" : item.visual.label;
}

function officeBotDisplayDetail(item: OfficePhaserBot): string {
  if (!item.moving) return item.visual.detail;
  if (item.entering) return "启动后从 Bot Entry 进入 Rest Bay 完成自检";
  const zone = item.destinationKey === "rest"
    ? "Rest 休眠区"
    : item.destinationKey === "rest-error"
      ? "Exception 异常投递后返回 Rest"
      : "Active Work 工作区";
  if (item.destinationKey.startsWith("active")) return `收到对话任务，前往任务堆放区取箱，再进入 ${zone}`;
  if (item.destinationKey === "rest-error") return "异常任务先送入 Exception 区，机器人红灯返回 Rest";
  return `沿固定通道前往 ${zone}`;
}

function officeBotSpriteScale(state: OfficeVisualState | "moving"): number {
  if (state === "moving") return .085;
  if (state === "sleeping" || state === "blocked") return .088;
  if (state === "busy") return .085;
  return .082;
}

function officeBubbleDefaultVisible(state: OfficeVisualState | "moving"): boolean {
  if (state === "moving") return false;
  return state === "busy" || state === "error";
}

function officeAnimationBots(bots: BotConfig[]): BotConfig[] {
  return bots.filter((bot) => snapshot.runningBotIds.includes(bot.id));
}

function officeTaskCouriers(): OfficeTaskCourier[] {
  const queued = Array.from({ length: Math.min(snapshot.queuedTasks ?? 0, 4) }, (_, index) => ({
    id: `queued:${index}`,
    label: index === 0 ? "新对话进入" : `等待任务 ${index + 1}`,
    kind: "inbound" as const
  }));
  return queued;
}

function createOfficePhaserScene(parent: HTMLElement, bots: BotConfig[]): { dispose: () => void; refresh: (bots: BotConfig[]) => void } {
  const mediaReduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const phaserBots = officeAnimationBots(bots).map((bot, index) => createOfficePhaserBot(
    bot,
    botVisualState(bot),
    botVisualSeed(bot.id),
    index,
    !officeBotMotionMemory.has(bot.id)
  ));
  let game: Phaser.Game | null = null;

  class OfficeScene extends Phaser.Scene {
    private worldWidth = 1672;
    private worldHeight = 941;
    private botItems = phaserBots;
    private taskCouriers: OfficeTaskCourier[] = [];
    private pulse = 0;
    // The floor has one shared service lane. Reserving its entrance keeps bots from
    // clipping through each other or overtaking during snapshot-driven transitions.
    private serviceLaneAvailableAt = 0;

    constructor() {
      super("qft-office-runtime");
    }

    preload(): void {
      this.load.image("qft-office-sandbox-base", officeSandboxBaseUrl);
      this.load.image("qft-office-robot-idle", officeRobotIdleUrl);
      this.load.image("qft-office-task-crate", officeTaskCrateUrl);
    }

    create(): void {
      this.cameras.main.setBackgroundColor("#0d1114");
      this.drawOpsFloor();
      this.createAmbientLight();
      this.refreshTaskCouriers();
      this.botItems.forEach((item) => this.createBot(item));
      this.botItems.forEach((item) => this.moveBotToHome(item, false));
      this.scale.on(Phaser.Scale.Events.RESIZE, this.fitCamera, this);
      this.fitCamera();
    }

    update(time: number): void {
      if (mediaReduceMotion.matches) return;
      this.pulse = time / 1000;
      for (const item of this.botItems) {
        if (!item.unit) continue;
        const phase = this.pulse + item.seed * .017;
        if (item.moving) {
          item.ring?.setRotation(this.pulse * .12 + item.seed * .01);
          item.sprite?.setY(-12);
          const baseScale = officeBotSpriteScale("moving");
          item.sprite?.setScale((item.sprite?.scaleX ?? baseScale) < 0 ? -baseScale : baseScale, baseScale);
          item.signal?.setAlpha(.7 + Math.sin(phase * 5.6) * .09);
          item.trail?.setAlpha(.22 + Math.sin(phase * 6.4) * .08);
          item.taskCrate?.setVisible(Boolean(item.carryingTask));
          item.taskCrate?.setY(26);
          item.unit.setDepth(20 + item.unit.y / 10);
          officeBotMotionMemory.set(item.bot.id, { x: item.unit.x, y: item.unit.y, state: item.visual.state });
          continue;
        }
        item.taskCrate?.setVisible(false);
        if (item.visual.state === "busy") {
          item.unit.x = item.homeX;
          item.unit.y = item.homeY;
          item.unit.rotation = Math.sin(phase * 1.1) * .006;
          item.sprite?.setY(-12);
          item.taskCrate?.setY(24);
          item.signal?.setAlpha(.68 + Math.sin(phase * 1.25) * .08);
          item.signal?.setScale(1 + Math.sin(phase * 1.2) * .04);
        } else if (item.visual.state === "idle") {
          item.unit.x = item.homeX;
          item.unit.y = item.homeY;
          item.unit.rotation = Math.sin(phase * .24) * .004;
          item.sprite?.setY(-12);
        } else if (item.visual.state === "queued") {
          item.unit.y = item.homeY;
          item.sprite?.setY(-12);
          item.signal?.setScale(1 + Math.sin(phase * .95) * .05);
          item.signal?.setAlpha(.68 + Math.sin(phase * .9) * .07);
        } else if (item.visual.state === "error") {
          item.unit.x = item.homeX;
          item.unit.y = item.homeY;
          item.unit.rotation = Math.sin(phase * 1.4) * .018;
          item.sprite?.setY(-12);
          item.signal?.setAlpha(.55 + Math.sin(phase * 7.5) * .28);
          item.ring?.setAlpha(.46 + Math.sin(phase * 7.5) * .24);
          item.unit.setAlpha(1);
        } else if (item.visual.state === "sleeping") {
          item.unit.rotation = Math.sin(phase * .45) * .004;
          item.sprite?.setY(-12);
          item.signal?.setAlpha(.42 + Math.sin(phase * .75) * .08);
          item.unit.setAlpha(1);
        } else {
          item.unit.setAlpha(1);
        }
        item.ring?.setRotation(this.pulse * .06 + item.seed * .01);
        item.unit.setDepth(20 + item.unit.y / 10);
        officeBotMotionMemory.set(item.bot.id, { x: item.unit.x, y: item.unit.y, state: item.visual.state });
      }
    }

    private createAmbientLight(): void {
      const glow = this.add.graphics();
      glow.setDepth(2);
      glow.fillGradientStyle(0x52f2dd, 0xffca54, 0x52f2dd, 0xff4855, .035, .035, .02, .025);
      glow.fillRect(0, 0, this.worldWidth, this.worldHeight);
    }

    private drawOpsFloor(): void {
      this.add.image(0, 0, "qft-office-sandbox-base")
        .setOrigin(0, 0)
        .setDisplaySize(this.worldWidth, this.worldHeight)
        .setDepth(0);
      this.drawTextureVignette();
      this.drawNavLanes();
    }

    private drawTextureVignette(): void {
      const shade = this.add.graphics();
      shade.setDepth(1);
      shade.fillGradientStyle(0x031015, 0x031015, 0x031015, 0x031015, .22, .08, .1, .2);
      shade.fillRoundedRect(0, 0, this.worldWidth, this.worldHeight, 20);
      shade.lineStyle(8, 0x7a858b, .42);
      shade.strokeRoundedRect(60, 58, 1552, 830, 28);
      shade.lineStyle(2, 0xb4c3c8, .14);
      shade.strokeRoundedRect(82, 80, 1508, 786, 20);
    }

    private drawTextureLabels(): void {
      const labels = [
        { x: 137, y: 145, text: "WORK AREA", color: "#ffd66f", shadow: "#f0bd58", size: 30 },
        { x: 1165, y: 145, text: "EXCEPTION", color: "#ff838a", shadow: "#ff4d58", size: 32 },
        { x: 1195, y: 540, text: "REST BAY", color: "#76ffef", shadow: "#31f2cf", size: 34 },
        { x: 126, y: 826, text: "BOT ENTRY", color: "#76ffef", shadow: "#31f2cf", size: 26 },
        { x: 306, y: 826, text: "TASK INLET", color: "#76ffef", shadow: "#31f2cf", size: 22 },
        { x: 464, y: 812, text: "TASK DEPOT", color: "#ffd66f", shadow: "#f0bd58", size: 22 }
      ];
      for (const label of labels) {
        this.add.text(label.x, label.y, label.text, {
          fontFamily: "Menlo, monospace",
          fontSize: `${label.size}px`,
          fontStyle: "900",
          color: label.color
        }).setDepth(5).setShadow(0, 0, label.shadow, 12, true, true);
      }
    }

    private drawConceptZones(): void {
      const zones = [
        { title: "WORK AREA", sub: "机器人领取任务后在这里工作", x: 112, y: 108, w: 770, h: 560, fill: 0x1c2426, line: 0xf0bd58, text: "#ffe2a0" },
        { title: "EXCEPTION", sub: "异常任务箱投递区", x: 1140, y: 92, w: 420, h: 340, fill: 0x26090d, line: 0xff4d58, text: "#ff9da4" },
        { title: "REST BAY", sub: "启动自检 / 空闲等待 / 异常返回", x: 1140, y: 480, w: 420, h: 360, fill: 0x0c2b28, line: 0x31f2cf, text: "#8afff1" },
        { title: "BOT ENTRY", sub: "启动后从门口进入", x: 108, y: 706, w: 190, h: 150, fill: 0x081f22, line: 0x31f2cf, text: "#8afff1" },
        { title: "TASK INLET", sub: "对话任务箱进入", x: 318, y: 760, w: 160, h: 96, fill: 0x082225, line: 0x31f2cf, text: "#8afff1" },
        { title: "TASK DEPOT", sub: "统一堆放 / 机器人领取", x: 500, y: 714, w: 250, h: 130, fill: 0x30220f, line: 0xf0bd58, text: "#ffe2a0" }
      ];
      zones.forEach((zone) => {
        const panel = this.add.graphics();
        panel.setDepth(1.5);
        panel.fillStyle(zone.fill, .26);
        panel.fillRoundedRect(zone.x, zone.y, zone.w, zone.h, 18);
        panel.lineStyle(4, zone.line, .46);
        panel.strokeRoundedRect(zone.x, zone.y, zone.w, zone.h, 18);
        panel.lineStyle(1, zone.line, .22);
        panel.strokeRoundedRect(zone.x + 12, zone.y + 12, zone.w - 24, zone.h - 24, 12);
        this.add.text(zone.x + 18, zone.y + 16, zone.title, {
          fontFamily: "Menlo, monospace",
          fontSize: "17px",
          fontStyle: "900",
          color: zone.text
        }).setDepth(4).setShadow(0, 0, `#${zone.line.toString(16).padStart(6, "0")}`, 10, true, true);
        this.add.text(zone.x + 18, zone.y + 42, zone.sub, {
          fontFamily: "Avenir Next, PingFang SC, sans-serif",
          fontSize: "12px",
          fontStyle: "700",
          color: "rgba(233,248,245,.82)"
        }).setDepth(4);
      });
    }

    private drawShell(): void {
      const floor = this.add.graphics();
      floor.setDepth(0);
      floor.fillGradientStyle(0x162023, 0x101719, 0x273137, 0x1b2529, 1);
      floor.fillRoundedRect(60, 58, 1552, 830, 28);
      floor.lineStyle(10, 0x5d6870, .9);
      floor.strokeRoundedRect(60, 58, 1552, 830, 28);
      floor.lineStyle(2, 0x9fb0b6, .18);
      floor.strokeRoundedRect(82, 80, 1508, 786, 20);
      floor.lineStyle(1, 0x657177, .16);
      for (let x = 120; x <= 1540; x += 60) floor.lineBetween(x, 100, x, 850);
      for (let y = 120; y <= 820; y += 60) floor.lineBetween(100, y, 1570, y);
      floor.fillStyle(0x050809, .72);
      floor.fillRect(875, 90, 38, 760);
      floor.fillRect(1050, 90, 38, 760);
      floor.fillStyle(0x718089, .82);
      floor.fillRect(890, 125, 8, 690);
      floor.fillRect(1064, 125, 8, 690);
    }

    private drawRoom(title: string, x: number, y: number, width: number, height: number, fill: number, line: number, text: number): void {
      const room = this.add.graphics();
      room.setDepth(1);
      room.fillStyle(fill, .92);
      room.fillRoundedRect(x, y, width, height, 22);
      room.lineStyle(5, line, .72);
      room.strokeRoundedRect(x, y, width, height, 22);
      room.lineStyle(2, line, .28);
      room.strokeRoundedRect(x + 15, y + 15, width - 30, height - 30, 14);
      this.add.text(x + 26, y + 24, title, {
        fontFamily: "Menlo, monospace",
        fontSize: "30px",
        fontStyle: "900",
        color: `#${text.toString(16).padStart(6, "0")}`
      }).setDepth(2).setShadow(0, 0, `#${line.toString(16).padStart(6, "0")}`, 12, true, true);
    }

    private drawNavLanes(): void {
      this.drawLane([officeNavNodes["queue-bottom"], officeNavNodes["queue-low"], officeNavNodes["queue-mid"], officeNavNodes["queue-high"]], 0x31f2cf, .34);
      this.drawLane([officeNavNodes["queue-low"], officeNavNodes.pickup], 0x31f2cf, .18);
      this.drawLane([officeNavNodes.entry, officeNavNodes["pickup-west"], { x: officeNavNodes["pickup-west"].x, y: officeNavNodes["queue-bottom"].y }, officeNavNodes["queue-bottom"]], 0x31f2cf, .14);
      this.drawLane([officeNavNodes["active-door"], officeNavNodes["active-hub"], { x: officeNavNodes["active-left"].x, y: officeNavNodes["active-hub"].y }, officeNavNodes["active-left"]], 0xf0bd58, .28);
      this.drawLane([officeNavNodes["active-hub"], { x: officeNavNodes["active-top"].x, y: officeNavNodes["active-hub"].y }, officeNavNodes["active-top"]], 0xf0bd58, .22);
      this.drawLane([officeNavNodes["active-hub"], { x: officeNavNodes["active-right"].x, y: officeNavNodes["active-hub"].y }, officeNavNodes["active-right"]], 0xf0bd58, .22);
      this.drawLane([officeNavNodes["rest-door"], officeNavNodes["rest-hub"], officeNavNodes["rest-low"]], 0x31f2cf, .28);
      this.drawLane([officeNavNodes["rest-hub"], officeNavNodes["rest-high"]], 0x31f2cf, .22);
      this.drawLane([officeNavNodes["alert-door"], officeNavNodes["alert-hub"], officeNavNodes["alert-low"]], 0xff4d58, .28);
      this.drawLane([officeNavNodes["alert-hub"], officeNavNodes["alert-high"]], 0xff4d58, .22);
    }

    private drawLane(points: OfficePoint[], color: number, alpha: number): void {
      const route = this.compactRoute(points);
      const lane = this.add.graphics();
      lane.setDepth(2);
      lane.lineStyle(34, color, .05 * alpha);
      this.strokePath(lane, route);
      lane.lineStyle(18, color, .07 * alpha);
      this.strokePath(lane, route);
      lane.lineStyle(4, color, .34 * alpha);
      this.strokePath(lane, route);
      for (let index = 1; index < route.length; index += 2) {
        this.drawPathArrow(route[index - 1], route[index], color, alpha);
      }
    }

    private drawTaskPickup(): void {
      const pickup = this.add.graphics();
      pickup.setDepth(3);
      pickup.fillStyle(0x4c371b, .98);
      pickup.fillRoundedRect(425, 708, 190, 92, 16);
      pickup.lineStyle(4, 0xf0bd58, .86);
      pickup.strokeRoundedRect(425, 708, 190, 92, 16);
      pickup.fillStyle(0x13231f, .92);
      pickup.fillRoundedRect(477, 728, 86, 28, 6);
      pickup.fillStyle(0x31f2cf, .72);
      pickup.fillRect(492, 738, 56, 6);
      this.add.text(442, 812, "TASK PICKUP", {
        fontFamily: "Menlo, monospace",
        fontSize: "22px",
        fontStyle: "900",
        color: "#ffd66f"
      }).setDepth(4).setShadow(0, 0, "#f0bd58", 12, true, true);
    }

    private drawEntryGate(): void {
      const gate = this.add.graphics();
      gate.setDepth(3);
      gate.fillStyle(0x10181c, .98);
      gate.fillRoundedRect(105, 700, 160, 120, 18);
      gate.lineStyle(5, 0x31f2cf, .78);
      gate.strokeRoundedRect(105, 700, 160, 120, 18);
      gate.fillStyle(0x1b282e, .95);
      gate.fillRoundedRect(143, 726, 84, 52, 8);
      gate.lineStyle(6, 0x31f2cf, .78);
      gate.lineBetween(185, 731, 185, 773);
      this.add.text(126, 826, "ENTRY", {
        fontFamily: "Menlo, monospace",
        fontSize: "24px",
        fontStyle: "900",
        color: "#76ffef"
      }).setDepth(4).setShadow(0, 0, "#31f2cf", 12, true, true);
    }

    private drawQueueLane(): void {
      const queue = this.add.graphics();
      queue.setDepth(3);
      queue.fillStyle(0x0e2428, .82);
      queue.fillRoundedRect(925, 270, 90, 520, 18);
      queue.lineStyle(3, 0x31f2cf, .58);
      queue.strokeRoundedRect(925, 270, 90, 520, 18);
      this.add.text(928, 492, "QUEUE", {
        fontFamily: "Menlo, monospace",
        fontSize: "24px",
        fontStyle: "900",
        color: "#76ffef"
      }).setDepth(4).setShadow(0, 0, "#31f2cf", 12, true, true);
    }

    private drawActiveDesks(): void {
      [
        { x: 280, y: 292, w: 145 },
        { x: 520, y: 292, w: 145 },
        { x: 720, y: 292, w: 145 },
        { x: 300, y: 512, w: 155 },
        { x: 560, y: 512, w: 155 },
        { x: 760, y: 512, w: 145 }
      ].forEach((desk) => this.drawDesk(desk.x, desk.y, desk.w, 0xf0bd58));
    }

    private drawDesk(x: number, y: number, width: number, color: number): void {
      const desk = this.add.graphics();
      desk.setDepth(4);
      desk.fillStyle(0x30383c, .98);
      desk.fillRoundedRect(x - width / 2, y - 30, width, 70, 10);
      desk.lineStyle(2, color, .5);
      desk.strokeRoundedRect(x - width / 2, y - 30, width, 70, 10);
      desk.fillStyle(0x10171a, .94);
      desk.fillRoundedRect(x - 42, y - 20, 84, 30, 5);
      desk.fillStyle(color, .72);
      desk.fillRect(x - 30, y - 8, 60, 5);
      desk.fillStyle(0x6a787c, .66);
      desk.fillCircle(x + width / 2 - 20, y - 6, 9);
    }

    private drawAlertStations(): void {
      [
        { x: 1245, y: 208 },
        { x: 1415, y: 208 },
        { x: 1245, y: 350 },
        { x: 1415, y: 350 }
      ].forEach((desk) => this.drawDesk(desk.x, desk.y, 120, 0xff4d58));
      const panel = this.add.graphics();
      panel.setDepth(4);
      panel.fillStyle(0x1b090b, .9);
      panel.fillRoundedRect(1280, 142, 230, 54, 10);
      panel.lineStyle(2, 0xff4d58, .72);
      panel.strokeRoundedRect(1280, 142, 230, 54, 10);
      panel.fillStyle(0xff4d58, .82);
      panel.fillTriangle(1320, 152, 1300, 184, 1340, 184);
    }

    private drawNodeLights(): void {
      const dots = this.add.graphics();
      dots.setDepth(5);
      for (const [key, point] of Object.entries(officeNavNodes) as Array<[OfficeNavNodeKey, OfficePoint]>) {
        const color = key.startsWith("alert") ? 0xff4d58 : key.startsWith("active") ? 0xf0bd58 : 0x31f2cf;
        dots.fillStyle(color, .78);
        dots.fillCircle(point.x, point.y, 4);
      }
    }

    private createTaskCourierUnit(courier: OfficeTaskCourier, index: number): Phaser.GameObjects.Container {
      const origin = courier.kind === "exception"
        ? { x: officeNavNodes.pickup.x + 22, y: officeNavNodes.pickup.y - 30 }
        : { x: officeNavNodes["pickup-west"].x - 22, y: officeNavNodes["pickup-west"].y };
      const unit = this.add.container(origin.x, origin.y);
      const body = this.add.graphics();
      const accent = courier.kind === "exception" ? 0xff4d58 : courier.kind === "active" ? 0xf0bd58 : 0x31f2cf;
      body.fillStyle(0x0a1114, .42);
      body.fillEllipse(0, 24, 58, 16);
      const crate = this.createTaskCrate();
      crate.setPosition(0, 0);
      crate.setScale(courier.kind === "exception" ? .82 : .76);
      const scan = this.add.graphics();
      scan.lineStyle(2, accent, .65);
      scan.strokeRoundedRect(-29, -23, 58, 46, 8);
      scan.lineStyle(1, accent, .28);
      scan.strokeRoundedRect(-38, -30, 76, 60, 10);
      unit.add([body, crate, scan]);
      unit.setDepth(16 + index);
      return unit;
    }

    private taskCourierDestination(courier: OfficeTaskCourier, index: number): OfficePoint {
      if (courier.kind === "exception") {
        return { x: officeNavNodes["alert-hub"].x + 38 + (index % 2) * 42, y: officeNavNodes["alert-hub"].y + 42 + Math.floor(index / 2) * 34 };
      }
      const depotTargets = [
        { x: officeNavNodes.pickup.x - 48, y: officeNavNodes.pickup.y - 72 },
        { x: officeNavNodes.pickup.x, y: officeNavNodes.pickup.y - 72 },
        { x: officeNavNodes.pickup.x + 48, y: officeNavNodes.pickup.y - 72 },
        { x: officeNavNodes.pickup.x - 24, y: officeNavNodes.pickup.y - 112 },
        { x: officeNavNodes.pickup.x + 24, y: officeNavNodes.pickup.y - 112 },
        { x: officeNavNodes.pickup.x, y: officeNavNodes.pickup.y - 150 }
      ];
      return depotTargets[index % depotTargets.length];
    }

    private buildTaskCourierRoute(courier: OfficeTaskCourier, index: number): OfficePoint[] {
      const destination = this.taskCourierDestination(courier, index);
      const route: OfficePoint[] = courier.kind === "exception"
        ? [
          { x: officeNavNodes.pickup.x + 22, y: officeNavNodes.pickup.y - 30 },
          officeNavNodes.pickup,
          officeNavNodes["pickup-east"],
          officeNavNodes["queue-bottom"],
          officeNavNodes["queue-low"],
          officeNavNodes["queue-mid"],
          officeNavNodes["queue-high"],
          officeNavNodes["queue-top"],
          officeNavNodes["alert-door"],
          officeNavNodes["alert-hub"],
          destination
        ]
        : [
          { x: officeNavNodes.entry.x + 22, y: officeNavNodes.entry.y },
          { x: officeNavNodes["pickup-west"].x, y: officeNavNodes.entry.y },
          { x: officeNavNodes["pickup-west"].x, y: officeNavNodes.pickup.y + 12 },
          { x: officeNavNodes.pickup.x, y: officeNavNodes.pickup.y + 12 },
          destination
        ];
      return this.compactRoute(route);
    }

    private animateTaskCourier(courier: OfficeTaskCourier, index: number): void {
      if (!courier.unit) return;
      const route = this.buildTaskCourierRoute(courier, index);
      courier.routeLine?.destroy();
      const line = this.add.graphics();
      line.setDepth(6);
      const accent = courier.kind === "exception" ? 0xff4d58 : courier.kind === "active" ? 0xf0bd58 : 0x31f2cf;
      line.lineStyle(4, accent, 0);
      for (let step = 1; step < route.length; step += 1) {
        line.lineBetween(route[step - 1].x, route[step - 1].y, route[step].x, route[step].y);
      }
      courier.routeLine = line;
      let step = 1;
      const walk = () => {
        if (!courier.unit) return;
        const target = route[step];
        const segmentDistance = Phaser.Math.Distance.Between(courier.unit.x, courier.unit.y, target.x, target.y);
        this.tweens.add({
          targets: courier.unit,
          x: target.x,
          y: target.y,
          duration: Math.max(180, (segmentDistance / officeTaskMoveSpeed) * 1000),
          ease: "Linear",
          onUpdate: () => {
            if (!courier.unit) return;
            courier.unit.setDepth(16 + courier.unit.y / 12);
          },
          onComplete: () => {
            step += 1;
            if (step >= route.length) {
              courier.unit?.setPosition(route[route.length - 1].x, route[route.length - 1].y);
              return;
            }
            walk();
          }
        });
      };
      walk();
    }

    private refreshTaskCouriers(): void {
      const nextCouriers = officeTaskCouriers();
      const currentById = new Map(this.taskCouriers.map((courier) => [courier.id, courier]));
      const nextIds = new Set(nextCouriers.map((courier) => courier.id));
      for (const courier of this.taskCouriers) {
        if (nextIds.has(courier.id)) continue;
        courier.routeLine?.destroy();
        courier.unit?.destroy(true);
      }
      this.taskCouriers = nextCouriers.map((next, index) => {
        const current = currentById.get(next.id);
        if (current) {
          current.label = next.label;
          current.kind = next.kind;
          current.targetBotId = next.targetBotId;
          return current;
        }
        const courier = { ...next };
        courier.unit = this.createTaskCourierUnit(courier, index);
        this.animateTaskCourier(courier, index);
        return courier;
      });
    }

    refreshBots(nextBots: BotConfig[]): void {
      this.refreshTaskCouriers();
      const currentById = new Map(this.botItems.map((item) => [item.bot.id, item]));
      const nextItems = officeAnimationBots(nextBots).map((bot, index) => createOfficePhaserBot(
        bot,
        botVisualState(bot),
        botVisualSeed(bot.id),
        index,
        !currentById.has(bot.id) && !officeBotMotionMemory.has(bot.id)
      ));
      const nextIds = new Set(nextItems.map((item) => item.bot.id));
      for (const item of this.botItems) {
        if (nextIds.has(item.bot.id)) continue;
        item.pickupFx?.destroy();
        item.pickupGhostCrate?.destroy(true);
        item.unit?.destroy(true);
        officeBotMotionMemory.delete(item.bot.id);
      }
      this.botItems = nextItems.map((next) => {
        const current = currentById.get(next.bot.id);
        if (!current) {
          this.createBot(next);
          this.moveBotToHome(next, false);
          return next;
        }
        current.bot = next.bot;
        current.seed = next.seed;
        current.hue = next.hue;
        current.homeX = next.homeX;
        current.homeY = next.homeY;
        current.destinationKey = next.destinationKey;
        current.slotIndex = next.slotIndex;
        const stateChanged = current.visual.state !== next.visual.state;
        current.visual = next.visual;
        this.moveBotToHome(current, stateChanged);
        this.refreshBotVisual(current);
        return current;
      });
    }

    private fitCamera(): void {
      this.cameras.main.setViewport(0, 0, this.worldWidth, this.worldHeight);
      this.cameras.main.setZoom(1);
      this.cameras.main.centerOn(this.worldWidth / 2, this.worldHeight / 2);
    }

    private drawFloor(): void {
      const floor = this.add.graphics();
      floor.fillGradientStyle(0x1b2527, 0x172022, 0x30383a, 0x262f31, 1);
      floor.fillRoundedRect(28, 30, this.worldWidth - 56, this.worldHeight - 60, 26);
      floor.lineStyle(9, 0x56616a, .92);
      floor.strokeRoundedRect(28, 30, this.worldWidth - 56, this.worldHeight - 60, 26);
      floor.lineStyle(3, 0x96a1a5, .22);
      floor.strokeRoundedRect(48, 50, this.worldWidth - 96, this.worldHeight - 100, 18);
      floor.lineStyle(1, 0x5f696c, .22);
      for (let x = 78; x < this.worldWidth - 78; x += 54) floor.lineBetween(x, 76, x, this.worldHeight - 72);
      for (let y = 78; y < this.worldHeight - 78; y += 54) floor.lineBetween(76, y, this.worldWidth - 76, y);
      const glow = this.add.graphics();
      glow.fillStyle(0x27f1d0, .08);
      glow.fillCircle(590, 410, 300);
      glow.fillStyle(0xff453f, .08);
      glow.fillCircle(1070, 180, 200);
      this.drawWalls();
    }

    private drawWalls(): void {
      const walls = this.add.graphics();
      walls.fillStyle(0x11191c, .95);
      walls.fillRoundedRect(44, 48, 1186, 34, 12);
      walls.fillRoundedRect(44, 636, 1186, 34, 12);
      walls.fillRoundedRect(44, 48, 34, 588, 12);
      walls.fillRoundedRect(1196, 48, 34, 588, 12);
      walls.fillRoundedRect(738, 70, 30, 560, 10);
      walls.fillRoundedRect(768, 306, 426, 28, 10);
      walls.lineStyle(2, 0xaec6ca, .18);
      walls.lineBetween(54, 86, 1188, 86);
      walls.lineBetween(78, 628, 1188, 628);
      walls.lineStyle(8, 0x27f1d0, .82);
      walls.lineBetween(110, 636, 180, 636);
      walls.lineStyle(8, 0xff4d48, .75);
      walls.lineBetween(880, 86, 1160, 86);
      walls.lineStyle(8, 0x31f2cf, .68);
      walls.lineBetween(850, 334, 1128, 334);
    }

    private drawZones(): void {
      const zones = [
        { name: "ACTIVE WORK", x: 96, y: 112, w: 596, h: 358, fill: 0x2f3a35, line: 0xf0bd58, label: 0xffdd79 },
        { name: "TASK PICKUP", x: 392, y: 518, w: 262, h: 108, fill: 0x4d3d1e, line: 0xf0bd58, label: 0xffd26e },
        { name: "QUEUE", x: 726, y: 330, w: 118, h: 286, fill: 0x233b3f, line: 0x31f2cf, label: 0x6fffe7 },
        { name: "REST", x: 830, y: 356, w: 342, h: 260, fill: 0x173932, line: 0x31f2cf, label: 0x6fffe7 },
        { name: "ALERT", x: 840, y: 104, w: 330, h: 178, fill: 0x3c1718, line: 0xff4d48, label: 0xff8b86 }
      ];
      zones.forEach((zone) => {
        const g = this.add.graphics();
        g.fillStyle(zone.fill, .82);
        g.fillRoundedRect(zone.x, zone.y, zone.w, zone.h, 16);
        g.lineStyle(4, zone.line, .72);
        g.strokeRoundedRect(zone.x, zone.y, zone.w, zone.h, 16);
        g.lineStyle(1, zone.line, .28);
        g.strokeRoundedRect(zone.x + 9, zone.y + 9, zone.w - 18, zone.h - 18, 12);
        this.add.text(zone.x + 16, zone.y + 12, zone.name, {
          fontFamily: "Menlo, monospace",
          fontSize: "20px",
          fontStyle: "900",
          color: `#${zone.label.toString(16).padStart(6, "0")}`
        }).setShadow(0, 0, `#${zone.label.toString(16).padStart(6, "0")}`, 10, true, true);
      });
    }

    private drawPaths(): void {
      const main = [
        { x: 142, y: 638 },
        { x: 260, y: 638 },
        { x: 315, y: 560 },
        { x: 438, y: 560 },
        { x: 520, y: 518 },
        { x: 640, y: 486 },
        { x: 742, y: 486 },
        { x: 786, y: 548 },
        { x: 890, y: 548 },
        { x: 930, y: 500 },
        { x: 930, y: 388 }
      ];
      const active = [
        { x: 520, y: 518 },
        { x: 615, y: 420 },
        { x: 614, y: 288 },
        { x: 690, y: 238 },
        { x: 690, y: 144 },
        { x: 532, y: 144 },
        { x: 408, y: 170 },
        { x: 310, y: 268 },
        { x: 190, y: 268 },
        { x: 152, y: 392 }
      ];
      const queue = [
        { x: 786, y: 548 },
        { x: 786, y: 468 },
        { x: 786, y: 388 },
        { x: 786, y: 334 }
      ];
      const alert = [
        { x: 930, y: 388 },
        { x: 930, y: 292 },
        { x: 980, y: 230 },
        { x: 1120, y: 230 },
        { x: 1120, y: 140 }
      ];
      this.drawGlowingPath(main, 0x31f2cf, .96);
      this.drawGlowingPath(active, 0xf0bd58, .8);
      this.drawGlowingPath(queue, 0x31f2cf, .82);
      this.drawGlowingPath(alert, 0xff4d48, .76);
    }

    private drawGlowingPath(points: OfficePoint[], color: number, alpha: number): void {
      const glow = this.add.graphics();
      glow.lineStyle(18, color, .12 * alpha);
      this.strokePath(glow, points);
      glow.lineStyle(9, color, .3 * alpha);
      this.strokePath(glow, points);
      glow.lineStyle(4, color, .9 * alpha);
      this.strokePath(glow, points);
      for (let index = 1; index < points.length; index += 2) {
        this.drawPathArrow(points[index - 1], points[index], color, alpha);
      }
    }

    private strokePath(graphics: Phaser.GameObjects.Graphics, points: OfficePoint[]): void {
      for (let index = 1; index < points.length; index += 1) {
        graphics.lineBetween(points[index - 1].x, points[index - 1].y, points[index].x, points[index].y);
      }
    }

    private drawPathArrow(from: OfficePoint, to: OfficePoint, color: number, alpha: number): void {
      const angle = Phaser.Math.Angle.Between(from.x, from.y, to.x, to.y);
      const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
      const arrow = this.add.graphics();
      arrow.setDepth(3);
      arrow.fillStyle(color, .86 * alpha);
      arrow.fillTriangle(
        mid.x + Math.cos(angle) * 12,
        mid.y + Math.sin(angle) * 12,
        mid.x + Math.cos(angle + 2.45) * 9,
        mid.y + Math.sin(angle + 2.45) * 9,
        mid.x + Math.cos(angle - 2.45) * 9,
        mid.y + Math.sin(angle - 2.45) * 9
      );
    }

    private drawRouteLandmarks(): void {
      const door = this.add.graphics();
      door.fillStyle(0x121b1f, .98);
      door.fillRoundedRect(64, 562, 116, 88, 12);
      door.lineStyle(4, 0x31f2cf, .72);
      door.strokeRoundedRect(64, 562, 116, 88, 12);
      door.fillStyle(0x1e2a2e, .95);
      door.fillRoundedRect(88, 580, 68, 48, 7);
      door.lineStyle(5, 0x31f2cf, .82);
      door.lineBetween(122, 584, 122, 624);
      this.add.text(76, 650, "ENTRY", {
        fontFamily: "Menlo, monospace",
        fontSize: "22px",
        fontStyle: "900",
        color: "#6fffe7"
      }).setShadow(0, 0, "#31f2cf", 12, true, true);

      const pickup = this.add.graphics();
      pickup.fillStyle(0x52401d, .98);
      pickup.fillRoundedRect(420, 548, 210, 62, 13);
      pickup.lineStyle(4, 0xf0bd58, .82);
      pickup.strokeRoundedRect(420, 548, 210, 62, 13);
      pickup.fillStyle(0x172820, .92);
      pickup.fillRoundedRect(482, 566, 76, 22, 5);
      pickup.fillStyle(0x31f2cf, .78);
      pickup.fillRect(494, 572, 52, 5);
      pickup.lineStyle(2, 0xfff0b5, .5);
      pickup.strokeCircle(584, 577, 17);
      pickup.strokeCircle(584, 577, 27);
      this.add.text(440, 614, "TASK PICKUP", {
        fontFamily: "Menlo, monospace",
        fontSize: "23px",
        fontStyle: "900",
        color: "#ffd26e"
      }).setShadow(0, 0, "#f0bd58", 12, true, true);
      this.drawRestPods();
      this.drawAlertConsoles();
    }

    private drawDesks(): void {
      [
        { x: 208, y: 220, w: 122 },
        { x: 410, y: 176, w: 122 },
        { x: 596, y: 184, w: 122 },
        { x: 265, y: 398, w: 138 },
        { x: 482, y: 346, w: 126 },
        { x: 654, y: 290, w: 116 }
      ].forEach((item) => {
        const desk = this.add.graphics();
        desk.fillStyle(0x2e3438, .98);
        desk.fillRoundedRect(item.x - item.w / 2, item.y + 26, item.w, 54, 10);
        desk.lineStyle(2, 0xf0bd58, .46);
        desk.strokeRoundedRect(item.x - item.w / 2, item.y + 26, item.w, 54, 10);
        desk.fillStyle(0x11191d, .94);
        desk.fillRoundedRect(item.x - 34, item.y + 38, 68, 22, 5);
        desk.fillStyle(0xf0bd58, .7);
        desk.fillRect(item.x - 24, item.y + 45, 48, 5);
        desk.fillStyle(0x617074, .72);
        desk.fillCircle(item.x + item.w / 2 - 18, item.y + 44, 8);
      });
    }

    private drawRestPods(): void {
      const pods = [
        { x: 1240, y: 625, sleeping: true },
        { x: 1410, y: 625, sleeping: true },
        { x: 1240, y: 760, sleeping: true },
        { x: 1410, y: 760, sleeping: false }
      ];
      pods.forEach((pod) => {
        const g = this.add.graphics();
        g.setDepth(4);
        g.fillStyle(0x102722, .92);
        g.fillRoundedRect(pod.x - 54, pod.y - 25, 108, 50, 20);
        g.lineStyle(3, 0x31f2cf, .7);
        g.strokeRoundedRect(pod.x - 54, pod.y - 25, 108, 50, 20);
        g.fillStyle(0x31f2cf, pod.sleeping ? .2 : .42);
        g.fillRoundedRect(pod.x - 35, pod.y - 11, 70, 22, 10);
        if (pod.sleeping) {
          this.add.text(pod.x + 22, pod.y - 28, "Zz", {
            fontFamily: "Menlo, monospace",
            fontSize: "13px",
            fontStyle: "900",
            color: "#6fffe7"
          }).setDepth(5).setAlpha(.8);
        }
      });
      [1500, 1540].forEach((x) => {
        const g = this.add.graphics();
        g.setDepth(4);
        g.fillStyle(0x122a25, .95);
        g.fillRoundedRect(x - 18, 600, 36, 120, 16);
        g.lineStyle(3, 0x31f2cf, .75);
        g.strokeRoundedRect(x - 18, 600, 36, 120, 16);
        g.fillStyle(0x31f2cf, .8);
        g.fillRect(x - 6, 630, 12, 58);
      });
    }

    private drawAlertConsoles(): void {
      const panel = this.add.graphics();
      panel.fillStyle(0x18090a, .95);
      panel.fillRoundedRect(935, 128, 178, 60, 10);
      panel.lineStyle(2, 0xff4d48, .72);
      panel.strokeRoundedRect(935, 128, 178, 60, 10);
      panel.fillStyle(0xff4d48, .82);
      panel.fillTriangle(1024, 140, 1004, 176, 1044, 176);
      panel.fillStyle(0x18090a, .92);
      panel.fillCircle(1024, 164, 6);
      this.add.text(1048, 146, "ALERT", {
        fontFamily: "Menlo, monospace",
        fontSize: "18px",
        fontStyle: "900",
        color: "#ff8b86"
      }).setShadow(0, 0, "#ff4d48", 12, true, true);
      [
        { x: 956, y: 238 },
        { x: 1114, y: 244 }
      ].forEach((desk) => {
        const g = this.add.graphics();
        g.fillStyle(0x211012, .98);
        g.fillRoundedRect(desk.x - 52, desk.y + 22, 104, 46, 9);
        g.lineStyle(2, 0xff4d48, .55);
        g.strokeRoundedRect(desk.x - 52, desk.y + 22, 104, 46, 9);
        g.fillStyle(0xff4d48, .72);
        g.fillRect(desk.x - 28, desk.y + 36, 56, 5);
        g.fillRect(desk.x - 18, desk.y + 47, 36, 4);
      });
    }

    private createBotAvatar(item: OfficePhaserBot): Phaser.GameObjects.Container {
      const displayState = officeBotDisplayState(item);
      const accent = statusColor(displayState);
      const avatar = this.add.container(0, -12);
      const shadow = this.add.ellipse(4, 61, 78, 24, 0x020606, .32);
      const sprite = this.add.image(0, 0, "qft-office-robot-idle")
        .setOrigin(.5, .82)
        .setTint(displayState === "error" ? 0xffb9bd : displayState === "sleeping" || displayState === "blocked" ? 0xd6e3ea : 0xffffff);
      const aura = this.add.graphics();
      aura.lineStyle(3, accent, displayState === "moving" ? .52 : .34);
      aura.strokeEllipse(4, 44, 94, 34);
      aura.lineStyle(1, 0xffffff, .12);
      aura.strokeEllipse(4, 44, 122, 46);
      const faceText = displayState === "error" || displayState === "sleeping"
        ? this.add.text(16, -33, displayState === "error" ? "x x" : "- -", {
          fontFamily: "Menlo, monospace",
          fontSize: "20px",
          fontStyle: "900",
          color: displayState === "error" ? "#ff8790" : "#84fff0"
        }).setOrigin(.5, .5)
        : null;

      if (displayState === "busy") {
        const tool = this.add.graphics();
        tool.lineStyle(6, 0xffd66f, .92);
        tool.lineBetween(42, 10, 66, -16);
        tool.lineStyle(2, 0xffffff, .72);
        tool.strokeCircle(68, -18, 9);
        avatar.add(tool);
      }
      if (displayState === "sleeping") {
        const zText = this.add.text(42, -96, "Zz", {
          fontFamily: "Menlo, monospace",
          fontSize: "20px",
          fontStyle: "900",
          color: "#84fff0"
        }).setOrigin(.5, .5);
        avatar.add(zText);
      }
      if (displayState === "error") {
        const alert = this.add.graphics();
        alert.lineStyle(5, 0xff4d58, .82);
        alert.strokeEllipse(6, -18, 112, 132);
        alert.lineStyle(2, 0xff9aa0, .42);
        alert.strokeEllipse(6, -18, 138, 158);
        avatar.add(alert);
      }

      avatar.add([shadow, sprite, aura]);
      if (faceText) avatar.add(faceText);
      return avatar;
    }

    private createTaskCrate(): Phaser.GameObjects.Container {
      const crate = this.add.container(0, 0);
      const shadow = this.add.ellipse(0, 18, 42, 14, 0x020606, .3);
      const image = this.add.image(0, 0, "qft-office-task-crate")
        .setOrigin(.5, .68)
        .setScale(.064);
      crate.add([shadow, image]);
      return crate;
    }

    private createBot(item: OfficePhaserBot): void {
      const displayState = officeBotDisplayState(item);
      const accent = statusColor(displayState);
      const unit = this.add.container(item.x, item.y);
      const ring = this.add.graphics();
      ring.lineStyle(3, accent, .28);
      ring.strokeCircle(0, 10, 34);
      ring.lineStyle(2, accent, .18);
      ring.strokeCircle(0, 10, 45);

      const shadow = this.add.ellipse(0, 38, 64, 20, 0x030707, .28);
      const sprite = this.createBotAvatar(item);
      sprite.setScale(officeBotSpriteScale(displayState));
      const taskCrate = this.createTaskCrate();
      taskCrate.setPosition(26, 25);
      taskCrate.setScale(.74);
      taskCrate.setAlpha(.9);
      taskCrate.setVisible(false);

      const signal = this.add.graphics();
      signal.fillStyle(accent, .74);
      signal.fillCircle(0, 12, 4.5);
      signal.lineStyle(2, accent, .32);
      signal.strokeCircle(0, 12, 18);

      const label = this.add.text(0, 70, `${item.bot.name} / ${officeBotDisplayLabel(item)}`, {
        fontFamily: "Avenir Next, PingFang SC, sans-serif",
        fontSize: "11px",
        fontStyle: "700",
        color: "#17342b",
        backgroundColor: "rgba(255,255,255,.74)",
        padding: { x: 7, y: 3 }
      }).setOrigin(.5, .5).setStroke("rgba(39,108,91,.28)", 2);
      label.setVisible(selectedBotId === item.bot.id);

      const bubble = this.createBubble(item);
      bubble.setPosition(0, -92);
      bubble.setVisible(officeBubbleDefaultVisible(displayState));

      unit.add([ring, shadow, sprite, taskCrate, signal, label, bubble]);
      unit.setDepth(20 + item.y / 10);
      unit.setSize(96, 122);
      unit.setInteractive(new Phaser.Geom.Circle(0, 10, 48), Phaser.Geom.Circle.Contains);
      unit.on("pointerover", () => {
        item.bubble?.setVisible(true);
        item.label?.setVisible(true);
        this.drawRoutePreview(item, this.buildRoute(item), true);
        unit.setScale(1.06);
      });
      unit.on("pointerout", () => {
        item.bubble?.setVisible(officeBubbleDefaultVisible(officeBotDisplayState(item)));
        item.label?.setVisible(selectedBotId === item.bot.id);
        if (selectedBotId !== item.bot.id) {
          item.routeLine?.destroy();
          item.routeLine = undefined;
          item.destinationMarker?.destroy();
          item.destinationMarker = undefined;
        }
        unit.setScale(1);
      });
      unit.on("pointerdown", () => {
        selectedBotId = item.bot.id;
        animationHudOpenBotId = item.bot.id;
        setUiFeedback("info", "已选中机器人", item.bot.name);
        render();
      });
      if (!item.moving && item.visual.state === "sleeping") unit.setRotation(0).setScale(.94);
      if (item.visual.state === "blocked") unit.setAlpha(.66);
      item.unit = unit;
      item.sprite = sprite;
      item.taskCrate = taskCrate;
      item.ring = ring;
      item.signal = signal;
      item.bubble = bubble;
      item.label = label;
    }

    private refreshBotVisual(item: OfficePhaserBot): void {
      const displayState = officeBotDisplayState(item);
      const accent = statusColor(displayState);
      item.label?.setText(`${item.bot.name} / ${officeBotDisplayLabel(item)}`);
      item.label?.setVisible(selectedBotId === item.bot.id);
      if (item.sprite) {
        const nextAvatar = this.createBotAvatar(item);
        nextAvatar.setPosition(item.sprite.x, item.sprite.y);
        nextAvatar.setScale(item.sprite.scaleX, item.sprite.scaleY);
        item.unit?.replace(item.sprite, nextAvatar, true);
        item.sprite.destroy(true);
        item.sprite = nextAvatar;
      }
      item.sprite?.setScale(officeBotSpriteScale(displayState));
      item.sprite?.setY(-12);
      item.taskCrate?.setVisible(false);
      item.signal?.clear();
      item.signal?.fillStyle(accent, .74);
      item.signal?.fillCircle(0, 12, 4.5);
      item.signal?.lineStyle(2, accent, .32);
      item.signal?.strokeCircle(0, 12, 18);
      item.ring?.clear();
      item.ring?.lineStyle(3, accent, .28);
      item.ring?.strokeCircle(0, 10, 34);
      item.ring?.lineStyle(2, accent, .18);
      item.ring?.strokeCircle(0, 10, 45);
      item.bubble?.destroy(true);
      item.bubble = this.createBubble(item);
      item.bubble.setPosition(0, -92);
      item.bubble.setVisible(officeBubbleDefaultVisible(displayState));
      item.unit?.add(item.bubble);
      item.unit?.setAlpha(item.visual.state === "blocked" ? .66 : 1);
      if (item.moving || item.visual.state !== "sleeping") item.unit?.setScale(1);
      if (!item.moving && item.visual.state === "sleeping") item.unit?.setRotation(0).setScale(.94);
    }

    private moveBotToHome(item: OfficePhaserBot, stateChanged: boolean): void {
      if (!item.unit) return;
      const routeKey = `${item.destinationKey}:${Math.round(item.homeX)}:${Math.round(item.homeY)}`;
      if (item.moving && item.currentRouteKey === routeKey) return;
      const route = this.buildRoute(item);
      const distance = Phaser.Math.Distance.Between(item.unit.x, item.unit.y, item.homeX, item.homeY);
      if (distance < 1) {
        item.unit.x = item.homeX;
        item.unit.y = item.homeY;
        item.moving = false;
        item.entering = false;
        item.routeLine?.destroy();
        item.routeLine = undefined;
        item.currentRouteKey = routeKey;
        if (item.visual.state === "sleeping") item.unit.setRotation(0).setScale(.94);
        this.refreshBotVisual(item);
        officeBotMotionMemory.set(item.bot.id, { x: item.unit.x, y: item.unit.y, state: item.visual.state });
        return;
      }
      item.moving = true;
      item.carryingTask = item.destinationKey === "rest-error";
      item.currentRouteKey = routeKey;
      this.tweens.killTweensOf(item.unit);
      item.unit.setRotation(0).setScale(1);
      item.routeLine?.destroy();
      item.routeLine = undefined;
      item.trail?.destroy();
      item.trail = this.add.graphics();
      item.trail.setDepth(7);
      this.refreshBotVisual(item);
      const startWalk = () => this.walkRoute(item, route, stateChanged, () => {
        item.moving = false;
        item.entering = false;
        item.routeLine?.destroy();
        item.routeLine = undefined;
        item.destinationMarker?.destroy();
        item.destinationMarker = undefined;
        item.trail?.destroy();
        item.trail = undefined;
        item.pickupFx?.destroy();
        item.pickupFx = undefined;
        item.pickupGhostCrate?.destroy(true);
        item.pickupGhostCrate = undefined;
        item.sprite?.setY(-12);
        item.sprite?.setScale(officeBotSpriteScale(item.visual.state));
        item.taskCrate?.setVisible(false);
        item.carryingTask = false;
        if (item.visual.state === "sleeping") item.unit?.setRotation(0).setScale(.94);
        this.refreshBotVisual(item);
        officeBotMotionMemory.set(item.bot.id, { x: item.homeX, y: item.homeY, state: item.visual.state });
      });
      const now = this.time.now;
      const laneGapMs = 1450;
      const staggerMs = Math.max(0, this.serviceLaneAvailableAt - now) + (stateChanged ? 0 : 160);
      this.serviceLaneAvailableAt = now + staggerMs + laneGapMs;
      this.time.delayedCall(staggerMs, startWalk);
    }

    private buildRoute(item: OfficePhaserBot): OfficePoint[] {
      const start = { x: item.unit?.x ?? item.x, y: item.unit?.y ?? item.y };
      const destination = { x: item.homeX, y: item.homeY };
      const restExit = [officeNavNodes["rest-hub"], officeNavNodes["rest-door"], officeNavNodes["queue-low"]];
      const activeEntry = [officeNavNodes["pickup-east"], officeNavNodes["active-door"], officeNavNodes["active-hub"]];
      const restEntry = [officeNavNodes["queue-low"], officeNavNodes["rest-door"], officeNavNodes["rest-hub"]];
      const activeStation = destination.x < 330
        ? officeNavNodes["active-left"]
        : destination.y < 330
          ? officeNavNodes["active-top"]
          : destination.x > 540
            ? officeNavNodes["active-right"]
            : officeNavNodes["active-hub"];
      const activeApproach = [
        officeNavNodes["active-hub"],
        { x: activeStation.x, y: officeNavNodes["active-hub"].y },
        activeStation
      ];
      const leaveActive = [
        start,
        { x: start.x, y: officeNavNodes["active-hub"].y },
        officeNavNodes["active-hub"]
      ];

      // This is intentionally a route table, not graph search: every path maps to
      // a visible corridor in the sandbox and every turn is a real station junction.
      if (item.entering) {
        return this.compactRoute([
          start,
          officeNavNodes["pickup-west"],
          officeNavNodes["queue-bottom"],
          officeNavNodes["queue-low"],
          ...restEntry,
          destination
        ]);
      }
      if (item.destinationKey === "active-work") {
        return this.compactRoute([
          start,
          ...restExit,
          officeNavNodes["pickup-east"],
          officeNavNodes.pickup,
          officeNavNodes["pickup-east"],
          ...activeEntry,
          ...activeApproach,
          destination
        ]);
      }
      if (item.destinationKey === "rest-error") {
        return this.compactRoute([
          ...leaveActive,
          officeNavNodes["active-door"],
          officeNavNodes["pickup-east"],
          officeNavNodes["queue-low"],
          officeNavNodes["queue-mid"],
          officeNavNodes["queue-high"],
          officeNavNodes["queue-top"],
          officeNavNodes["alert-door"],
          officeNavNodes["alert-hub"],
          officeNavNodes["alert-door"],
          officeNavNodes["queue-top"],
          officeNavNodes["queue-high"],
          officeNavNodes["queue-mid"],
          ...restEntry,
          destination
        ]);
      }
      return this.compactRoute([
        ...leaveActive,
        officeNavNodes["active-door"],
        officeNavNodes["pickup-east"],
        ...restEntry,
        destination
      ]);
    }

    private compactRoute(route: OfficePoint[]): OfficePoint[] {
      return route.filter((point, index) => {
        const previous = route[index - 1];
        return !previous || Phaser.Math.Distance.Between(previous.x, previous.y, point.x, point.y) > 6;
      });
    }

    private drawRoutePreview(item: OfficePhaserBot, route: OfficePoint[], visible: boolean): void {
      item.routeLine?.destroy();
      item.destinationMarker?.destroy();
      if (!visible) return;
      const accent = statusColor(item.visual.state);
      const line = this.add.graphics();
      line.setDepth(6);
      line.lineStyle(12, accent, .08);
      for (let index = 1; index < route.length; index += 1) {
        line.lineBetween(route[index - 1].x, route[index - 1].y, route[index].x, route[index].y);
      }
      line.lineStyle(3, accent, .48);
      for (let index = 1; index < route.length; index += 1) {
        line.lineBetween(route[index - 1].x, route[index - 1].y, route[index].x, route[index].y);
      }
      const destination = route[route.length - 1];
      const marker = this.add.graphics();
      marker.setDepth(7);
      marker.lineStyle(3, accent, .54);
      marker.strokeCircle(destination.x, destination.y + 10, 30);
      marker.lineStyle(1, accent, .32);
      marker.strokeCircle(destination.x, destination.y + 10, 42);
      item.routeLine = line;
      item.destinationMarker = marker;
    }

    private walkRoute(item: OfficePhaserBot, route: OfficePoint[], stateChanged: boolean, onComplete: () => void): void {
      if (!item.unit) return;
      if (route.length <= 1 || mediaReduceMotion.matches) {
        item.unit.setPosition(item.homeX, item.homeY);
        onComplete();
        return;
      }
      let index = 1;
      const step = () => {
        if (!item.unit) return;
        const target = route[index];
        const segmentDistance = Phaser.Math.Distance.Between(item.unit.x, item.unit.y, target.x, target.y);
        const pauseAtTaskDesk = item.destinationKey.startsWith("active")
          && Math.abs(target.x - officeNavNodes.pickup.x) < 2
          && Math.abs(target.y - officeNavNodes.pickup.y) < 2;
        const dropAtException = item.destinationKey === "rest-error"
          && Math.abs(target.x - officeNavNodes["alert-hub"].x) < 2
          && Math.abs(target.y - officeNavNodes["alert-hub"].y) < 2;
        this.tweens.add({
          targets: item.unit,
          x: target.x,
          y: target.y,
          duration: Math.max(stateChanged ? 260 : 160, (segmentDistance / officeRobotMoveSpeed) * 1000),
          ease: "Linear",
          onUpdate: () => {
            if (!item.unit) return;
            item.unit.rotation = Math.sin((this.pulse + item.seed * .01) * 8) * .01;
            const baseScale = officeBotSpriteScale("moving");
            const movingLeft = target.x < route[Math.max(0, index - 1)].x;
            item.sprite?.setScale(movingLeft ? -baseScale : baseScale, baseScale);
            this.drawMovingTrail(item, route[Math.max(0, index - 1)], target);
            item.unit.setDepth(20 + item.unit.y / 10);
            officeBotMotionMemory.set(item.bot.id, { x: item.unit.x, y: item.unit.y, state: item.visual.state });
          },
          onComplete: () => {
            index += 1;
            if (index >= route.length) {
              onComplete();
              return;
            }
            if (pauseAtTaskDesk) {
              this.playPickupAction(item, step);
              return;
            }
            if (dropAtException) {
              item.carryingTask = false;
              item.taskCrate?.setVisible(false);
              this.playExceptionDropAction(item);
              this.time.delayedCall(320, step);
              return;
            }
            step();
          }
        });
      };
      step();
    }

    private playExceptionDropAction(item: OfficePhaserBot): void {
      if (!item.unit) return;
      const dropped = this.createTaskCrate();
      dropped.setPosition(item.unit.x + 8, item.unit.y + 20);
      dropped.setScale(.72);
      dropped.setDepth(18 + dropped.y / 10);
      const fx = this.add.graphics();
      fx.setDepth(17 + dropped.y / 10);
      fx.lineStyle(4, 0xff4d58, .76);
      fx.strokeCircle(dropped.x, dropped.y + 8, 36);
      fx.lineStyle(2, 0xff9aa0, .42);
      fx.strokeCircle(dropped.x, dropped.y + 8, 52);
      this.tweens.add({
        targets: dropped,
        alpha: 0,
        scaleX: .45,
        scaleY: .45,
        duration: 900,
        ease: "Sine.easeOut",
        onComplete: () => dropped.destroy(true)
      });
      this.tweens.add({
        targets: fx,
        alpha: 0,
        scaleX: 1.45,
        scaleY: 1.45,
        duration: 900,
        ease: "Sine.easeOut",
        onComplete: () => fx.destroy()
      });
    }

    private playPickupAction(item: OfficePhaserBot, onComplete: () => void): void {
      if (!item.unit) {
        onComplete();
        return;
      }
      item.carryingTask = true;
      item.taskCrate?.setVisible(true);
      item.taskCrate?.setAlpha(0);
      item.taskCrate?.setPosition(0, 42);
      item.taskCrate?.setScale(.35);
      const ghostCrate = this.createTaskCrate();
      ghostCrate.setPosition(officeNavNodes.pickup.x, officeNavNodes.pickup.y - 10);
      ghostCrate.setScale(.92);
      ghostCrate.setDepth(18 + ghostCrate.y / 10);
      item.pickupGhostCrate?.destroy(true);
      item.pickupGhostCrate = ghostCrate;
      item.pickupFx?.destroy();
      const fx = this.add.graphics();
      fx.setDepth(18 + item.unit.y / 10);
      fx.lineStyle(4, 0xf0bd58, .72);
      fx.strokeCircle(item.unit.x, item.unit.y + 8, 34);
      fx.lineStyle(2, 0x31f2cf, .52);
      fx.strokeCircle(item.unit.x, item.unit.y + 8, 48);
      fx.fillStyle(0xf0bd58, .34);
      fx.fillCircle(item.unit.x, item.unit.y + 8, 6);
      fx.lineStyle(3, 0xf0bd58, .5);
      fx.lineBetween(officeNavNodes.pickup.x, officeNavNodes.pickup.y - 10, item.unit.x, item.unit.y + 18);
      item.pickupFx = fx;
      this.tweens.add({
        targets: ghostCrate,
        x: item.unit.x + 4,
        y: item.unit.y + 30,
        scaleX: .5,
        scaleY: .5,
        alpha: .12,
        duration: 520,
        ease: "Sine.easeInOut",
        onComplete: () => {
          ghostCrate.destroy(true);
          if (item.pickupGhostCrate === ghostCrate) item.pickupGhostCrate = undefined;
        }
      });
      this.tweens.add({
        targets: item.taskCrate,
        alpha: .92,
        y: 24,
        scaleX: .74,
        scaleY: .74,
        duration: 460,
        ease: "Sine.easeOut"
      });
      this.tweens.add({
        targets: fx,
        alpha: 0,
        scaleX: 1.4,
        scaleY: 1.4,
        duration: 620,
        ease: "Sine.easeOut",
        onComplete: () => {
          fx.destroy();
          if (item.pickupFx === fx) item.pickupFx = undefined;
        }
      });
      item.signal?.setScale(1.4);
      this.time.delayedCall(860, () => {
        item.signal?.setScale(1);
        onComplete();
      });
    }

    private drawMovingTrail(item: OfficePhaserBot, from: OfficePoint, to: OfficePoint): void {
      if (!item.unit || !item.trail) return;
      const accent = statusColor(item.visual.state);
      const angle = Phaser.Math.Angle.Between(from.x, from.y, to.x, to.y);
      const tailDistance = 82;
      const tail = {
        x: item.unit.x - Math.cos(angle) * tailDistance,
        y: item.unit.y - Math.sin(angle) * tailDistance
      };
      item.trail.clear();
      item.trail.lineStyle(16, accent, .1);
      item.trail.lineBetween(tail.x, tail.y, item.unit.x, item.unit.y);
      item.trail.lineStyle(7, accent, .2);
      item.trail.lineBetween(tail.x, tail.y, item.unit.x, item.unit.y);
      item.trail.lineStyle(2, accent, .72);
      item.trail.lineBetween(
        item.unit.x - Math.cos(angle) * 36,
        item.unit.y - Math.sin(angle) * 36,
        item.unit.x,
        item.unit.y
      );
    }

    private createBubble(item: OfficePhaserBot): Phaser.GameObjects.Container {
      const recent = logs.filter((entry) => entry.botId === item.bot.id).slice(-1)[0];
      const displayState = officeBotDisplayState(item);
      const text = !item.moving && item.visual.state === "busy" && recent ? recent.message : officeBotDisplayDetail(item);
      const clipped = text.length > 18 ? `${text.slice(0, 17)}...` : text;
      const container = this.add.container(0, 0);
      const bg = this.add.graphics();
      bg.fillStyle(0xffffff, .78);
      bg.lineStyle(1, statusColor(displayState), .55);
      bg.fillRoundedRect(-62, -22, 124, 34, 8);
      bg.strokeRoundedRect(-62, -22, 124, 34, 8);
      bg.fillTriangle(-6, 12, 6, 12, 0, 21);
      const title = this.add.text(0, -17, officeBotDisplayLabel(item), {
        fontFamily: "Menlo, monospace",
        fontSize: "9px",
        fontStyle: "700",
        color: "#245947"
      }).setOrigin(.5, .5);
      const detail = this.add.text(0, 0, clipped, {
        fontFamily: "Avenir Next, PingFang SC, sans-serif",
        fontSize: "9px",
        color: "#43574e",
        align: "center",
        wordWrap: { width: 106 }
      }).setOrigin(.5, .5);
      container.add([bg, title, detail]);
      return container;
    }
  }

  game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    backgroundColor: "transparent",
    width: 1672,
    height: 941,
    scale: {
      mode: Phaser.Scale.FIT,
      parent,
      width: 1672,
      height: 941,
      autoCenter: Phaser.Scale.CENTER_BOTH
    },
    render: {
      antialias: true,
      transparent: true,
      powerPreference: "high-performance"
    },
    scene: OfficeScene
  });

  return {
    refresh: (nextBots) => {
      const scene = game?.scene.getScene("qft-office-runtime") as OfficeScene | undefined;
      scene?.refreshBots(nextBots);
    },
    dispose: () => {
      phaserBots.forEach((item) => {
        if (!item.unit) return;
        officeBotMotionMemory.set(item.bot.id, { x: item.unit.x, y: item.unit.y, state: item.visual.state });
      });
      game?.destroy(true);
      game = null;
    }
  };
}

function mountOfficeAnimation(): void {
  disposeOfficeAnimation();
  const container = document.querySelector<HTMLElement>("#office-phaser-stage");
  if (!container || activeView !== "console" || activeConsoleSection !== "bots" || consoleViewMode !== "animation") return;
  officeAnimationRuntime = createOfficePhaserScene(container, snapshot.config.bots);
}

function isOfficeAnimationVisible(): boolean {
  return activeView === "console" && activeConsoleSection === "bots" && consoleViewMode === "animation" && Boolean(document.querySelector("#office-phaser-stage"));
}

function refreshOfficeAnimationRuntime(): boolean {
  if (!isOfficeAnimationVisible() || !officeAnimationRuntime) return false;
  officeAnimationRuntime.refresh(snapshot.config.bots);
  return true;
}

function renderAnimatedBotOffice(selectedBot: BotConfig | undefined): string {
  const bots = officeAnimationBots(snapshot.config.bots);
  if (snapshot.config.bots.length === 0) return `<div class="empty">前往配置页添加机器人。</div>`;
  if (bots.length === 0) return `<div class="empty">启动机器人后，它会从入口进入休息区等待对话任务。</div>`;
  const enabledCount = snapshot.config.bots.filter((bot) => bot.enabled).length;
  const visualBots = bots.map((bot) => ({ bot, visual: botVisualState(bot), selected: selectedBot?.id === bot.id }));
  const visibleSelectedBot = selectedBot && bots.some((bot) => bot.id === selectedBot.id) ? selectedBot : undefined;
  const showHud = Boolean(visibleSelectedBot && animationHudOpenBotId === visibleSelectedBot.id);
  return `
    <div class="office-stage">
      <div class="office-toolbar">
        <div>
          <strong>俯视动画模式 Beta</strong>
          <small>Phaser 俯视运行地图，只读取 Snapshot、定时任务和日志，不改变调度。</small>
        </div>
        <div class="console-view-switch office-view-switch" role="group" aria-label="运行台视图">
          <button type="button" class="${consoleViewMode === "list" ? "active" : ""}" data-console-view-mode="list">列表</button>
          <button type="button" class="${consoleViewMode === "animation" ? "active" : ""}" data-console-view-mode="animation">动画 Beta</button>
        </div>
        <div class="office-live">
          <span>${snapshot.activeTasks} running</span>
          <span>${snapshot.queuedTasks} queued</span>
          <span>${snapshot.connectedBotIds.length}/${enabledCount} online</span>
        </div>
      </div>
      <div class="office-room office-room-3d">
        <div id="office-phaser-stage" aria-label="Phaser 俯视机器人运行地图"></div>
        <div class="office-3d-vignette"></div>
        <div class="office-3d-status">
          <strong>OPS FLOOR MAP</strong>
          <span>${snapshot.capabilities.length} capabilities</span>
          <span>${snapshot.activeScheduledTasks.length} scheduled active</span>
        </div>
        <div class="office-3d-legend">
          <span class="idle">自检/待命</span>
          <span class="busy">忙碌</span>
          <span class="queued">任务入库</span>
          <span class="error">异常</span>
          <span class="sleeping">休息</span>
        </div>
        <div class="office-3d-bot-strip">
          ${visualBots.map(({ bot, visual, selected }) => `
            <button type="button" class="office-3d-chip ${visual.state} ${selected ? "selected" : ""}" data-select-bot="${escapeHtml(bot.id)}">
              <strong>${escapeHtml(bot.name)}</strong>
              <span>${escapeHtml(visual.label)}</span>
            </button>
          `).join("")}
        </div>
        ${showHud && visibleSelectedBot ? `<div class="office-3d-hud">
          <button type="button" class="office-3d-hud-close" aria-label="关闭机器人详情" title="关闭详情" data-close-office-hud="${escapeHtml(visibleSelectedBot.id)}">×</button>
          ${botWorkflowHud(visibleSelectedBot)}
        </div>` : ""}
      </div>
    </div>`;
}

function builderDraftStatusLabel(status: BuilderDraft["status"]): string {
  if (status === "published") return "已发布";
  if (status === "applied") return "已应用";
  if (status === "validated") return "已验证";
  if (status === "failed") return "失败";
  return "草稿";
}

function builderDraftKindLabel(kind: BuilderDraft["kind"]): string {
  if (kind === "browser-skill") return "浏览器 Skill";
  if (kind === "config") return "配置";
  return "Skill";
}

function assistantDraftStatusLabel(status: SystemAssistantDraft["status"]): string {
  if (status === "applied") return "已应用";
  if (status === "failed") return "失败";
  return "草稿";
}

function renderSystemAssistantLauncher(): string {
  return `<button type="button" class="assistant-fab" id="open-system-assistant" title="打开系统问答助手" aria-label="打开系统问答助手"><span>AI</span><small>问答</small></button>`;
}

function renderSystemAssistant(): string {
  const chat = systemAssistant.chats.find((item) => item.id === selectedAssistantChatId) ?? systemAssistant.chats[0];
  if (chat && selectedAssistantChatId !== chat.id) selectedAssistantChatId = chat.id;
  const messages = chat?.messages ?? [];
  return `
    <section class="assistant-popover" role="dialog" aria-modal="false" aria-labelledby="system-assistant-title">
      <div class="assistant-popover-head">
        <div>
          <p class="eyebrow">SYSTEM Q&A / BETA</p>
          <h2 id="system-assistant-title">系统问答助手 <span class="beta-badge">Beta</span></h2>
          <small>配置查询、页面定位、故障排查和配置草稿生成</small>
        </div>
        <button type="button" class="ghost compact" id="close-system-assistant">关闭</button>
      </div>
      <div class="assistant-session-bar">
        <button type="button" class="primary" id="assistant-new-chat">新建会话</button>
        <div class="assistant-session-list">
          ${systemAssistant.chats.map((item) => `
            <button type="button" class="assistant-session ${item.id === selectedAssistantChatId ? "active" : ""}" data-assistant-chat-id="${escapeHtml(item.id)}">
              <strong>${escapeHtml(item.title)}</strong>
              <small>${item.messages.length} 条 / ${escapeHtml(new Date(item.updatedAt).toLocaleString())}</small>
            </button>
          `).join("") || `<span class="assistant-session-empty">暂无历史会话</span>`}
        </div>
      </div>
      ${chat ? `<div class="assistant-session-detail">
        <div>
          <span>当前会话：${escapeHtml(chat.title)}</span>
          <small>${chat.messages.length} 条消息 / 创建 ${escapeHtml(new Date(chat.createdAt).toLocaleString())}</small>
        </div>
        <button type="button" class="ghost danger" id="assistant-delete-chat" data-assistant-chat-id="${escapeHtml(chat.id)}" ${pendingAttr(`assistant-delete:${chat.id}`)}>清理会话</button>
      </div>` : ""}
      <div class="assistant-quick-actions">
        <button type="button" data-assistant-prompt="当前系统有哪些 Bot、模型 Provider、OAuth scope、命令和定时任务？">当前配置</button>
        <button type="button" data-assistant-prompt="飞书文档、多维表格或云盘读取失败，请按当前配置给排查步骤。">飞书排障</button>
        <button type="button" data-assistant-prompt="浏览器后台能力登录、无头模式、Chrome 或扫码验证码问题，请给排查步骤。">浏览器排障</button>
      </div>
      <div class="assistant-messages">
        ${messages.length ? messages.map((message) => `
          <article class="builder-message ${message.role}">
            <strong>${message.role === "user" ? "我" : "系统问答助手"}</strong>
            <p>${escapeHtml(message.text).replace(/\n/g, "<br />")}</p>
            ${(message.draftIds ?? []).length ? `<small>配置草稿：${message.draftIds!.map((id) => `<button type="button" class="link-button assistant-open-draft" data-draft-id="${escapeHtml(id)}">${escapeHtml(id)}</button>`).join(" ")}</small>` : ""}
            ${(message.navigationActions ?? []).length ? `<div class="assistant-nav-actions">${message.navigationActions!.map((action) => `<button type="button" class="ghost assistant-nav-action" data-action-id="${escapeHtml(action.id)}">${escapeHtml(action.label)}</button>`).join("")}</div>` : ""}
          </article>
        `).join("") : `<div class="empty">问我当前配置、OAuth scope、Bot 命令、定时任务、模型 Provider，或贴一段错误让我排查。</div>`}
      </div>
      <form class="assistant-form" id="system-assistant-form">
        <div class="assistant-input-wrap">
          <textarea id="system-assistant-input" rows="3" placeholder="例如：当前有哪些 scope？为什么 base:record:read 失败？给测试 Bot 增加 im:message:create"></textarea>
          <div class="assistant-input-meta">
            <span>Enter 发送 / Shift+Enter 换行</span>
            <span>配置修改会先生成草稿</span>
          </div>
        </div>
        <button type="submit" class="assistant-send" ${pendingAttr("system-assistant")}>${actionPending("system-assistant") ? "处理中" : "发送"}</button>
      </form>
      <div class="assistant-popover-foot">
        <div>
          ${lastAssistantDraft ? `<button type="button" class="link-button assistant-open-draft" data-draft-id="${escapeHtml(lastAssistantDraft.id)}">查看最近草稿</button>` : `<small>Claude 内核负责分析，配置修改仍先生成独立草稿。</small>`}
        </div>
        <button type="button" class="ghost" id="refresh-system-assistant" ${pendingAttr("system-assistant-refresh")}>刷新状态</button>
      </div>
      ${lastAssistantDraft ? renderSystemAssistantDraft(lastAssistantDraft) : ""}
    </section>
  `;
}

function renderSystemAssistantDraft(draft: SystemAssistantDraft): string {
  return `
    <section class="assistant-draft">
      <div class="panel-title"><span>CONFIG DRAFT</span><small>${assistantDraftStatusLabel(draft.status)}</small></div>
      <h3>${escapeHtml(draft.title)}</h3>
      <ul>
        ${draft.changes.map((change) => `<li>${escapeHtml(change.summary)}</li>`).join("")}
      </ul>
      ${draft.riskNotes.length ? `<div class="notice">${draft.riskNotes.map(escapeHtml).join("；")}</div>` : ""}
      <div class="row-actions">
        <button type="button" class="assistant-apply-config" data-draft-id="${escapeHtml(draft.id)}" ${draft.status !== "draft" ? "disabled" : ""} ${pendingAttr(`assistant-apply:${draft.id}`)}>应用配置草稿</button>
      </div>
    </section>
  `;
}

function authFlowOptions(selected: BrowserAgentAuthenticationFlow): string {
  const options: Array<{ value: BrowserAgentAuthenticationFlow; label: string }> = [
    { value: "external-wait", label: "扫码 / OAuth / SSO / 外部认证" },
    { value: "credential-login", label: "账号密码" },
    { value: "captcha-assisted", label: "账号密码 + 当前页验证码" },
    { value: "otp-assisted", label: "短信码 / OTP / MFA" },
    { value: "manual-input", label: "人工输入" },
    { value: "none", label: "无需登录" },
    { value: "custom", label: "自定义" }
  ];
  return options.map((option) => `<option value="${option.value}" ${selected === option.value ? "selected" : ""}>${escapeHtml(option.label)}</option>`).join("");
}

function builderDraftMatchesMode(draft: BuilderState["drafts"][number], mode: typeof builderMode): boolean {
  if (mode === "config") return draft.kind === "config";
  if (mode === "create-browser") return draft.kind === "browser-skill" && !draft.title.startsWith("修改");
  if (mode === "revise-browser") return draft.kind === "browser-skill" && draft.title.startsWith("修改");
  if (mode === "revise-skill") return draft.kind === "skill" && draft.title.startsWith("修改");
  return draft.kind === "skill" && !draft.title.startsWith("修改");
}

function builderTargetSkills(mode: typeof builderMode, skills: RuntimeSnapshot["skills"]): RuntimeSnapshot["skills"] {
  if (mode === "revise-browser") return skills.filter((skill) => skill.hasBrowserWorkflow);
  if (mode === "revise-skill") return skills;
  return [];
}

function renderBuilderWorkspacePanel(mode: typeof builderMode, selectedSkill: RuntimeSnapshot["skills"][number] | undefined, modeScope: string): string {
  if (mode === "create-browser") {
    return `
      <div class="panel-title"><span>NEW BROWSER WORKFLOW KIT</span><small>结构化创建</small></div>
      <form id="browser-skill-builder-form" class="builder-browser-form">
        <label><span>Skill 名称</span><input name="builderSkillName" placeholder="客户 OMS 助手" /></label>
        <label><span>入口 URL</span><input name="builderStartUrl" type="url" placeholder="https://example.com/login" /></label>
        <label><span>认证方式</span><select name="builderAuthFlow">${authFlowOptions("captcha-assisted")}</select></label>
        <label><span>系统类型</span><input name="builderSystemType" placeholder="OMS / CRM / ERP / 政务查询 / 客户后台" /></label>
        <label><span>典型任务</span><textarea name="builderGoals" rows="3" placeholder="每行一个任务，例如：查询会员信息&#10;导出订单报表"></textarea></label>
        <label><span>敏感动作</span><textarea name="builderSensitiveActions" rows="3" placeholder="提交&#10;保存&#10;删除&#10;导出敏感数据"></textarea></label>
        <div class="field-row">
          <label><span>允许探索时尝试可见托管 Chrome</span><select name="builderAllowManaged"><option value="true">允许</option><option value="false">不允许</option></select></label>
          <label><span>操作过程视频</span><select name="builderSendVideo"><option value="true">默认发送</option><option value="false">默认不发送</option></select></label>
        </div>
        <button type="submit" class="primary" ${pendingAttr("builder-browser-skill")}>${actionPending("builder-browser-skill") ? "创建中" : "创建 Browser Workflow Kit 草稿"}</button>
      </form>
    `;
  }
  const title = mode === "create-skill" ? "NEW SKILL"
    : mode === "revise-skill" ? "REVISE SKILL"
      : mode === "revise-browser" ? "REVISE BROWSER WORKFLOW KIT" : "CONFIG CHANGE";
  const subtitle = mode === "create-skill" ? "指令层"
    : mode === "revise-skill" ? "指令修订"
      : mode === "revise-browser" ? "契约修订" : "配置草稿";
  const target = selectedSkill ? `${selectedSkill.name} / ${skillSourceLabel(selectedSkill.source)}` : "未选择目标";
  const rows = mode === "create-skill"
    ? ["在中间对话描述 Skill 要解决的问题", "说明 knowledge / references 的使用边界", "生成草稿后在 Review & Actions 审核文件"]
    : mode === "revise-skill"
      ? [`目标：${target}`, "只会生成 SKILL.md、knowledge/、references/、scripts/ 相关修订", "不会修改 browser-workflow.json；浏览器契约请切到修改 Browser Workflow Kit"]
      : mode === "revise-browser"
        ? [`目标：${target}`, "只会生成 browser-workflow.json 和契约修订记录", "认证 flow、触发词、排除触发词、敏感动作和模式评估都在这里处理"]
        : ["在中间对话说明要改哪个 Bot 或系统项", "当前支持 OAuth scope、Skill 授权、命令和定时任务草稿", "应用配置前会再次确认，并重新初始化 Runtime"];
  return `
    <div class="panel-title"><span>${title}</span><small>${subtitle}</small></div>
    <div class="builder-context-panel">
      <strong>${escapeHtml(modeScope)}</strong>
      <div class="builder-context-steps">
        ${rows.map((row, index) => `<span><b>${index + 1}</b>${escapeHtml(row)}</span>`).join("")}
      </div>
    </div>
  `;
}

function renderBuilder(): string {
  const chat = builder.chats.find((item) => item.id === selectedBuilderChatId) ?? builder.chats[0];
  if (chat && selectedBuilderChatId !== chat.id) selectedBuilderChatId = chat.id;
  const drafts = builder.drafts;
  const skills = snapshot.skills;
  const isRevisionMode = builderMode === "revise-skill" || builderMode === "revise-browser";
  const targetSkills = builderTargetSkills(builderMode, skills);
  if (isRevisionMode && (!selectedBuilderSkillName || !targetSkills.some((skill) => skill.name === selectedBuilderSkillName))) {
    selectedBuilderSkillName = targetSkills[0]?.name ?? "";
  }
  const selectedSkill = targetSkills.find((skill) => skill.name === selectedBuilderSkillName);
  const selectedSkillSource = selectedSkill ? skillSourceLabel(selectedSkill.source) : "";
  const modeDrafts = drafts.filter((draft) => builderDraftMatchesMode(draft, builderMode));
  const activeBuilderDraft = lastBuilderDraft && builderDraftMatchesMode(lastBuilderDraft, builderMode) ? lastBuilderDraft : null;
  const modeHint = builderMode === "revise-skill"
    ? selectedSkill ? `修改 Skill 指令层：${selectedSkill.name}，来源：${selectedSkillSource}。` : "请选择一个已有 Skill 作为修改目标。"
    : builderMode === "revise-browser"
      ? selectedSkill ? `修改 Browser Workflow Kit 契约层：${selectedSkill.name}，来源：${selectedSkillSource}。` : "请选择一个包含 browser-workflow.json 的 Skill。"
      : builderMode === "config" ? "生成 Bot 配置变更草稿。" : builderMode === "create-skill" ? "新建普通 Skill 指令草稿。" : "新建 Browser Workflow Kit 浏览器能力草稿。";
  const modeScope = builderMode === "revise-skill"
    ? "只改 SKILL.md、knowledge/、references/ 或受控 scripts/；不改 browser-workflow.json。"
    : builderMode === "revise-browser"
      ? "只改 browser-workflow.json 与 BWK 修订记录；认证、触发边界、敏感动作、浏览器模式都在这里。"
      : builderMode === "create-skill" ? "适合知识问答、文本处理、规则说明、工具使用指令，不包含浏览器认证契约。"
        : builderMode === "create-browser" ? "适合后台系统、认证登录、页面操作、触发边界和认证探索 Loop。" : "适合 OAuth scope、命令、定时任务和 Bot 授权变更。";
  const chatPlaceholder = builderMode === "revise-skill"
    ? "例如：补充回答时必须说明适用边界，增加排障步骤，并要求引用 knowledge 来源。"
    : builderMode === "revise-browser"
      ? "例如：认证改成验证码登录，增加触发词「订单查询」，敏感动作加入「导出客户数据」。"
      : builderMode === "config" ? "例如：给测试 Bot 增加 base:record:read，并创建 /oms 命令调用 yld365-oms-assistant。"
        : builderMode === "create-skill" ? "例如：创建一个售后知识问答 Skill，先查 knowledge，再结合外部标准说明。" : "例如：我要给 https://example.com/login 做一个后台助手，账号密码验证码登录，默认无头，必要时允许可见 Chrome 探索。";
  const builderModeGroups = [
    {
      title: "新建",
      items: [
        { id: "create-skill", label: "新建 Skill", detail: "指令 / 知识 / 工具说明" },
        { id: "create-browser", label: "新建 Browser Workflow Kit", detail: "浏览器认证 / 触发 / 操作契约" }
      ]
    },
    {
      title: "修改",
      items: [
        { id: "revise-skill", label: "修改 Skill", detail: "不改 browser-workflow.json" },
        { id: "revise-browser", label: "修改 Browser Workflow Kit", detail: "只改浏览器契约层" }
      ]
    },
    { title: "配置", items: [{ id: "config", label: "配置变更", detail: "Bot scope / 命令 / 定时任务" }] }
  ] as const;
  const targetLabel = builderMode === "revise-browser" ? "Browser Workflow Kit 目标"
    : builderMode === "revise-skill" ? "Skill 目标"
      : builderMode === "create-browser" ? "创建目标" : builderMode === "create-skill" ? "创建目标" : "配置目标";
  const targetSummary = builderMode === "revise-browser"
    ? selectedSkill ? `${skillSourceLabel(selectedSkill.source)} / 已检测到 browser-workflow.json / ${selectedSkill.description || "无描述"}` : "暂无可修改 Browser Workflow Kit；请先新建或导入包含 browser-workflow.json 的 Skill。"
    : builderMode === "revise-skill"
      ? selectedSkill ? `${skillSourceLabel(selectedSkill.source)} / ${selectedSkill.hasBrowserWorkflow ? "同时包含 BWK" : "仅 Skill 指令层"} / ${selectedSkill.description || "无描述"}` : "暂无可修改 Skill。"
      : builderMode === "create-browser" ? "右侧显示 Browser Workflow Kit 结构化表单；无需选择已有目标。"
        : builderMode === "create-skill" ? "通过中间对话新建 Skill 指令层草稿；无需选择已有目标。" : "通过中间对话生成 Bot 配置变更草稿；无需选择 Skill。";
  return `
    <section class="builder-layout">
      <div class="panel builder-target-panel">
        <div class="panel-title"><span>BUILD TARGET <span class="beta-badge">Beta</span></span><small>${builderMode}</small></div>
        <div class="builder-mode-list">
          ${builderModeGroups.map((group) => `
            <div class="builder-mode-group">
              <span>${group.title}</span>
              ${group.items.map((item) => `
                <button type="button" class="builder-mode ${builderMode === item.id ? "active" : ""}" data-builder-mode="${item.id}">
                  <strong>${item.label}</strong>
                  <small>${item.detail}</small>
                </button>
              `).join("")}
            </div>
          `).join("")}
        </div>
        ${isRevisionMode ? `
          <label class="builder-target-select">
            <span>${escapeHtml(targetLabel)}</span>
            <select id="builder-target-skill" ${targetSkills.length ? "" : "disabled"}>
              ${targetSkills.map((skill) => `<option value="${escapeHtml(skill.name)}" ${selectedSkill?.name === skill.name ? "selected" : ""}>${escapeHtml(skill.name)} / ${escapeHtml(skillSourceLabel(skill.source))}${skill.hasBrowserWorkflow ? " / BWK" : ""}</option>`).join("")}
            </select>
            <small>${escapeHtml(targetSummary)}</small>
          </label>
        ` : `
          <div class="builder-target-select muted">
            <span>${escapeHtml(targetLabel)}</span>
            <small>${escapeHtml(targetSummary)}</small>
          </div>
        `}
        <div class="builder-target-summary">
          <strong>${escapeHtml(modeHint)}</strong>
          <small>${escapeHtml(modeScope)}</small>
          <small>所有输出仍先进入草稿；外部导入来源会在受管本地副本上形成修订，发布或应用前需要再次确认。</small>
        </div>
      </div>
      <div class="panel builder-chat-panel">
        <div class="panel-title"><span>CONVERSATION</span><small>${escapeHtml(modeHint)}</small></div>
        <div class="builder-session-bar">
          <button type="button" class="primary" id="builder-new-chat">新建会话</button>
          <div class="builder-session-list">
            ${builder.chats.map((item) => `
              <button type="button" class="builder-session ${item.id === selectedBuilderChatId ? "active" : ""}" data-builder-chat-id="${escapeHtml(item.id)}">
                <strong>${escapeHtml(item.title)}</strong>
                <small>${item.messages.length} 条 / ${escapeHtml(new Date(item.updatedAt).toLocaleString())}</small>
              </button>
            `).join("") || `<span class="builder-session-empty">暂无历史会话</span>`}
          </div>
        </div>
        ${chat ? `<div class="builder-session-detail">
          <span>当前会话：${escapeHtml(chat.title)}</span>
          <small>${chat.messages.length} 条消息 / 创建 ${escapeHtml(new Date(chat.createdAt).toLocaleString())}</small>
        </div>` : ""}
        <div class="builder-chat-messages">
          ${(chat?.messages ?? []).map((message) => `
            <article class="builder-message ${escapeHtml(message.role)}">
              <strong>${message.role === "user" ? "你" : message.role === "assistant" ? "能力工厂" : "系统"}</strong>
              <pre>${escapeHtml(message.text)}</pre>
              ${(message.draftIds ?? []).length ? `<small>草稿：${message.draftIds!.map((id) => `<button type="button" class="link-button builder-open-draft" data-draft-id="${escapeHtml(id)}">${escapeHtml(id)}</button>`).join(" ")}</small>` : ""}
            </article>`).join("") || `<div class="empty">先在左侧选择目标，再用对话创建或修改能力。所有变更都会先成为草稿，确认后才落盘。</div>`}
        </div>
        <form id="builder-chat-form" class="builder-chat-form">
          <textarea id="builder-chat-input" rows="4" placeholder="${escapeHtml(chatPlaceholder)}"></textarea>
          <button type="submit" class="primary" ${pendingAttr("builder-chat")}>${actionPending("builder-chat") ? "生成中" : "发送并生成草稿"}</button>
        </form>
      </div>
      <div class="panel builder-create-panel">
        ${renderBuilderWorkspacePanel(builderMode, selectedSkill, modeScope)}
      </div>
      <div class="panel builder-drafts-panel">
        <div class="panel-title"><span>DRAFT QUEUE</span><small>${modeDrafts.length} / ${drafts.length} drafts</small></div>
        <div class="builder-draft-list">
          ${modeDrafts.map((draft) => `
            <button type="button" class="builder-draft-row ${activeBuilderDraft?.id === draft.id ? "active" : ""}" data-draft-id="${escapeHtml(draft.id)}">
              <strong>${escapeHtml(draft.title)}</strong>
              <small>${escapeHtml(builderDraftKindLabel(draft.kind))} / ${escapeHtml(builderDraftStatusLabel(draft.status))}</small>
              <span>${escapeHtml(draft.summary)}</span>
              <time>${escapeHtml(new Date(draft.updatedAt).toLocaleString())}</time>
            </button>`).join("") || `<div class="empty">当前目标下暂无草稿。</div>`}
        </div>
      </div>
      <div class="panel builder-detail">
        <div class="panel-title"><span>REVIEW FLOW</span><small>${activeBuilderDraft ? builderDraftKindLabel(activeBuilderDraft.kind) : builderMode}</small></div>
        <div class="builder-review-entry">
          <strong>${activeBuilderDraft ? escapeHtml(activeBuilderDraft.title) : "等待草稿"}</strong>
          <p>${activeBuilderDraft ? escapeHtml(activeBuilderDraft.summary) : "草稿审核、文件差异、认证探索和发布动作会在大弹窗中完成，避免塞在右侧小区域。点击草稿队列中的任意草稿打开审核窗口。"}</p>
          ${activeBuilderDraft ? `<button type="button" class="primary builder-open-draft" data-draft-id="${escapeHtml(activeBuilderDraft.id)}">打开大审核窗口</button>` : ""}
        </div>
      </div>
    </section>
  `;
}

function renderBuilderReviewModal(draft: BuilderDraft): string {
  return `<div class="modal-backdrop builder-review-backdrop" id="builder-review-backdrop">
    <section class="release-modal builder-review-modal" role="dialog" aria-modal="true" aria-labelledby="builder-review-title">
      <div class="release-modal-header">
        <div>
          <p class="eyebrow">BUILD REVIEW / ${escapeHtml(builderDraftKindLabel(draft.kind))}</p>
          <h2 id="builder-review-title">${escapeHtml(draft.title)}</h2>
        </div>
        <button class="ghost" id="close-builder-review">关闭</button>
      </div>
      <div class="builder-review-content">
        ${renderBuilderDraftDetail(draft)}
      </div>
    </section>
  </div>`;
}

function renderBuilderDraftDetail(draft: BuilderDraft): string {
  const files = "files" in draft ? draft.files : [];
  return `
    <div class="builder-detail-head">
      <strong>${escapeHtml(draft.title)}</strong>
      <small>${escapeHtml(draft.id)} / ${escapeHtml(builderDraftStatusLabel(draft.status))}</small>
      <p>${escapeHtml(draft.summary)}</p>
    </div>
    ${draft.kind === "config" ? `
      <div class="builder-change-list">
        ${draft.changes.map((change) => `<article class="builder-change ${escapeHtml(change.risk)}"><strong>${escapeHtml(change.summary)}</strong><small>${escapeHtml(change.type)} / risk: ${escapeHtml(change.risk)}</small><pre>${escapeHtml(JSON.stringify(change.payload, null, 2))}</pre></article>`).join("")}
      </div>
      <button type="button" class="primary builder-apply-config" data-draft-id="${escapeHtml(draft.id)}" ${pendingAttr(`builder-apply:${draft.id}`, draft.status === "applied")}>${draft.status === "applied" ? "已应用" : actionPending(`builder-apply:${draft.id}`) ? "应用中" : "确认应用配置草稿"}</button>
    ` : `
      <div class="builder-file-list">
        ${files.map((file) => `<details class="builder-file" ${file.path === "browser-workflow.json" || file.path === "SKILL.md" ? "open" : ""}><summary>${escapeHtml(file.path)}</summary><pre>${escapeHtml(file.content)}</pre></details>`).join("")}
      </div>
      ${draft.kind === "browser-skill" ? renderAuthExplorationControls(draft) : ""}
      <button type="button" class="primary builder-publish-skill" data-draft-id="${escapeHtml(draft.id)}" ${pendingAttr(`builder-publish:${draft.id}`, draft.status === "published")}>${draft.status === "published" ? "已发布" : actionPending(`builder-publish:${draft.id}`) ? "发布中" : "发布到本地 Skill 市场"}</button>
    `}
  `;
}

function renderAuthExplorationControls(draft: BuilderDraft): string {
  if (draft.kind !== "browser-skill") return "";
  const report = draft.authExploration ?? (lastAuthExplorationReport?.draftId === draft.id ? lastAuthExplorationReport : null);
  return `
    <div class="builder-auth-loop">
      <div>
        <strong>认证探索 Loop</strong>
        <small>先测试 isolated 无头，用户允许时再交叉测试 managed-browser；认证信息不会写入 Skill 文件。</small>
      </div>
      <div class="field-row">
        <label><span>执行真实探索</span><select id="builder-auth-execute"><option value="false">只生成探索计划</option><option value="true">执行 Browser Agent 探索</option></select></label>
        <label><span>允许 managed-browser</span><select id="builder-auth-managed"><option value="true">允许</option><option value="false">不允许</option></select></label>
        <label><span>认证信息模式</span><select id="builder-auth-credentials"><option value="manual">人工配合</option><option value="provided">当次提供</option><option value="none">无需凭据</option></select></label>
      </div>
      <button type="button" class="ghost builder-run-auth-loop" data-draft-id="${escapeHtml(draft.id)}" ${pendingAttr(`builder-auth:${draft.id}`)}>${actionPending(`builder-auth:${draft.id}`) ? "探索中" : "运行认证探索 Loop"}</button>
      ${report ? `
        <article class="builder-auth-report">
          <strong>${escapeHtml(report.assessment.reason)}</strong>
          <small>推荐模式：${escapeHtml(report.assessment.recommendedMode)} / 无头可用：${report.assessment.headlessSupported === null ? "未确认" : report.assessment.headlessSupported ? "是" : "否"} / 需要可见：${report.assessment.requiresVisibleBrowser ? "是" : "否"}</small>
          ${report.attempts.map((attempt) => `<pre>${escapeHtml(`${attempt.browserMode} / ${attempt.status} / ${attempt.classification ?? "unknown"}\n${attempt.summary}`)}</pre>`).join("")}
        </article>
      ` : ""}
    </div>
  `;
}

function renderConsole(): string {
  const explicitSelectedBot = snapshot.config.bots.find((bot) => bot.id === selectedBotId);
  const shouldAutoSelectBot = activeConsoleSection !== "bots" || consoleViewMode !== "animation";
  const selectedBot = explicitSelectedBot ?? (shouldAutoSelectBot ? snapshot.config.bots[0] : undefined);
  if (selectedBot && selectedBotId !== selectedBot.id && shouldAutoSelectBot) selectedBotId = selectedBot.id;
  const botLogs = selectedBot
    ? logs.filter((entry) => entry.botId === selectedBot.id && (logLevel === "all" || entry.level === logLevel))
    : [];
  if (consoleViewMode === "animation" && activeConsoleSection === "bots") {
    return `
      <section class="workspace console-animation-workspace">
        <div class="panel skill-panel page-tab-panel active">
          ${renderAnimatedBotOffice(explicitSelectedBot)}
        </div>
      </section>
    `;
  }
  return `
    <section class="metrics">
      <article><span>在线机器人</span><strong>${statusDot(snapshot.connectedBotIds.length > 0)}${snapshot.connectedBotIds.length}/${snapshot.config.bots.filter((bot) => bot.enabled).length}</strong></article>
      <article><span>可用能力</span><strong>${snapshot.capabilities.length}</strong></article>
      <article><span>运行中任务</span><strong>${snapshot.activeTasks}</strong></article>
      <article><span>排队任务 / 模型</span><strong>${snapshot.queuedTasks} / ${escapeHtml(snapshot.config.model.model || "未配置")}</strong></article>
    </section>
    <section class="workspace">
      <div class="panel skill-panel page-tab-panel ${activeConsoleSection === "bots" ? "active" : ""}">
        <div class="panel-title console-registry-title">
          <span>BOT REGISTRY</span>
          <div class="console-view-switch" role="group" aria-label="运行台视图">
            <button type="button" class="${consoleViewMode === "list" ? "active" : ""}" data-console-view-mode="list">列表</button>
            <button type="button" class="${consoleViewMode === "animation" ? "active" : ""}" data-console-view-mode="animation">动画 Beta</button>
          </div>
          <small>${snapshot.config.bots.length} configured</small>
        </div>
        ${consoleViewMode === "animation" ? renderAnimatedBotOffice(explicitSelectedBot) : `<div class="skill-list bot-registry">
          ${snapshot.config.bots.map((bot) => {
            const visual = botVisualState(bot);
            return `
            <div class="skill bot-runtime-card ${selectedBot?.id === bot.id ? "selected" : ""}" data-select-bot="${escapeHtml(bot.id)}">
              <div class="skill-glyph">${escapeHtml(bot.name.slice(0, 2).toUpperCase())}</div>
              <div class="bot-runtime-main">
                <div class="bot-runtime-head">
                  <strong>${statusDot(snapshot.connectedBotIds.includes(bot.id))}${escapeHtml(bot.name)}</strong>
                  <span class="state-badge ${escapeHtml(visual.state)}">${escapeHtml(visual.label)}</span>
                </div>
                <p>${bot.skillNames.length} 个 Skill / ${bot.capabilityRefs?.filter((ref) => ref.enabled).length ?? 0} 个能力引用</p>
                <small>${escapeHtml(visual.detail)}</small>
              </div>
              <div class="scheduled-task-list-actions bot-runtime-actions">
                ${snapshot.runningBotIds.includes(bot.id) && (bot.provider ?? "lark") === "lark"
                  ? `<button class="ghost bot-action bot-action-muted bot-backfill" data-id="${escapeHtml(bot.id)}">补处理历史 Beta</button>`
                  : ""}
                <button class="ghost bot-action bot-action-link bot-logs" data-id="${escapeHtml(bot.id)}">日志</button>
                <button class="ghost bot-action bot-action-link bot-local-chat" data-id="${escapeHtml(bot.id)}">本地直聊</button>
                <button class="ghost bot-action bot-action-link bot-chats" data-id="${escapeHtml(bot.id)}">飞书对话</button>
                ${snapshot.runningBotIds.includes(bot.id)
                  ? `<button class="danger bot-action bot-action-danger bot-stop" data-id="${escapeHtml(bot.id)}">停止</button>`
                  : `<button class="primary bot-action bot-action-main bot-start" data-id="${escapeHtml(bot.id)}" ${botCanStart(bot) ? "" : "disabled"} title="${escapeHtml(botCanStart(bot) ? "启动监听" : botStartBlockReason(bot))}">启动</button>`}
              </div>
            </div>`;
          }).join("") || `<div class="empty">前往配置页添加机器人。</div>`}
        </div>`}
      </div>
      <div class="panel log-panel page-tab-panel ${activeConsoleSection === "botLogs" ? "active" : ""}">
        <div class="panel-title log-title">
          <span>${selectedBot ? `${escapeHtml(selectedBot.name)} 的日志` : "Bot 日志"}</span>
          <div class="log-controls">
            <button type="button" class="ghost compact back-console-bots">返回机器人</button>
            <button type="button" class="ghost compact" id="export-diagnostics">导出排障包</button>
            <select id="log-level">
              <option value="all" ${logLevel === "all" ? "selected" : ""}>全部等级</option>
              <option value="info" ${logLevel === "info" ? "selected" : ""}>信息</option>
              <option value="success" ${logLevel === "success" ? "selected" : ""}>成功</option>
              <option value="warn" ${logLevel === "warn" ? "selected" : ""}>警告</option>
              <option value="error" ${logLevel === "error" ? "selected" : ""}>错误</option>
            </select>
            <small>${botLogs.length} events</small>
          </div>
        </div>
        <div class="logs">
          ${botLogs.slice().reverse().map((entry) => `
            <div class="log ${entry.level}">
              <time>${new Date(entry.time).toLocaleTimeString()}</time>
              <div><strong>${escapeHtml(entry.message)}</strong>${entry.detail ? `<pre>${escapeHtml(entry.detail)}</pre>` : ""}</div>
            </div>`).join("") || `<div class="empty">${selectedBot ? "当前筛选条件下没有该机器人的日志。" : "请先配置机器人。"}</div>`}
        </div>
      </div>
      <div class="panel log-panel page-tab-panel ${activeConsoleSection === "botChats" ? "active" : ""}">
        <div class="panel-title log-title">
          <span>${selectedBot ? `${escapeHtml(selectedBot.name)} 的飞书对话` : "Bot 飞书对话"}</span>
          <div class="log-controls">
            <button type="button" class="ghost compact back-console-bots">返回机器人</button>
            <small>bot identity / local session timeline</small>
          </div>
        </div>
        ${renderLarkChatPanel(selectedBot)}
      </div>
      <div class="panel log-panel page-tab-panel ${activeConsoleSection === "botLocalChat" ? "active" : ""}">
        <div class="panel-title log-title">
          <span>${selectedBot ? `${escapeHtml(selectedBot.name)} 的本地直聊` : "Bot 本地直聊"}</span>
          <div class="log-controls">
            <button type="button" class="ghost compact back-console-bots">返回机器人</button>
            <small>local direct chat / bot runtime</small>
          </div>
        </div>
        ${renderLocalBotChatPanel(selectedBot)}
      </div>
    </section>
  `;
}

function field(label: string, name: string, value: string, type = "text", note = "", helpTopic = name): string {
  return `<label><span>${label}${helpButton(helpTopic)}</span><input name="${name}" type="${type}" value="${escapeHtml(value)}" />${note ? `<small>${note}</small>` : ""}</label>`;
}

function botField(bot: BotConfig, label: string, fieldName: keyof BotConfig, type = "text", helpTopic = String(fieldName)): string {
  return `<label><span>${label}${helpButton(helpTopic)}</span><input data-edit-bot-field="${fieldName}" type="${type}" value="${escapeHtml(bot[fieldName])}" /></label>`;
}

function botTextarea(bot: BotConfig, label: string, fieldName: keyof BotConfig, note = "", helpTopic = String(fieldName)): string {
  const value = Array.isArray(bot[fieldName]) ? (bot[fieldName] as string[]).join("\n") : String(bot[fieldName] ?? "");
  return `<label><span>${label}${helpButton(helpTopic)}</span><textarea data-edit-bot-field="${fieldName}" rows="3">${escapeHtml(value)}</textarea>${note ? `<small>${note}</small>` : ""}</label>`;
}

function renderBotEditor(): string {
  const bot = snapshot.config.bots.find((item) => item.id === editingBotId);
  if (!bot) return "";
  const editingTask = bot.scheduledTasks?.find((task) => task.id === editingScheduledTaskId);
  const commandConflicts = commandBindingConflicts(bot);
  const provider = bot.provider ?? "lark";
  const botEditorSections: Array<{ id: BotEditorSection; label: string; detail: string; count?: string }> = [
    { id: "basic", label: "基础", detail: "名称、启用、提示" },
    { id: "platform", label: "平台", detail: "飞书身份、OAuth、连接器" },
    { id: "delivery", label: "投递", detail: "结果路由", count: String(bot.deliveryRoutes?.length ?? 0) },
    { id: "skills", label: "Skills", detail: "Skill 授权", count: String(bot.skillNames.length) },
    { id: "capabilities", label: "能力", detail: "MCP、应用、套件", count: String(bot.capabilityRefs?.filter((ref) => ref.enabled).length ?? 0) },
    { id: "commands", label: "命令", detail: "/xxx 映射", count: String(bot.commandBindings?.length ?? 0) },
    { id: "scheduled", label: "定时", detail: "任务与投递", count: String(bot.scheduledTasks?.length ?? 0) }
  ];
  const sectionClass = (section: BotEditorSection) => `bot-editor-section ${activeBotEditorSection === section ? "active" : ""}`;
  return `
    <div class="modal-backdrop" id="bot-editor-backdrop">
      <section class="release-modal bot-editor-modal" role="dialog" aria-modal="true" data-provider="${escapeHtml(provider)}">
        <div class="release-modal-header">
          <div>
            <p class="eyebrow">BOT CONFIGURATION</p>
            <h2>${escapeHtml(bot.name || "未命名机器人")}</h2>
          </div>
          <button type="button" class="ghost" id="close-bot-editor">关闭</button>
        </div>
        <form id="bot-editor-form" class="bot-editor-shell" data-active-section="${activeBotEditorSection}">
          <aside class="bot-editor-nav" aria-label="Bot 配置分组">
            ${botEditorSections.map((section) => `
              <button type="button" class="${activeBotEditorSection === section.id ? "active" : ""}" data-bot-editor-section="${section.id}">
                <span>${escapeHtml(section.label)}</span>
                ${section.count ? `<strong>${escapeHtml(section.count)}</strong>` : ""}
                <small>${escapeHtml(section.detail)}</small>
              </button>`).join("")}
          </aside>
          <div class="bot-editor-body">
      <section class="${sectionClass("basic")}" data-bot-editor-panel="basic">
      <div class="field-row">
        ${botField(bot, "机器人名称", "name", "text", "botName")}
        <label><span>启用${helpButton("botEnabled")}</span><select data-edit-bot-field="enabled"><option value="true" ${bot.enabled ? "selected" : ""}>启用</option><option value="false" ${!bot.enabled ? "selected" : ""}>停用</option></select></label>
      </div>
      <div class="field-row">
        ${botField(bot, "长任务提示秒数", "longTaskNoticeSeconds", "number")}
        ${botField(bot, "长任务提示文案", "longTaskNoticeText", "text")}
      </div>
      <label><span>向用户展示工作过程${helpButton("showProgress")}</span><select data-edit-bot-field="showProgress"><option value="false" ${!bot.showProgress ? "selected" : ""}>关闭</option><option value="true" ${bot.showProgress ? "selected" : ""}>开启</option></select><small>展示工具调用和检索进度，不泄露模型私有推理。</small></label>
      <label><span>上下文免艾特回复 Beta${helpButton("contextualReplyBetaEnabled")}</span><select data-edit-bot-field="contextualReplyBetaEnabled"><option value="false" ${!bot.contextualReplyBetaEnabled ? "selected" : ""}>关闭</option><option value="true" ${bot.contextualReplyBetaEnabled ? "selected" : ""}>开启 Beta</option></select><small>仅飞书群聊未 @ 消息生效。开启后该 Bot 会先判断职责，不确定则静默。</small></label>
      ${botField(bot, "历史补处理 Beta 上限", "maxBackfillMessages", "number")}
      <small class="bot-note">Agent 无法解决或需要人工授权时，会私聊此用户发送卡片。Owner 必须在飞书中有该应用的使用权限。</small>
      </section>
      <section class="${sectionClass("platform")}" data-bot-editor-panel="platform">
      <label><span>消息平台${helpButton("imProvider")}</span><select data-edit-bot-field="provider" id="bot-provider-select">
        <option value="lark" ${provider === "lark" ? "selected" : ""}>飞书</option>
        <option value="wecom" ${bot.provider === "wecom" ? "selected" : ""} disabled>企业微信（暂时封闭）</option>
        <option value="dingtalk" ${bot.provider === "dingtalk" ? "selected" : ""} disabled>钉钉（建设中）</option>
      </select><small>消息入口和默认回复平台。当前仅开放飞书；企业微信因官方能力限制暂时封闭，钉钉仅预留结构，二者不能启动监听。</small></label>
      <div class="provider-section provider-lark">
        <div class="skill-access-heading"><span>飞书主通道</span><small>事件订阅 / 消息回复 / 用户态 OAuth</small></div>
        <small>用于飞书 Bot 收消息、加处理中表情、回复消息和发起用户态 OAuth。每个 Bot 会使用独立 lark-cli HOME。</small>
      </div>
      <div class="provider-section provider-wecom">
        <div class="skill-access-heading"><span>企业微信主通道</span><small>暂时封闭</small></div>
        <div class="config-warning">
          <strong>企业微信能力暂时封闭</strong>
          <small>${escapeHtml(WECOM_PROVIDER_CLOSED_MESSAGE)}</small>
        </div>
        <div class="config-callout is-disabled">
          <strong>企业微信 CLI 缓存初始化已暂停</strong>
          <small>历史配置会保留，但当前版本不会写入 CLI 缓存，也不会启动企业微信轮询或事件桥。</small>
          <div class="form-actions inline-actions"><button type="button" class="ghost init-wecom-cli" data-id="${escapeHtml(bot.id)}" disabled>初始化/刷新企业微信 CLI 缓存</button></div>
          ${wecomInitStatus[bot.id] ? `<small class="inline-status ${escapeHtml(wecomInitStatus[bot.id].level)}">${escapeHtml(wecomInitStatus[bot.id].text)}</small>` : ""}
        </div>
      </div>
      <div class="provider-section provider-dingtalk config-warning">
        <strong>钉钉建设中</strong><small>当前仅保留配置结构，不能启动监听。请选择飞书或企业微信作为主消息平台。</small>
      </div>
      <label><span><span class="provider-copy provider-lark">飞书 App ID</span><span class="provider-copy provider-wecom">企业微信 Bot ID</span><span class="provider-copy provider-dingtalk">钉钉 App Key</span>${helpButton("appId")}</span><input data-edit-bot-field="appId" value="${escapeHtml(bot.appId)}" /></label>
      <label><span><span class="provider-copy provider-lark">飞书 App Secret</span><span class="provider-copy provider-wecom">企业微信 Bot Secret</span><span class="provider-copy provider-dingtalk">钉钉 App Secret</span>${helpButton("appSecret")}</span><input data-edit-bot-field="appSecret" type="password" value="${escapeHtml(bot.appSecret)}" /></label>
      <label class="provider-section provider-wecom"><span>企业微信事件桥命令${helpButton("wecomEventCommand")}</span><textarea id="wecom-event-command" rows="2" disabled placeholder="企业微信能力暂时封闭">${escapeHtml(bot.providerOptions?.eventCommand ?? "")}</textarea><small>企业微信 Provider 暂时封闭；此字段只保留历史值，当前版本不会执行该命令。</small></label>
      <div class="field-row provider-section provider-wecom">
        <label><span>轮询会话类型${helpButton("wecomPollChat")}</span><select id="wecom-poll-chat-type" disabled><option value="2" ${(bot.providerOptions?.pollChatType ?? "2") === "2" ? "selected" : ""}>群聊</option><option value="1" ${bot.providerOptions?.pollChatType === "1" ? "selected" : ""}>单聊</option></select></label>
        <label><span>轮询 Chat ID 列表${helpButton("wecomPollChat")}</span><textarea id="wecom-poll-chat-id" rows="3" disabled placeholder="企业微信轮询暂时封闭">${escapeHtml(bot.providerOptions?.pollChatId ?? "")}</textarea></label>
      </div>
      <div class="provider-section provider-wecom config-callout is-disabled">
        <strong>企业微信聊天列表获取已暂停</strong>
        <small>考虑到企业微信当前官方能力限制，应用不会调用 <code>wecom-cli msg get_msg_chat_list</code>。已保存的监听列表会保留供后续参考。</small>
        <div class="form-actions inline-actions"><button type="button" class="ghost fetch-wecom-chat-list" data-id="${escapeHtml(bot.id)}" disabled>获取聊天列表</button></div>
        ${renderWeComChatListSelector(bot)}
      </div>
      <div class="field-row provider-section provider-wecom">
        <label><span>轮询间隔(ms)</span><input id="wecom-poll-interval-ms" type="number" min="2000" disabled value="${escapeHtml(bot.providerOptions?.pollIntervalMs ?? "5000")}" /></label>
        <label><span>回看窗口(秒)${helpButton("wecomPollWindow")}</span><input id="wecom-poll-window-seconds" type="number" min="10" max="604800" disabled value="${escapeHtml(bot.providerOptions?.pollWindowSeconds ?? "300")}" /></label>
      </div>
      <label class="provider-section provider-wecom"><span>高级轮询 JSON 参数</span><textarea id="wecom-poll-payload" rows="2" disabled placeholder="企业微信轮询暂时封闭">${escapeHtml(bot.providerOptions?.pollPayload ?? "")}</textarea><small>企业微信轮询暂时封闭；此字段只保留历史值。</small></label>
      <div class="field-row provider-section provider-lark">
        <label><span>接收身份${helpButton("receiveIdentity")}</span><select data-edit-bot-field="receiveIdentity"><option value="bot" ${bot.receiveIdentity === "bot" ? "selected" : ""}>Bot</option><option value="user" ${bot.receiveIdentity === "user" ? "selected" : ""}>用户态</option></select></label>
        <label><span>回复身份${helpButton("replyIdentity")}</span><select data-edit-bot-field="replyIdentity"><option value="bot" ${bot.replyIdentity === "bot" ? "selected" : ""}>Bot</option><option value="user" ${bot.replyIdentity === "user" ? "selected" : ""}>用户态</option></select></label>
      </div>
      <div class="provider-section provider-lark">
        ${botField(bot, "处理中表情", "pendingReaction")}
        ${botField(bot, "Owner 飞书 open_id", "ownerOpenId")}
        ${botTextarea(bot, "用户态 OAuth 额外权限", "oauthScopes", "默认会申请 search:docs:read；这里可填写额外 scope，支持空格、逗号或换行分隔，例如 drive:export:readonly、docs:document:export。修改后需重新点击用户态 OAuth。")}
      </div>
      <div class="skill-access provider-section provider-not-lark">
        <div class="skill-access-heading"><span>飞书知识连接器${helpButton("larkConnector")}</span><small>${bot.connectors?.lark?.enabled ? "enabled" : "disabled"}</small></div>
        <small>当消息入口是企业微信时，仍可通过这里配置飞书知识库、云盘文件和云文档导出能力。留空则只使用主消息平台。</small>
        <label class="check"><input type="checkbox" id="lark-connector-enabled" ${bot.connectors?.lark?.enabled ? "checked" : ""}/><span><strong>启用飞书连接器</strong><small>用于跨平台知识检索和结果转发到飞书。</small></span></label>
        <div class="field-row">
          <label><span>飞书 App ID</span><input id="lark-connector-app-id" value="${escapeHtml(bot.connectors?.lark?.appId ?? "")}" /></label>
          <label><span>飞书 App Secret</span><input id="lark-connector-app-secret" type="password" value="${escapeHtml(bot.connectors?.lark?.appSecret ?? "")}" /></label>
        </div>
        <div class="field-row">
          <label><span>飞书 CLI 路径</span><input id="lark-connector-cli-path" value="${escapeHtml(bot.connectors?.lark?.cliPath ?? "")}" placeholder="留空使用内置 lark-cli" /></label>
          <label><span>飞书 Profile</span><input id="lark-connector-profile" value="${escapeHtml(bot.connectors?.lark?.profile ?? "")}" /></label>
        </div>
        <label><span>飞书 OAuth 额外权限</span><textarea id="lark-connector-oauth-scopes" rows="2">${escapeHtml((bot.connectors?.lark?.oauthScopes ?? []).join("\n"))}</textarea></label>
      </div>
      </section>
      <section class="${sectionClass("delivery")}" data-bot-editor-panel="delivery">
      <div class="skill-access">
        <div class="skill-access-heading"><span>结果投递路由${helpButton("deliveryRoutes")}</span><small>${bot.deliveryRoutes?.filter((route) => route.enabled).length ?? 0} enabled</small></div>
        <small>主回复仍回到原消息；这里可把最终结果复制投递到另一个平台 chat，例如企业微信收到问题后同步发送到飞书群。</small>
        <div class="command-binding-list">
          ${(bot.deliveryRoutes ?? []).map((route, index) => `
            <div class="command-binding-row">
              <label><span>路由 ID</span><input data-route-id="${index}" value="${escapeHtml(route.id)}" placeholder="例如 wechat-unread-summary" /></label>
              <label><span>名称</span><input data-route-name="${index}" value="${escapeHtml(route.name ?? "")}" placeholder="例如 同步到飞书群" /></label>
              <label><span>平台</span><select data-route-provider="${index}">
                <option value="lark" ${route.provider === "lark" ? "selected" : ""}>飞书</option>
                <option value="wecom" ${route.provider === "wecom" ? "selected" : ""} disabled>企业微信（暂时封闭）</option>
              </select></label>
              <label><span>启用</span><select data-route-enabled="${index}"><option value="true" ${route.enabled ? "selected" : ""}>启用</option><option value="false" ${!route.enabled ? "selected" : ""}>停用</option></select></label>
              <label class="command-wide"><span>Chat ID</span><input data-route-chat-id="${index}" value="${escapeHtml(route.chatId)}" placeholder="目标平台 chat_id" /></label>
              <button type="button" class="danger remove-delivery-route" data-index="${index}">删除路由</button>
            </div>`).join("") || `<div class="empty">当前没有额外投递路由。</div>`}
        </div>
        <div class="form-actions inline-actions"><button type="button" class="ghost add-delivery-route" data-id="${bot.id}">新增投递路由</button></div>
      </div>
      </section>
      <section class="${sectionClass("skills")}" data-bot-editor-panel="skills">
      <div class="skill-access">
        <div class="skill-access-heading"><span>允许访问的 Skills${helpButton("skillAccess")}</span><small>${bot.skillNames.length} / ${snapshot.skills.length} 已授权</small></div>
        <small>新增 Skill 默认不授权。可搜索后批量授权或取消当前筛选结果。</small>
        <div class="skill-access-controls">
          <input type="search" data-skill-filter="${bot.id}" placeholder="搜索名称或描述" />
          <select data-skill-auth-filter="${bot.id}"><option value="all">全部 Skills</option><option value="authorized">仅已授权</option><option value="unauthorized">仅未授权</option></select>
          <button type="button" class="ghost skill-select-visible" data-id="${bot.id}">授权筛选结果</button>
          <button type="button" class="ghost skill-clear-visible" data-id="${bot.id}">取消筛选结果</button>
        </div>
        <div class="skill-check-list">
          ${snapshot.skills.map((skill) => `<label class="check" data-bot-skill-row="${bot.id}" data-authorized="${bot.skillNames.includes(skill.name)}" data-skill-search="${escapeHtml(`${skill.name} ${skill.description}`.toLowerCase())}"><input type="checkbox" data-edit-bot-skill="${bot.id}" value="${escapeHtml(skill.name)}" ${bot.skillNames.includes(skill.name) ? "checked" : ""}/><span><strong>${escapeHtml(skill.name)}</strong><small>${escapeHtml(skill.description || skillSourceLabel(skill.source))} / ${skillSourceLabel(skill.source)}</small></span></label>`).join("") || `<small>请先导入 Skill 文件夹</small>`}
        </div>
      </div>
      </section>
      <section class="${sectionClass("capabilities")}" data-bot-editor-panel="capabilities">
      <div class="skill-access">
        <div class="skill-access-heading"><span>运行时内置能力</span><small>${bot.capabilityRefs?.filter((ref) => ref.kind === "runtime" && ref.enabled).length ?? 0} / 2 已授权</small></div>
        <small>运行时能力默认不授权。浏览器 Agent 自动化可进入 Agent，请只授权给可信 Bot；使用用户 Chrome 或敏感操作前会请求 Owner 确认。</small>
        <div class="skill-check-list">
          <label class="check">
            <input type="checkbox" data-edit-bot-runtime="${bot.id}" value="${LARK_CHAT_LIST_VIEWER_CAPABILITY_ID}" ${botHasCapability(bot, "runtime", LARK_CHAT_LIST_VIEWER_CAPABILITY_ID) ? "checked" : ""}/>
            <span><strong>飞书对话列表诊断</strong><small>允许运行台用当前 Bot 的 bot 身份调用 lark-cli im +chat-list，并按 chat_id 关联本地会话时间线。</small></span>
          </label>
          <label class="check">
            <input type="checkbox" data-edit-bot-runtime="${bot.id}" value="${BROWSER_AGENT_CAPABILITY_ID}" ${botHasCapability(bot, "runtime", BROWSER_AGENT_CAPABILITY_ID) ? "checked" : ""}/>
            <span><strong>浏览器 Agent 自动化</strong><small>允许 browser-use 根据 Skill 或客户要求自主操作浏览器；是否发送操作过程视频由 workflow 控制，敏感动作和可见浏览器模式需 Owner 确认。</small></span>
          </label>
        </div>
      </div>
      <div class="skill-access">
        <div class="skill-access-heading"><span>允许访问的 MCP${helpButton("mcpAccess")}</span><small>${bot.capabilityRefs?.filter((ref) => ref.kind === "mcp" && ref.enabled).length ?? 0} / ${snapshot.config.mcpServers.length} 已授权</small></div>
        <small>MCP 服务是全局配置、本机运行的工具能力。勾选后可通过策略决定是否开放给 Agent、命令和定时任务。</small>
        <div class="skill-check-list">
          ${snapshot.config.mcpServers.map((server) => `<label class="check capability-policy-row"><input type="checkbox" data-edit-bot-mcp="${bot.id}" value="${escapeHtml(server.id)}" ${botHasCapability(bot, "mcp", server.id) ? "checked" : ""}/><span><strong>${escapeHtml(server.name)}</strong><small>${escapeHtml(server.id)} / ${escapeHtml(server.transport)} / ${escapeHtml(server.description || (server.transport === "stdio" ? server.command : server.url) || "未提供描述")}</small></span>${capabilityPolicySelect(bot, "mcp", server.id)}</label>`).join("") || `<small>请先在配置页新增 MCP 服务。</small>`}
        </div>
      </div>
      <div class="skill-access">
        <div class="skill-access-heading"><span>允许访问的自定义应用${helpButton("customAppAccess")}</span><small>${bot.capabilityRefs?.filter((ref) => ref.kind === "app" && ref.enabled).length ?? 0} / ${snapshot.customApps.length} 已授权</small></div>
        <small>自定义应用导入后默认不授权。授权只记录 capability 引用，后续命令和定时任务会复用这层治理边界。</small>
        <div class="skill-check-list">
          ${snapshot.customApps.map((customApp) => `<label class="check capability-policy-row"><input type="checkbox" data-edit-bot-app="${bot.id}" value="${escapeHtml(customApp.id)}" ${botHasCapability(bot, "app", customApp.id) ? "checked" : ""}/><span><strong>${escapeHtml(customApp.name)}</strong><small>${escapeHtml(customApp.id)} / ${escapeHtml(customApp.entry.type)} / ${escapeHtml(customAppAvailabilityLabel(customApp))}${customAppExecutable(customApp) ? "" : " / 不会出现在命令或定时任务目标中"}</small></span>${capabilityPolicySelect(bot, "app", customApp.id)}</label>`).join("") || `<small>请先在“能力”页导入自定义应用。</small>`}
        </div>
      </div>
      <div class="skill-access">
        <div class="skill-access-heading"><span>允许访问的套件${helpButton("suiteAccess")}</span><small>${bot.capabilityRefs?.filter((ref) => ref.kind === "suite" && ref.enabled).length ?? 0} / ${snapshot.suites.length} 已授权</small></div>
        <small>套件挂载用于角色化和行业化能力编排，不自动替代底层 Skill、自定义应用或 MCP 授权；套件命令和普通 Agent 只会看到其中已实际授权的子能力。</small>
        <div class="skill-check-list">
          ${snapshot.suites.map((suite) => `<label class="check capability-policy-row"><input type="checkbox" data-edit-bot-suite="${bot.id}" value="${escapeHtml(suite.id)}" ${botHasCapability(bot, "suite", suite.id) ? "checked" : ""}/><span><strong>${escapeHtml(suite.name)}</strong><small>${escapeHtml(suite.id)} / ${escapeHtml(suite.description || "套件")}</small></span>${capabilityPolicySelect(bot, "suite", suite.id)}</label>`).join("") || `<small>请先在“能力”页导入套件。</small>`}
        </div>
      </div>
      </section>
      <section class="${sectionClass("commands")}" data-bot-editor-panel="commands">
      <div class="skill-access">
        <div class="skill-access-heading"><span>命令映射${helpButton("commandBindings")}</span><small>${bot.commandBindings?.filter((binding) => binding.enabled).length ?? 0} enabled</small></div>
        <small>命令会在收到 <code>/xxx 参数</code> 时优先执行，<code>/help</code> 会列出当前 Bot 可用命令。Skill 命令会只把请求交给目标 Skill；MCP 命令会聚焦调用目标 MCP；Suite 命令会在目标套件上下文中执行；Workflow 命令会按工作流 prompt 或 steps 执行；App 命令会直接执行目标自定义应用。</small>
        ${commandConflicts.length > 0 ? `<div class="config-warning"><strong>命令冲突</strong>${commandConflicts.map((item) => `<small>${escapeHtml(item)}</small>`).join("")}</div>` : ""}
        <div class="command-binding-list">
          ${(bot.commandBindings ?? []).map((binding, index) => `
            <div class="command-binding-row">
              <label><span>命令名</span><input data-command-name="${index}" value="${escapeHtml(binding.name)}" placeholder="例如 ppt" /></label>
              <label><span>别名</span><input data-command-aliases="${index}" value="${escapeHtml((binding.aliases ?? []).join(", "))}" placeholder="例如 deck, slides" /></label>
              <label><span>目标</span><select data-command-target="${index}">
                ${commandTargetOptions(bot).map((option) => `<option value="${escapeHtml(option.value)}" ${option.value === `${binding.target.capability.kind}:${binding.target.capability.id}` ? "selected" : ""}>${escapeHtml(option.label)}</option>`).join("")}
              </select></label>
              <label><span>启用</span><select data-command-enabled="${index}"><option value="true" ${binding.enabled ? "selected" : ""}>启用</option><option value="false" ${!binding.enabled ? "selected" : ""}>停用</option></select></label>
              <label class="command-wide"><span>说明</span><input data-command-description="${index}" value="${escapeHtml(binding.description ?? "")}" placeholder="在 UI 中说明命令用途" /></label>
              <label class="command-wide"><span>Prompt 模板</span><input data-command-template="${index}" value="${escapeHtml(binding.promptTemplate ?? "")}" placeholder="可选，使用 {{args}} 引用命令参数" /></label>
              <button type="button" class="danger remove-command-binding" data-index="${index}">删除命令</button>
            </div>`).join("") || `<div class="empty">当前没有命令。至少授权一个 Skill 或自定义应用后再新增。</div>`}
        </div>
        <div class="form-actions inline-actions"><button type="button" class="ghost add-command-binding" data-id="${bot.id}" ${commandTargetOptions(bot).length === 0 ? "disabled" : ""}>新增命令</button></div>
      </div>
      </section>
      <section class="${sectionClass("scheduled")}" data-bot-editor-panel="scheduled">
      <div class="skill-access">
        <div class="skill-access-heading"><span>定时任务${helpButton("scheduledTasks")}</span><small>${bot.scheduledTasks?.filter((task) => task.enabled).length ?? 0} enabled</small></div>
        <small>定时任务会在应用运行期间由本机调度执行，并把结果投递到指定 chat_id。支持 interval、daily、weekly 和 cron；命令目标要求先配置并启用对应命令；能力目标支持 Skill、MCP、套件、Workflow 和声明 scheduledCallable 的自定义应用。</small>
        <div class="scheduled-task-list">
          ${(bot.scheduledTasks ?? []).map((task, index) => renderScheduledTaskSummary(bot, task, index)).join("") || `<div class="empty">当前没有定时任务。</div>`}
        </div>
        <div class="form-actions inline-actions"><button type="button" class="ghost add-scheduled-task" data-id="${bot.id}">新增定时任务</button></div>
      </div>
      </section>
      <div class="form-actions bot-editor-actions">
        <div class="oauth-action-group provider-action provider-lark">
          <button type="button" class="ghost oauth-bot" data-id="${escapeHtml(bot.id)}" ${pendingAttr(`oauth:${bot.id}`)}>${actionPending(`oauth:${bot.id}`) ? "授权中" : larkUserOAuthButtonLabel(bot)}</button>
          ${renderLarkUserOAuthStatus(bot)}
        </div>
        <button type="button" class="danger remove-bot" data-id="${bot.id}">删除</button>
        <button type="submit" class="primary" ${pendingAttr(`save-bot:${bot.id}`)}>${actionPending(`save-bot:${bot.id}`) ? "保存中" : "保存 Bot 配置"}</button>
      </div>
          </div>
        </form>
      </section>
      ${editingTask ? renderScheduledTaskEditor(bot, editingTask, (bot.scheduledTasks ?? []).findIndex((task) => task.id === editingTask.id)) : ""}
    </div>
  `;
}

function discardScheduledTaskDraft(taskId: string): void {
  if (!taskId || !draftScheduledTaskIds.has(taskId) || !snapshot) return;
  for (const bot of snapshot.config.bots) {
    bot.scheduledTasks = (bot.scheduledTasks ?? []).filter((task) => task.id !== taskId);
  }
  draftScheduledTaskIds.delete(taskId);
}

function discardAllScheduledTaskDrafts(): void {
  if (draftScheduledTaskIds.size === 0 || !snapshot) return;
  for (const bot of snapshot.config.bots) {
    bot.scheduledTasks = (bot.scheduledTasks ?? []).filter((task) => !draftScheduledTaskIds.has(task.id));
  }
  draftScheduledTaskIds.clear();
}

function renderWeComChatListSelector(bot: BotConfig): string {
  const status = wecomChatListStatus[bot.id];
  if (!status) return "";
  const statusLine = `<small class="inline-status ${escapeHtml(status.level)}">${escapeHtml(status.text)}</small>`;
  if (!status.result || status.result.chats.length === 0) return statusLine;
  const selected = selectedWeComPollingTargets(bot.providerOptions?.pollChatId ?? "");
  return `
    ${statusLine}
    <div class="wecom-chat-list">
      ${status.result.chats.map((chat) => {
        const value = `2:${chat.chatId}`;
        const checked = selected.has(value) || selected.has(chat.chatId);
        const meta = [
          chat.lastMsgTime ? `最后消息 ${chat.lastMsgTime}` : "",
          typeof chat.msgCount === "number" ? `${chat.msgCount} 条` : ""
        ].filter(Boolean).join(" / ");
        return `<label class="check"><input type="checkbox" class="wecom-chat-select" value="${escapeHtml(value)}" ${checked ? "checked" : ""}/><span><strong>${escapeHtml(chat.chatName || chat.chatId)}</strong><small>${escapeHtml(chat.chatId)}${meta ? ` / ${escapeHtml(meta)}` : ""}</small></span></label>`;
      }).join("")}
    </div>
  `;
}

function selectedWeComPollingTargets(value: string): Set<string> {
  return new Set(value
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean));
}

function scheduledTaskScheduleText(task: ScheduledTask): string {
  if (task.schedule.type === "interval") return `间隔 / ${task.schedule.everyMinutes ?? 60} 分钟`;
  if (task.schedule.type === "daily") return `每天 / ${task.schedule.timeOfDay ?? "09:00"}`;
  if (task.schedule.type === "weekly") return `每周 / ${task.schedule.timeOfDay ?? "09:00"} / ${(task.schedule.weekdays ?? []).join(",") || "未配置"}`;
  return `Cron / ${task.schedule.cronExpression ?? "未配置"}`;
}

function scheduledTaskTargetText(task: ScheduledTask): string {
  if (task.target.type === "command") return `命令 / ${task.target.commandName ? `/${task.target.commandName}` : "未配置"}`;
  if (task.target.type === "capability") return `能力 / ${task.target.capability ? `${task.target.capability.kind}:${task.target.capability.id}` : "未配置"}`;
  return "Agent";
}

function renderScheduledTaskSummary(bot: BotConfig, task: ScheduledTask, index: number): string {
  const running = scheduledTaskIsRunning(bot.id, task.id);
  return `
    <article class="scheduled-task-list-row">
      <div>
        <strong>${escapeHtml(task.name)}</strong>
        <small>${task.enabled ? "启用" : "停用"} / ${escapeHtml(scheduledTaskScheduleText(task))} / ${escapeHtml(scheduledTaskTargetText(task))}</small>
        <small>投递：${escapeHtml(task.delivery.chatId || "未配置")} / 下次：${escapeHtml(task.nextRunAt ? new Date(task.nextRunAt).toLocaleString() : "未计划")}</small>
        ${(task.failureCount ?? 0) > 0 || task.retryAt || task.pausedReason ? `<small>治理：失败 ${escapeHtml(String(task.failureCount ?? 0))} 次${task.retryAt ? ` / 重试 ${escapeHtml(new Date(task.retryAt).toLocaleString())}` : ""}${task.pausedReason ? ` / 暂停：${escapeHtml(task.pausedReason)}` : ""}</small>` : ""}
      </div>
      <div class="scheduled-task-list-actions">
        <button type="button" class="ghost compact scheduled-task-observability" data-bot-id="${escapeHtml(bot.id)}" data-task-id="${escapeHtml(task.id)}">状态/日志</button>
        <button type="button" class="ghost compact run-scheduled-task" data-bot-id="${escapeHtml(bot.id)}" data-task-id="${escapeHtml(task.id)}" ${task.enabled && !running ? "" : "disabled"}>${running ? "执行中" : "立即执行"}</button>
        <button type="button" class="ghost compact edit-scheduled-task" data-task-id="${escapeHtml(task.id)}">编辑</button>
        <button type="button" class="danger compact remove-scheduled-task" data-index="${index}">删除</button>
      </div>
    </article>
  `;
}

function renderScheduledTaskEditor(bot: BotConfig, task: ScheduledTask, index: number): string {
  return `
    <div class="modal-backdrop" id="scheduled-task-backdrop">
      <section class="release-modal scheduled-task-modal" data-task-card="${index}" data-schedule-type="${escapeHtml(task.schedule.type)}" data-target-type="${escapeHtml(task.target.type)}">
        <div class="release-modal-header">
          <div><p class="eyebrow">SCHEDULED TASK</p><h2>${escapeHtml(task.name)}</h2></div>
          <button class="ghost release-close" id="close-scheduled-task-editor">关闭</button>
        </div>
        <div class="scheduled-task-editor-body">
          <div class="scheduled-task-header">
            <label><span>任务名</span><input data-task-name="${index}" value="${escapeHtml(task.name)}" placeholder="例如 每日质量日报" /></label>
            <label><span>启用</span><select data-task-enabled="${index}"><option value="true" ${task.enabled ? "selected" : ""}>启用</option><option value="false" ${!task.enabled ? "selected" : ""}>停用</option></select></label>
          </div>
          <div class="scheduled-task-section">
            <strong>计划</strong>
            <div class="scheduled-task-grid">
              <label><span>计划类型</span><select data-task-schedule-type="${index}">
                <option value="interval" ${task.schedule.type === "interval" ? "selected" : ""}>间隔 interval</option>
                <option value="daily" ${task.schedule.type === "daily" ? "selected" : ""}>每天 daily</option>
                <option value="weekly" ${task.schedule.type === "weekly" ? "selected" : ""}>每周 weekly</option>
                <option value="cron" ${task.schedule.type === "cron" ? "selected" : ""}>Cron 表达式</option>
              </select></label>
              <label><span>时区</span><input data-task-timezone="${index}" value="${escapeHtml(task.schedule.timezone)}" placeholder="Asia/Shanghai" /></label>
              <label class="schedule-interval"><span>间隔分钟</span><input data-task-every-minutes="${index}" type="number" min="5" value="${escapeHtml(task.schedule.everyMinutes ?? 60)}" /></label>
              <label class="schedule-daily schedule-weekly"><span>时间点</span><input data-task-time-of-day="${index}" value="${escapeHtml(task.schedule.timeOfDay ?? "09:00")}" placeholder="09:00" /></label>
              <label class="schedule-weekly"><span>周几</span><input data-task-weekdays="${index}" value="${escapeHtml((task.schedule.weekdays ?? [1]).join(","))}" placeholder="0-6，逗号分隔；0=周日" /></label>
              <label class="schedule-cron command-wide"><span>Cron 表达式</span><input data-task-cron-expression="${index}" value="${escapeHtml(task.schedule.cronExpression ?? "15 9 * * 1-5")}" placeholder="15 9 * * 1-5" /><small>5 段：分钟 小时 日 月 周；支持 *、列表、范围和步进。</small></label>
            </div>
          </div>
          <div class="scheduled-task-section">
            <strong>目标</strong>
            <div class="scheduled-task-grid">
              <label><span>目标类型</span><select data-task-target-type="${index}">
                <option value="agent" ${task.target.type === "agent" ? "selected" : ""}>Agent</option>
                <option value="command" ${task.target.type === "command" ? "selected" : ""}>命令</option>
                <option value="capability" ${task.target.type === "capability" ? "selected" : ""}>能力</option>
              </select></label>
              <label class="target-command"><span>命令目标</span><select data-task-command-name="${index}">
                ${scheduledCommandOptions(bot).map((name) => `<option value="${escapeHtml(name)}" ${name === task.target.commandName ? "selected" : ""}>/${escapeHtml(name)}</option>`).join("")}
              </select></label>
              <label class="target-capability"><span>能力目标</span><select data-task-capability="${index}">
                ${scheduledCapabilityOptions(bot).map((option) => `<option value="${escapeHtml(option.value)}" ${option.value === `${task.target.capability?.kind ?? ""}:${task.target.capability?.id ?? ""}` ? "selected" : ""}>${escapeHtml(option.label)}</option>`).join("")}
              </select></label>
              <label class="command-wide"><span>Prompt</span><textarea data-task-prompt="${index}" rows="5" placeholder="输入定时执行时使用的 prompt">${escapeHtml(task.target.prompt)}</textarea></label>
            </div>
          </div>
          <div class="scheduled-task-section">
            <strong>投递</strong>
            <div class="scheduled-task-grid">
              <label class="command-wide"><span>投递 chat_id</span><input data-task-chat-id="${index}" value="${escapeHtml(task.delivery.chatId)}" placeholder="oc_xxx 或已启用投递路由 ID" /><small>这里优先填写真实飞书 chat_id，例如 oc_xxx；兼容填写已启用的投递路由 ID，但不要填写空路由。</small></label>
            </div>
          </div>
          <div class="scheduled-task-section">
            <strong>治理</strong>
            <div class="scheduled-task-grid">
              <label><span>最大重试次数</span><input data-task-max-retries="${index}" type="number" min="0" max="20" value="${escapeHtml(task.retry?.maxRetries ?? 0)}" /><small>0 表示失败后不立即重试。</small></label>
              <label><span>重试延迟分钟</span><input data-task-retry-delay="${index}" type="number" min="1" max="1440" value="${escapeHtml(task.retry?.delayMinutes ?? 10)}" /></label>
              <label class="command-wide"><span>暂停原因</span><input value="${escapeHtml(task.pausedReason ?? "")}" placeholder="暂停自动排期后显示" disabled /></label>
            </div>
          </div>
          ${(() => {
            const running = scheduledTaskIsRunning(bot.id, task.id);
            return `<div class="form-actions">
            <button type="button" class="ghost" id="cancel-scheduled-task-editor">取消</button>
            <button type="button" class="primary run-scheduled-task" data-bot-id="${escapeHtml(bot.id)}" data-task-id="${escapeHtml(task.id)}" ${task.enabled && !draftScheduledTaskIds.has(task.id) && !running ? "" : "disabled"}>${running ? "执行中" : "立即执行已保存任务"}</button>
            <button type="button" class="primary" id="save-scheduled-task-editor" ${pendingAttr(`save-scheduled-task:${bot.id}:${task.id}`)}>${actionPending(`save-scheduled-task:${bot.id}:${task.id}`) ? "保存中" : "保存任务"}</button>
          </div>`;
          })()}
          <small class="form-hint">立即执行只运行已保存且启用的任务；新增草稿或刚修改的内容需要先保存。</small>
        </div>
      </section>
    </div>
  `;
}

function readScheduledTaskFromEditor(bot: BotConfig, index: number): ScheduledTask | null {
  const name = document.querySelector<HTMLInputElement>(`[data-task-name="${index}"]`)?.value.trim() ?? "";
  const scheduleType = (document.querySelector<HTMLSelectElement>(`[data-task-schedule-type="${index}"]`)?.value ?? "daily") as ScheduledTask["schedule"]["type"];
  const timezone = document.querySelector<HTMLInputElement>(`[data-task-timezone="${index}"]`)?.value.trim() || "Asia/Shanghai";
  const prompt = document.querySelector<HTMLTextAreaElement>(`[data-task-prompt="${index}"]`)?.value.trim() || "";
  const rawChatId = document.querySelector<HTMLInputElement>(`[data-task-chat-id="${index}"]`)?.value.trim() || "";
  const chatId = scheduledTaskDeliveryValue(bot, rawChatId);
  const targetType = (document.querySelector<HTMLSelectElement>(`[data-task-target-type="${index}"]`)?.value ?? "agent") as ScheduledTask["target"]["type"];
  const enabled = (document.querySelector<HTMLSelectElement>(`[data-task-enabled="${index}"]`)?.value ?? "true") === "true";
  if (!name || !prompt || !chatId) return null;
  const task = (bot.scheduledTasks ?? [])[index];
  const normalized: ScheduledTask = {
    id: task?.id ?? crypto.randomUUID(),
    botId: bot.id,
    enabled,
    name,
    schedule: {
      type: scheduleType,
      timezone
    },
    target: {
      type: targetType,
      prompt
    },
    delivery: {
      type: "chat",
      chatId
    },
    lastRunAt: task?.lastRunAt,
    nextRunAt: task?.nextRunAt,
    lastStatus: task?.lastStatus,
    failureCount: enabled ? undefined : task?.failureCount,
    retryAt: enabled ? undefined : task?.retryAt,
    pausedReason: enabled ? undefined : task?.pausedReason
  };
  const maxRetries = Math.max(0, Math.min(20, Number(document.querySelector<HTMLInputElement>(`[data-task-max-retries="${index}"]`)?.value ?? 0) || 0));
  const delayMinutes = Math.max(1, Math.min(1440, Number(document.querySelector<HTMLInputElement>(`[data-task-retry-delay="${index}"]`)?.value ?? 10) || 10));
  if (maxRetries > 0) normalized.retry = { maxRetries, delayMinutes };
  if (scheduleType === "interval") normalized.schedule.everyMinutes = Math.max(5, Number(document.querySelector<HTMLInputElement>(`[data-task-every-minutes="${index}"]`)?.value ?? 60) || 60);
  if (scheduleType === "daily" || scheduleType === "weekly") normalized.schedule.timeOfDay = document.querySelector<HTMLInputElement>(`[data-task-time-of-day="${index}"]`)?.value.trim() || "09:00";
  if (scheduleType === "weekly") {
    normalized.schedule.weekdays = [...new Set((document.querySelector<HTMLInputElement>(`[data-task-weekdays="${index}"]`)?.value ?? "")
      .split(",")
      .map((item) => Number(item.trim()))
      .filter((item) => Number.isInteger(item) && item >= 0 && item <= 6))];
  }
  if (scheduleType === "cron") normalized.schedule.cronExpression = document.querySelector<HTMLInputElement>(`[data-task-cron-expression="${index}"]`)?.value.trim().replace(/\s+/g, " ") || "";
  if (targetType === "command") normalized.target.commandName = document.querySelector<HTMLSelectElement>(`[data-task-command-name="${index}"]`)?.value.trim() || "";
  if (targetType === "capability") {
    const raw = document.querySelector<HTMLSelectElement>(`[data-task-capability="${index}"]`)?.value ?? "";
    const [kind, id] = raw.split(":");
    if (kind && id) normalized.target.capability = { kind: kind as "skill" | "mcp" | "app" | "suite" | "workflow", id };
  }
  return normalized;
}

function scheduledTaskDeliveryValue(bot: BotConfig, value: string): string {
  const raw = value.trim();
  if (!raw) return "";
  const route = (bot.deliveryRoutes ?? []).find((item) => item.enabled && (item.id === raw || item.name === raw));
  return route?.chatId.trim() || raw;
}

function modelProviderStatus(provider: ModelProviderConfig): { label: string; className: string; detail: string } {
  if (!provider.enabled) return { label: "已停用", className: "disabled", detail: "不会参与模型调度" };
  const missing = [!provider.baseUrl && "Base URL", !provider.model && "模型", !provider.apiKey && "API Key"].filter(Boolean);
  if (missing.length > 0) return { label: "待补充", className: "warning", detail: `缺少 ${missing.join("、")}` };
  return { label: "可用", className: "ready", detail: provider.multimodalEnabled ? "文本 / 多模态" : "文本" };
}

function renderModelProviderRows(c: AppConfig): string {
  const providers = modelProviders(c);
  return `<div class="model-provider-list">
    ${providers.map((provider, index) => {
      const status = modelProviderStatus(provider);
      return `<button type="button" class="model-provider-list-row" data-edit-model-provider="${index}">
        <span class="model-provider-list-icon">${escapeHtml(provider.name.trim().slice(0, 2).toUpperCase() || `P${index + 1}`)}</span>
        <span class="model-provider-list-main">
          <span class="model-provider-list-title"><strong>${escapeHtml(provider.name || `Provider ${index + 1}`)}</strong><em class="model-provider-status ${status.className}">${status.label}</em></span>
          <small>${escapeHtml(provider.id)} · ${provider.compatibilityMode === "openai" ? "OpenAI-compatible" : "Anthropic-compatible"} · ${escapeHtml(provider.model || "未配置模型")}</small>
        </span>
        <span class="model-provider-list-meta"><small>${escapeHtml(status.detail)}</small><span>编辑</span></span>
      </button>`;
    }).join("")}
  </div>`;
}

function providerForEditor(): ModelProviderConfig {
  const providers = modelProviders(snapshot.config);
  if (editingModelProviderIndex !== "new" && editingModelProviderIndex !== null && providers[editingModelProviderIndex]) {
    return providers[editingModelProviderIndex];
  }
  const index = providers.length;
  return {
    id: `provider-${index + 1}`,
    name: `Provider ${index + 1}`,
    enabled: true,
    baseUrl: "",
    model: "",
    apiKey: "",
    apiKeyEnv: "ANTHROPIC_AUTH_TOKEN",
    compatibilityMode: "anthropic",
    multimodalEnabled: true
  };
}

function renderModelProviderEditor(): string {
  const provider = providerForEditor();
  const isNew = editingModelProviderIndex === "new";
  const providers = modelProviders(snapshot.config);
  return `<div class="modal-backdrop" id="model-provider-editor-backdrop">
    <section class="release-modal model-provider-modal" role="dialog" aria-modal="true" aria-labelledby="model-provider-editor-title">
      <div class="release-modal-header">
        <div>
          <p class="eyebrow">MODEL PROVIDER</p>
          <h2 id="model-provider-editor-title">${isNew ? "新增模型 Provider" : escapeHtml(provider.name || "编辑模型 Provider")}</h2>
        </div>
        <button type="button" class="ghost" id="close-model-provider-editor">关闭</button>
      </div>
      <form id="model-provider-editor-form" class="model-provider-modal-form">
        <div class="model-provider-modal-body">
          <div class="config-page-note">Claude Agent 主链路优先使用 Anthropic-compatible；browser-use 优先使用 OpenAI-compatible，必要时回退。</div>
          <section class="model-provider-form-section">
            <div class="model-provider-form-heading"><strong>基本信息</strong><small>标识、名称与启停状态</small></div>
            <div class="model-provider-grid">
              <label><span>Provider ID</span><input name="modelProviderId" value="${escapeHtml(provider.id)}" placeholder="provider-${providers.length + 1}" /></label>
              <label><span>Provider 名称${helpButton("providerName")}</span><input name="modelProviderName" value="${escapeHtml(provider.name)}" placeholder="Claude Compatible" /></label>
              <label><span>启用状态</span><select name="modelProviderEnabled"><option value="true" ${provider.enabled ? "selected" : ""}>启用</option><option value="false" ${!provider.enabled ? "selected" : ""}>停用</option></select></label>
            </div>
          </section>
          <section class="model-provider-form-section">
            <div class="model-provider-form-heading"><strong>连接配置</strong><small>API 地址、模型与认证</small></div>
            <div class="model-provider-grid">
              <label class="command-wide"><span>Base URL${helpButton("baseUrl")}</span><input name="modelProviderBaseUrl" type="url" value="${escapeHtml(provider.baseUrl)}" placeholder="服务商提供的 Anthropic / OpenAI 兼容地址" /></label>
              <label><span>模型${helpButton("model")}</span><input name="modelProviderModel" value="${escapeHtml(provider.model)}" placeholder="模型名称" /></label>
              <label><span>接口兼容模式</span><select name="modelProviderCompatibilityMode"><option value="anthropic" ${provider.compatibilityMode !== "openai" ? "selected" : ""}>Anthropic-compatible</option><option value="openai" ${provider.compatibilityMode === "openai" ? "selected" : ""}>OpenAI-compatible</option></select></label>
              <label><span>API Key${helpButton("apiKey")}</span><input name="modelProviderApiKey" type="password" value="${escapeHtml(provider.apiKey)}" autocomplete="off" /></label>
              <label><span>API Key 环境变量</span><input name="modelProviderApiKeyEnv" value="${escapeHtml(provider.apiKeyEnv || "ANTHROPIC_AUTH_TOKEN")}" /></label>
            </div>
          </section>
          <section class="model-provider-form-section">
            <div class="model-provider-form-heading"><strong>能力声明</strong><small>用于 Runtime 选择适合的 Provider</small></div>
            <div class="model-provider-grid">
              <label><span>多模态视觉能力${helpButton("multimodalEnabled")}</span><select name="modelProviderMultimodal"><option value="true" ${provider.multimodalEnabled ? "selected" : ""}>启用</option><option value="false" ${!provider.multimodalEnabled ? "selected" : ""}>禁用</option></select></label>
            </div>
          </section>
        </div>
        <div class="model-provider-modal-actions">
          ${!isNew && providers.length > 1 ? `<button type="button" class="danger" id="delete-model-provider">删除 Provider</button>` : "<span></span>"}
          <div><button type="button" class="ghost" id="cancel-model-provider-editor">取消</button><button type="submit" class="primary" ${pendingAttr("save-model-provider")}>${actionPending("save-model-provider") ? "保存中" : "保存 Provider"}</button></div>
        </div>
      </form>
    </section>
  </div>`;
}

function renderConfig(): string {
  const c = snapshot.config;
  const providers = modelProviders(c);
  const completeProviders = completeModelProviders(c);
  const browserWorkflowGovernance = c.runtime.browserWorkflowGovernance;
  return `
    <form id="config-form" class="config-form">
      <section class="config-grid">
        ${activeConfigSection === "model" ? `<div class="panel config-panel model-provider-panel">
          <div class="panel-title"><span>MODEL PROVIDER</span><div class="panel-title-actions"><small>${completeProviders.length} / ${providers.length} 可用</small><button type="button" class="ghost compact" id="add-model-provider">新增 Provider</button></div></div>
          <div class="config-page-note">列表只展示 Provider 状态。点击列表行查看或修改详情；新增和编辑都在独立窗口中完成。</div>
          ${renderModelProviderRows(c)}
        </div>` : ""}
        ${activeConfigSection === "runtimeModel" ? `<div class="panel config-panel">
          <div class="panel-title"><span>MODEL DISPATCH</span><small>Strategy / Failover</small></div>
          <label><span>MODEL PROVIDER 使用策略${helpButton("modelProviderStrategy")}</span><select name="modelProviderStrategy"><option value="round-robin" ${c.model.strategy?.mode !== "random" ? "selected" : ""}>轮流</option><option value="random" ${c.model.strategy?.mode === "random" ? "selected" : ""}>随机</option></select><small>只会在已启用且 Base URL、模型、API Key 都完整的 Provider 中选择。</small></label>
          <label><span>失败切换${helpButton("modelProviderStrategy")}</span><select name="modelProviderFailover"><option value="false" ${!c.model.strategy?.failoverOnFailure ? "selected" : ""}>关闭，失败直接报错</option><option value="true" ${c.model.strategy?.failoverOnFailure ? "selected" : ""}>开启，失败后尝试下一个 Provider</option></select></label>
        </div>` : ""}
        ${activeConfigSection === "runtimeAgent" ? `<div class="panel config-panel">
          <div class="panel-title"><span>AGENT LIMITS</span><small>Concurrency / Turns</small></div>
          <label><span>最大并发任务数${helpButton("maxConcurrentTasks")}</span><input name="maxConcurrentTasks" type="number" min="1" max="20" value="${c.runtime.maxConcurrentTasks}" /><small>不同会话最多同时运行的 Agent 数量；同一会话仍按顺序处理。</small></label>
          <label><span>单次 Agent 最大步数${helpButton("maxAgentTurns")}</span><input name="maxAgentTurns" type="number" min="10" max="100" value="${c.runtime.maxAgentTurns ?? 60}" /><small>复杂 Skill 或飞书资料检索会消耗更多工具调用步数；默认 60。</small></label>
          <label><span>浏览器 Agent 授权周期（分钟）${helpButton("browserAgentApprovalTtlMinutes")}</span><input name="browserAgentApprovalTtlMinutes" type="number" min="1" max="1440" value="${c.runtime.browserAgentApprovalTtlMinutes ?? 30}" /><small>Owner 通过后同类浏览器任务免审批和保活续期提醒的周期；Owner 拒绝才关闭浏览器工作台。</small></label>
        </div>` : ""}
        ${activeConfigSection === "browserGovernance" ? `<div class="panel config-panel">
          <div class="panel-title"><span>BROWSER GOVERNANCE</span><small>Workflow Kit</small></div>
          <div class="panel-subsection">
            <h4>浏览器 Skill 扩展治理${helpButton("browserWorkflowGovernance")}</h4>
            <label><span>启用 Runtime-only 治理</span><select name="browserWorkflowGovernanceEnabled"><option value="true" ${browserWorkflowGovernance?.enabled !== false ? "selected" : ""}>启用</option><option value="false" ${browserWorkflowGovernance?.enabled === false ? "selected" : ""}>停用</option></select><small>命中 Skill browser-workflow 或通用后台规则时，禁用默认 Playwright MCP 并交给 Browser Agent Runtime。</small></label>
            <label><span>默认 Runtime-only</span><select name="browserWorkflowDefaultRuntimeOnly"><option value="true" ${browserWorkflowGovernance?.defaultRuntimeOnly !== false ? "selected" : ""}>是</option><option value="false" ${browserWorkflowGovernance?.defaultRuntimeOnly === false ? "selected" : ""}>否</option></select><small>Skill 未在 browser-workflow.json 声明 runtimeOnly 时使用此默认值。</small></label>
            <label><span>默认禁用工具</span><textarea name="browserWorkflowDefaultForbiddenTools" rows="2">${escapeHtml(governanceLines(browserWorkflowGovernance?.defaultForbiddenTools ?? ["mcp__playwright__browser_*"]))}</textarea><small>每行或逗号分隔。默认禁用 mcp__playwright__browser_*，避免后台状态落到默认 MCP 会话。</small></label>
            <label><span>默认审批模式</span><input name="browserWorkflowDefaultConfirmationMode" value="${escapeHtml(browserWorkflowGovernance?.defaultConfirmationMode ?? "runtime-owner-approval")}" /><small>默认 runtime-owner-approval；Skill 未声明 confirmationMode 时继承。</small></label>
            <label><span>通用后台触发词</span><textarea name="browserWorkflowBackofficeTriggers" rows="3">${escapeHtml(governanceLines(browserWorkflowGovernance?.genericBackofficeTriggers))}</textarea><small>如 OMS、ERP、CRM、后台、管理系统等；具体客户系统优先写入 Skill 的 browser-workflow.json triggers。</small></label>
            <label><span>网页操作意图词</span><textarea name="browserWorkflowIntentTriggers" rows="3">${escapeHtml(governanceLines(browserWorkflowGovernance?.browserIntentTriggers))}</textarea><small>如 打开、访问、查询、点击、填写、截图、提交等。</small></label>
            <label><span>人工认证触发词</span><textarea name="browserWorkflowManualAuthTriggers" rows="3">${escapeHtml(governanceLines(browserWorkflowGovernance?.manualAuthTriggers))}</textarea><small>如 扫码、二维码、企业微信登录、OAuth、SSO 等。</small></label>
            <label><span>敏感动作触发词</span><textarea name="browserWorkflowSensitiveActionTriggers" rows="3">${escapeHtml(governanceLines(browserWorkflowGovernance?.sensitiveActionTriggers))}</textarea><small>如 保存、确认、会员调整、权限、导出、删除等。</small></label>
          </div>
        </div>` : ""}
        ${activeConfigSection === "appearance" ? `<div class="panel config-panel">
          <div class="panel-title"><span>APPEARANCE</span><small>Client UI</small></div>
          <label><span>界面主题${helpButton("uiTheme")}</span><select name="uiTheme"><option value="system" ${c.ui.theme === "system" ? "selected" : ""}>跟随系统</option><option value="light" ${c.ui.theme === "light" ? "selected" : ""}>浅色</option><option value="dark" ${c.ui.theme === "dark" ? "selected" : ""}>深色</option></select><small>切换应用界面外观，不影响模型、Bot 或权限行为。</small></label>
        </div>` : ""}
        ${activeConfigSection === "customApps" ? `<div class="panel config-panel">
          <div class="panel-title"><span>CUSTOM APPS</span><small>Artifacts</small></div>
          <label><span>自定义应用产物自动清理${helpButton("customAppArtifacts")}</span><select name="customAppArtifactsAutoCleanup"><option value="false" ${!c.runtime.customAppArtifacts?.autoCleanup ? "selected" : ""}>关闭，仅手动清理</option><option value="true" ${c.runtime.customAppArtifacts?.autoCleanup ? "selected" : ""}>开启，刷新存储统计时清理过期产物</option></select><small>只清理会话 workspace 下 apps/&lt;app-id&gt; 的运行产物，不删除自定义应用本体。</small></label>
          <label><span>自定义应用产物保留天数${helpButton("customAppArtifacts")}</span><input name="customAppArtifactsRetentionDays" type="number" min="1" max="90" value="${c.runtime.customAppArtifacts?.retentionDays ?? 7}" /><small>用于判断截图、临时文件和调试产物何时过期；范围 1-90 天。</small></label>
          <div class="config-page-note">回复后处理属于具体自定义应用，请在左侧“自定义应用”中打开应用详情配置。</div>
        </div>` : ""}
        ${activeConfigSection === "market" ? `<div class="panel config-panel">
          <div class="panel-title"><span>SKILL MARKET</span><div class="panel-title-actions"><small>Built-in Git client / HTTPS</small><button type="button" class="ghost compact" id="sync-market" ${pendingAttr("sync-market", !(c.skillMarket.enabled && c.skillMarket.repositoryUrl))}>${actionPending("sync-market") ? "同步中" : "立即同步"}</button></div></div>
          <label><span>启用技能市场${helpButton("marketEnabled")}</span><select name="marketEnabled"><option value="true" ${c.skillMarket.enabled ? "selected" : ""}>启用</option><option value="false" ${!c.skillMarket.enabled ? "selected" : ""}>停用</option></select></label>
          ${field("HTTPS Git 仓库", "marketRepositoryUrl", c.skillMarket.repositoryUrl, "url", "应用内置 Git 客户端，不依赖本机 Git；仅支持 HTTPS URL")}
          ${field("分支", "marketBranch", c.skillMarket.branch)}
          ${field("访问 Token（可选）", "marketToken", c.skillMarket.token, "password", "私有仓库使用；仅保存在本机配置")}
        </div>` : ""}
        ${activeConfigSection === "mcp" ? `<div class="panel config-panel">
          <div class="panel-title"><span>MCP SERVERS ${helpButton("mcpServers")}</span><div class="panel-title-actions"><small>${c.mcpServers.length} configured</small><button type="button" class="ghost compact" id="add-mcp-server">新增 MCP</button></div></div>
          <div class="command-binding-list config-inline-list">
            ${c.mcpServers.map((server, index) => `
              <div class="command-binding-row">
                <label><span>名称</span><input data-mcp-name="${index}" value="${escapeHtml(server.name)}" placeholder="例如 质量库" /></label>
                <label><span>ID</span><input data-mcp-id="${index}" value="${escapeHtml(server.id)}" placeholder="quality-db" /></label>
                <label><span>传输${helpButton("mcpTransport")}</span><select data-mcp-transport="${index}"><option value="stdio" ${server.transport === "stdio" ? "selected" : ""}>stdio</option><option value="http" ${server.transport === "http" ? "selected" : ""}>HTTP 占位</option><option value="sse" ${server.transport === "sse" ? "selected" : ""}>SSE 占位</option></select></label>
                <label><span>启用</span><select data-mcp-enabled="${index}"><option value="true" ${server.enabled ? "selected" : ""}>启用</option><option value="false" ${!server.enabled ? "selected" : ""}>停用</option></select></label>
                <label class="command-wide"><span>命令${helpButton("mcpCommand")}</span><input data-mcp-command="${index}" value="${escapeHtml(server.command)}" placeholder="node" /></label>
                <label class="command-wide"><span>参数</span><input data-mcp-args="${index}" value="${escapeHtml(server.args.join(" "))}" placeholder="dist/server.js --mode prod" /></label>
                <label class="command-wide"><span>HTTP/SSE URL${helpButton("mcpUrl")}</span><input data-mcp-url="${index}" value="${escapeHtml(server.url ?? "")}" placeholder="https://example.com/mcp" /><small>HTTP/SSE 当前仅保存配置并提示诊断，运行时注入和协议探测待后续验证。</small></label>
                <label class="command-wide"><span>环境变量${helpButton("mcpEnv")}</span><input data-mcp-env="${index}" value="${escapeHtml(server.env.map((item) => `${item.name}=${item.value}`).join("\n"))}" placeholder="TOKEN=xxx" /></label>
                <label><span>超时(ms)</span><input data-mcp-timeout="${index}" type="number" min="1000" value="${escapeHtml(server.timeoutMs ?? "")}" placeholder="5000" /></label>
                <label><span>始终加载</span><select data-mcp-always-load="${index}"><option value="false" ${!server.alwaysLoad ? "selected" : ""}>否</option><option value="true" ${server.alwaysLoad ? "selected" : ""}>是</option></select></label>
                <label class="command-wide"><span>说明</span><input data-mcp-description="${index}" value="${escapeHtml(server.description ?? "")}" placeholder="说明此 MCP 服务用途" /></label>
                <button type="button" class="danger remove-mcp-server" data-index="${index}">删除 MCP</button>
              </div>`).join("") || `<div class="empty">当前没有 MCP 服务。</div>`}
          </div>
        </div>` : ""}
        ${activeConfigSection === "bots" ? `<div class="panel config-panel">
          <div class="panel-title"><span>BOT REGISTRY ${helpButton("botList")}</span><div class="panel-title-actions"><small>${c.bots.length} configured</small><button type="button" class="ghost compact" id="add-bot">新增机器人</button></div></div>
          <div class="config-bot-list">
            ${c.bots.map((bot) => `
              <button type="button" class="config-bot-row" data-edit-bot="${escapeHtml(bot.id)}">
                <span>${statusDot(bot.enabled)}<strong>${escapeHtml(bot.name || "未命名机器人")}</strong></span>
                <small>${escapeHtml(imProviderLabel(bot.provider))} / ${escapeHtml(bot.appId || "未配置 App ID")} / ${bot.skillNames.length} Skills / ${bot.capabilityRefs?.filter((ref) => ref.enabled).length ?? 0} capability refs / ${bot.oauthScopes?.length ?? 0} extra scopes</small>
              </button>`).join("") || `<div class="empty">还没有机器人。点击下方按钮新增。</div>`}
          </div>
        </div>` : ""}
      </section>
      ${activeConfigSection === "model"
        ? `<div class="form-actions config-save-bar"><small>Provider 的新增、编辑和删除都在详情窗口中独立保存并立即刷新 Runtime。</small></div>`
        : `<div class="form-actions config-save-bar"><small>配置修改只在点击保存后生效，保存会重新初始化 Runtime。</small><button type="submit" class="primary" ${pendingAttr("save-config")}>${actionPending("save-config") ? "保存中" : "保存配置"}</button></div>`}
    </form>
  `;
}

function newBot(): BotConfig {
  return {
    id: crypto.randomUUID(),
    name: `机器人 ${snapshot.config.bots.length + 1}`,
    enabled: true,
    provider: "lark",
    cliPath: "",
    profile: "",
    appId: "",
    appSecret: "",
    receiveIdentity: "bot",
    replyIdentity: "bot",
    eventTypes: ["im.message.receive_v1"],
    providerOptions: {},
    connectors: {},
    deliveryRoutes: [],
    oauthScopes: [],
    skillNames: [],
    capabilityRefs: [],
    commandBindings: [],
    scheduledTasks: [],
    pendingReaction: "OnIt",
    ownerOpenId: "",
    showProgress: false,
    contextualReplyBetaEnabled: false,
    maxBackfillMessages: 50,
    longTaskNoticeSeconds: 0,
    longTaskNoticeText: "这个问题还在处理中，我会继续完成并在结果出来后回复。"
  };
}

async function submitSystemAssistantPrompt(text: string): Promise<void> {
  if (!text.trim()) return;
  shouldScrollSystemAssistantToBottom = true;
  await withUiPending("system-assistant", async () => {
    const response = await window.quarkfanTools.assistantSendMessage(selectedAssistantChatId || undefined, text);
    selectedAssistantChatId = response.chatId;
    lastAssistantDraft = response.drafts[0] ?? lastAssistantDraft;
    systemAssistant = await window.quarkfanTools.assistantState();
    shouldScrollSystemAssistantToBottom = true;
  });
}

function scrollSystemAssistantToBottom(): void {
  const messages = document.querySelector<HTMLElement>(".assistant-messages");
  if (messages) messages.scrollTop = messages.scrollHeight;
}

function scrollBuilderChatToBottom(): void {
  const messages = document.querySelector<HTMLElement>(".builder-chat-messages");
  if (messages) messages.scrollTop = messages.scrollHeight;
}

function builderChatOptions(): { targetSkillName?: string; mode?: "create-skill" | "create-browser" | "revise-skill" | "revise-browser" | "config" } {
  return {
    mode: builderMode,
    targetSkillName: builderMode === "revise-skill" || builderMode === "revise-browser" ? selectedBuilderSkillName : undefined
  };
}

async function runSystemAssistantNavigation(actionId: string): Promise<void> {
  const actions = systemAssistant.chats
    .flatMap((chat) => chat.messages)
    .flatMap((message) => message.navigationActions ?? []);
  const action = actions.find((item) => item.id === actionId);
  if (!action) return;
  const target = action.target;
  activeView = target.view;
  if (target.view === "console") {
    activeConsoleSection = target.section ?? "bots";
    if (target.botId) selectedBotId = target.botId;
  }
  if (target.view === "config") {
    activeConfigSection = target.section ?? "model";
    if (target.botId) editingBotId = target.botId;
  }
  if (target.view === "capabilities") {
    activeCapabilitySection = target.section ?? "overview";
    [capabilityAudit, platformDiagnostics] = await Promise.all([
      window.quarkfanTools.capabilityAudit(),
      window.quarkfanTools.platformDiagnostics()
    ]);
  }
  if (target.view === "scheduled") {
    activeScheduledSection = target.section ?? "tasks";
    scheduledRuns = await window.quarkfanTools.scheduledRuns();
  }
  if (target.view === "storage") storage = await window.quarkfanTools.storageStats();
  if (target.view === "builder") builder = await window.quarkfanTools.builderState();
  showSystemAssistant = false;
  render();
}

function bindEvents(): void {
  const readFastWorkflowEditor = (): FastWorkflow | null => {
    const value = <T extends HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(id: string) => document.querySelector<T>(`#${id}`)?.value.trim() || "";
    const words = (input: string) => [...new Set(input.split(/[\s,，]+/).map((item) => item.trim().toLowerCase()).filter(Boolean))];
    const id = value<HTMLInputElement>("fast-workflow-id").toLowerCase();
    const name = value<HTMLInputElement>("fast-workflow-name");
    const commands = words(value<HTMLInputElement>("fast-workflow-commands"));
    const keywords = words(value<HTMLInputElement>("fast-workflow-keywords"));
    const actionType = value<HTMLSelectElement>("fast-workflow-action") === "command" ? "command" : "reply";
    const chatType = value<HTMLSelectElement>("fast-workflow-chat-type");
    if (!id || !/^[a-z0-9][a-z0-9._-]*$/.test(id)) {
      setUiFeedback("error", "稳定 ID 无效", "请使用小写字母、数字、点、下划线或连字符，并以字母或数字开头。");
      return null;
    }
    if (!name || (commands.length === 0 && keywords.length === 0)) {
      setUiFeedback("error", "请补齐工作流信息", "至少填写名称，并配置一个命令或关键词触发词。");
      return null;
    }
    if (actionType === "command" && !value<HTMLSelectElement>("fast-workflow-command-target")) {
      setUiFeedback("error", "请选择委派命令", "委派命令需要选择已启用的 Bot 命令；也可以改为模板回复。");
      return null;
    }
    return {
      id,
      name,
      enabled: value<HTMLSelectElement>("fast-workflow-enabled") !== "false",
      botIds: [...document.querySelectorAll<HTMLInputElement>("[data-fast-editor-bot]:checked")].map((item) => item.value),
      priority: Math.max(0, Math.min(1000, Number(value<HTMLInputElement>("fast-workflow-priority")) || 100)),
      triggers: { commands, keywords },
      scope: {
        chatTypes: chatType === "group" || chatType === "p2p" ? [chatType] : [],
        chatIds: words(value<HTMLInputElement>("fast-workflow-chat-ids")),
        requireMention: Boolean(document.querySelector<HTMLInputElement>("#fast-workflow-require-mention")?.checked)
      },
      action: actionType === "command"
        ? { type: "command", commandName: value<HTMLSelectElement>("fast-workflow-command-target") }
        : { type: "reply", replyTemplate: value<HTMLTextAreaElement>("fast-workflow-template") },
      description: value<HTMLTextAreaElement>("fast-workflow-description") || undefined
    };
  };
  const addFastWorkflow = (checkin = false): void => {
    const next = structuredClone(snapshot.config);
    const count = (next.fastWorkflows ?? []).length + 1;
    const id = checkin ? `hotel-checkin-${count}` : `fast-workflow-${count}`;
    next.fastWorkflows = [...(next.fastWorkflows ?? []), checkin ? {
      id,
      name: "活动酒店签到入口",
      enabled: false,
      botIds: [],
      priority: 200,
      triggers: { commands: ["checkin"], keywords: ["签到", "办理入住"] },
      scope: { chatTypes: ["group"] },
      action: { type: "reply", replyTemplate: "已收到签到请求。请在本条消息前发送本人身份证照片和手写房号后，再 @{{botName}} 使用 /checkin。当前已检测到 {{resourceCount}} 个附件。" },
      description: "安全的签到入口模板。接入本地受控 OCR 和飞书数据表应用后，再改为委派命令。"
    } : {
      id,
      name: `高速工作流 ${count}`,
      enabled: false,
      botIds: [],
      priority: 100,
      triggers: { commands: [], keywords: [] },
      scope: {},
      action: { type: "reply", replyTemplate: "已收到 {{workflowName}} 请求。" }
    }];
    snapshot = { ...snapshot, config: next };
    activeCapabilitySection = "fast-workflows";
    editingFastWorkflowId = id;
    draftFastWorkflowIds.add(id);
    render();
  };
  document.querySelector<HTMLButtonElement>("#add-fast-workflow")?.addEventListener("click", () => addFastWorkflow());
  document.querySelector<HTMLButtonElement>("#add-checkin-fast-workflow")?.addEventListener("click", () => addFastWorkflow(true));
  document.querySelectorAll<HTMLButtonElement>(".edit-fast-workflow").forEach((button) => {
    button.onclick = () => {
      editingFastWorkflowId = button.dataset.fastWorkflowId || "";
      render();
      document.querySelector<HTMLInputElement>("#fast-workflow-name")?.focus();
    };
  });
  const closeFastWorkflowEditor = (): void => {
    if (draftFastWorkflowIds.delete(editingFastWorkflowId)) {
      const next = structuredClone(snapshot.config);
      next.fastWorkflows = (next.fastWorkflows ?? []).filter((item) => item.id !== editingFastWorkflowId);
      snapshot = { ...snapshot, config: next };
    }
    editingFastWorkflowId = "";
    render();
  };
  document.querySelector<HTMLButtonElement>("#close-fast-workflow-editor")?.addEventListener("click", closeFastWorkflowEditor);
  document.querySelector<HTMLButtonElement>("#cancel-fast-workflow-editor")?.addEventListener("click", closeFastWorkflowEditor);
  document.querySelector<HTMLElement>("#fast-workflow-editor-backdrop")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) closeFastWorkflowEditor();
  });
  document.querySelector<HTMLButtonElement>("#save-fast-workflow")?.addEventListener("click", async () => {
    const workflow = readFastWorkflowEditor();
    if (!workflow) return;
    const next = structuredClone(snapshot.config);
    const originalId = editingFastWorkflowId;
    if ((next.fastWorkflows ?? []).some((item) => item.id === workflow.id && item.id !== originalId)) {
      setUiFeedback("error", "稳定 ID 已存在", "请使用一个未被其他高速工作流占用的 ID。");
      render();
      return;
    }
    next.fastWorkflows = (next.fastWorkflows ?? []).map((item) => item.id === originalId ? workflow : item);
    await withUiPending("save-fast-workflow", async () => {
      snapshot = await window.quarkfanTools.saveConfig(next);
      draftFastWorkflowIds.delete(originalId);
      editingFastWorkflowId = "";
      setUiFeedback("success", "高速工作流已保存", "命令和关键词路由将在下一条消息生效。");
    });
  });
  document.querySelector<HTMLButtonElement>("#delete-fast-workflow")?.addEventListener("click", async () => {
    const workflow = (snapshot.config.fastWorkflows ?? []).find((item) => item.id === editingFastWorkflowId);
    if (!workflow || !window.confirm(`删除“${workflow.name}”？此操作会立即保存。`)) return;
    const next = structuredClone(snapshot.config);
    next.fastWorkflows = (next.fastWorkflows ?? []).filter((item) => item.id !== editingFastWorkflowId);
    await withUiPending("delete-fast-workflow", async () => {
      snapshot = await window.quarkfanTools.saveConfig(next);
      draftFastWorkflowIds.delete(editingFastWorkflowId);
      editingFastWorkflowId = "";
      setUiFeedback("success", "高速工作流已删除");
    });
  });
  document.querySelector<HTMLButtonElement>("#show-manual")?.addEventListener("click", () => {
    showManual = true;
    render();
    document.querySelector<HTMLButtonElement>("#close-manual")?.focus();
  });
  document.querySelector<HTMLButtonElement>("#close-manual")?.addEventListener("click", closeManual);
  document.querySelector<HTMLElement>("#manual-backdrop")?.addEventListener("click", (event) => {
    if (event.target !== event.currentTarget) return;
    closeManual();
  });
  document.querySelector<HTMLButtonElement>("#show-release-notes")?.addEventListener("click", () => {
    showReleaseNotes = true;
    render();
    document.querySelector<HTMLButtonElement>("#close-release-notes")?.focus();
  });
  document.querySelector<HTMLButtonElement>("#close-release-notes")?.addEventListener("click", closeReleaseNotes);
  document.querySelector<HTMLElement>("#release-notes-backdrop")?.addEventListener("click", (event) => {
    if (event.target !== event.currentTarget) return;
    closeReleaseNotes();
  });
  document.querySelector<HTMLButtonElement>("#close-builder-review")?.addEventListener("click", () => {
    lastBuilderDraft = null;
    lastAuthExplorationReport = null;
    render();
  });
  document.querySelector<HTMLElement>("#builder-review-backdrop")?.addEventListener("click", (event) => {
    if (event.target !== event.currentTarget) return;
    lastBuilderDraft = null;
    lastAuthExplorationReport = null;
    render();
  });
  document.querySelector<HTMLButtonElement>("#open-system-assistant")?.addEventListener("click", async () => {
    await withUiPending("system-assistant-refresh", async () => {
      systemAssistant = await window.quarkfanTools.assistantState();
    });
    showSystemAssistant = true;
    shouldScrollSystemAssistantToBottom = true;
    render();
    document.querySelector<HTMLTextAreaElement>("#system-assistant-input")?.focus();
  });
  document.querySelector<HTMLButtonElement>("#assistant-new-chat")?.addEventListener("click", () => {
    selectedAssistantChatId = "";
    lastAssistantDraft = null;
    shouldScrollSystemAssistantToBottom = true;
    render();
    document.querySelector<HTMLTextAreaElement>("#system-assistant-input")?.focus();
  });
  document.querySelectorAll<HTMLButtonElement>(".assistant-session").forEach((button) => {
    button.onclick = () => {
      selectedAssistantChatId = String(button.dataset.assistantChatId ?? "");
      shouldScrollSystemAssistantToBottom = true;
      render();
      document.querySelector<HTMLTextAreaElement>("#system-assistant-input")?.focus();
    };
  });
  document.querySelector<HTMLButtonElement>("#assistant-delete-chat")?.addEventListener("click", async (event) => {
    const id = String((event.currentTarget as HTMLButtonElement).dataset.assistantChatId ?? "");
    if (!id || !window.confirm("确认清理当前问答会话？已生成的配置草稿不会被删除。")) return;
    await withUiPending(`assistant-delete:${id}`, async () => {
      systemAssistant = await window.quarkfanTools.assistantDeleteChat(id);
      selectedAssistantChatId = systemAssistant.chats[0]?.id ?? "";
      lastAssistantDraft = null;
      shouldScrollSystemAssistantToBottom = true;
    });
  });
  document.querySelector<HTMLButtonElement>("#close-system-assistant")?.addEventListener("click", () => {
    showSystemAssistant = false;
    render();
  });
  document.querySelector<HTMLButtonElement>("#refresh-system-assistant")?.addEventListener("click", async () => {
    await withUiPending("system-assistant-refresh", async () => {
      systemAssistant = await window.quarkfanTools.assistantState();
    });
  });
  document.querySelector<HTMLFormElement>("#system-assistant-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = document.querySelector<HTMLTextAreaElement>("#system-assistant-input");
    const text = input?.value.trim() ?? "";
    if (!text) return;
    if (input) input.value = "";
    await submitSystemAssistantPrompt(text);
  });
  document.querySelector<HTMLTextAreaElement>("#system-assistant-input")?.addEventListener("keydown", async (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || actionPending("system-assistant")) return;
    event.preventDefault();
    const input = event.currentTarget;
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    await submitSystemAssistantPrompt(text);
  });
  document.querySelectorAll<HTMLButtonElement>("[data-assistant-prompt]").forEach((button) => {
    button.onclick = async () => {
      shouldScrollSystemAssistantToBottom = true;
      await submitSystemAssistantPrompt(String(button.dataset.assistantPrompt ?? ""));
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".assistant-open-draft").forEach((button) => {
    button.onclick = async (event) => {
      event.stopPropagation();
      const id = String(button.dataset.draftId ?? "");
      if (!id) return;
      lastAssistantDraft = await window.quarkfanTools.assistantDraft(id);
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".assistant-apply-config").forEach((button) => {
    button.onclick = async () => {
      const id = String(button.dataset.draftId ?? "");
      if (!id || !window.confirm("配置草稿会写入真实配置并重启 Runtime。OAuth scope 变更仍需重新授权才生效。确认应用？")) return;
      await withUiPending(`assistant-apply:${id}`, async () => {
        snapshot = await window.quarkfanTools.assistantApplyConfigDraft(id);
        lastAssistantDraft = await window.quarkfanTools.assistantDraft(id);
        systemAssistant = await window.quarkfanTools.assistantState();
      });
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".assistant-nav-action").forEach((button) => {
    button.onclick = async () => {
      const actionId = String(button.dataset.actionId ?? "");
      await runSystemAssistantNavigation(actionId);
    };
  });
  document.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((button) => {
    if (button.closest(".primary-nav")) return;
    button.onclick = () => {
      void navigateFromPrimaryNav(button);
    };
  });
  document.querySelector<HTMLFormElement>("#builder-chat-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = document.querySelector<HTMLTextAreaElement>("#builder-chat-input");
    const text = input?.value.trim() ?? "";
    if (!text) return;
    if (input) input.value = "";
    shouldScrollBuilderToBottom = true;
    await withUiPending("builder-chat", async () => {
      const response = await window.quarkfanTools.builderSendMessage(selectedBuilderChatId || undefined, text, builderChatOptions());
      selectedBuilderChatId = response.chatId;
      lastBuilderDraft = response.drafts[0] ?? lastBuilderDraft;
      builder = await window.quarkfanTools.builderState();
      shouldScrollBuilderToBottom = true;
    });
  });
  document.querySelector<HTMLTextAreaElement>("#builder-chat-input")?.addEventListener("keydown", async (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || actionPending("builder-chat")) return;
    event.preventDefault();
    const input = event.currentTarget;
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    shouldScrollBuilderToBottom = true;
    await withUiPending("builder-chat", async () => {
      const response = await window.quarkfanTools.builderSendMessage(selectedBuilderChatId || undefined, text, builderChatOptions());
      selectedBuilderChatId = response.chatId;
      lastBuilderDraft = response.drafts[0] ?? lastBuilderDraft;
      builder = await window.quarkfanTools.builderState();
      shouldScrollBuilderToBottom = true;
    });
  });
  document.querySelector<HTMLButtonElement>("#builder-new-chat")?.addEventListener("click", () => {
    selectedBuilderChatId = "";
    shouldScrollBuilderToBottom = true;
    render();
    document.querySelector<HTMLTextAreaElement>("#builder-chat-input")?.focus();
  });
  document.querySelectorAll<HTMLButtonElement>(".builder-session").forEach((button) => {
    button.onclick = () => {
      selectedBuilderChatId = String(button.dataset.builderChatId ?? "");
      shouldScrollBuilderToBottom = true;
      render();
      document.querySelector<HTMLTextAreaElement>("#builder-chat-input")?.focus();
    };
  });
  document.querySelectorAll<HTMLButtonElement>("[data-builder-mode]").forEach((button) => {
    button.onclick = () => {
      builderMode = button.dataset.builderMode as typeof builderMode;
      const targets = builderTargetSkills(builderMode, snapshot.skills);
      if (targets.length && !targets.some((skill) => skill.name === selectedBuilderSkillName)) selectedBuilderSkillName = targets[0]?.name ?? "";
      if (!targets.length && (builderMode === "revise-skill" || builderMode === "revise-browser")) selectedBuilderSkillName = "";
      render();
      document.querySelector<HTMLTextAreaElement>("#builder-chat-input")?.focus();
    };
  });
  document.querySelector<HTMLSelectElement>("#builder-target-skill")?.addEventListener("change", (event) => {
    selectedBuilderSkillName = event.currentTarget.value;
    render();
    document.querySelector<HTMLTextAreaElement>("#builder-chat-input")?.focus();
  });
  document.querySelector<HTMLFormElement>("#browser-skill-builder-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input: BrowserSkillBuilderInput = {
      name: String(form.get("builderSkillName") ?? "").trim(),
      startUrl: String(form.get("builderStartUrl") ?? "").trim(),
      authFlow: String(form.get("builderAuthFlow") ?? "manual-input") as BrowserAgentAuthenticationFlow,
      systemType: String(form.get("builderSystemType") ?? "").trim(),
      goals: String(form.get("builderGoals") ?? "").split(/\n+/).map((item) => item.trim()).filter(Boolean),
      sensitiveActions: String(form.get("builderSensitiveActions") ?? "").split(/\n+/).map((item) => item.trim()).filter(Boolean),
      allowManagedBrowser: String(form.get("builderAllowManaged") ?? "true") === "true",
      sendSummaryVideo: String(form.get("builderSendVideo") ?? "true") === "true"
    };
    await withUiPending("builder-browser-skill", async () => {
      lastBuilderDraft = await window.quarkfanTools.builderCreateBrowserSkillDraft(input);
      builder = await window.quarkfanTools.builderState();
    });
  });
  document.querySelectorAll<HTMLButtonElement>(".builder-draft-row, .builder-open-draft").forEach((button) => {
    button.onclick = async (event) => {
      event.stopPropagation();
      const id = String(button.dataset.draftId ?? "");
      if (!id) return;
      lastBuilderDraft = await window.quarkfanTools.builderDraft(id);
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".builder-publish-skill").forEach((button) => {
    button.onclick = async () => {
      const id = String(button.dataset.draftId ?? "");
      if (!id || !window.confirm("发布后会写入本地 Skill 市场，但不会自动授权给任何 Bot。确认发布？")) return;
      await withUiPending(`builder-publish:${id}`, async () => {
        const response = await window.quarkfanTools.builderPublishSkillDraft(id);
        snapshot = response.snapshot;
        lastBuilderDraft = response.draft;
        builder = await window.quarkfanTools.builderState();
      });
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".builder-apply-config").forEach((button) => {
    button.onclick = async () => {
      const id = String(button.dataset.draftId ?? "");
      if (!id || !window.confirm("配置草稿会写入真实配置并重启 Runtime。OAuth scope 变更仍需重新授权才生效。确认应用？")) return;
      await withUiPending(`builder-apply:${id}`, async () => {
        snapshot = await window.quarkfanTools.builderApplyConfigDraft(id);
        lastBuilderDraft = await window.quarkfanTools.builderDraft(id);
        builder = await window.quarkfanTools.builderState();
      });
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".builder-run-auth-loop").forEach((button) => {
    button.onclick = async () => {
      const id = String(button.dataset.draftId ?? "");
      if (!id) return;
      const execute = document.querySelector<HTMLSelectElement>("#builder-auth-execute")?.value === "true";
      if (execute && !window.confirm("认证探索会启动 Browser Agent 访问目标系统。请确认认证信息仅用于本次探索，不会写入 Skill 文件。继续？")) return;
      await withUiPending(`builder-auth:${id}`, async () => {
        lastAuthExplorationReport = await window.quarkfanTools.builderRunAuthExploration({
          draftId: id,
          execute,
          allowManagedBrowser: document.querySelector<HTMLSelectElement>("#builder-auth-managed")?.value !== "false",
          credentialsMode: (document.querySelector<HTMLSelectElement>("#builder-auth-credentials")?.value ?? "manual") as "provided" | "manual" | "none"
        });
        lastBuilderDraft = await window.quarkfanTools.builderDraft(id);
        builder = await window.quarkfanTools.builderState();
      });
    };
  });
  document.querySelector<HTMLButtonElement>("#import-skill")?.addEventListener("click", async () => {
    await withUiPending("import-skill", async () => {
      snapshot = await window.quarkfanTools.importSkill();
    });
  });
  document.querySelector<HTMLButtonElement>("#import-custom-app")?.addEventListener("click", async () => {
    await withUiPending("import-custom-app", async () => {
      snapshot = await window.quarkfanTools.importCustomApp();
    });
  });
  document.querySelector<HTMLButtonElement>("#import-suite")?.addEventListener("click", async () => {
    await withUiPending("import-suite", async () => {
      snapshot = await window.quarkfanTools.importSuite();
    });
  });
  document.querySelectorAll<HTMLButtonElement>("[data-capability-section]").forEach((button) => {
    button.onclick = () => {
      activeCapabilitySection = button.dataset.capabilitySection as CapabilitySection;
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>("[data-config-section]").forEach((button) => {
    button.onclick = () => {
      activeConfigSection = button.dataset.configSection as typeof activeConfigSection;
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>("[data-storage-section]").forEach((button) => {
    button.onclick = () => {
      activeStorageSection = button.dataset.storageSection as typeof activeStorageSection;
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>("[data-scheduled-section]").forEach((button) => {
    button.onclick = () => {
      activeScheduledSection = button.dataset.scheduledSection as typeof activeScheduledSection;
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>("[data-market-source-tab]").forEach((button) => {
    button.onclick = () => {
      marketSource = normalizeMarketSource(button.dataset.marketSourceTab);
      render();
    };
  });
  document.querySelector<HTMLInputElement>("#market-search")?.addEventListener("input", (event) => {
    marketSearch = (event.currentTarget as HTMLInputElement).value;
    filterMarketSkills();
  });
  document.querySelector<HTMLButtonElement>("#open-skill-review-rules")?.addEventListener("click", () => {
    showSkillReviewRules = true;
    render();
  });
  document.querySelector<HTMLButtonElement>("#close-skill-review-rules")?.addEventListener("click", () => {
    showSkillReviewRules = false;
    render();
  });
  document.querySelector<HTMLElement>("#skill-review-rules-backdrop")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) {
      showSkillReviewRules = false;
      render();
    }
  });
  document.querySelectorAll<HTMLInputElement>("[data-skill-review-rule]").forEach((input) => {
    input.onchange = async () => {
      const ruleId = String(input.dataset.skillReviewRule ?? "");
      const next = structuredClone(snapshot.config);
      next.runtime.skillReviewRules = (next.runtime.skillReviewRules ?? []).map((rule) => rule.id === ruleId ? { ...rule, enabled: input.checked } : rule);
      await withUiPending(`skill-review-rule:${ruleId}`, async () => {
        snapshot = await window.quarkfanTools.saveConfig(next);
      });
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".review-skill").forEach((button) => {
    button.onclick = async (event) => {
      event.stopPropagation();
      const name = String(button.dataset.name ?? "");
      if (!name) return;
      await withUiPending(`review-skill:${name}`, async () => {
        skillReviewResults[name] = await window.quarkfanTools.reviewSkill(name);
      });
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".apply-skill-review-fix").forEach((button) => {
    button.onclick = async (event) => {
      event.stopPropagation();
      const name = String(button.dataset.name ?? "");
      const ruleIds = String(button.dataset.ruleIds ?? "").split(",").map((item) => item.trim()).filter(Boolean);
      if (!name) return;
      await withUiPending(`apply-skill-review-fix:${name}`, async () => {
        const response = await window.quarkfanTools.applySkillReviewFix(name, ruleIds);
        snapshot = response.snapshot;
        skillReviewResults[name] = response.result;
      });
    };
  });
  document.querySelectorAll<HTMLElement>("[data-preview-skill]").forEach((row) => {
    row.onclick = async (event) => {
      if ((event.target as HTMLElement).closest("button")) return;
      const value: SkillPreview = await window.quarkfanTools.skillPreview(String(row.dataset.previewSkill));
      preview = { title: `${value.name} / ${skillSourceLabel(value.source)}`, body: `${value.content}\n\nFILES\n${value.files.join("\n")}` };
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-preview-custom-app]").forEach((row) => {
    row.onclick = async (event) => {
      if ((event.target as HTMLElement).closest("button")) return;
      const value: CustomAppPreview = await window.quarkfanTools.customAppPreview(String(row.dataset.previewCustomApp));
      preview = { title: `${value.app.name} / ${value.app.id}`, html: renderCustomAppManifestEditor(value) };
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-preview-suite]").forEach((row) => {
    row.onclick = async () => {
      const value: SuitePreview = await window.quarkfanTools.suitePreview(String(row.dataset.previewSuite));
      preview = { title: `${value.suite.name} / ${value.suite.id}`, html: renderSuiteManifestEditor(value) };
      render();
    };
  });
  document.querySelector<HTMLButtonElement>("#save-custom-app-manifest")?.addEventListener("click", async () => {
    const id = document.querySelector<HTMLElement>("[data-editor-kind='app']")?.dataset.editorId ?? "";
    const manifestText = document.querySelector<HTMLTextAreaElement>("#manifest-editor-text")?.value ?? "";
    await withUiPending(`save-custom-app-manifest:${id}`, async () => {
      try {
        snapshot = await window.quarkfanTools.saveCustomAppManifest(id, manifestText);
        const value = await window.quarkfanTools.customAppPreview(id);
        preview = { title: `${value.app.name} / ${value.app.id}`, html: renderCustomAppManifestEditor(value) };
      } catch (error) {
        window.alert(String(error instanceof Error ? error.message : error));
      }
    });
  });
  document.querySelector<HTMLButtonElement>("#save-custom-app-processing")?.addEventListener("click", async () => {
    const id = document.querySelector<HTMLElement>("[data-editor-kind='app']")?.dataset.editorId ?? "";
    if (!/^[a-z0-9._-]+$/.test(id)) return;
    const next = structuredClone(snapshot.config);
    next.runtime.customAppReplyProcessing = {
      mode: "raw",
      prompt: "",
      maxInputChars: 12000
    };
    next.runtime.customAppReplyProcessingByApp = {
      ...(next.runtime.customAppReplyProcessingByApp ?? {}),
      [id]: {
        mode: document.querySelector<HTMLSelectElement>("#custom-app-processing-mode")?.value === "summarize" ? "summarize" : "raw",
        prompt: document.querySelector<HTMLTextAreaElement>("#custom-app-processing-prompt")?.value.trim() || "",
        maxInputChars: Math.max(1000, Math.min(60000, Number(document.querySelector<HTMLInputElement>("#custom-app-processing-max-input")?.value ?? 12000) || 12000))
      }
    };
    await withUiPending(`save-custom-app-processing:${id}`, async () => {
      try {
        snapshot = await window.quarkfanTools.saveConfig(next);
        const value = await window.quarkfanTools.customAppPreview(id);
        preview = { title: `${value.app.name} / ${value.app.id}`, html: renderCustomAppManifestEditor(value) };
      } catch (error) {
        window.alert(String(error instanceof Error ? error.message : error));
      }
    });
  });
  document.querySelector<HTMLButtonElement>("#save-hotel-checkin-config")?.addEventListener("click", async () => {
    const id = document.querySelector<HTMLElement>("[data-editor-kind='app']")?.dataset.editorId ?? "";
    const manifestText = document.querySelector<HTMLTextAreaElement>("#manifest-editor-text")?.value ?? "";
    const splitList = (selector: string) => (document.querySelector<HTMLInputElement>(selector)?.value ?? "")
      .split(/[,，]/).map((item) => item.trim().toUpperCase()).filter(Boolean);
    const sheetRange = (selector: string, label: string): string => {
      const value = (document.querySelector<HTMLInputElement>(selector)?.value ?? "")
        .trim().toUpperCase().replace(/：/g, ":").replace(/\s/g, "");
      if (!/^[A-Z]{1,3}\d+:[A-Z]{1,3}\d+$/.test(value)) {
        const hint = /:\d/.test(value) ? "结束列必须使用字母，例如 A2:O100 中是字母 O，不是数字 0。" : "请填写完整范围，例如 A2:O100。";
        throw new Error(`${label}无效：${value || "空"}。${hint}`);
      }
      return value;
    };
    const column = (value: string | undefined, fallback: string, label: string): string => {
      const normalized = (value || fallback).toUpperCase();
      if (!/^[A-Z]{1,3}$/.test(normalized)) throw new Error(`${label}必须是列字母，例如 ${fallback}。`);
      return normalized;
    };
    await withUiPending(`save-hotel-checkin-config:${id}`, async () => {
      try {
        const manifest = JSON.parse(manifestText) as Record<string, unknown>;
        const source = document.querySelector<HTMLInputElement>("#hotel-checkin-spreadsheet")?.value.trim() ?? "";
        const spreadsheetToken = source.match(/\/sheets\/([^/?#]+)/)?.[1] ?? source;
        const registrationNameStatus = splitList("#hotel-checkin-registration-name-status");
        const registrationIdSize = splitList("#hotel-checkin-registration-id-size");
        const roomGuest1 = splitList("#hotel-checkin-room-guest-1");
        const roomGuest2 = splitList("#hotel-checkin-room-guest-2");
        const registrationRange = sheetRange("#hotel-checkin-registration-range", "报名读取范围");
        const roomRange = sheetRange("#hotel-checkin-room-range", "分房读取范围");
        manifest.hotelCheckin = {
          writeEnabled: document.querySelector<HTMLSelectElement>("#hotel-checkin-write-enabled")?.value === "true",
          spreadsheetToken,
          sheets: {
            registration: {
              sheetId: document.querySelector<HTMLInputElement>("#hotel-checkin-registration-sheet")?.value.trim() ?? "",
              range: registrationRange,
              nameColumn: column(registrationNameStatus[0], "A", "报名姓名列"),
              statusColumn: column(registrationNameStatus[1], "B", "报名状态列"),
              idColumn: column(registrationIdSize[0], "G", "报名证件列"),
              sizeColumn: column(registrationIdSize[1], "O", "衣服尺码列")
            },
            room: {
              sheetId: document.querySelector<HTMLInputElement>("#hotel-checkin-room-sheet")?.value.trim() ?? "",
              range: roomRange,
              guest1NameColumn: column(roomGuest1[0], "B", "住客 1 姓名列"),
              guest1StatusColumn: column(roomGuest1[1], "C", "住客 1 状态列"),
              guest1IdColumn: column(roomGuest1[2], "F", "住客 1 证件列"),
              guest2NameColumn: column(roomGuest2[0], "G", "住客 2 姓名列"),
              guest2StatusColumn: column(roomGuest2[1], "H", "住客 2 状态列"),
              guest2IdColumn: column(roomGuest2[2], "K", "住客 2 证件列"),
              actualRoomColumn: column(document.querySelector<HTMLInputElement>("#hotel-checkin-actual-room")?.value.trim(), "N", "实际房号列")
            }
          },
          statusValue: document.querySelector<HTMLInputElement>("#hotel-checkin-status")?.value.trim() || "已签到"
        };
        const nextManifest = `${JSON.stringify(manifest, null, 2)}\n`;
        snapshot = await window.quarkfanTools.saveCustomAppManifest(id, nextManifest);
        const value = await window.quarkfanTools.customAppPreview(id);
        preview = { title: `${value.app.name} / ${value.app.id}`, html: renderCustomAppManifestEditor(value) };
        setUiFeedback("success", "签到配置已保存", "请先保持写入关闭完成图片识别联调，并核对报名与分房列映射，再开启正式写入。");
      } catch (error) {
        window.alert(String(error instanceof Error ? error.message : error));
      }
    });
  });
  document.querySelector<HTMLButtonElement>("#copy-custom-app-template")?.addEventListener("click", async () => {
    const id = document.querySelector<HTMLElement>("[data-editor-kind='app']")?.dataset.editorId ?? "";
    const newId = document.querySelector<HTMLInputElement>("#manifest-copy-id")?.value.trim() ?? "";
    await withUiPending(`copy-custom-app-template:${id}`, async () => {
      try {
        snapshot = await window.quarkfanTools.copyCustomAppTemplate(id, newId);
        const value = await window.quarkfanTools.customAppPreview(newId);
        preview = { title: `${value.app.name} / ${value.app.id}`, html: renderCustomAppManifestEditor(value) };
      } catch (error) {
        window.alert(String(error instanceof Error ? error.message : error));
      }
    });
  });
  document.querySelectorAll<HTMLButtonElement>(".copy-builtin-custom-app").forEach((button) => {
    button.onclick = async (event) => {
      event.stopPropagation();
      const templateId = String(button.dataset.templateAppId ?? "");
      const baseId = templateId.replace(/^template[._-]/, "") || "custom-app";
      let newId = baseId;
      let suffix = 2;
      while (snapshot.customApps.some((app) => app.id === newId)) newId = `${baseId}-${suffix++}`;
      await withUiPending(`copy-custom-app-template:${templateId}`, async () => {
        try {
          snapshot = await window.quarkfanTools.copyCustomAppTemplate(templateId, newId);
          const value = await window.quarkfanTools.customAppPreview(newId);
          preview = { title: `${value.app.name} / ${value.app.id}`, html: renderCustomAppManifestEditor(value) };
          setUiFeedback("success", "已创建本地自定义应用", `已从内置模板复制为 ${newId}，现在可直接填写配置并保存。`);
        } catch (error) {
          window.alert(String(error instanceof Error ? error.message : error));
        }
      });
    };
  });
  document.querySelector<HTMLButtonElement>("#save-suite-manifest")?.addEventListener("click", async () => {
    const id = document.querySelector<HTMLElement>("[data-editor-kind='suite']")?.dataset.editorId ?? "";
    const manifestText = document.querySelector<HTMLTextAreaElement>("#manifest-editor-text")?.value ?? "";
    await withUiPending(`save-suite-manifest:${id}`, async () => {
      try {
        snapshot = await window.quarkfanTools.saveSuiteManifest(id, manifestText);
        const value = await window.quarkfanTools.suitePreview(id);
        preview = { title: `${value.suite.name} / ${value.suite.id}`, html: renderSuiteManifestEditor(value) };
      } catch (error) {
        window.alert(String(error instanceof Error ? error.message : error));
      }
    });
  });
  document.querySelector<HTMLButtonElement>("#copy-suite-template")?.addEventListener("click", async () => {
    const id = document.querySelector<HTMLElement>("[data-editor-kind='suite']")?.dataset.editorId ?? "";
    const newId = document.querySelector<HTMLInputElement>("#manifest-copy-id")?.value.trim() ?? "";
    await withUiPending(`copy-suite-template:${id}`, async () => {
      try {
        snapshot = await window.quarkfanTools.copySuiteTemplate(id, newId);
        const value = await window.quarkfanTools.suitePreview(newId);
        preview = { title: `${value.suite.name} / ${value.suite.id}`, html: renderSuiteManifestEditor(value) };
      } catch (error) {
        window.alert(String(error instanceof Error ? error.message : error));
      }
    });
  });
  document.querySelectorAll<HTMLButtonElement>(".resource-open-folder").forEach((button) => {
    button.onclick = async (event) => {
      event.stopPropagation();
      const kind = button.dataset.resourceKind as "skill" | "app" | "suite";
      const id = String(button.dataset.resourceId ?? "");
      if (!kind || !id) return;
      await window.quarkfanTools.showResourceInFolder(kind, id);
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".upgrade-custom-app").forEach((button) => {
    button.onclick = async (event) => {
      event.stopPropagation();
      const id = String(button.dataset.appId ?? "");
      await withUiPending(`upgrade-custom-app:${id}`, async () => {
        try {
          snapshot = await window.quarkfanTools.upgradeCustomApp();
        } catch (error) {
          window.alert(String(error instanceof Error ? error.message : error));
        }
      });
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".apply-custom-app-upgrade").forEach((button) => {
    button.onclick = async (event) => {
      event.stopPropagation();
      const id = String(button.dataset.appId ?? "");
      const upgradeId = String(button.dataset.upgradeId ?? "");
      const upgradeTitle = String(button.dataset.upgradeTitle ?? "内置应用升级");
      if (!id || !upgradeId) return;
      await withUiPending(`apply-custom-app-upgrade:${id}`, async () => {
        try {
          snapshot = await window.quarkfanTools.applyCustomAppUpgrade(id, upgradeId);
          setUiFeedback("success", "应用升级成功", `${upgradeTitle} 已应用；应用 ID、名称和业务配置已保留。`);
        } catch (error) {
          setUiFeedback("error", "应用升级失败", String(error instanceof Error ? error.message : error));
        }
      });
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".remove-custom-app").forEach((button) => {
    button.onclick = async (event) => {
      event.stopPropagation();
      const id = String(button.dataset.appId ?? "");
      if (!id || !window.confirm(`确认卸载自定义应用“${id}”？应用目录会从本机受管目录删除。`)) return;
      await withUiPending(`remove-custom-app:${id}`, async () => {
        try {
          snapshot = await window.quarkfanTools.removeCustomApp(id);
        } catch (error) {
          window.alert(String(error instanceof Error ? error.message : error));
        }
      });
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".upgrade-suite").forEach((button) => {
    button.onclick = async (event) => {
      event.stopPropagation();
      const id = String(button.dataset.suiteId ?? "");
      await withUiPending(`upgrade-suite:${id}`, async () => {
        try {
          snapshot = await window.quarkfanTools.upgradeSuite();
        } catch (error) {
          window.alert(String(error instanceof Error ? error.message : error));
        }
      });
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".remove-suite").forEach((button) => {
    button.onclick = async (event) => {
      event.stopPropagation();
      const id = String(button.dataset.suiteId ?? "");
      if (!id || !window.confirm(`确认卸载套件“${id}”？套件目录会从本机受管目录删除。`)) return;
      await withUiPending(`remove-suite:${id}`, async () => {
        try {
          snapshot = await window.quarkfanTools.removeSuite(id);
        } catch (error) {
          window.alert(String(error instanceof Error ? error.message : error));
        }
      });
    };
  });
  document.querySelector<HTMLSelectElement>("#market-source")?.addEventListener("change", (event) => {
    marketSource = normalizeMarketSource((event.currentTarget as HTMLSelectElement).value);
    filterMarketSkills();
  });
  document.querySelector<HTMLButtonElement>("#market-sync")?.addEventListener("click", async () => {
    await withUiPending("market-sync", async () => {
      snapshot = await window.quarkfanTools.syncSkillMarket();
    });
  });
  document.querySelectorAll<HTMLButtonElement>(".remove-local-skill").forEach((button) => {
    button.onclick = async () => {
      const name = String(button.dataset.name);
      if (!window.confirm(`确认删除本地 Skill“${name}”？所有 Bot 对它的授权也会被撤销。`)) return;
      await withUiPending(`remove-local-skill:${name}`, async () => {
        snapshot = await window.quarkfanTools.removeLocalSkill(name);
      });
    };
  });
  document.querySelectorAll<HTMLButtonElement>("[data-help]").forEach((button) => {
    button.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      helpTopicKey = String(button.dataset.help);
      render();
    };
  });
  document.querySelector<HTMLButtonElement>("#close-help")?.addEventListener("click", () => { helpTopicKey = ""; render(); });
  document.querySelector<HTMLElement>("#help-backdrop")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) { helpTopicKey = ""; render(); }
  });
  document.querySelectorAll<HTMLButtonElement>("[data-edit-bot]").forEach((button) => {
    button.onclick = () => {
      const nextEditingBotId = String(button.dataset.editBot);
      if (nextEditingBotId !== editingBotId) {
        botEditorScrollTop = 0;
        activeBotEditorSection = "basic";
      }
      editingBotId = nextEditingBotId;
      render();
      void refreshLarkUserOAuthStatus(nextEditingBotId);
    };
  });
  document.querySelectorAll<HTMLElement>("[data-select-bot]").forEach((card) => {
    card.onclick = () => {
      selectedBotId = String(card.dataset.selectBot);
      animationHudOpenBotId = selectedBotId;
      const bot = snapshot.config.bots.find((item) => item.id === selectedBotId);
      setUiFeedback("info", "已选中机器人", bot?.name ?? selectedBotId);
      render();
    };
  });
  document.querySelector<HTMLButtonElement>("[data-close-office-hud]")?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    animationHudOpenBotId = "";
    setUiFeedback("info", "已关闭机器人详情", "悬停看气泡，点击机器人可重新打开详情");
    render();
  });
  document.querySelectorAll<HTMLButtonElement>("[data-console-view-mode]").forEach((button) => {
    button.onclick = () => {
      consoleViewMode = String(button.dataset.consoleViewMode) === "animation" ? "animation" : "list";
      if (consoleViewMode === "animation") animationHudOpenBotId = "";
      setUiFeedback("info", "已切换运行台视图", consoleViewMode === "animation" ? "动画模式 Beta" : "列表模式");
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".bot-logs").forEach((button) => {
    button.onclick = (event) => {
      event.stopPropagation();
      selectedBotId = String(button.dataset.id);
      activeConsoleSection = "botLogs";
      const bot = snapshot.config.bots.find((item) => item.id === selectedBotId);
      setUiFeedback("info", "已打开 Bot 日志", bot?.name ?? selectedBotId);
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".bot-chats").forEach((button) => {
    button.onclick = async (event) => {
      event.stopPropagation();
      const botId = String(button.dataset.id);
      selectedBotId = botId;
      activeConsoleSection = "botChats";
      selectedLarkChat = selectedLarkChat?.botId === botId ? selectedLarkChat : null;
      setUiFeedback("info", "正在打开飞书对话诊断", snapshot.config.bots.find((item) => item.id === botId)?.name ?? botId);
      await refreshLarkChatListForBot(botId);
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".bot-local-chat").forEach((button) => {
    button.onclick = async (event) => {
      event.stopPropagation();
      const botId = String(button.dataset.id);
      selectedBotId = botId;
      localBotChatModalBotId = botId;
      localBotChatAttachments = [];
      setUiFeedback("info", "正在打开本地直聊", snapshot.config.bots.find((item) => item.id === botId)?.name ?? botId);
      await refreshLocalBotChatForBot(botId, true);
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".back-console-bots").forEach((button) => {
    button.onclick = () => {
      activeConsoleSection = "bots";
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".bot-start").forEach((button) => {
    button.onclick = async (event) => {
      event.stopPropagation();
      selectedBotId = String(button.dataset.id);
      const bot = snapshot.config.bots.find((item) => item.id === selectedBotId);
      appendLocalLog("info", "正在启动机器人监听", bot?.name ?? selectedBotId, selectedBotId);
      if ((bot?.provider ?? "lark") === "wecom") {
        appendLocalLog("warn", "企业微信 Provider 暂时封闭", WECOM_PROVIDER_CLOSED_MESSAGE, selectedBotId);
        window.alert(WECOM_PROVIDER_CLOSED_MESSAGE);
        if (!refreshOfficeAnimationRuntime()) render();
        return;
      }
      if (!refreshOfficeAnimationRuntime()) render();
      try {
        snapshot = await window.quarkfanTools.startBot(selectedBotId);
        appendLocalLog("success", "机器人监听已启动", bot?.name ?? selectedBotId, selectedBotId);
      } catch (error) {
        appendLocalLog("error", "启动机器人失败", error instanceof Error ? error.message : String(error), selectedBotId);
      }
      if (!refreshOfficeAnimationRuntime()) render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".bot-stop").forEach((button) => {
    button.onclick = async (event) => {
      event.stopPropagation();
      selectedBotId = String(button.dataset.id);
      const bot = snapshot.config.bots.find((item) => item.id === selectedBotId);
      appendLocalLog("info", "正在停止机器人监听", bot?.name ?? selectedBotId, selectedBotId);
      snapshot = await window.quarkfanTools.stopBot(selectedBotId);
      appendLocalLog("success", "机器人监听已停止", bot?.name ?? selectedBotId, selectedBotId);
      if (!refreshOfficeAnimationRuntime()) render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".bot-backfill").forEach((button) => {
    button.onclick = async (event) => {
      event.stopPropagation();
      const botId = String(button.dataset.id);
      selectedBotId = botId;
      appendLocalLog("info", "正在补处理历史消息 Beta", "应用会从已记录游标开始拉取历史消息并排队处理。", botId);
      render();
      try {
        const result = await window.quarkfanTools.backfillBot(botId);
        appendLocalLog("success", "历史消息补处理 Beta 已排队", `chat ${result.chats} 个 / 消息 ${result.queued} 条`, botId);
      } catch (error) {
        appendLocalLog("error", "历史消息补处理 Beta 失败", error instanceof Error ? error.message : String(error), botId);
        window.alert(String(error instanceof Error ? error.message : error));
      }
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".init-wecom-cli").forEach((button) => {
    button.onclick = async () => {
      const botId = String(button.dataset.id);
      const bot = snapshot.config.bots.find((item) => item.id === botId);
      if ((bot?.provider ?? "lark") === "wecom") {
        appendLocalLog("warn", "企业微信 CLI 缓存初始化已暂停", WECOM_PROVIDER_CLOSED_MESSAGE, botId);
        window.alert(WECOM_PROVIDER_CLOSED_MESSAGE);
        return;
      }
      appendLocalLog("info", "正在初始化企业微信 CLI 缓存", "应用会使用当前 Bot ID / Secret 写入隔离 CLI 缓存并拉取 MCP 配置。", botId);
      wecomInitStatus = {
        ...wecomInitStatus,
        [botId]: { level: "info", text: "正在初始化/刷新企业微信 CLI 缓存..." }
      };
      button.disabled = true;
      button.textContent = "初始化中...";
      render();
      try {
        const result = await window.quarkfanTools.initWeComCli(botId);
        const detail = result?.output || `已刷新 ${bot?.name || botId} 的官方 CLI 缓存。`;
        appendLocalLog("success", "企业微信 CLI 缓存初始化完成", detail, botId);
        wecomInitStatus = {
          ...wecomInitStatus,
          [botId]: { level: "success", text: detail }
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        appendLocalLog("error", "企业微信 CLI 缓存初始化失败", message, botId);
        wecomInitStatus = {
          ...wecomInitStatus,
          [botId]: { level: "error", text: message }
        };
        window.alert(message);
      }
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".fetch-wecom-chat-list").forEach((button) => {
    button.onclick = async () => {
      const botId = String(button.dataset.id);
      const bot = snapshot.config.bots.find((item) => item.id === botId);
      if ((bot?.provider ?? "lark") === "wecom") {
        appendLocalLog("warn", "企业微信聊天列表获取已暂停", WECOM_PROVIDER_CLOSED_MESSAGE, botId);
        window.alert(WECOM_PROVIDER_CLOSED_MESSAGE);
        return;
      }
      appendLocalLog("info", "正在获取企业微信聊天列表", "应用会调用官方 wecom-cli msg get_msg_chat_list 拉取最近 7 天会话。", botId);
      wecomChatListStatus = {
        ...wecomChatListStatus,
        [botId]: { level: "info", text: "正在获取最近 7 天企业微信聊天列表..." }
      };
      render();
      try {
        const result = await window.quarkfanTools.weComChatList(botId);
        const text = result.chats.length > 0
          ? `获取 ${result.chats.length} 个会话，时间范围 ${result.beginTime} - ${result.endTime}。`
          : `最近 7 天未获取到会话，时间范围 ${result.beginTime} - ${result.endTime}。`;
        appendLocalLog("success", "企业微信聊天列表获取完成", text, botId);
        wecomChatListStatus = {
          ...wecomChatListStatus,
          [botId]: { level: "success", text, result }
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        appendLocalLog("error", "企业微信聊天列表获取失败", message, botId);
        wecomChatListStatus = {
          ...wecomChatListStatus,
          [botId]: { level: "error", text: message }
        };
        window.alert(message);
      }
      render();
    };
  });
  document.querySelectorAll<HTMLInputElement>(".wecom-chat-select").forEach((input) => {
    input.onchange = () => {
      const textarea = document.querySelector<HTMLTextAreaElement>("#wecom-poll-chat-id");
      const candidateValues = new Set([...document.querySelectorAll<HTMLInputElement>(".wecom-chat-select")].map((item) => item.value));
      const manualValues = (textarea?.value ?? "")
        .split(/[\n,]+/)
        .map((item) => item.trim())
        .filter((item) => item && !candidateValues.has(item) && !candidateValues.has(`2:${item}`) && !candidateValues.has(`1:${item}`));
      const values = manualValues.concat([...document.querySelectorAll<HTMLInputElement>(".wecom-chat-select:checked")]
        .map((item) => item.value)
        .filter(Boolean));
      if (textarea) textarea.value = values.join("\n");
    };
  });
  document.querySelector<HTMLSelectElement>("#log-level")?.addEventListener("change", (event) => {
    logLevel = (event.currentTarget as HTMLSelectElement).value as typeof logLevel;
    render();
  });
  document.querySelector<HTMLButtonElement>("#refresh-lark-chat-list")?.addEventListener("click", async () => {
    const bot = snapshot.config.bots.find((item) => item.id === selectedBotId);
    if (!bot) return;
    await refreshLarkChatListForBot(bot.id);
  });
  document.querySelectorAll<HTMLButtonElement>("[data-lark-chat-id]").forEach((button) => {
    button.onclick = async () => {
      const bot = snapshot.config.bots.find((item) => item.id === selectedBotId);
      const chatId = String(button.dataset.larkChatId ?? "");
      if (!bot || !chatId) return;
      selectedLarkChat = { botId: bot.id, chatId };
      const key = larkChatSessionKey(bot.id, chatId);
      await withUiPending(`lark-chat-sessions:${key}`, async () => {
        larkChatSessionDetails = {
          ...larkChatSessionDetails,
          [key]: await window.quarkfanTools.storageChatSessionDetails(bot.id, chatId)
        };
      });
    };
  });
  document.querySelector<HTMLSelectElement>("#lark-chat-mode")?.addEventListener("change", (event) => {
    larkChatTimelineMode = (event.currentTarget as HTMLSelectElement).value as typeof larkChatTimelineMode;
    render();
  });
  document.querySelector<HTMLSelectElement>("#lark-chat-event-filter")?.addEventListener("change", (event) => {
    larkChatEventFilter = (event.currentTarget as HTMLSelectElement).value as typeof larkChatEventFilter;
    render();
  });
  document.querySelector<HTMLSelectElement>("#lark-chat-level-filter")?.addEventListener("change", (event) => {
    larkChatLevelFilter = (event.currentTarget as HTMLSelectElement).value as typeof larkChatLevelFilter;
    render();
  });
  document.querySelector<HTMLFormElement>(".local-bot-chat-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    event.stopPropagation();
    const botId = localBotChatModalBotId || selectedBotId;
    const bot = snapshot.config.bots.find((item) => item.id === botId);
    const input = document.querySelector<HTMLTextAreaElement>("#local-bot-chat-input");
    const text = input?.value.trim() ?? "";
    if (!bot || (!text && localBotChatAttachments.length === 0)) return;
    activeView = "console";
    selectedBotId = bot.id;
    localBotChatModalBotId = bot.id;
    if (input) input.value = "";
    const attachments = localBotChatAttachments;
    localBotChatAttachments = [];
    appendLocalLog("info", "正在发送本地直聊消息", `${text || "附件消息"}${attachments.length > 0 ? ` / 附件 ${attachments.length} 个` : ""}`, bot.id);
    try {
      const keepLocalChatOpen = () => {
        activeView = "console";
        selectedBotId = bot.id;
        localBotChatModalBotId = bot.id;
      };
      await withUiPending(`local-bot-chat:${bot.id}`, async () => {
        keepLocalChatOpen();
        await window.quarkfanTools.sendLocalBotMessage(bot.id, text, attachments);
        await refreshLocalBotChatForBot(bot.id, true);
      }, { beforeRender: keepLocalChatOpen });
      appendLocalLog("success", "本地直聊已完成", bot.name, bot.id);
    } catch (error) {
      activeView = "console";
      selectedBotId = bot.id;
      localBotChatModalBotId = bot.id;
      appendLocalLog("error", "本地直聊失败", error instanceof Error ? error.message : String(error), bot.id);
      window.alert(String(error instanceof Error ? error.message : error));
      render();
    }
  });
  document.querySelector<HTMLButtonElement>(".local-chat-attach")?.addEventListener("click", async () => {
    const selected = await window.quarkfanTools.selectLocalBotChatAttachments();
    if (selected.length === 0) {
      setUiFeedback("info", "未选择附件");
      render();
      return;
    }
    localBotChatAttachments = [...localBotChatAttachments, ...selected].slice(0, 12);
    setUiFeedback("success", "已添加本地附件", `${selected.length} 个，最多保留 12 个`);
    render();
  });
  document.querySelectorAll<HTMLButtonElement>("[data-remove-local-attachment]").forEach((button) => {
    button.onclick = () => {
      const index = Number(button.dataset.removeLocalAttachment);
      localBotChatAttachments = localBotChatAttachments.filter((_, itemIndex) => itemIndex !== index);
      render();
    };
  });
  document.querySelector<HTMLElement>(".local-chat-modal")?.addEventListener("click", (event) => {
    event.stopPropagation();
  });
  document.querySelector<HTMLButtonElement>(".close-local-chat")?.addEventListener("click", () => {
    localBotChatModalBotId = "";
    localBotChatAttachments = [];
    render();
  });
  document.querySelector<HTMLElement>(".local-chat-backdrop")?.addEventListener("click", (event) => {
    if ((event.target as HTMLElement).dataset.closeLocalChat !== "true") return;
    localBotChatModalBotId = "";
    localBotChatAttachments = [];
    render();
  });
  document.querySelector<HTMLTextAreaElement>("#local-bot-chat-input")?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    document.querySelector<HTMLFormElement>(".local-bot-chat-form")?.requestSubmit();
  });
  document.querySelector<HTMLButtonElement>("#export-diagnostics")?.addEventListener("click", async () => {
    const button = document.querySelector<HTMLButtonElement>("#export-diagnostics");
    if (button) {
      button.disabled = true;
      button.textContent = "正在导出";
    }
    try {
      const filePath = await window.quarkfanTools.exportDiagnostics();
      if (filePath) appendLocalLog("success", "排障包已导出", filePath);
    } catch (error) {
      window.alert(`导出排障包失败：${String(error instanceof Error ? error.message : error)}`);
    } finally {
      render();
    }
  });
  document.querySelector<HTMLButtonElement>("#export-full-config")?.addEventListener("click", async () => {
    const button = document.querySelector<HTMLButtonElement>("#export-full-config");
    if (button) {
      button.disabled = true;
      button.textContent = "正在导出完整配置";
    }
    try {
      const filePath = await window.quarkfanTools.exportFullConfig();
      if (filePath) appendLocalLog("warn", "完整配置已导出", `未脱敏配置文件：${filePath}`);
    } catch (error) {
      window.alert(`导出完整配置失败：${String(error instanceof Error ? error.message : error)}`);
    } finally {
      render();
    }
  });
  document.querySelector<HTMLButtonElement>("#import-full-config")?.addEventListener("click", async () => {
    const button = document.querySelector<HTMLButtonElement>("#import-full-config");
    if (button) {
      button.disabled = true;
      button.textContent = "正在导入完整配置";
    }
    try {
      snapshot = await window.quarkfanTools.importFullConfig();
      appendLocalLog("warn", "完整配置导入流程已结束", "如果选择了文件，当前配置已覆盖并重新初始化 Runtime。");
      showManual = false;
    } catch (error) {
      window.alert(`导入完整配置失败：${String(error instanceof Error ? error.message : error)}`);
    } finally {
      render();
    }
  });
  document.querySelectorAll<HTMLInputElement>("[data-skill-filter]").forEach((input) => {
    input.addEventListener("input", () => filterBotSkills(String(input.dataset.skillFilter)));
  });
  document.querySelectorAll<HTMLSelectElement>("[data-skill-auth-filter]").forEach((input) => {
    input.addEventListener("change", () => filterBotSkills(String(input.dataset.skillAuthFilter)));
  });
  document.querySelectorAll<HTMLButtonElement>(".session-view").forEach((button) => {
    button.onclick = async () => {
      const value: StorageSessionDetail = await window.quarkfanTools.storageSessionDetail(String(button.dataset.id));
      sessionDetailForPreview = value;
      preview = { title: `会话 ${value.conversationKey}`, html: renderSessionDetail(value) };
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".run-detail-view").forEach((button) => {
    button.onclick = () => {
      const run = filteredScheduledRuns()[Number(button.dataset.runIndex)];
      if (!run) return;
      preview = { title: `定时任务运行 / ${run.taskName}`, html: renderScheduledRunDetail(run) };
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".scheduled-task-observability").forEach((button) => {
    button.onclick = () => {
      const botId = String(button.dataset.botId ?? "");
      const taskId = String(button.dataset.taskId ?? "");
      const bot = snapshot.config.bots.find((item) => item.id === botId);
      const task = bot?.scheduledTasks?.find((item) => item.id === taskId);
      if (!bot || !task) return;
      preview = { title: `定时任务状态 / ${task.name}`, html: renderScheduledTaskVisibility(bot, task) };
      render();
    };
  });
  document.querySelector<HTMLButtonElement>("#refresh-mcp-diagnostics")?.addEventListener("click", async () => {
    await withUiPending("refresh-mcp-diagnostics", async () => {
      mcpDiagnostics = await window.quarkfanTools.mcpDiagnostics(true);
    });
  });
  document.querySelector<HTMLSelectElement>("#session-event-filter")?.addEventListener("change", (event) => {
    const selected = (event.currentTarget as HTMLSelectElement).value;
    document.querySelectorAll<HTMLElement>("[data-session-event-type]").forEach((item) => {
      item.hidden = selected !== "all" && item.dataset.sessionEventType !== selected;
    });
  });
  document.querySelector<HTMLButtonElement>("#export-session-detail")?.addEventListener("click", () => {
    if (!sessionDetailForPreview) return;
    const blob = new Blob([`${JSON.stringify(sessionDetailForPreview, null, 2)}\n`], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `qft-session-${sessionDetailForPreview.botId}-${sessionDetailForPreview.id.replace(/[^a-z0-9._-]+/gi, "_")}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  });
  document.querySelector<HTMLButtonElement>("#close-preview")?.addEventListener("click", () => { preview = null; sessionDetailForPreview = null; render(); });
  document.querySelector<HTMLElement>("#preview-backdrop")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) { preview = null; sessionDetailForPreview = null; render(); }
  });
  document.querySelectorAll<HTMLButtonElement>(".skill-select-visible").forEach((button) => {
    button.onclick = () => setVisibleBotSkills(String(button.dataset.id), true);
  });
  document.querySelectorAll<HTMLButtonElement>(".skill-clear-visible").forEach((button) => {
    button.onclick = () => setVisibleBotSkills(String(button.dataset.id), false);
  });
  document.querySelector<HTMLButtonElement>("#select-visible-sessions")?.addEventListener("click", () => {
    const inputs = [...document.querySelectorAll<HTMLInputElement>("[data-session-id]")];
    const checked = !inputs.every((input) => input.checked);
    inputs.forEach((input) => { input.checked = checked; });
  });
  document.querySelector<HTMLButtonElement>("#clear-expired")?.addEventListener("click", async () => {
    await withUiPending("clear-expired", async () => {
      storage = await window.quarkfanTools.clearExpiredStorage();
      scheduledRuns = await window.quarkfanTools.scheduledRuns();
    });
  });
  document.querySelector<HTMLButtonElement>("#clear-selected")?.addEventListener("click", async () => {
    const ids = [...document.querySelectorAll<HTMLInputElement>("[data-session-id]:checked")].map((input) => String(input.dataset.sessionId));
    if (ids.length === 0) return;
    await withUiPending("clear-selected", async () => {
      storage = await window.quarkfanTools.clearSelectedStorage(ids);
      scheduledRuns = await window.quarkfanTools.scheduledRuns();
    });
  });
  document.querySelector<HTMLButtonElement>("#clear-file-cache")?.addEventListener("click", async () => {
    if (!window.confirm("确认清理文件缓存？会话记录会保留，但后续需要相关文件时可能重新下载或生成。")) return;
    await withUiPending("clear-file-cache", async () => {
      storage = await window.quarkfanTools.clearFileCacheStorage();
      scheduledRuns = await window.quarkfanTools.scheduledRuns();
    });
  });
  document.querySelector<HTMLButtonElement>("#select-visible-cache-entries")?.addEventListener("click", () => {
    const inputs = [...document.querySelectorAll<HTMLInputElement>("[data-cache-entry-key]")];
    const checked = !inputs.every((input) => input.checked);
    inputs.forEach((input) => { input.checked = checked; });
  });
  document.querySelector<HTMLButtonElement>("#clear-selected-cache-entries")?.addEventListener("click", async () => {
    const cacheKeys = [...document.querySelectorAll<HTMLInputElement>("[data-cache-entry-key]:checked")].map((input) => String(input.dataset.cacheEntryKey ?? "")).filter(Boolean);
    if (cacheKeys.length === 0) return;
    if (!window.confirm(`确认删除所选 ${cacheKeys.length} 条文件缓存？后续需要同一文件时可能重新下载或导出。`)) return;
    await withUiPending("clear-selected-cache-entries", async () => {
      storage = await window.quarkfanTools.clearFileCacheEntriesStorage(cacheKeys);
      scheduledRuns = await window.quarkfanTools.scheduledRuns();
    });
  });
  document.querySelector<HTMLButtonElement>("#repair-file-cache")?.addEventListener("click", async () => {
    await withUiPending("repair-file-cache", async () => {
      storage = await window.quarkfanTools.repairFileCacheStorage();
      scheduledRuns = await window.quarkfanTools.scheduledRuns();
    });
  });
  document.querySelector<HTMLButtonElement>("#clear-message-cursors")?.addEventListener("click", async () => {
    if (!window.confirm("确认清理历史补处理 Beta 游标？清理后不会删除会话，但补处理会失去当前起点。")) return;
    await withUiPending("clear-message-cursors", async () => {
      storage = await window.quarkfanTools.clearMessageCursorStorage();
      scheduledRuns = await window.quarkfanTools.scheduledRuns();
    });
  });
  document.querySelector<HTMLButtonElement>("#clear-expired-custom-app-artifacts")?.addEventListener("click", async () => {
    if (!window.confirm("确认清理过期自定义应用运行产物？自定义应用本体、Bot 配置和授权会保留。")) return;
    await withUiPending("clear-expired-custom-app-artifacts", async () => {
      storage = await window.quarkfanTools.clearExpiredCustomAppArtifactsStorage();
      scheduledRuns = await window.quarkfanTools.scheduledRuns();
    });
  });
  document.querySelector<HTMLButtonElement>("#clear-custom-app-artifacts")?.addEventListener("click", async () => {
    if (!window.confirm("确认清理全部自定义应用运行产物？这会删除微信读取截图等调试文件，但不会删除自定义应用本体。")) return;
    await withUiPending("clear-custom-app-artifacts", async () => {
      storage = await window.quarkfanTools.clearCustomAppArtifactsStorage();
      scheduledRuns = await window.quarkfanTools.scheduledRuns();
    });
  });
  document.querySelector<HTMLButtonElement>("#select-visible-custom-app-artifacts")?.addEventListener("click", () => {
    const inputs = [...document.querySelectorAll<HTMLInputElement>("[data-custom-app-artifact-id]")];
    const checked = !inputs.every((input) => input.checked);
    inputs.forEach((input) => { input.checked = checked; });
  });
  document.querySelector<HTMLButtonElement>("#clear-selected-custom-app-artifacts")?.addEventListener("click", async () => {
    const ids = [...document.querySelectorAll<HTMLInputElement>("[data-custom-app-artifact-id]:checked")].map((input) => String(input.dataset.customAppArtifactId ?? "")).filter(Boolean);
    if (ids.length === 0) return;
    if (!window.confirm(`确认清理所选 ${ids.length} 个自定义应用运行产物？这会删除截图等调试文件，但不会删除自定义应用本体。`)) return;
    await withUiPending("clear-selected-custom-app-artifacts", async () => {
      storage = await window.quarkfanTools.clearSelectedCustomAppArtifactsStorage(ids);
      scheduledRuns = await window.quarkfanTools.scheduledRuns();
    });
  });
  document.querySelectorAll<HTMLButtonElement>(".remove-cache-entry").forEach((button) => {
    button.onclick = async () => {
      const cacheKey = String(button.dataset.cacheKey ?? "");
      if (!cacheKey) return;
      if (!window.confirm("确认删除这条文件缓存？后续需要同一文件时可能重新下载或导出。")) return;
      await withUiPending(`remove-cache-entry:${cacheKey}`, async () => {
        storage = await window.quarkfanTools.clearFileCacheEntryStorage(cacheKey);
        scheduledRuns = await window.quarkfanTools.scheduledRuns();
      });
    };
  });
  document.querySelector<HTMLButtonElement>("#sync-market")?.addEventListener("click", async () => {
    const form = new FormData(document.querySelector<HTMLFormElement>("#config-form")!);
    const next = structuredClone(snapshot.config);
    next.skillMarket.enabled = String(form.get("marketEnabled") ?? "false") === "true";
    next.skillMarket.repositoryUrl = String(form.get("marketRepositoryUrl") ?? "");
    next.skillMarket.branch = String(form.get("marketBranch") ?? "main");
    next.skillMarket.token = String(form.get("marketToken") ?? "");
    await withUiPending("sync-market", async () => {
      snapshot = await window.quarkfanTools.saveConfig(next);
      mcpDiagnostics = await window.quarkfanTools.mcpDiagnostics();
    });
  });
  document.querySelector<HTMLButtonElement>("#clear-all-storage")?.addEventListener("click", async () => {
    if (!window.confirm("确认清理全部会话上下文、workspace 和消息附件？此操作不可恢复。")) return;
    await withUiPending("clear-all-storage", async () => {
      storage = await window.quarkfanTools.clearAllSessionStorage();
      scheduledRuns = await window.quarkfanTools.scheduledRuns();
    });
  });
  document.querySelector<HTMLSelectElement>("#run-history-bot")?.addEventListener("change", (event) => {
    runHistoryBotFilter = (event.currentTarget as HTMLSelectElement).value;
    render();
  });
  document.querySelector<HTMLSelectElement>("#run-history-status")?.addEventListener("change", (event) => {
    runHistoryStatusFilter = (event.currentTarget as HTMLSelectElement).value as typeof runHistoryStatusFilter;
    render();
  });
  document.querySelector<HTMLSelectElement>("#cache-bot-filter")?.addEventListener("change", (event) => {
    cacheBotFilter = (event.currentTarget as HTMLSelectElement).value;
    render();
  });
  document.querySelector<HTMLSelectElement>("#cache-source-filter")?.addEventListener("change", (event) => {
    cacheSourceFilter = (event.currentTarget as HTMLSelectElement).value;
    render();
  });
  document.querySelector<HTMLButtonElement>("#add-bot")?.addEventListener("click", async () => {
    const bot = newBot();
    const next = structuredClone(snapshot.config);
    next.bots.push(bot);
    snapshot = await window.quarkfanTools.saveConfig(next);
    editingBotId = bot.id;
    botEditorScrollTop = 0;
    activeBotEditorSection = "basic";
    larkUserOAuthStatus = { ...larkUserOAuthStatus, [bot.id]: { tokenStatus: "missing", message: "未配置飞书 App ID" } };
    render();
  });
  document.querySelector<HTMLButtonElement>("#close-bot-editor")?.addEventListener("click", () => {
    discardAllScheduledTaskDrafts();
    editingBotId = "";
    editingScheduledTaskId = "";
    botEditorScrollTop = 0;
    render();
  });
  document.querySelector<HTMLElement>("#bot-editor-backdrop")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) {
      discardAllScheduledTaskDrafts();
      editingBotId = "";
      editingScheduledTaskId = "";
      botEditorScrollTop = 0;
      render();
    }
  });
  document.querySelector<HTMLElement>(".bot-editor-body")?.addEventListener("scroll", (event) => {
    botEditorScrollTop = (event.currentTarget as HTMLElement).scrollTop;
  });
  document.querySelectorAll<HTMLButtonElement>("[data-bot-editor-section]").forEach((button) => {
    button.onclick = () => {
      activeBotEditorSection = button.dataset.botEditorSection as BotEditorSection;
      botEditorScrollTop = 0;
      const shell = document.querySelector<HTMLElement>("#bot-editor-form");
      shell?.setAttribute("data-active-section", activeBotEditorSection);
      document.querySelectorAll<HTMLButtonElement>("[data-bot-editor-section]").forEach((item) => {
        item.classList.toggle("active", item === button);
      });
      document.querySelectorAll<HTMLElement>("[data-bot-editor-panel]").forEach((panel) => {
        panel.classList.toggle("active", panel.dataset.botEditorPanel === activeBotEditorSection);
      });
      document.querySelector<HTMLElement>(".bot-editor-body")?.scrollTo({ top: 0 });
    };
  });
  document.querySelector<HTMLSelectElement>("#bot-provider-select")?.addEventListener("change", (event) => {
    const modal = document.querySelector<HTMLElement>(".bot-editor-modal");
    if (modal) modal.dataset.provider = (event.currentTarget as HTMLSelectElement).value;
  });
  document.querySelectorAll<HTMLButtonElement>(".remove-bot").forEach((button) => {
    button.onclick = async () => {
      const bot = snapshot.config.bots.find((item) => item.id === button.dataset.id);
      if (!window.confirm(`确认删除机器人“${bot?.name || button.dataset.id}”？`)) return;
      const next = structuredClone(snapshot.config);
      next.bots = next.bots.filter((item) => item.id !== button.dataset.id);
      snapshot = await window.quarkfanTools.saveConfig(next);
      editingBotId = "";
      botEditorScrollTop = 0;
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".oauth-bot").forEach((button) => {
    button.onclick = async () => {
      const botId = String(button.dataset.id);
      await withUiPending(`oauth:${botId}`, async () => {
        await window.quarkfanTools.loginLarkUser(botId);
        await refreshLarkUserOAuthStatus(botId);
      });
    };
  });
  document.querySelector<HTMLButtonElement>("#add-mcp-server")?.addEventListener("click", async () => {
    const next = structuredClone(snapshot.config);
    const nextIndex = next.mcpServers.length + 1;
    next.mcpServers.push({
      id: `mcp-${nextIndex}`,
      name: `MCP ${nextIndex}`,
      enabled: true,
      transport: "stdio",
      command: "",
      args: [],
      env: []
    });
    snapshot = await window.quarkfanTools.saveConfig(next);
    mcpDiagnostics = await window.quarkfanTools.mcpDiagnostics();
    render();
  });
  document.querySelectorAll<HTMLButtonElement>(".remove-mcp-server").forEach((button) => {
    button.onclick = async () => {
      const next = structuredClone(snapshot.config);
      next.mcpServers = next.mcpServers.filter((_, index) => index !== Number(button.dataset.index));
      snapshot = await window.quarkfanTools.saveConfig(next);
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".add-command-binding").forEach((button) => {
    button.onclick = async () => {
      const next = structuredClone(snapshot.config);
      const bot = next.bots.find((item) => item.id === button.dataset.id);
      if (!bot) return;
      const options = commandTargetOptions(bot);
      if (options.length === 0) return;
      const [kind, id] = options[0].value.split(":");
      bot.commandBindings = [...(bot.commandBindings ?? []), {
        name: `cmd${(bot.commandBindings?.length ?? 0) + 1}`,
        enabled: true,
        target: {
          type: "capability",
          capability: {
            kind: kind as "skill" | "mcp" | "app" | "suite" | "workflow",
            id
          }
        }
      }];
      snapshot = await window.quarkfanTools.saveConfig(next);
      editingBotId = bot.id;
      activeBotEditorSection = "commands";
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".remove-command-binding").forEach((button) => {
    button.onclick = async () => {
      const next = structuredClone(snapshot.config);
      const bot = next.bots.find((item) => item.id === editingBotId);
      if (!bot) return;
      bot.commandBindings = (bot.commandBindings ?? []).filter((_, index) => index !== Number(button.dataset.index));
      snapshot = await window.quarkfanTools.saveConfig(next);
      editingBotId = bot.id;
      activeBotEditorSection = "commands";
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".add-delivery-route").forEach((button) => {
    button.onclick = async () => {
      const next = structuredClone(snapshot.config);
      const bot = next.bots.find((item) => item.id === button.dataset.id);
      if (!bot) return;
      const nextIndex = (bot.deliveryRoutes?.length ?? 0) + 1;
      bot.deliveryRoutes = [...(bot.deliveryRoutes ?? []), {
        id: `delivery-route-${nextIndex}`,
        enabled: true,
        provider: "lark",
        chatId: "",
        mode: "copy-final-reply",
        name: `投递路由 ${nextIndex}`
      }];
      snapshot = await window.quarkfanTools.saveConfig(next);
      editingBotId = bot.id;
      activeBotEditorSection = "delivery";
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".remove-delivery-route").forEach((button) => {
    button.onclick = async () => {
      const next = structuredClone(snapshot.config);
      const bot = next.bots.find((item) => item.id === editingBotId);
      if (!bot) return;
      bot.deliveryRoutes = (bot.deliveryRoutes ?? []).filter((_, index) => index !== Number(button.dataset.index));
      snapshot = await window.quarkfanTools.saveConfig(next);
      editingBotId = bot.id;
      activeBotEditorSection = "delivery";
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".add-scheduled-task").forEach((button) => {
    button.onclick = () => {
      const bot = snapshot.config.bots.find((item) => item.id === button.dataset.id);
      if (!bot) return;
      const commandName = scheduledCommandOptions(bot)[0] ?? "";
      const capabilityValue = scheduledCapabilityOptions(bot)[0]?.value ?? "skill:";
      const [kind, id] = capabilityValue.split(":");
      const taskId = crypto.randomUUID();
      bot.scheduledTasks = [...(bot.scheduledTasks ?? []), {
        id: taskId,
        botId: bot.id,
        enabled: true,
        name: `定时任务 ${(bot.scheduledTasks?.length ?? 0) + 1}`,
        schedule: { type: "daily", timezone: "Asia/Shanghai", timeOfDay: "09:00" },
        target: { type: "agent", commandName, capability: id ? { kind: kind as "skill" | "mcp" | "app" | "suite" | "workflow", id } : undefined, prompt: "请执行定时任务" },
        delivery: { type: "chat", chatId: "" }
      }];
      draftScheduledTaskIds.add(taskId);
      editingBotId = bot.id;
      activeBotEditorSection = "scheduled";
      editingScheduledTaskId = taskId;
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".edit-scheduled-task").forEach((button) => {
    button.onclick = () => {
      editingScheduledTaskId = String(button.dataset.taskId ?? "");
      render();
    };
  });
  document.querySelector<HTMLButtonElement>("#close-scheduled-task-editor")?.addEventListener("click", () => {
    discardScheduledTaskDraft(editingScheduledTaskId);
    editingScheduledTaskId = "";
    render();
  });
  document.querySelector<HTMLButtonElement>("#cancel-scheduled-task-editor")?.addEventListener("click", () => {
    discardScheduledTaskDraft(editingScheduledTaskId);
    editingScheduledTaskId = "";
    render();
  });
  document.querySelector<HTMLElement>("#scheduled-task-backdrop")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) {
      discardScheduledTaskDraft(editingScheduledTaskId);
      editingScheduledTaskId = "";
      render();
    }
  });
  document.querySelector<HTMLButtonElement>("#save-scheduled-task-editor")?.addEventListener("click", async () => {
    if (!editingBotId) return;
    const next = structuredClone(snapshot.config);
    const bot = next.bots.find((item) => item.id === editingBotId);
    const taskIndex = bot?.scheduledTasks?.findIndex((task) => task.id === editingScheduledTaskId) ?? -1;
    if (!bot || taskIndex < 0) return;
    const saved = readScheduledTaskFromEditor(bot, taskIndex);
    if (!saved) {
      window.alert("请填写任务名、Prompt 和投递 chat_id 后再保存定时任务。");
      return;
    }
    bot.scheduledTasks = (bot.scheduledTasks ?? []).map((task, index) => index === taskIndex ? saved : task);
    await withUiPending(`save-scheduled-task:${bot.id}:${saved.id}`, async () => {
      snapshot = await window.quarkfanTools.saveConfig(next);
      editingBotId = bot.id;
      draftScheduledTaskIds.delete(saved.id);
      editingScheduledTaskId = "";
    });
  });
  document.querySelectorAll<HTMLButtonElement>(".remove-scheduled-task").forEach((button) => {
    button.onclick = async () => {
      const next = structuredClone(snapshot.config);
      const bot = next.bots.find((item) => item.id === editingBotId);
      if (!bot) return;
      bot.scheduledTasks = (bot.scheduledTasks ?? []).filter((_, index) => index !== Number(button.dataset.index));
      const removedTaskId = (snapshot.config.bots.find((item) => item.id === editingBotId)?.scheduledTasks ?? [])[Number(button.dataset.index)]?.id;
      if (removedTaskId) draftScheduledTaskIds.delete(removedTaskId);
      snapshot = await window.quarkfanTools.saveConfig(next);
      editingBotId = bot.id;
      if (!(bot.scheduledTasks ?? []).some((task) => task.id === editingScheduledTaskId)) editingScheduledTaskId = "";
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".run-scheduled-task").forEach((button) => {
    button.onclick = async () => {
      const botId = String(button.dataset.botId ?? "");
      const taskId = String(button.dataset.taskId ?? "");
      if (!botId || !taskId) return;
      await withUiPending(`scheduled-run:${botId}:${taskId}`, async () => {
        try {
          snapshot = await window.quarkfanTools.runScheduledTaskNow(botId, taskId);
          scheduledRuns = await window.quarkfanTools.scheduledRuns();
        } catch (error) {
          window.alert(String(error instanceof Error ? error.message : error));
        }
      });
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".scheduled-edit-bot").forEach((button) => {
    button.onclick = () => {
      editingBotId = String(button.dataset.botId ?? "");
      editingScheduledTaskId = String(button.dataset.taskId ?? "");
      botEditorScrollTop = 0;
      render();
    };
  });
  document.querySelectorAll<HTMLSelectElement>("[data-task-schedule-type]").forEach((select) => {
    select.onchange = () => {
      const card = select.closest<HTMLElement>(".scheduled-task-modal");
      if (card) card.dataset.scheduleType = select.value;
    };
  });
  document.querySelectorAll<HTMLSelectElement>("[data-task-target-type]").forEach((select) => {
    select.onchange = () => {
      const card = select.closest<HTMLElement>(".scheduled-task-modal");
      if (card) card.dataset.targetType = select.value;
    };
  });
  document.querySelector<HTMLFormElement>("#bot-editor-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const next = structuredClone(snapshot.config);
    const bot = next.bots.find((item) => item.id === editingBotId);
    if (!bot) return;
    document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("[data-edit-bot-field]").forEach((input) => {
      const fieldName = input.dataset.editBotField as keyof BotConfig;
      (bot as unknown as Record<string, unknown>)[fieldName] = fieldName === "oauthScopes"
        ? parseScopes(input.value)
        : ["enabled", "showProgress", "contextualReplyBetaEnabled"].includes(fieldName) ? input.value === "true"
          : fieldName === "longTaskNoticeSeconds" ? Math.max(0, Math.floor(Number(input.value) || 0))
            : fieldName === "maxBackfillMessages" ? Math.max(1, Math.min(500, Math.floor(Number(input.value) || 50)))
            : input.value;
    });
    const wecomEventCommand = document.querySelector<HTMLTextAreaElement>("#wecom-event-command")?.value.trim() ?? "";
    const wecomPollChatType = document.querySelector<HTMLSelectElement>("#wecom-poll-chat-type")?.value.trim() ?? "2";
    const wecomPollChatId = document.querySelector<HTMLTextAreaElement>("#wecom-poll-chat-id")?.value.trim() ?? "";
    const wecomPollIntervalMs = document.querySelector<HTMLInputElement>("#wecom-poll-interval-ms")?.value.trim() ?? "";
    const wecomPollWindowSeconds = document.querySelector<HTMLInputElement>("#wecom-poll-window-seconds")?.value.trim() ?? "";
    const wecomPollPayload = document.querySelector<HTMLTextAreaElement>("#wecom-poll-payload")?.value.trim() ?? "";
    bot.providerOptions = { ...(bot.providerOptions ?? {}) };
    if (bot.provider === "wecom" && wecomEventCommand) {
      bot.providerOptions.eventCommand = wecomEventCommand;
    } else {
      delete bot.providerOptions.eventCommand;
    }
    if (bot.provider === "wecom") {
      bot.providerOptions.pollChatType = wecomPollChatType === "1" ? "1" : "2";
      if (wecomPollChatId) bot.providerOptions.pollChatId = wecomPollChatId;
      else delete bot.providerOptions.pollChatId;
      if (wecomPollIntervalMs) bot.providerOptions.pollIntervalMs = wecomPollIntervalMs;
      else delete bot.providerOptions.pollIntervalMs;
      if (wecomPollWindowSeconds) bot.providerOptions.pollWindowSeconds = wecomPollWindowSeconds;
      else delete bot.providerOptions.pollWindowSeconds;
      if (wecomPollPayload) bot.providerOptions.pollPayload = wecomPollPayload;
      else delete bot.providerOptions.pollPayload;
    } else {
      delete bot.providerOptions.pollChatType;
      delete bot.providerOptions.pollChatId;
      delete bot.providerOptions.pollIntervalMs;
      delete bot.providerOptions.pollWindowSeconds;
      delete bot.providerOptions.pollPayload;
    }
    bot.skillNames = [...document.querySelectorAll<HTMLInputElement>(`[data-edit-bot-skill="${editingBotId}"]:checked`)].map((input) => input.value);
    const larkConnectorEnabled = document.querySelector<HTMLInputElement>("#lark-connector-enabled")?.checked ?? false;
    const larkConnectorAppId = document.querySelector<HTMLInputElement>("#lark-connector-app-id")?.value.trim() ?? "";
    const larkConnectorAppSecret = document.querySelector<HTMLInputElement>("#lark-connector-app-secret")?.value ?? "";
    bot.connectors = {
      ...(bot.connectors ?? {}),
      lark: larkConnectorEnabled && larkConnectorAppId && larkConnectorAppSecret
        ? {
            enabled: true,
            appId: larkConnectorAppId,
            appSecret: larkConnectorAppSecret,
            cliPath: document.querySelector<HTMLInputElement>("#lark-connector-cli-path")?.value.trim() || undefined,
            profile: document.querySelector<HTMLInputElement>("#lark-connector-profile")?.value.trim() || undefined,
            oauthScopes: parseScopes(document.querySelector<HTMLTextAreaElement>("#lark-connector-oauth-scopes")?.value ?? "")
          }
        : undefined
    };
    bot.deliveryRoutes = [...document.querySelectorAll<HTMLInputElement>("[data-route-chat-id]")]
      .map((input, index) => {
        const chatId = input.value.trim();
        const route = (bot.deliveryRoutes ?? [])[index];
        const routeId = document.querySelector<HTMLInputElement>(`[data-route-id="${index}"]`)?.value.trim() || route?.id || crypto.randomUUID();
        return {
          id: routeId,
          enabled: (document.querySelector<HTMLSelectElement>(`[data-route-enabled="${index}"]`)?.value ?? "true") === "true",
          provider: (document.querySelector<HTMLSelectElement>(`[data-route-provider="${index}"]`)?.value ?? "lark") as NonNullable<BotConfig["deliveryRoutes"]>[number]["provider"],
          chatId,
          mode: "copy-final-reply" as const,
          name: document.querySelector<HTMLInputElement>(`[data-route-name="${index}"]`)?.value.trim() || undefined
        };
      });
    const selectedMcps = new Set([...document.querySelectorAll<HTMLInputElement>(`[data-edit-bot-mcp="${editingBotId}"]:checked`)].map((input) => input.value));
    const selectedApps = new Set([...document.querySelectorAll<HTMLInputElement>(`[data-edit-bot-app="${editingBotId}"]:checked`)].map((input) => input.value));
    const selectedSuites = new Set([...document.querySelectorAll<HTMLInputElement>(`[data-edit-bot-suite="${editingBotId}"]:checked`)].map((input) => input.value));
    const selectedRuntime = new Set([...document.querySelectorAll<HTMLInputElement>(`[data-edit-bot-runtime="${editingBotId}"]:checked`)].map((input) => input.value));
    const selectedPolicy = (kind: "mcp" | "app" | "suite", id: string) => {
      const select = [...document.querySelectorAll<HTMLSelectElement>("[data-edit-bot-capability-policy]")]
        .find((item) => item.dataset.editBotCapabilityPolicy === `${kind}:${id}`);
      return policyFromPreset(select?.value ?? policyPresetValue(botCapabilityPolicy(bot, kind, id)));
    };
    const existingNonManagedRefs = (bot.capabilityRefs ?? []).filter((ref) => !["app", "suite", "mcp", "runtime"].includes(ref.kind));
    bot.capabilityRefs = [
      ...existingNonManagedRefs,
      ...[...selectedRuntime].map((id) => ({
        kind: "runtime" as const,
        id,
        enabled: true,
        policy: id === BROWSER_AGENT_CAPABILITY_ID
          ? { allowAgentUse: true, allowCommandUse: false, allowScheduledUse: false, requireOwnerApproval: true }
          : { allowAgentUse: false, allowCommandUse: false, allowScheduledUse: false, requireOwnerApproval: false }
      })),
      ...[...selectedMcps].map((id) => ({
        kind: "mcp" as const,
        id,
        enabled: true,
        policy: selectedPolicy("mcp", id)
      })),
      ...[...selectedApps].map((id) => ({
        kind: "app" as const,
        id,
        enabled: true,
        policy: selectedPolicy("app", id)
      })),
      ...[...selectedSuites].map((id) => ({
        kind: "suite" as const,
        id,
        enabled: true,
        policy: selectedPolicy("suite", id)
      }))
    ];
      bot.commandBindings = [...document.querySelectorAll<HTMLInputElement>("[data-command-name]")]
      .map((input, index) => {
        const name = input.value.trim().toLowerCase();
        const targetValue = (document.querySelector<HTMLSelectElement>(`[data-command-target="${index}"]`)?.value ?? "").trim();
        const [kind, id] = targetValue.split(":");
        if (!/^[a-z0-9_-]+$/.test(name) || !kind || !id) return null;
        return {
          name,
          aliases: [...new Set((document.querySelector<HTMLInputElement>(`[data-command-aliases="${index}"]`)?.value ?? "")
            .split(/[\s,]+/)
            .map((alias) => alias.trim().toLowerCase().replace(/^\//, ""))
            .filter((alias) => /^[a-z0-9_-]+$/.test(alias) && alias !== name && !["new", "continue", "owner", "help"].includes(alias)))],
          enabled: (document.querySelector<HTMLSelectElement>(`[data-command-enabled="${index}"]`)?.value ?? "true") === "true",
          description: document.querySelector<HTMLInputElement>(`[data-command-description="${index}"]`)?.value.trim() || undefined,
          promptTemplate: document.querySelector<HTMLInputElement>(`[data-command-template="${index}"]`)?.value.trim() || undefined,
          target: {
            type: "capability" as const,
            capability: {
              kind: kind as "skill" | "mcp" | "app" | "suite" | "workflow",
              id
            }
          }
        };
      })
      .filter((binding): binding is NonNullable<BotConfig["commandBindings"]>[number] => Boolean(binding));
    const editedTaskIndex = (bot.scheduledTasks ?? []).findIndex((task) => task.id === editingScheduledTaskId);
    if (editedTaskIndex >= 0 && document.querySelector<HTMLInputElement>(`[data-task-name="${editedTaskIndex}"]`)) {
      const saved = readScheduledTaskFromEditor(bot, editedTaskIndex);
      if (saved) {
        bot.scheduledTasks = (bot.scheduledTasks ?? []).map((task, index) => index === editedTaskIndex ? saved : task);
        draftScheduledTaskIds.delete(saved.id);
      }
    }
    await withUiPending(`save-bot:${bot.id}`, async () => {
      snapshot = await window.quarkfanTools.saveConfig(next);
      draftScheduledTaskIds.clear();
      selectedBotId = bot.id;
      editingBotId = "";
    });
  });
  document.querySelector<HTMLButtonElement>("#add-model-provider")?.addEventListener("click", () => {
    editingModelProviderIndex = "new";
    render();
  });
  document.querySelectorAll<HTMLButtonElement>("[data-edit-model-provider]").forEach((button) => {
    button.addEventListener("click", () => {
      editingModelProviderIndex = Number(button.dataset.editModelProvider);
      render();
    });
  });
  const closeModelProviderEditor = () => {
    editingModelProviderIndex = null;
    render();
  };
  document.querySelector<HTMLButtonElement>("#close-model-provider-editor")?.addEventListener("click", closeModelProviderEditor);
  document.querySelector<HTMLButtonElement>("#cancel-model-provider-editor")?.addEventListener("click", closeModelProviderEditor);
  document.querySelector<HTMLElement>("#model-provider-editor-backdrop")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) closeModelProviderEditor();
  });
  document.querySelector<HTMLButtonElement>("#delete-model-provider")?.addEventListener("click", async () => {
    if (editingModelProviderIndex === null || editingModelProviderIndex === "new") return;
    const providers = modelProviders(snapshot.config);
    const provider = providers[editingModelProviderIndex];
    if (!provider || providers.length <= 1 || !window.confirm(`确认删除模型 Provider“${provider.name || provider.id}”？`)) return;
    await withUiPending("save-model-provider", async () => {
      const next = structuredClone(snapshot.config);
      next.model.providers = modelProviders(next).filter((_, index) => index !== editingModelProviderIndex);
      syncLegacyModelProviderFields(next);
      snapshot = await window.quarkfanTools.saveConfig(next);
      editingModelProviderIndex = null;
      setUiFeedback("success", "模型 Provider 已删除", provider.name || provider.id);
    });
  });
  document.querySelector<HTMLFormElement>("#model-provider-editor-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const providers = modelProviders(snapshot.config);
    const index = editingModelProviderIndex === "new" ? providers.length : editingModelProviderIndex;
    if (index === null) return;
    const id = sanitizeModelProviderId(String(form.get("modelProviderId") ?? ""), index);
    if (providers.some((provider, providerIndex) => provider.id === id && providerIndex !== index)) {
      setUiFeedback("error", "Provider ID 已存在", `请更换“${id}”后再保存。`);
      render();
      return;
    }
    const provider: ModelProviderConfig = {
      id,
      name: String(form.get("modelProviderName") ?? "").trim() || `Provider ${index + 1}`,
      enabled: String(form.get("modelProviderEnabled") ?? "true") === "true",
      baseUrl: String(form.get("modelProviderBaseUrl") ?? "").trim(),
      model: String(form.get("modelProviderModel") ?? "").trim(),
      apiKey: String(form.get("modelProviderApiKey") ?? ""),
      apiKeyEnv: String(form.get("modelProviderApiKeyEnv") ?? "").trim() || "ANTHROPIC_AUTH_TOKEN",
      compatibilityMode: String(form.get("modelProviderCompatibilityMode") ?? "anthropic") === "openai" ? "openai" : "anthropic",
      multimodalEnabled: String(form.get("modelProviderMultimodal") ?? "true") !== "false"
    };
    await withUiPending("save-model-provider", async () => {
      const next = structuredClone(snapshot.config);
      const nextProviders = [...modelProviders(next)];
      if (editingModelProviderIndex === "new") nextProviders.push(provider);
      else nextProviders[index] = provider;
      next.model.providers = nextProviders;
      syncLegacyModelProviderFields(next);
      snapshot = await window.quarkfanTools.saveConfig(next);
      editingModelProviderIndex = null;
      setUiFeedback("success", "模型 Provider 已保存", provider.name);
    });
  });
  document.querySelector<HTMLFormElement>("#config-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = structuredClone(snapshot.config);
    const hasFormField = (name: string) => form.has(name);
    const providerIds = form.getAll("modelProviderId").map(String);
    const providerNames = form.getAll("modelProviderName").map(String);
    const providerEnabled = form.getAll("modelProviderEnabled").map(String);
    const providerBaseUrls = form.getAll("modelProviderBaseUrl").map(String);
    const providerModels = form.getAll("modelProviderModel").map(String);
    const providerApiKeys = form.getAll("modelProviderApiKey").map(String);
    const providerApiKeyEnvs = form.getAll("modelProviderApiKeyEnv").map(String);
    const providerCompatibilityModes = form.getAll("modelProviderCompatibilityMode").map(String);
    const providerMultimodal = form.getAll("modelProviderMultimodal").map(String);
    if (providerIds.length > 0) {
      next.model.providers = providerIds.map((id, index) => ({
        id: sanitizeModelProviderId(id, index),
        name: providerNames[index]?.trim() || `Provider ${index + 1}`,
        enabled: providerEnabled[index] !== "false",
        baseUrl: providerBaseUrls[index]?.trim() ?? "",
        model: providerModels[index]?.trim() ?? "",
        apiKey: providerApiKeys[index] ?? "",
        apiKeyEnv: providerApiKeyEnvs[index]?.trim() || "ANTHROPIC_AUTH_TOKEN",
        compatibilityMode: providerCompatibilityModes[index] === "openai" ? "openai" : "anthropic",
        multimodalEnabled: providerMultimodal[index] !== "false"
      }));
      if (next.model.providers.length === 0) {
        next.model.providers = [{
          id: "provider-1",
          name: "Provider 1",
          enabled: true,
          baseUrl: "",
          model: "",
          apiKey: "",
          apiKeyEnv: "ANTHROPIC_AUTH_TOKEN",
          compatibilityMode: "anthropic",
          multimodalEnabled: true
        }];
      }
      syncLegacyModelProviderFields(next);
    }
    if (hasFormField("modelProviderStrategy") || hasFormField("modelProviderFailover")) {
      next.model.strategy = {
        mode: String(form.get("modelProviderStrategy") ?? next.model.strategy?.mode ?? "round-robin") === "random" ? "random" : "round-robin",
        failoverOnFailure: hasFormField("modelProviderFailover") ? String(form.get("modelProviderFailover")) === "true" : Boolean(next.model.strategy?.failoverOnFailure)
      };
    }
    if (hasFormField("uiTheme")) next.ui.theme = String(form.get("uiTheme") ?? next.ui.theme) as AppConfig["ui"]["theme"];
    if (hasFormField("maxConcurrentTasks")) next.runtime.maxConcurrentTasks = Math.max(1, Math.min(20, Number(form.get("maxConcurrentTasks") ?? next.runtime.maxConcurrentTasks) || next.runtime.maxConcurrentTasks));
    if (hasFormField("maxAgentTurns")) next.runtime.maxAgentTurns = Math.max(10, Math.min(100, Number(form.get("maxAgentTurns") ?? next.runtime.maxAgentTurns ?? 60) || next.runtime.maxAgentTurns || 60));
    if (hasFormField("browserAgentApprovalTtlMinutes")) next.runtime.browserAgentApprovalTtlMinutes = Math.max(1, Math.min(1440, Number(form.get("browserAgentApprovalTtlMinutes") ?? next.runtime.browserAgentApprovalTtlMinutes ?? 30) || next.runtime.browserAgentApprovalTtlMinutes || 30));
    if (hasFormField("browserWorkflowGovernanceEnabled")) {
      next.runtime.browserWorkflowGovernance = {
        enabled: String(form.get("browserWorkflowGovernanceEnabled") ?? "true") === "true",
        defaultRuntimeOnly: String(form.get("browserWorkflowDefaultRuntimeOnly") ?? "true") === "true",
        defaultForbiddenTools: parseGovernanceList(form.get("browserWorkflowDefaultForbiddenTools")),
        defaultConfirmationMode: String(form.get("browserWorkflowDefaultConfirmationMode") ?? "runtime-owner-approval").trim() || "runtime-owner-approval",
        genericBackofficeTriggers: parseGovernanceList(form.get("browserWorkflowBackofficeTriggers")),
        browserIntentTriggers: parseGovernanceList(form.get("browserWorkflowIntentTriggers")),
        manualAuthTriggers: parseGovernanceList(form.get("browserWorkflowManualAuthTriggers")),
        sensitiveActionTriggers: parseGovernanceList(form.get("browserWorkflowSensitiveActionTriggers"))
      } satisfies BrowserWorkflowGovernanceConfig;
    }
    if (hasFormField("customAppArtifactsAutoCleanup") || hasFormField("customAppArtifactsRetentionDays")) {
      next.runtime.customAppArtifacts = {
        autoCleanup: String(form.get("customAppArtifactsAutoCleanup") ?? String(Boolean(next.runtime.customAppArtifacts?.autoCleanup))) === "true",
        retentionDays: Math.max(1, Math.min(90, Number(form.get("customAppArtifactsRetentionDays") ?? next.runtime.customAppArtifacts?.retentionDays ?? 7) || next.runtime.customAppArtifacts?.retentionDays || 7))
      };
    }
    next.runtime.customAppReplyProcessing = {
      mode: "raw",
      prompt: "",
      maxInputChars: 12000
    };
    if (document.querySelector<HTMLInputElement>("[data-mcp-name]")) {
      next.mcpServers = [...document.querySelectorAll<HTMLInputElement>("[data-mcp-name]")]
        .map((input, index) => {
          const id = document.querySelector<HTMLInputElement>(`[data-mcp-id="${index}"]`)?.value.trim() || "";
          const name = input.value.trim();
          const transport = (document.querySelector<HTMLSelectElement>(`[data-mcp-transport="${index}"]`)?.value ?? "stdio") as "stdio" | "http" | "sse";
          const command = document.querySelector<HTMLInputElement>(`[data-mcp-command="${index}"]`)?.value.trim() || "";
          const url = document.querySelector<HTMLInputElement>(`[data-mcp-url="${index}"]`)?.value.trim() || "";
          if (!id || !name) return null;
          return {
            id,
            name,
            enabled: (document.querySelector<HTMLSelectElement>(`[data-mcp-enabled="${index}"]`)?.value ?? "true") === "true",
            transport,
            command,
            args: (document.querySelector<HTMLInputElement>(`[data-mcp-args="${index}"]`)?.value ?? "").split(/\s+/).map((item) => item.trim()).filter(Boolean),
            url: url || undefined,
            env: (document.querySelector<HTMLInputElement>(`[data-mcp-env="${index}"]`)?.value ?? "")
              .split(/\n+/)
              .map((line) => line.trim())
              .filter(Boolean)
              .map((line) => {
                const [name, ...rest] = line.split("=");
                return { name: name.trim(), value: rest.join("=").trim() };
              })
              .filter((item) => item.name),
            timeoutMs: Math.max(1000, Number(document.querySelector<HTMLInputElement>(`[data-mcp-timeout="${index}"]`)?.value ?? 0) || 0) || undefined,
            alwaysLoad: (document.querySelector<HTMLSelectElement>(`[data-mcp-always-load="${index}"]`)?.value ?? "false") === "true",
            description: document.querySelector<HTMLInputElement>(`[data-mcp-description="${index}"]`)?.value.trim() || undefined
          };
        })
        .filter((server): server is AppConfig["mcpServers"][number] => Boolean(server));
    }
    if (hasFormField("marketEnabled")) next.skillMarket.enabled = String(form.get("marketEnabled") ?? "false") === "true";
    if (hasFormField("marketRepositoryUrl")) next.skillMarket.repositoryUrl = String(form.get("marketRepositoryUrl") ?? "");
    if (hasFormField("marketBranch")) next.skillMarket.branch = String(form.get("marketBranch") ?? "main");
    if (hasFormField("marketToken")) next.skillMarket.token = String(form.get("marketToken") ?? "");
    await withUiPending("save-config", async () => {
      snapshot = await window.quarkfanTools.saveConfig(next);
      mcpDiagnostics = await window.quarkfanTools.mcpDiagnostics();
    });
  });
}

function filterBotSkills(botId: string): void {
  const query = document.querySelector<HTMLInputElement>(`[data-skill-filter="${botId}"]`)?.value.trim().toLowerCase() ?? "";
  const auth = document.querySelector<HTMLSelectElement>(`[data-skill-auth-filter="${botId}"]`)?.value ?? "all";
  document.querySelectorAll<HTMLElement>(`[data-bot-skill-row="${botId}"]`).forEach((row) => {
    const authMatches = auth === "all" || (auth === "authorized") === (row.dataset.authorized === "true");
    row.hidden = !authMatches || !String(row.dataset.skillSearch).includes(query);
  });
}

function normalizeMarketSource(value: string | undefined): MarketSource {
  return value === "local" || value === "market" || value === "builtin" || value === "unused" ? value : "all";
}

function marketSkillMatches(skill: RuntimeSnapshot["skills"][number]): boolean {
  const query = marketSearch.trim().toLowerCase();
  const sourceMatches = marketSource === "all"
    || skill.source === marketSource
    || (marketSource === "unused" && !snapshot.config.bots.some((bot) => bot.skillNames.includes(skill.name)));
  return sourceMatches && `${skill.name} ${skill.description}`.toLowerCase().includes(query);
}

function filterMarketSkills(): void {
  const query = marketSearch.trim().toLowerCase();
  document.querySelectorAll<HTMLElement>("[data-market-search]").forEach((row) => {
    const sourceMatches = marketSource === "all"
      || row.dataset.marketSource === marketSource
      || (marketSource === "unused" && row.dataset.marketUnused === "true");
    row.hidden = !sourceMatches || !String(row.dataset.marketSearch).includes(query);
  });
}

function setVisibleBotSkills(botId: string, checked: boolean): void {
  document.querySelectorAll<HTMLElement>(`[data-bot-skill-row="${botId}"]`).forEach((row) => {
    if (row.hidden) return;
    const input = row.querySelector<HTMLInputElement>(`[data-bot-skill="${botId}"]`);
    if (input) input.checked = checked;
  });
}

async function withUiPending(id: string, work: () => Promise<void>, options: { beforeRender?: () => void } = {}): Promise<void> {
  pendingUiActions.add(id);
  options.beforeRender?.();
  render();
  try {
    await work();
  } finally {
    pendingUiActions.delete(id);
    options.beforeRender?.();
    render();
  }
}

function installOfficePreviewBridgeIfNeeded(): void {
  if (window.quarkfanTools || new URLSearchParams(window.location.search).get("preview") !== "office") return;
  const now = new Date().toISOString();
  const previewBot = (id: string, name: string): BotConfig => ({
    id,
    name,
    enabled: true,
    provider: "lark",
    cliPath: "",
    profile: "default",
    appId: `app_${id}`,
    appSecret: "secret",
    receiveIdentity: "bot",
    replyIdentity: "bot",
    eventTypes: ["im.message.receive_v1"],
    skillNames: ["browser-workflow-kit"],
    capabilityRefs: [{ kind: "skill", id: "browser-workflow-kit", enabled: true }],
    commandBindings: [],
    scheduledTasks: [],
    pendingReaction: "",
    ownerOpenId: "ou_owner",
    showProgress: true
  } as BotConfig);
  const bots = [
    previewBot("oms", "OMS巡检"),
    previewBot("mobiao", "魔表同步"),
    previewBot("assets", "素材归档"),
    previewBot("support", "客服问答"),
    previewBot("alert", "异常处理"),
    previewBot("sleep", "休眠备用")
  ];
  let tick = 0;
  let previewSnapshot = {
    running: true,
    runningBotIds: ["oms", "mobiao", "assets", "support", "alert"],
    connectedBotIds: ["oms", "mobiao", "assets", "support", "alert"],
    activeTasks: 1,
    queuedTasks: 2,
    activeScheduledTasks: [{ botId: "oms", botName: "OMS巡检", taskId: "preview-oms", taskName: "对话触发 OMS 巡检", startedAt: now, trigger: "manual" }],
    skills: [{ name: "browser-workflow-kit", source: "local", description: "Browser Workflow Kit", hasReadme: true, hasBrowserWorkflow: true }],
    customApps: [],
    suites: [],
    capabilities: [{ kind: "skill", id: "browser-workflow-kit", label: "Browser Workflow Kit", enabled: true }],
    capabilityDiagnostics: [],
    config: {
      bots,
      mcpServers: [],
      ui: { theme: "dark" },
      skillMarket: { enabled: false, repositoryUrl: "", branch: "main", token: "" },
      model: {
        providerId: "anthropic",
        providerName: "Anthropic-compatible",
        baseUrl: "https://example.invalid",
        model: "claude-sonnet",
        apiKeyEnv: "ANTHROPIC_AUTH_TOKEN",
        apiKey: "mock-key",
        multimodalEnabled: true,
        providers: [],
        strategy: { mode: "round-robin", failoverOnFailure: true }
      },
      runtime: { sandbox: "workspace-write", maxConcurrentTasks: 2, agentMaxTurns: 20, browserAgentApprovalTtlMinutes: 20 },
      modelProviders: [],
      customApps: [],
      suites: [],
      skills: {},
      browserWorkflowGovernance: {}
    }
  } as unknown as RuntimeSnapshot;
  let previewLogs: LogEntry[] = [
    { id: "preview-1", time: now, level: "info", botId: "oms", message: "收到对话任务，准备领取", detail: "任务送货单元进入 Task Pickup" },
    { id: "preview-2", time: now, level: "info", botId: "mobiao", message: "监听中，等待新消息", detail: "在 Rest 区待命" },
    { id: "preview-3", time: now, level: "error", botId: "alert", message: "外部认证等待超时", detail: "异常任务投递到 Exception，机器人返回 Rest Bay" }
  ];
  const snapshotCallbacks: Array<(value: RuntimeSnapshot) => void> = [];
  const logCallbacks: Array<(value: LogEntry) => void> = [];
  const emptyStorage = {
    totalBytes: 0,
    conversationBytes: 0,
    cacheBytes: 0,
    messageCursorBytes: 0,
    customAppArtifactBytes: 0,
    customAppArtifactCount: 0,
    expiredCustomAppArtifactCount: 0,
    sessionCount: 0,
    expiredSessionCount: 0,
    botCount: 0,
    sessions: [],
    cacheEntries: [],
    customAppArtifacts: []
  } as unknown as StorageStats;
  const pushPreview = () => {
    tick += 1;
    const activeBot = tick % 3 === 0 ? "assets" : tick % 3 === 1 ? "oms" : "mobiao";
    const taskName = activeBot === "oms" ? "对话触发 OMS 巡检" : activeBot === "mobiao" ? "对话触发表单回写" : "对话触发素材归档";
    previewSnapshot = {
      ...previewSnapshot,
      runningBotIds: tick % 4 === 0 ? ["oms", "mobiao", "assets", "support"] : ["oms", "mobiao", "assets", "support", "alert"],
      connectedBotIds: tick % 4 === 0 ? ["oms", "mobiao", "assets", "support"] : ["oms", "mobiao", "assets", "support", "alert"],
      activeTasks: 1,
      queuedTasks: tick % 2 === 0 ? 1 : 2,
      activeScheduledTasks: [{ botId: activeBot, botName: bots.find((bot) => bot.id === activeBot)?.name ?? activeBot, taskId: `preview-${tick}`, taskName, startedAt: new Date().toISOString(), trigger: "manual" }]
    } as RuntimeSnapshot;
    const log = { id: `preview-log-${tick}`, time: new Date().toISOString(), level: "info", botId: activeBot, message: `收到对话：${taskName}`, detail: "先到 Task Pickup 领取任务，再进入 Active Work 工位" } as LogEntry;
    previewLogs = [...previewLogs.slice(-20), log];
    snapshotCallbacks.forEach((callback) => callback(previewSnapshot));
    logCallbacks.forEach((callback) => callback(log));
  };
  window.setInterval(pushPreview, 9000);
  window.quarkfanTools = {
    snapshot: async () => previewSnapshot,
    logs: async () => previewLogs,
    storageStats: async () => emptyStorage,
    scheduledRuns: async () => [],
    mcpDiagnostics: async () => [],
    capabilityAudit: async () => ({ records: [], summary: { total: 0, byBot: [], byKind: [], byPolicy: [] } } as unknown as CapabilityAuditReport),
    platformDiagnostics: async () => [],
    appInfo: async () => ({ version: "2.3.2", releases: [] } as unknown as AppInfo),
    assistantState: async () => ({ chats: [], drafts: [] }),
    assistantSendMessage: async () => ({ state: { chats: [], drafts: [] } } as never),
    assistantDraft: async () => null as never,
    assistantDeleteChat: async () => ({ chats: [], drafts: [] }),
    assistantApplyConfigDraft: async () => previewSnapshot,
    builderState: async () => ({ chats: [], drafts: [], skillTargets: [], browserWorkflowTargets: [] }),
    builderSendMessage: async () => ({ state: { chats: [], drafts: [], skillTargets: [], browserWorkflowTargets: [] } } as never),
    builderCreateBrowserSkillDraft: async () => null as never,
    builderDraft: async () => null as never,
    builderPublishSkillDraft: async () => ({ snapshot: previewSnapshot, draft: null }) as never,
    builderApplyConfigDraft: async () => previewSnapshot,
    builderRunAuthExploration: async () => ({ status: "planned", steps: [] } as never),
    storageSessionDetail: async () => null as never,
    storageChatSessionDetails: async () => [],
    skillPreview: async () => null as never,
    reviewSkill: async () => null as never,
    applySkillReviewFix: async () => ({ snapshot: previewSnapshot, result: null }) as never,
    customAppPreview: async () => null as never,
    suitePreview: async () => null as never,
    showResourceInFolder: async () => undefined,
    clearExpiredStorage: async () => emptyStorage,
    clearSelectedStorage: async () => emptyStorage,
    clearAllSessionStorage: async () => emptyStorage,
    clearFileCacheStorage: async () => emptyStorage,
    clearMessageCursorStorage: async () => emptyStorage,
    clearFileCacheEntryStorage: async () => emptyStorage,
    clearFileCacheEntriesStorage: async () => emptyStorage,
    repairFileCacheStorage: async () => emptyStorage,
    clearCustomAppArtifactsStorage: async () => emptyStorage,
    clearExpiredCustomAppArtifactsStorage: async () => emptyStorage,
    clearSelectedCustomAppArtifactsStorage: async () => emptyStorage,
    startBot: async () => previewSnapshot,
    stopBot: async () => previewSnapshot,
    backfillBot: async () => ({ queued: 0, chats: 0 }),
    selectLocalBotChatAttachments: async () => [],
    sendLocalBotMessage: async () => ({ ok: true, sessionId: "local:direct" } as never),
    saveConfig: async (config) => ({ ...previewSnapshot, config }),
    importSkill: async () => previewSnapshot,
    importCustomApp: async () => previewSnapshot,
    upgradeCustomApp: async () => previewSnapshot,
    applyCustomAppUpgrade: async () => previewSnapshot,
    removeCustomApp: async () => previewSnapshot,
    saveCustomAppManifest: async () => previewSnapshot,
    copyCustomAppTemplate: async () => previewSnapshot,
    importSuite: async () => previewSnapshot,
    upgradeSuite: async () => previewSnapshot,
    removeSuite: async () => previewSnapshot,
    saveSuiteManifest: async () => previewSnapshot,
    copySuiteTemplate: async () => previewSnapshot,
    syncSkillMarket: async () => previewSnapshot,
    removeLocalSkill: async () => previewSnapshot,
    loginLarkUser: async () => undefined,
    larkUserAuthStatus: async () => ({ loggedIn: false, scopes: [] } as never),
    larkChatList: async () => ({ chats: [] }),
    initWeComCli: async () => ({ output: "" }),
    weComChatList: async () => ({ chats: [] }),
    onSnapshot: (callback) => {
      snapshotCallbacks.push(callback);
      return () => undefined;
    },
    onLog: (callback) => {
      logCallbacks.push(callback);
      return () => undefined;
    }
  };
}

async function bootstrap(): Promise<void> {
  installOfficePreviewBridgeIfNeeded();
  [snapshot, logs, storage, scheduledRuns, mcpDiagnostics, capabilityAudit, platformDiagnostics, applicationInfo, systemAssistant, builder] = await Promise.all([
    window.quarkfanTools.snapshot(),
    window.quarkfanTools.logs(),
    window.quarkfanTools.storageStats(),
    window.quarkfanTools.scheduledRuns(),
    window.quarkfanTools.mcpDiagnostics(),
    window.quarkfanTools.capabilityAudit(),
    window.quarkfanTools.platformDiagnostics(),
    window.quarkfanTools.appInfo(),
    window.quarkfanTools.assistantState(),
    window.quarkfanTools.builderState()
  ]);
  window.quarkfanTools.onSnapshot((value) => {
    snapshot = value;
    if (!selectedBotId && snapshot.config.bots[0]) selectedBotId = snapshot.config.bots[0].id;
    if (localBotChatModalBotId) {
      const botExists = snapshot.config.bots.some((bot) => bot.id === localBotChatModalBotId);
      if (botExists) {
        selectedBotId = localBotChatModalBotId;
        activeView = "console";
      } else {
        localBotChatModalBotId = "";
        localBotChatAttachments = [];
      }
    }
    if (refreshOfficeAnimationRuntime()) return;
    render();
  });
  window.quarkfanTools.onLog((entry) => {
    logs = [...logs.slice(-499), entry];
    if (refreshOfficeAnimationRuntime()) return;
    render();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && editingModelProviderIndex !== null) {
      editingModelProviderIndex = null;
      render();
      return;
    }
    if (event.key === "Escape" && showReleaseNotes) closeReleaseNotes();
    if (event.key === "Escape" && showManual) closeManual();
    if (event.key === "Escape" && editingFastWorkflowId) {
      if (draftFastWorkflowIds.delete(editingFastWorkflowId)) {
        const next = structuredClone(snapshot.config);
        next.fastWorkflows = (next.fastWorkflows ?? []).filter((item) => item.id !== editingFastWorkflowId);
        snapshot = { ...snapshot, config: next };
      }
      editingFastWorkflowId = "";
      render();
    }
    if (event.key === "Escape" && showSystemAssistant) {
      showSystemAssistant = false;
      render();
    }
  });
  systemThemeMedia.addEventListener("change", () => {
    if (snapshot.config.ui.theme !== "system") return;
    applyTheme(snapshot.config);
  });
  if (snapshot.config.bots[0]) selectedBotId = snapshot.config.bots[0].id;
  render();
}

void bootstrap();
