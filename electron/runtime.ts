import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadConfig } from "./config.js";
import { runClaude, type ClaudeSuiteContext } from "./claude.js";
import { getLarkBotIdentity, listLarkChatMessages, materializeLarkCachedFile, replyCardToMessage, replyImageToMessage, replyVideoToMessage } from "./lark-cli.js";
import { imProvider, imProviderForBot, type ImEventStream } from "./im-providers.js";
import { Logger } from "./logger.js";
import { preprocessOfficeResources } from "./office.js";
import { discoverSkills } from "./skills.js";
import { discoverCustomApps } from "./apps.js";
import { discoverSuites } from "./suites.js";
import { capabilityDefinitions, capabilityGovernanceDiagnostics } from "./capabilities.js";
import { stateRoot, workspaceRoot } from "./paths.js";
import { conversationKey, workspaceSessionId } from "./conversation.js";
import { SessionStore } from "./sessions.js";
import { syncSkillMarket } from "./skill-market.js";
import { addEscalation, browserAgentApprovalScope, completeEscalation, escalationCard, escalationText, formatBrowserAgentResult, getEscalation, getValidOwnerApprovalGrant, grantOwnerApproval, isOwnerApprovalResponse, isOwnerRejectResponse, ownerDecision, ownerEscalationIdempotencyKey, parseEscalation, validateOwnerRecipient, type OwnerApprovalGrant, type PendingEscalation } from "./escalations.js";
import { TaskLimiter } from "./task-limiter.js";
import { addDeferredTask, continueTaskId, getDeferredTask, parseDeferredTask, updateDeferredTask, type DeferredTask } from "./deferred-tasks.js";
import { parseLarkCachedFileRequest } from "./lark-cached-file-protocol.js";
import { cacheMessageResources } from "./file-cache.js";
import { commandHelpText, commandPrompt, findCommandBinding, parseSlashCommand } from "./commands.js";
import { matchFastWorkflow, renderFastWorkflowTemplate } from "./fast-workflows.js";
import { botCapabilityRefs, resolveBotCapabilities } from "./capabilities.js";
import { capabilityOwnerApprovalReason } from "./capability-approval.js";
import { BROWSER_AGENT_CAPABILITY_ID, browserAgentApprovalCheckpoint, browserAgentApprovalContinuationTask, browserAgentApprovalOwnerSummary, browserAgentHeadlessFallbackTask, browserAgentOwnerSummary, browserAgentRequiresOwnerApproval, browserAgentResultLooksLikeManualAuthWait, browserAgentUserExplicitlyAllowsVisibleBrowser, browserAgentUsesVisibleBrowser, runBrowserAgentTask } from "./browser-agent.js";
import { parseBrowserAgentTask } from "./browser-agent-protocol.js";
import { browserAgentContinuationCard, browserAgentContinuationKeyFromCardAction, buildBrowserAgentContinuationTask, clearBrowserAgentContinuation, getBrowserAgentContinuation, isBrowserAgentContinuationConfirmation, setBrowserAgentContinuation } from "./browser-agent-continuations.js";
import { appendCapabilityAudit, auditCapability } from "./capability-audit.js";
import { executeCapabilityTarget, type WorkflowStepExecutionEvent } from "./capability-executor.js";
import { resolveExecutableCapabilityBinding } from "./executable-capability-bindings.js";
import { appendScheduledTaskRun, dueScheduledTasks, hydrateBotScheduledTasks, nextTaskRun, persistBotScheduledTasks, refreshBotScheduledTasks } from "./scheduled-tasks.js";
import { larkConnectorBot, primaryProvider } from "./platform-connectors.js";
import { maskAppId, runningBotWithSameAppId } from "./bot-identity.js";
import { selectLarkMessageTarget } from "./lark-message-router.js";
import { hasProcessedMessage, markProcessedMessage } from "./runtime-dedupe.js";
import { hasCompleteModelProvider, hasMultimodalModelProvider } from "./model-providers.js";
import type { AppConfig, BotConfig, BrowserAgentAuthenticationFlow, BrowserAgentTaskRequest, BrowserAgentTaskResult, ChatMessage, ChatMessageResource, CustomAppDeliveryRequest, CustomAppSummary, ImProviderId, LarkBotIdentity, LocalBotChatAttachmentInput, LocalBotChatResult, RuntimeSnapshot, ScheduledTask, SessionTranscriptEvent, SkillSummary, SuiteSummary } from "./types.js";

function isContextualNoReply(text: string): boolean {
  return /^QFT_NO_REPLY\b/i.test(text.trim());
}

interface BrowserWorkflowContract {
  skillName: string;
  sessionKey?: string;
  startUrl?: string;
  postLoginUrl?: string;
  locale?: string;
  authenticationType?: string;
  authenticationFlow?: BrowserAgentAuthenticationFlow;
  requiresExternalAuth?: boolean;
  persistSession?: boolean;
  keepAliveForAuth?: boolean;
  sendSummaryVideo?: boolean;
  triggers: string[];
  excludeTriggers: string[];
}

async function loadBrowserWorkflowContracts(skills: SkillSummary[]): Promise<BrowserWorkflowContract[]> {
  const contracts = await Promise.all(skills.map(async (skill) => {
    try {
      const raw = JSON.parse(await readFile(path.join(path.dirname(skill.path), "browser-workflow.json"), "utf8")) as Record<string, unknown>;
      const authentication = raw.authentication && typeof raw.authentication === "object" ? raw.authentication as Record<string, unknown> : {};
      const output = raw.output && typeof raw.output === "object" && !Array.isArray(raw.output) ? raw.output as Record<string, unknown> : {};
      const authenticationType = typeof authentication.type === "string" ? authentication.type.trim() : undefined;
      const authenticationFlow = normalizeBrowserWorkflowAuthenticationFlow(authentication.flow)
        ?? browserWorkflowAuthenticationTypeFlow(authenticationType)
        ?? (authentication.requiresExternalAuth === true ? "external-wait" : authentication.requiresExternalAuth === false ? "credential-login" : undefined);
      const contract: BrowserWorkflowContract = {
        skillName: skill.name,
        sessionKey: typeof raw.sessionKey === "string" ? raw.sessionKey.trim() : undefined,
        startUrl: typeof raw.startUrl === "string" ? raw.startUrl.trim() : undefined,
        postLoginUrl: typeof raw.postLoginUrl === "string" ? raw.postLoginUrl.trim() : undefined,
        locale: typeof raw.locale === "string" ? raw.locale.trim() : undefined,
        authenticationType,
        authenticationFlow,
        requiresExternalAuth: typeof authentication.requiresExternalAuth === "boolean"
          ? authentication.requiresExternalAuth
          : authenticationFlow === "external-wait" ? true : authenticationFlow ? false : undefined,
        persistSession: typeof raw.persistSession === "boolean" ? raw.persistSession : undefined,
        keepAliveForAuth: raw.keepAliveForAuth === true,
        sendSummaryVideo: typeof output.sendSummaryVideo === "boolean" ? output.sendSummaryVideo : undefined,
        triggers: Array.isArray(raw.triggers) ? raw.triggers.map(String).filter(Boolean) : [],
        excludeTriggers: Array.isArray(raw.excludeTriggers) ? raw.excludeTriggers.map(String).filter(Boolean) : []
      };
      return contract;
    } catch {
      return null;
    }
  }));
  return contracts.filter((contract): contract is BrowserWorkflowContract => Boolean(contract));
}

function matchingBrowserWorkflowContract(text: string, contracts: BrowserWorkflowContract[]): BrowserWorkflowContract | undefined {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return undefined;
  return contracts.find((contract) => {
    if (contract.excludeTriggers.some((trigger) => trigger && normalized.includes(trigger.toLowerCase()))) return false;
    return contract.triggers.some((trigger) => trigger && normalized.includes(trigger.toLowerCase()));
  });
}

async function normalizeBrowserAgentTaskWithWorkflow(task: BrowserAgentTaskRequest, skills: SkillSummary[], text: string): Promise<BrowserAgentTaskRequest> {
  const contract = matchingBrowserWorkflowContract(text, await loadBrowserWorkflowContracts(skills));
  if (!contract) return task;
  const contractDisablesExternalAuth = contract.authenticationFlow && contract.authenticationFlow !== "external-wait";
  const disablesExternalAuth = (contractDisablesExternalAuth || contract.requiresExternalAuth === false) && task.requiresExternalAuth !== true && task.authenticationFlow !== "external-wait";
  return {
    ...task,
    skillId: task.skillId ?? contract.skillName,
    sessionKey: contract.sessionKey || task.sessionKey,
    startUrl: task.startUrl ?? contract.startUrl,
    authenticationType: task.authenticationType ?? contract.authenticationType,
    authenticationFlow: task.authenticationFlow ?? contract.authenticationFlow,
    requiresExternalAuth: task.requiresExternalAuth ?? contract.requiresExternalAuth,
    persistSession: contract.persistSession ?? task.persistSession,
    keepAlive: disablesExternalAuth ? false : task.keepAlive || contract.keepAliveForAuth,
    sendSummaryVideo: task.sendSummaryVideo ?? contract.sendSummaryVideo,
    locale: task.locale ?? contract.locale
  };
}

function normalizeBrowserWorkflowAuthenticationFlow(value: unknown): BrowserAgentAuthenticationFlow | undefined {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (["none", "external-wait", "credential-login", "captcha-assisted", "otp-assisted", "manual-input", "custom"].includes(normalized)) {
    return normalized as BrowserAgentAuthenticationFlow;
  }
  return undefined;
}

function browserWorkflowAuthenticationTypeFlow(authenticationType: string | undefined): BrowserAgentAuthenticationFlow | undefined {
  const normalized = authenticationType?.trim().toLowerCase();
  if (!normalized) return undefined;
  if (/(qr|scan|oauth|sso|saml|external|wecom|wechat|企业微信|微信)/.test(normalized)) return "external-wait";
  if (/(captcha|验证码)/.test(normalized)) return "captcha-assisted";
  if (/(sms|otp|totp|mfa|2fa|短信|动态码|一次性)/.test(normalized)) return "otp-assisted";
  if (/(manual|人工输入|用户输入)/.test(normalized)) return "manual-input";
  if (/(username|password|credential|账号|密码)/.test(normalized)) return "credential-login";
  return undefined;
}

function browserAgentResultNeedsLoginScreenshot(result: BrowserAgentTaskResult, task?: BrowserAgentTaskRequest): boolean {
  if (!result.session?.keptAlive) return false;
  if (task?.manualAuthContinuation) return false;
  return browserAgentResultLooksLikeManualAuthWait(result, task);
}

function browserAgentRuntimeKeepAliveTask(task: BrowserAgentTaskRequest): BrowserAgentTaskRequest {
  if (task.persistSession === false || task.keepAlive === true) return task;
  return { ...task, keepAlive: true };
}

function browserAgentContinuationSessionTask(task: BrowserAgentTaskRequest, result: BrowserAgentTaskResult): BrowserAgentTaskRequest {
  if (!result.session?.key) return task;
  return {
    ...task,
    keepAlive: true
  };
}

interface MessageCursorRecord {
  chatId: string;
  chatType: string;
  lastSeenAt: string;
  lastMessageId: string;
}

export class QuarkfanToolsRuntime extends EventEmitter {
  readonly logger = new Logger();
  private streams = new Map<string, ImEventStream>();
  private connectedBotIds = new Set<string>();
  private processed = new Map<string, Set<string>>();
  private sessionStore = new SessionStore();
  private conversationTasks = new Map<string, Promise<void>>();
  private browserAgentRuns = new Map<string, Promise<void>>();
  private localReplyCaptures = new Map<string, string[]>();
  private reconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private scheduledTaskTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private browserAgentRenewalTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private activeScheduledRuns = new Map<string, {
    botId: string;
    botName: string;
    taskId: string;
    taskName: string;
    startedAt: string;
    trigger: "scheduled" | "manual";
  }>();
  private runningBotIds = new Set<string>();
  private restartingBotIds = new Set<string>();
  private botIdentities = new Map<string, LarkBotIdentity>();
  private taskLimiter = new TaskLimiter();
  private config!: AppConfig;
  private skills: SkillSummary[] = [];
  private customApps: CustomAppSummary[] = [];
  private suites: SuiteSummary[] = [];

  constructor() {
    super();
    this.logger.on("entry", (entry) => this.emit("log", entry));
  }

  async initialize(syncMarket = true): Promise<void> {
    this.config = await loadConfig();
    if (syncMarket) {
      try {
        await syncSkillMarket(this.config.skillMarket);
      } catch (error) {
        await this.logger.write("warn", "技能市场自动同步失败", String(error));
      }
    }
    this.skills = await discoverSkills();
    this.customApps = await discoverCustomApps();
    this.suites = await discoverSuites();
    await Promise.all(this.config.bots.flatMap((bot) => [this.loadProcessed(bot.id), this.sessionStore.load(bot)]));
    await this.refreshAllScheduledTasks();
    this.emitSnapshot();
  }

  async start(): Promise<void> {
    this.config = await loadConfig();
    this.skills = await discoverSkills();
    this.customApps = await discoverCustomApps();
    this.suites = await discoverSuites();
    const bots = this.config.bots.filter((bot) => bot.enabled && bot.appId && bot.appSecret && primaryProvider(bot) !== "wecom");
    await this.logger.write("info", "正在启动 QuarkfanTools", `${bots.length} 个机器人，${this.skills.length} 个 Skill`);
    for (const bot of bots) {
      await this.startBot(bot.id);
    }
    await this.refreshAllScheduledTasks();
  }

  async startBot(botId: string): Promise<void> {
    if (this.streams.has(botId) || this.runningBotIds.has(botId)) {
      await this.logger.write("info", "机器人已在运行或正在连接", botId, botId);
      return;
    }
    this.config = await loadConfig();
    this.skills = await discoverSkills();
    this.customApps = await discoverCustomApps();
    this.suites = await discoverSuites();
    const bot = this.config.bots.find((item) => item.id === botId);
    if (!bot) throw new Error("机器人不存在");
    await this.logger.write("info", "收到机器人启动请求", bot.name, bot.id);
    if (!bot.enabled) throw new Error("机器人已停用，请先在配置中启用");
    if (primaryProvider(bot) === "wecom") {
      const message = "企业微信 Provider 因官方能力限制暂时封闭。当前版本不会启动企业微信监听、轮询或投递；请先改用飞书 Bot。";
      await this.logger.write("warn", "企业微信 Provider 暂时封闭", message, bot.id);
      throw new Error(message);
    }
    if (!bot.appId || !bot.appSecret) throw new Error("机器人 App ID 或 App Secret 未配置");
    if (!hasCompleteModelProvider(this.config)) {
      throw new Error("Claude 兼容模型连接未完整配置");
    }
    if (primaryProvider(bot) === "lark") {
      const duplicated = runningBotWithSameAppId(bot, this.config.bots.filter((item) => primaryProvider(item) === "lark"), this.runningBotIds);
      if (duplicated) {
        throw new Error(`飞书 App ID 已被运行中的机器人使用：${duplicated.name}。同一飞书应用同一时间只能启动一个本地 Bot。`);
      }
      await this.logger.write("info", "正在确认飞书 Bot 身份", maskAppId(bot.appId), bot.id);
      const identity = await getLarkBotIdentity(bot);
      this.botIdentities.set(bot.id, identity);
      const identitySummary = `${maskAppId(bot.appId)} / ${identity.appName ?? "未命名"} / ${identity.openId ?? "open_id 未返回，将按 App ID 和名称路由"}`;
      await this.logger.write(identity.openId ? "info" : "warn", identity.openId ? "飞书 Bot 身份已确认" : "飞书 Bot 身份缺少 open_id，已降级启动", identitySummary, bot.id);
    }
    this.runningBotIds.add(bot.id);
    try {
      await this.loadProcessed(bot.id);
      const stream = this.createStream(bot);
      this.streams.set(bot.id, stream);
      await stream.start(bot);
      await this.logger.write("info", "机器人事件订阅正在连接", bot.receiveIdentity, bot.id);
    } catch (error) {
      this.runningBotIds.delete(bot.id);
      this.botIdentities.delete(bot.id);
      const stream = this.streams.get(bot.id);
      if (stream) {
        await stream.stop().catch(() => undefined);
        this.streams.delete(bot.id);
      }
      await this.logger.write("error", "机器人启动失败", String(error), bot.id);
    }
    await this.refreshBotScheduledTimers(bot);
    this.emitSnapshot();
  }

  async stop(): Promise<void> {
    this.runningBotIds.clear();
    this.restartingBotIds.clear();
    await Promise.all([...this.streams.values()].map((stream) => stream.stop()));
    this.streams.clear();
    for (const timer of this.reconnectTimers.values()) clearTimeout(timer);
    this.reconnectTimers.clear();
    for (const timer of this.scheduledTaskTimers.values()) clearTimeout(timer);
    this.scheduledTaskTimers.clear();
    for (const timer of this.browserAgentRenewalTimers.values()) clearTimeout(timer);
    this.browserAgentRenewalTimers.clear();
    this.activeScheduledRuns.clear();
    this.connectedBotIds.clear();
    this.botIdentities.clear();
    await this.logger.write("info", "QuarkfanTools 已停止");
    this.emitSnapshot();
  }

  async sendLocalBotMessage(botId: string, text: string, attachments: LocalBotChatAttachmentInput[] = []): Promise<LocalBotChatResult> {
    const bot = this.config.bots.find((item) => item.id === botId);
    if (!bot) throw new Error("机器人不存在");
    const trimmed = text.trim();
    const selectedAttachments = Array.isArray(attachments) ? attachments : [];
    if (!trimmed && selectedAttachments.length === 0) throw new Error("消息不能为空");
    const now = new Date().toISOString();
    const messageId = `local-chat-${randomUUID()}`;
    const conversation = "local:direct";
    const resourcesDir = path.join(stateRoot(), "bots", bot.id, "messages", messageId, "attachments");
    const resources = await this.prepareLocalBotChatAttachments(selectedAttachments, resourcesDir);
    const message: ChatMessage = {
      eventId: messageId,
      messageId,
      chatId: conversation,
      chatType: "local",
      senderId: "local-user",
      messageType: "text",
      text: trimmed || "请分析这些本地附件。",
      resources,
      createdAt: now,
      receivedAt: now,
      sourceAppId: "local-bot-chat",
      raw: { source: "local-bot-chat", attachments: resources.map((resource) => ({ key: resource.key, type: resource.type, name: resource.name })) }
    };
    this.localReplyCaptures.set(messageId, []);
    try {
      await this.runWithTaskSlot(bot, message, true);
      return {
        botId,
        conversationKey: conversation,
        messageId,
        replies: this.localReplyCaptures.get(messageId) ?? []
      };
    } finally {
      this.localReplyCaptures.delete(messageId);
    }
  }

  private async prepareLocalBotChatAttachments(attachments: LocalBotChatAttachmentInput[], outputDir: string): Promise<ChatMessageResource[]> {
    const prepared: ChatMessageResource[] = [];
    await mkdir(outputDir, { recursive: true });
    for (const [index, attachment] of attachments.slice(0, 12).entries()) {
      const source = String(attachment?.path ?? "");
      if (!source) continue;
      const info = await stat(source).catch(() => null);
      if (!info?.isFile()) continue;
      if (info.size > 200 * 1024 * 1024) throw new Error(`附件超过 200MB：${path.basename(source)}`);
      const originalName = String(attachment.name || path.basename(source)).trim() || `attachment-${index + 1}`;
      const safeName = originalName.replace(/[/:\\]/g, "_");
      const target = path.join(outputDir, `${index + 1}-${safeName}`);
      await copyFile(source, target);
      prepared.push({
        key: `local-${index + 1}-${randomUUID().slice(0, 8)}`,
        type: attachment.type === "image" || /\.(png|jpe?g|webp|gif|bmp|heic|heif)$/i.test(safeName) ? "image" : "file",
        name: safeName,
        localPath: target
      });
    }
    return prepared;
  }

  async recoverEventStreams(reason: string): Promise<void> {
    if (!this.config || this.runningBotIds.size === 0) return;
    const botIds = [...this.runningBotIds];
    await this.logger.write("info", "正在恢复机器人事件订阅", `${reason} / ${botIds.length} 个机器人`);
    for (const botId of botIds) {
      const bot = this.config.bots.find((item) => item.id === botId);
      if (!bot || !bot.enabled || primaryProvider(bot) === "wecom") continue;
      await this.restartBotEventStream(bot, reason);
    }
    this.emitSnapshot();
  }

  async stopBot(botId: string): Promise<void> {
    this.runningBotIds.delete(botId);
    const timer = this.reconnectTimers.get(botId);
    if (timer) clearTimeout(timer);
    this.reconnectTimers.delete(botId);
    const bot = this.config.bots.find((item) => item.id === botId);
    const stream = this.streams.get(botId);
    if (stream) await stream.stop();
    this.streams.delete(botId);
    this.connectedBotIds.delete(botId);
    this.botIdentities.delete(botId);
    await this.logger.write("info", "机器人监听已停止", bot?.name, botId);
    for (const [key, timer] of this.scheduledTaskTimers.entries()) {
      if (!key.startsWith(`${botId}:`)) continue;
      clearTimeout(timer);
      this.scheduledTaskTimers.delete(key);
    }
    for (const [key, timer] of this.browserAgentRenewalTimers.entries()) {
      if (!key.startsWith(`${botId}:`)) continue;
      clearTimeout(timer);
      this.browserAgentRenewalTimers.delete(key);
    }
    this.emitSnapshot();
  }

  async backfillBotMessages(botId: string): Promise<{ queued: number; chats: number }> {
    const bot = this.config.bots.find((item) => item.id === botId);
    if (!bot) throw new Error("机器人不存在");
    if (primaryProvider(bot) !== "lark") throw new Error("当前只支持飞书 Bot 补处理历史消息 Beta");
    if (!this.runningBotIds.has(bot.id)) throw new Error("请先启动该机器人监听，再补处理历史消息 Beta");
    const cursors = await this.readMessageCursors(bot.id);
    const records = Object.values(cursors).sort((a, b) => Date.parse(a.lastSeenAt) - Date.parse(b.lastSeenAt));
    const max = Math.max(1, Math.min(500, Math.floor(bot.maxBackfillMessages ?? 50)));
    let queued = 0;
    for (const record of records) {
      if (queued >= max) break;
      const messages = await listLarkChatMessages(bot, record.chatId, record.lastSeenAt, max - queued);
      const identity = this.botIdentities.get(bot.id);
      for (const message of messages) {
        if (queued >= max) break;
        if (message.messageId === record.lastMessageId) continue;
        if (identity?.openId && message.senderId === identity.openId) continue;
        void this.routeLarkBotMessage(bot, message);
        queued += 1;
      }
    }
    await this.logger.write(queued > 0 ? "success" : "info", "历史消息补处理 Beta 已排队", `chat ${records.length} 个 / 消息 ${queued} 条 / 上限 ${max}`, bot.id);
    return { queued, chats: records.length };
  }

  snapshot(): RuntimeSnapshot {
    return {
      running: this.runningBotIds.size > 0,
      runningBotIds: [...this.runningBotIds],
      connectedBotIds: [...this.connectedBotIds],
      activeTasks: this.taskLimiter.active,
      queuedTasks: this.taskLimiter.queued,
      activeScheduledTasks: [...this.activeScheduledRuns.values()],
      skills: this.skills,
      customApps: this.customApps,
      suites: this.suites,
      capabilities: capabilityDefinitions(this.skills, this.customApps, this.suites, this.config.mcpServers),
      capabilityDiagnostics: capabilityGovernanceDiagnostics(this.skills, this.customApps, this.suites, this.config.mcpServers),
      config: this.config
    };
  }

  async triggerScheduledTaskNow(botId: string, taskId: string): Promise<RuntimeSnapshot> {
    const bot = this.config.bots.find((item) => item.id === botId);
    const task = bot?.scheduledTasks?.find((item) => item.id === taskId);
    if (!bot) throw new Error("机器人不存在");
    if (!task) throw new Error("定时任务不存在");
    if (!task.enabled) throw new Error("定时任务已停用，不能手动触发");
    await this.logger.write("info", "已手动触发定时任务", task.name, bot.id);
    void this.runScheduledTask(bot.id, task.id, "manual");
    this.emitSnapshot();
    return this.snapshot();
  }

  private createStream(bot: BotConfig): ImEventStream {
    const provider = imProviderForBot(bot);
    const stream = provider.createStream();
    stream.on("message", (message: ChatMessage) => {
      const normalized = { ...message, provider: provider.id };
      if (provider.id === "lark") {
        void this.routeLarkBotMessage(bot, normalized);
        return;
      }
      void this.enqueueMessage(bot, normalized);
    });
    stream.on("connected", () => {
      this.connectedBotIds.add(bot.id);
      void this.logger.write("success", "机器人事件订阅已连接", `${provider.label} / ${bot.name}`, bot.id);
      this.emitSnapshot();
    });
    stream.on("stderr", (text: string) => void this.logger.write("warn", `${provider.label}连接输出`, text, bot.id));
    stream.on("exit", ({ code, signal }) => {
      this.connectedBotIds.delete(bot.id);
      if (this.streams.get(bot.id) === stream) this.streams.delete(bot.id);
      this.emitSnapshot();
      if (this.restartingBotIds.has(bot.id)) return;
      if (this.runningBotIds.has(bot.id)) {
        void this.logger.write("error", "机器人事件订阅已退出，5 秒后重连", `code=${code} signal=${signal}`, bot.id);
        this.scheduleReconnect(bot);
      }
    });
    return stream;
  }

  private async restartBotEventStream(bot: BotConfig, reason: string): Promise<void> {
    const timer = this.reconnectTimers.get(bot.id);
    if (timer) clearTimeout(timer);
    this.reconnectTimers.delete(bot.id);
    const oldStream = this.streams.get(bot.id);
    this.restartingBotIds.add(bot.id);
    try {
      if (oldStream) await oldStream.stop().catch((error) => this.logger.write("warn", "停止旧事件订阅失败", String(error), bot.id));
      if (this.streams.get(bot.id) === oldStream) this.streams.delete(bot.id);
      this.connectedBotIds.delete(bot.id);
      if (primaryProvider(bot) === "lark") {
        await this.logger.write("info", "正在恢复飞书 Bot 身份", reason, bot.id);
        const identity = await getLarkBotIdentity(bot);
        this.botIdentities.set(bot.id, identity);
      }
      const stream = this.createStream(bot);
      this.streams.set(bot.id, stream);
      await stream.start(bot);
      await this.logger.write("info", "机器人事件订阅已重新连接", reason, bot.id);
    } catch (error) {
      this.connectedBotIds.delete(bot.id);
      const stream = this.streams.get(bot.id);
      if (stream) this.streams.delete(bot.id);
      await this.logger.write("error", "恢复机器人事件订阅失败，5 秒后重试", `${reason} / ${String(error)}`, bot.id);
      if (this.runningBotIds.has(bot.id)) this.scheduleReconnect(bot);
    } finally {
      this.restartingBotIds.delete(bot.id);
    }
  }

  private runningLarkBots(): BotConfig[] {
    return this.config.bots.filter((item) => primaryProvider(item) === "lark" && this.runningBotIds.has(item.id));
  }

  private messageCursorPath(botId: string): string {
    return path.join(stateRoot(), "bots", botId, "message-cursors.json");
  }

  private async readMessageCursors(botId: string): Promise<Record<string, MessageCursorRecord>> {
    try {
      const parsed = JSON.parse(await readFile(this.messageCursorPath(botId), "utf8")) as Record<string, MessageCursorRecord>;
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  private async recordMessageCursor(botId: string, message: ChatMessage): Promise<void> {
    if (!message.chatId) return;
    const seenAt = messageTimestampIso(message);
    const cursors = await this.readMessageCursors(botId);
    const existing = cursors[message.chatId];
    if (existing && Date.parse(existing.lastSeenAt) > Date.parse(seenAt)) return;
    cursors[message.chatId] = {
      chatId: message.chatId,
      chatType: message.chatType,
      lastSeenAt: seenAt,
      lastMessageId: message.messageId
    };
    const target = this.messageCursorPath(botId);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, `${JSON.stringify(cursors, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  }

  private async routeLarkBotMessage(sourceBot: BotConfig, message: ChatMessage): Promise<void> {
    const bots = this.runningLarkBots();
    const decision = ownerDecision(message);
    if (decision) {
      const ownerBot = bots.find((bot) => bot.ownerOpenId && bot.ownerOpenId === message.senderId);
      if (ownerBot) {
        if (sourceBot.id !== ownerBot.id) {
          void this.logger.write("info", "Owner 处理事件已跨 Bot 路由", `${sourceBot.name} -> ${ownerBot.name} / ${decision.id}`, ownerBot.id);
        }
        void this.enqueueMessage(ownerBot, message);
        return;
      }
    }
    const continuationBot = await this.browserAgentContinuationTarget(bots, message);
    if (continuationBot) {
      if (sourceBot.id !== continuationBot.id) {
        void this.logger.write("info", "Browser Agent 续跑确认已跨 Bot 路由", `${sourceBot.name} -> ${continuationBot.name}`, continuationBot.id);
      } else {
        void this.logger.write("info", "Browser Agent 续跑确认已直通路由", message.text, continuationBot.id);
      }
      void this.recordMessageCursor(continuationBot.id, message);
      void this.enqueueMessage(continuationBot, message);
      return;
    }
    const route = selectLarkMessageTarget(bots, message, this.botIdentities, true);
    if (!route.bot) {
      if (route.reason === "missing-group-mention-metadata") {
        const betaBots = bots.filter((bot) => bot.contextualReplyBetaEnabled);
        if (betaBots.length > 0) {
          void this.logger.write("info", "未艾特群消息进入职责判断 Beta", JSON.stringify({
            sourceBotId: sourceBot.id,
            eventId: message.eventId,
            messageId: message.messageId,
            chatType: message.chatType,
            betaBotIds: betaBots.map((bot) => bot.id)
          }), sourceBot.id);
          for (const betaBot of betaBots) {
            void this.enqueueMessage(betaBot, { ...message, contextualReplyBeta: true });
            void this.recordMessageCursor(betaBot.id, message);
          }
          return;
        }
      }
      void this.logger.write("info", "已忽略无法确定目标机器人的飞书消息", JSON.stringify({
        reason: route.reason,
        sourceBotId: sourceBot.id,
        eventId: message.eventId,
        messageId: message.messageId,
        chatType: message.chatType,
        sourceAppId: message.sourceAppId,
        mentions: message.mentions ?? [],
        candidates: route.ignored.map((item) => ({
          botId: item.bot.id,
          botName: item.bot.name,
          reason: item.decision.reason,
          botOpenId: item.decision.botOpenId,
          mentionValues: item.decision.mentionValues,
          botMatchers: item.decision.botMatchers
        }))
      }), sourceBot.id);
      return;
    }
    for (const ignored of route.ignored.filter((item) => item.bot.id !== route.bot?.id)) {
      if (ignored.decision.targeted) continue;
      void this.logger.write("info", "已忽略非当前机器人艾特消息", JSON.stringify({
        reason: ignored.decision.reason,
        routedBotId: route.bot.id,
        routedBotName: route.bot.name,
        sourceBotId: sourceBot.id,
        eventId: message.eventId,
        messageId: message.messageId,
        chatType: message.chatType,
        botOpenId: ignored.decision.botOpenId,
        sourceAppId: ignored.decision.sourceAppId,
        mentions: message.mentions ?? [],
        mentionValues: ignored.decision.mentionValues,
        botMatchers: ignored.decision.botMatchers
      }), ignored.bot.id);
    }
    if (sourceBot.id !== route.bot.id) {
      void this.logger.write("info", "飞书事件已跨 Bot 路由", `${sourceBot.name} -> ${route.bot.name} / ${route.reason}`, route.bot.id);
    }
    void this.recordMessageCursor(route.bot.id, message);
    void this.enqueueMessage(route.bot, message);
  }

  private async browserAgentContinuationTarget(bots: BotConfig[], message: ChatMessage): Promise<BotConfig | null> {
    if (!isBrowserAgentContinuationConfirmation(message.text)) return null;
    const key = browserAgentContinuationKeyFromCardAction(message.raw) || conversationKey(message);
    const matches: BotConfig[] = [];
    for (const bot of bots) {
      if (await getBrowserAgentContinuation(bot, key)) matches.push(bot);
    }
    return matches.length === 1 ? matches[0] : null;
  }

  private scheduleReconnect(bot: BotConfig): void {
    const existing = this.reconnectTimers.get(bot.id);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => void this.reconnect(bot), 5000);
    this.reconnectTimers.set(bot.id, timer);
  }

  private async reconnect(bot: BotConfig): Promise<void> {
    this.reconnectTimers.delete(bot.id);
    if (!this.runningBotIds.has(bot.id)) return;
    const isLark = primaryProvider(bot) === "lark";
    if (this.streams.has(bot.id)) return;
    const currentBot = this.config.bots.find((item) => item.id === bot.id) ?? bot;
    const stream = this.createStream(currentBot);
    this.streams.set(currentBot.id, stream);
    try {
      if (isLark && !this.botIdentities.has(currentBot.id)) {
        await this.logger.write("info", "正在确认飞书 Bot 身份", maskAppId(currentBot.appId), currentBot.id);
        const identity = await getLarkBotIdentity(currentBot);
        this.botIdentities.set(currentBot.id, identity);
        const identitySummary = `${maskAppId(currentBot.appId)} / ${identity.appName ?? "未命名"} / ${identity.openId ?? "open_id 未返回，将按 App ID 和名称路由"}`;
        await this.logger.write(identity.openId ? "info" : "warn", identity.openId ? "飞书 Bot 身份已确认" : "飞书 Bot 身份缺少 open_id，已降级启动", identitySummary, currentBot.id);
      }
      await stream.start(currentBot);
      await this.logger.write("info", "机器人事件订阅正在重连", currentBot.name, currentBot.id);
    } catch (error) {
      if (this.streams.get(currentBot.id) === stream) this.streams.delete(currentBot.id);
      this.connectedBotIds.delete(currentBot.id);
      await this.logger.write("error", "机器人重连失败，5 秒后重试", String(error), currentBot.id);
      this.scheduleReconnect(currentBot);
    }
  }

  private emitSnapshot(): void {
    if (this.config) this.emit("snapshot", this.snapshot());
  }

  private enqueueMessage(bot: BotConfig, message: ChatMessage): void {
    const processed = this.processed.get(bot.id) ?? new Set<string>();
    if (hasProcessedMessage(processed, message)) {
      void this.logger.write("info", "已忽略重复投递消息", `${message.messageId} / ${message.text}`, bot.id);
      return;
    }
    markProcessedMessage(processed, message);
    this.processed.set(bot.id, processed);
    void this.saveProcessed(bot.id);
    const key = `${bot.id}:${conversationKey(message)}`;
    const previous = this.conversationTasks.get(key) ?? Promise.resolve();
    const task = previous
      .catch(() => undefined)
      .then(() => this.runWithTaskSlot(bot, message, true))
      .finally(() => {
        if (this.conversationTasks.get(key) === task) this.conversationTasks.delete(key);
      });
    this.conversationTasks.set(key, task);
  }

  private async runWithTaskSlot(bot: BotConfig, message: ChatMessage, reserved = false): Promise<void> {
    if (!reserved && hasProcessedMessage(this.processed.get(bot.id), message)) return;
    const limit = Math.max(1, Math.floor(this.config.runtime.maxConcurrentTasks || 1));
    const wasQueued = this.taskLimiter.active >= limit;
    const pendingRelease = this.taskLimiter.acquire(limit);
    const queuedReaction = wasQueued && !message.contextualReplyBeta ? this.addPendingReaction(bot, message, Date.now()) : undefined;
    if (wasQueued) {
      this.emitSnapshot();
      await this.logger.write("info", "消息已进入处理队列", `${message.text} / 当前运行 ${this.taskLimiter.active}，排队 ${this.taskLimiter.queued}`, bot.id);
    }
    const release = await pendingRelease;
    this.emitSnapshot();
    try {
      await this.handleMessage(bot, message, queuedReaction, reserved);
    } finally {
      release();
      this.emitSnapshot();
    }
  }

  private async handleMessage(bot: BotConfig, message: ChatMessage, existingReaction?: Promise<string>, reserved = false): Promise<void> {
    const originalUserText = message.text;
    if (!reserved) {
      const processed = this.processed.get(bot.id) ?? new Set<string>();
      if (hasProcessedMessage(processed, message)) return;
      markProcessedMessage(processed, message);
      this.processed.set(bot.id, processed);
      void this.saveProcessed(bot.id);
    }

    const delay = eventDelayMs(message);
    await this.logger.write(
      "info",
      message.sourceAppId === "local-bot-chat" ? "收到本地直聊消息" : "收到飞书消息",
      `${delay === null ? "" : `投递延迟 ${formatDelay(delay)} / `}${message.text}`,
      bot.id
    );
    const startedAt = Date.now();
    const timings: string[] = [];
    const sessionEvents: SessionTranscriptEvent[] = [{
      time: new Date(startedAt).toISOString(),
      type: "received",
      title: "接收消息",
      body: originalUserText
    }];
    const pushSessionEvent = (event: Omit<SessionTranscriptEvent, "time">): void => {
      sessionEvents.push({ time: new Date().toISOString(), ...event });
      if (sessionEvents.length > 80) sessionEvents.splice(0, sessionEvents.length - 80);
    };
    const pendingReaction = existingReaction ?? (message.contextualReplyBeta ? Promise.resolve("") : this.addPendingReaction(bot, message, startedAt));
    const cancelLongTaskNotice = message.contextualReplyBeta ? () => undefined : this.scheduleLongTaskNotice(bot, message, (text) => {
      pushSessionEvent({ type: "notice", title: "长任务自动提示", body: text });
    });

    try {
      const decision = ownerDecision(message);
      if (decision && bot.ownerOpenId && message.senderId === bot.ownerOpenId) {
        const escalation = await getEscalation(bot, decision.id);
        if (!escalation) {
          await this.replyToMessage(bot, message.messageId, `未找到待处理请求 ${decision.id}，可能已处理或编号有误。`);
          return;
        }
        if (escalation.resume?.kind === "browser-agent-renewal") {
          await this.handleBrowserAgentRenewalDecision(bot, message, escalation, decision.response);
          return;
        }
        if (escalation.resume?.kind === "browser-agent" && isOwnerApprovalResponse(decision.response)) {
          const resume = escalation.resume;
          await this.replyToMessage(bot, message.messageId, `已通过请求 ${decision.id}，浏览器 Agent 将继续执行。`);
          const grant = await grantOwnerApproval(bot, escalation, resume.approvalScope, this.browserAgentApprovalTtlMs());
          await this.replyToMessage(bot, escalation.messageId, `Owner 已通过请求 ${decision.id}，我将继续执行浏览器 Agent 任务。同一会话内同类操作将在 ${new Date(grant.expiresAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })} 前免再次审批。`);
          await completeEscalation(bot, decision.id);
          try {
            let earlyLoginScreenshotSent = false;
            const runtimeTask = browserAgentRuntimeKeepAliveTask(resume.task);
            const browserResult = await this.runTrackedBrowserAgentTask(runtimeTask, {
              bot,
              workspace: resume.workspace,
              conversationKey: resume.conversationKey,
              keepAliveExpiresAt: grant.expiresAt,
              onEarlyLoginScreenshot: async (screenshot) => {
                await this.recordBrowserAgentContinuation(bot, {
                  messageId: escalation.messageId,
                  text: resume.originalUserText ?? resume.task.goal
                }, runtimeTask, resume.workspace, resume.approvalScope, {
                  conversationKey: resume.conversationKey,
                  originalUserText: resume.originalUserText
                }, grant.expiresAt, "early-login");
                await this.sendBrowserAgentLoginScreenshot(bot, escalation.messageId, { screenshots: [screenshot], session: { key: "early", profileDir: "", keptAlive: true, keepAliveExpiresAt: grant.expiresAt }, summary: runtimeTask.goal, status: "success", steps: [], artifactsDir: "" }, runtimeTask);
                await this.sendBrowserAgentContinuationCard(bot, escalation.messageId, runtimeTask, resume.conversationKey);
                earlyLoginScreenshotSent = true;
              }
            });
            await this.scheduleBrowserAgentKeepAliveRenewal(bot, escalation, resume.approvalScope, browserResult, grant);
            const loginScreenshotSent = earlyLoginScreenshotSent || await this.sendBrowserAgentLoginScreenshot(bot, escalation.messageId, browserResult, runtimeTask);
            if (loginScreenshotSent && !earlyLoginScreenshotSent) await this.sendBrowserAgentContinuationCard(bot, escalation.messageId, runtimeTask, resume.conversationKey);
            const summaryVideoSuppressed = loginScreenshotSent || !this.shouldSendBrowserAgentSummaryVideo(runtimeTask, browserResult);
            const summaryVideoSent = summaryVideoSuppressed ? false : await this.sendBrowserAgentSummaryVideo(bot, escalation.messageId, browserResult);
            const actionApprovalReply = await this.requestBrowserAgentActionApproval(bot, escalation, runtimeTask, resume.workspace, resume.approvalScope, browserResult, {
              conversationKey: resume.conversationKey,
              originalUserText: resume.originalUserText
            });
            await this.updateBrowserAgentContinuation(bot, {
              messageId: escalation.messageId,
              text: resume.originalUserText ?? resume.task.goal
            }, runtimeTask, resume.workspace, resume.approvalScope, browserResult, {
              conversationKey: resume.conversationKey,
              originalUserText: resume.originalUserText
            });
            const finalReply = formatBrowserAgentResult(browserResult, { summaryVideoSent, loginScreenshotSent, summaryVideoSuppressed });
            await this.replyToMessage(bot, escalation.messageId, [finalReply, actionApprovalReply].filter(Boolean).join("\n"));
            await this.logger.write("success", "Owner 通过后已继续执行浏览器 Agent", `${decision.id} / ${browserResult.summary}`, bot.id);
          } catch (error) {
            const failure = `Owner 已通过请求 ${decision.id}，但继续执行浏览器 Agent 任务失败：${String(error)}`;
            await this.replyToMessage(bot, escalation.messageId, failure).catch(() => undefined);
            await this.logger.write("error", "Owner 通过后继续执行浏览器 Agent 失败", String(error), bot.id);
          }
          return;
        }
        if (escalation.resume?.kind === "browser-agent" && isOwnerRejectResponse(decision.response) && browserAgentUsesVisibleBrowser(escalation.resume.task)) {
          const resume = escalation.resume;
          const fallbackTask = browserAgentHeadlessFallbackTask(resume.task);
          await this.replyToMessage(bot, message.messageId, `已拒绝请求 ${decision.id} 的可见浏览器授权，我会改用无头浏览器模式继续尝试。`);
          await this.replyToMessage(bot, escalation.messageId, `Owner 未允许本次任务拉起可见浏览器，我将改用无头浏览器模式继续执行。`);
          await completeEscalation(bot, decision.id);
          try {
            let earlyLoginScreenshotSent = false;
            const browserResult = await this.runTrackedBrowserAgentTask(fallbackTask, {
              bot,
              workspace: resume.workspace,
              conversationKey: resume.conversationKey,
              onEarlyLoginScreenshot: async (screenshot) => {
                await this.recordBrowserAgentContinuation(bot, {
                  messageId: escalation.messageId,
                  text: resume.originalUserText ?? fallbackTask.goal
                }, fallbackTask, resume.workspace, resume.approvalScope, {
                  conversationKey: resume.conversationKey,
                  originalUserText: resume.originalUserText
                }, undefined, "early-login");
                await this.sendBrowserAgentLoginScreenshot(bot, escalation.messageId, { screenshots: [screenshot], session: { key: "early", profileDir: "", keptAlive: true }, summary: fallbackTask.goal, status: "success", steps: [], artifactsDir: "" }, fallbackTask);
                await this.sendBrowserAgentContinuationCard(bot, escalation.messageId, fallbackTask, resume.conversationKey);
                earlyLoginScreenshotSent = true;
              }
            });
            const loginScreenshotSent = earlyLoginScreenshotSent || await this.sendBrowserAgentLoginScreenshot(bot, escalation.messageId, browserResult, fallbackTask);
            if (loginScreenshotSent && !earlyLoginScreenshotSent) await this.sendBrowserAgentContinuationCard(bot, escalation.messageId, fallbackTask, escalation.resume.conversationKey);
            const summaryVideoSuppressed = loginScreenshotSent || !this.shouldSendBrowserAgentSummaryVideo(fallbackTask, browserResult);
            const summaryVideoSent = summaryVideoSuppressed ? false : await this.sendBrowserAgentSummaryVideo(bot, escalation.messageId, browserResult);
            await this.updateBrowserAgentContinuation(bot, {
              messageId: escalation.messageId,
              text: escalation.resume.originalUserText ?? fallbackTask.goal
            }, fallbackTask, escalation.resume.workspace, escalation.resume.approvalScope, browserResult, {
              conversationKey: escalation.resume.conversationKey,
              originalUserText: escalation.resume.originalUserText
            });
            const finalReply = [
              "Owner 未允许拉起可见浏览器，已改用无头浏览器模式继续。",
              formatBrowserAgentResult(browserResult, { summaryVideoSent, loginScreenshotSent, summaryVideoSuppressed })
            ].join("\n");
            await this.replyToMessage(bot, escalation.messageId, finalReply);
            await this.logger.write("success", "Owner 拒绝可见浏览器后已降级无头执行 Browser Agent", `${decision.id} / ${browserResult.summary}`, bot.id);
          } catch (error) {
            const failure = `Owner 未允许拉起可见浏览器；改用无头浏览器模式继续执行时失败：${String(error)}`;
            await this.replyToMessage(bot, escalation.messageId, failure).catch(() => undefined);
            await this.logger.write("error", "Browser Agent 可见浏览器拒绝后无头降级执行失败", String(error), bot.id);
          }
          return;
        }
        await this.replyToMessage(bot, escalation.messageId, decision.response);
        await this.replyToMessage(bot, message.messageId, `已将处理结果发送给原提问人（请求 ${decision.id}）。`);
        await completeEscalation(bot, decision.id);
        await this.logger.write("success", "Owner 已处理人工请求", `${decision.id} / ${decision.response}`, bot.id);
        return;
      }
      const allowed = new Set(bot.skillNames);
      const botSkills = this.skills.filter((skill) => allowed.has(skill.name));
      const botCapabilities = resolveBotCapabilities(bot, capabilityDefinitions(this.skills, this.customApps, this.suites, this.config.mcpServers));
      const botCapabilityPolicies = new Map(botCapabilityRefs(bot).map((ref) => [`${ref.kind}:${ref.id}`, ref.policy]));
      const botSuiteContexts = this.authorizedSuiteContexts(bot, botSkills);
      let key = conversationKey(message);
      let resumedTask: DeferredTask | null = null;
      const requestedTaskId = continueTaskId(message.text);
      if (requestedTaskId) {
        resumedTask = await getDeferredTask(bot, requestedTaskId);
        if (!resumedTask || resumedTask.status === "completed") {
          await this.replyToMessage(bot, message.messageId, `未找到可继续的任务 ${requestedTaskId}，可能已完成或编号有误。`);
          return;
        }
        key = resumedTask.conversationKey;
        resumedTask.status = "scheduled";
        await updateDeferredTask(bot, resumedTask);
        message = { ...message, text: resumedTask.followUpPrompt };
        await this.replyToMessage(bot, message.messageId, `已调度任务 ${resumedTask.id}，我会等待文件下载和分析完成后回复。`);
      }
      if (["/new", "新对话", "重置会话"].includes(message.text.trim())) {
        await this.sessionStore.clear(bot, key);
        await clearBrowserAgentContinuation(bot, key);
        await this.replyToMessage(bot, message.messageId, "已开启新对话，后续消息不会沿用之前的上下文。");
        await this.logger.write("success", "已重置连续会话", key, bot.id);
        return;
      }
      if (isBrowserAgentContinuationConfirmation(message.text)) {
        const continuationKey = browserAgentContinuationKeyFromCardAction(message.raw) || key;
        const pendingBrowserContinuation = await getBrowserAgentContinuation(bot, continuationKey);
        if (pendingBrowserContinuation) {
          await clearBrowserAgentContinuation(bot, continuationKey);
          const continuationTask = buildBrowserAgentContinuationTask(pendingBrowserContinuation, message);
          const finalReply = await this.handleBrowserAgentTask(bot, message, continuationTask, pendingBrowserContinuation.workspace, {
            conversationKey: continuationKey,
            originalUserText: pendingBrowserContinuation.originalUserText
          });
          await this.replyToMessage(bot, pendingBrowserContinuation.sourceMessageId || message.messageId, finalReply);
          await this.copyFinalReplyToDeliveryRoutes(bot, finalReply);
          pushSessionEvent({ type: "reply", title: "Browser Agent 扫码续跑", body: finalReply });
          await this.logger.write("info", "Browser Agent 已按扫码确认续跑", `${continuationKey} / ${pendingBrowserContinuation.task.goal}`, bot.id);
          return;
        }
      }
      const resourcesDir = path.join(stateRoot(), "bots", bot.id, "messages", message.messageId);
      let enrichedMessage = message;
      const resourceStartedAt = Date.now();
      try {
        enrichedMessage = await this.downloadMessageResources(bot, message, resourcesDir);
        enrichedMessage = await preprocessOfficeResources(enrichedMessage, resourcesDir, hasMultimodalModelProvider(this.config));
        await cacheMessageResources(bot, enrichedMessage);
        if (enrichedMessage.resources.length > 0) {
          pushSessionEvent({ type: "progress", title: "资源准备", body: `已准备 ${enrichedMessage.resources.length} 个消息资源。` });
          await this.logger.write("info", "已下载飞书消息资源", `${enrichedMessage.resources.length} 个`, bot.id);
        }
      } catch (error) {
        pushSessionEvent({ type: "error", title: "资源准备失败", body: String(error) });
        await this.logger.write("warn", "下载飞书消息资源失败，继续处理文本内容", String(error), bot.id);
      }
      timings.push(`资源 ${formatDelay(Date.now() - resourceStartedAt)}`);
      const fastMatch = matchFastWorkflow(this.config.fastWorkflows, bot, enrichedMessage);
      if (fastMatch.status === "ambiguous") {
        const names = fastMatch.workflows.map((workflow) => workflow.name).join("、");
        await this.replyToMessage(bot, message.messageId, `检测到多个高速工作流同时匹配（${names}）。请使用明确的 /命令，或请管理员调整路由优先级。`);
        await this.logger.write("warn", "高速工作流路由冲突，已停止执行", names, bot.id);
        return;
      }
      if (fastMatch.status === "matched") {
        const { workflow } = fastMatch;
        if (workflow.action.type === "reply") {
          const reply = renderFastWorkflowTemplate(workflow.action.replyTemplate ?? "", {
            botName: bot.name,
            workflowName: workflow.name,
            messageText: enrichedMessage.text,
            commandArgs: fastMatch.commandArgs,
            resourceCount: enrichedMessage.resources.length
          });
          await this.replyToMessage(bot, message.messageId, reply);
          await this.copyFinalReplyToDeliveryRoutes(bot, reply);
          pushSessionEvent({ type: "reply", title: `高速工作流：${workflow.name}`, body: reply });
          await this.logger.write("success", "高速工作流已模板回复", `${workflow.id} / ${fastMatch.trigger}`, bot.id);
          return;
        }
        const commandResult = await this.executeCommand(bot, {
          conversationKey: key,
          commandName: workflow.action.commandName ?? "",
          args: fastMatch.commandArgs || enrichedMessage.text,
          messageId: message.messageId,
          originalUserText,
          baseMessage: enrichedMessage,
          botSkills,
          botCapabilities,
          botCapabilityPolicies,
          replyMode: "reply",
          suiteContexts: botSuiteContexts,
          sessionEvents
        });
        if (commandResult.handled) {
          await this.logger.write("success", "高速工作流已委派命令", `${workflow.id} -> /${workflow.action.commandName}`, bot.id);
          return;
        }
      }
      const command = parseSlashCommand(enrichedMessage.text);
      if (command) {
        const commandResult = await this.executeCommand(bot, {
          conversationKey: key,
          commandName: command.name,
          args: command.args,
          messageId: message.messageId,
          originalUserText,
          baseMessage: enrichedMessage,
          botSkills,
          botCapabilities,
          botCapabilityPolicies,
          replyMode: "reply",
          suiteContexts: botSuiteContexts,
          sessionEvents
        });
        if (commandResult.handled) return;
      }
      const agentStartedAt = Date.now();
      let lastProgressKey = "";
      let lastLoggedProgressKey = "";
      let lastProgressAt = 0;
      const onAgentProgress = (progress: { key: string; text: string }): void => {
        if (progress.key !== lastLoggedProgressKey) {
          lastLoggedProgressKey = progress.key;
          pushSessionEvent({ type: "progress", title: "Agent 工作过程", body: progress.text });
          void this.logger.write("info", "Agent 工作过程", progress.text, bot.id);
        }
        if (!bot.showProgress || progress.key === lastProgressKey || Date.now() - lastProgressAt < 8000) return;
        lastProgressKey = progress.key;
        lastProgressAt = Date.now();
        void this.replyToMessage(bot, message.messageId, `工作进度：${progress.text}`).catch((error) => (
          this.logger.write("warn", "发送工作进度失败", String(error), bot.id)
        ));
      };
      let result = await runClaude(this.config, bot, enrichedMessage, botSkills, key, this.sessionStore.get(bot, key), onAgentProgress, botSuiteContexts);
      const cachedFileRequest = parseLarkCachedFileRequest(result.response);
      if (cachedFileRequest) {
        const helperStartedAt = Date.now();
        const cachedFilesDir = path.join(resourcesDir, "cached-files");
        const larkBot = larkConnectorBot(bot);
        if (!larkBot) throw new Error("LARK_CONNECTOR_NOT_CONFIGURED");
        const helperResult = await materializeLarkCachedFile(larkBot, cachedFileRequest, cachedFilesDir);
        pushSessionEvent({
          type: "progress",
          title: "受控文件缓存",
          body: `${helperResult.cacheHit ? "缓存命中" : "已下载并写入缓存"}：${helperResult.localPath}`
        });
        await this.logger.write(helperResult.cacheHit ? "success" : "info", helperResult.cacheHit ? "飞书文件缓存命中" : "飞书文件已下载并写入缓存", helperResult.localPath, bot.id);
        const helperMessage: ChatMessage = {
          ...enrichedMessage,
          text: [
            cachedFileRequest.prompt,
            "",
            `受控 helper 已准备文件：${helperResult.localPath}`,
            `缓存状态：${helperResult.cacheHit ? "hit" : "miss"}`
          ].join("\n"),
          resources: [{
            key: cachedFileRequest.fileToken,
            type: "file",
            name: path.basename(helperResult.localPath),
            localPath: helperResult.localPath
          }]
        };
        const processedHelperMessage = await preprocessOfficeResources(helperMessage, cachedFilesDir, hasMultimodalModelProvider(this.config));
        result = await runClaude(this.config, bot, processedHelperMessage, botSkills, key, result.sessionId || this.sessionStore.get(bot, key), onAgentProgress, botSuiteContexts);
        timings.push(`受控文件 ${formatDelay(Date.now() - helperStartedAt)}`);
      }
      timings.push(`Agent ${formatDelay(Date.now() - agentStartedAt)}`);
      if (message.contextualReplyBeta && isContextualNoReply(result.response)) {
        pushSessionEvent({ type: "reply", title: "Beta 职责判断：不回复", body: result.response });
        if (result.sessionId) await this.sessionStore.set(bot, key, result.sessionId, message.messageId, {
          user: originalUserText,
          assistant: result.response,
          events: sessionEvents
        });
        await this.logger.write("info", "Beta 职责判断后静默", result.response, bot.id);
        await this.logger.write("info", "消息处理耗时", `${timings.join(" / ")} / 总计 ${formatDelay(Date.now() - startedAt)}`, bot.id);
        return;
      }
      const replyStartedAt = Date.now();
      const escalation = parseEscalation(result.response);
      const deferred = parseDeferredTask(result.response);
      const browserTask = parseBrowserAgentTask(result.response);
      let finalReply = result.response;
      if (deferred) {
        const task = await addDeferredTask(bot, deferred, message, key);
        finalReply = `${deferred.summary}\n\n如需继续等待下载并完成深度分析，请回复：/continue ${task.id}`;
        await this.replyToMessage(bot, message.messageId, finalReply);
        await this.logger.write("info", "已创建待确认下载任务", `${task.id} / ${deferred.summary}`, bot.id);
      } else if (browserTask) {
        const browserWorkspace = path.join(workspaceRoot(), "bots", bot.id, "sessions", workspaceSessionId(key));
        const workflowBrowserTask = await normalizeBrowserAgentTaskWithWorkflow(browserTask, botSkills, `${originalUserText}\n${browserTask.goal}\n${browserTask.startUrl ?? ""}`);
        const contextualBrowserTask = {
          ...workflowBrowserTask,
          source: workflowBrowserTask.source === "manual" ? "agent" as const : workflowBrowserTask.source,
          requester: {
            ...workflowBrowserTask.requester,
            chatId: workflowBrowserTask.requester?.chatId ?? message.chatId,
            senderId: workflowBrowserTask.requester?.senderId ?? message.senderId,
            messageId: workflowBrowserTask.requester?.messageId ?? message.messageId
          }
        };
        finalReply = await this.handleBrowserAgentTask(bot, message, contextualBrowserTask, browserWorkspace, {
          conversationKey: key,
          originalUserText
        });
        await this.replyToMessage(bot, message.messageId, finalReply);
      } else if (escalation && bot.ownerOpenId) {
        const ownerError = validateOwnerRecipient(bot);
        if (ownerError) {
          finalReply = `这个问题需要人工协助，但目前无法联系配置的 Owner：${ownerError}`;
          await this.replyToMessage(bot, message.messageId, finalReply);
          await this.logger.write("error", "Owner 配置不正确，未发送人工请求", ownerError, bot.id);
        } else {
          const pending = await addEscalation(bot, escalation, message);
          try {
            await this.sendOwnerEscalation(bot, pending);
            finalReply = `这个问题需要人工${pending.type === "approval" ? "授权" : "协助"}，我已私聊 Owner 跟进（请求 ${pending.id}）。`;
            await this.replyToMessage(bot, message.messageId, finalReply);
            await this.logger.write("info", "已向 Owner 发送人工请求", `${pending.id} / ${pending.summary}`, bot.id);
          } catch (error) {
            finalReply = "这个问题需要人工协助，但目前无法联系配置的 Owner。请管理员确认 Owner open_id 正确，并且该用户有应用使用权限。";
            await this.replyToMessage(bot, message.messageId, finalReply);
            await completeEscalation(bot, pending.id);
            await this.logger.write("error", "向 Owner 发送人工请求失败", String(error), bot.id);
          }
        }
      } else {
        await this.replyToMessage(bot, message.messageId, result.response);
      }
      await this.copyFinalReplyToDeliveryRoutes(bot, finalReply);
      pushSessionEvent({ type: "reply", title: "最终回复", body: finalReply });
      if (result.sessionId) await this.sessionStore.set(bot, key, result.sessionId, message.messageId, {
        user: originalUserText,
        assistant: finalReply,
        events: sessionEvents
      });
      if (resumedTask) {
        resumedTask.status = "completed";
        await updateDeferredTask(bot, resumedTask);
      }
      timings.push(`飞书回复 ${formatDelay(Date.now() - replyStartedAt)}`);
      await this.logger.write("success", "消息处理并回复完成", result.response, bot.id);
      await this.logger.write("info", "消息处理耗时", `${timings.join(" / ")} / 总计 ${formatDelay(Date.now() - startedAt)}`, bot.id);
    } catch (error) {
      pushSessionEvent({ type: "error", title: "消息处理失败", body: String(error) });
      await this.logger.write("error", "消息处理失败", String(error), bot.id);
      if (/maximum number of turns|Reached maximum number of turns/i.test(String(error))) {
        await this.replyToMessage(bot, message.messageId, "这次检索和文件处理步骤超过了当前 Agent 最大步数限制，任务已停止。管理员可以在配置中调高“单次 Agent 最大步数”，或让问题更聚焦后重试。").catch(() => undefined);
      } else if (/RAW_LARK_FILE_DOWNLOAD_BLOCKED/.test(String(error))) {
        await this.replyToMessage(bot, message.messageId, "本次任务尝试直接下载或导出飞书文件，已被应用治理拦截。请重试，系统会要求 Agent 使用受控文件缓存协议，以便复用缓存并保持 Bot 隔离。").catch(() => undefined);
      } else if (/LARK_CONNECTOR_NOT_CONFIGURED/.test(String(error))) {
        await this.replyToMessage(bot, message.messageId, "当前 Bot 未配置飞书知识连接器，无法继续下载或导出飞书文件。请管理员在 Bot 的 connectors.lark 中配置飞书凭据后重试。").catch(() => undefined);
      }
    } finally {
      cancelLongTaskNotice();
      const pendingReactionId = await pendingReaction;
      if (pendingReactionId) {
        try {
          await this.removeMessageReaction(bot, message.messageId, pendingReactionId);
          await this.logger.write("info", "已移除处理中表情", bot.name, bot.id);
        } catch (error) {
          await this.logger.write("warn", "移除处理中表情失败", String(error), bot.id);
        }
      }
    }
  }

  private addPendingReaction(bot: BotConfig, message: ChatMessage, startedAt: number): Promise<string> {
    return imProviderForBot(bot).addMessageReaction(bot, message.messageId, bot.pendingReaction || "OnIt")
      .then(async (reactionId) => {
        await this.logger.write("info", "已添加处理中表情", `${bot.name} / ${formatDelay(Date.now() - startedAt)}`, bot.id);
        return reactionId;
      })
      .catch(async (error) => {
        await this.logger.write("warn", "添加处理中表情失败，继续处理消息", String(error), bot.id);
        return "";
      });
  }

  private scheduleLongTaskNotice(bot: BotConfig, message: ChatMessage, onSent?: (text: string) => void): () => void {
    const seconds = Math.floor(Number(bot.longTaskNoticeSeconds ?? 0));
    const text = (bot.longTaskNoticeText ?? "").trim();
    if (seconds <= 0 || !text) return () => undefined;
    let fired = false;
    const timer = setTimeout(() => {
      fired = true;
      void this.replyToMessage(bot, message.messageId, text)
        .then(() => {
          onSent?.(text);
          return this.logger.write("info", "已发送长任务自动提示", `${seconds}s / ${text}`, bot.id);
        })
        .catch((error) => this.logger.write("warn", "发送长任务自动提示失败", String(error), bot.id));
    }, seconds * 1000);
    return () => {
      if (!fired) clearTimeout(timer);
    };
  }

  private replyToMessage(bot: BotConfig, messageId: string, text: string): Promise<void> {
    const localReplies = this.localReplyCaptures.get(messageId);
    if (localReplies) {
      localReplies.push(text);
      return Promise.resolve();
    }
    return imProviderForBot(bot).replyToMessage(bot, messageId, text);
  }

  private removeMessageReaction(bot: BotConfig, messageId: string, reactionId: string): Promise<void> {
    return imProviderForBot(bot).removeMessageReaction(bot, messageId, reactionId);
  }

  private sendCardToUser(bot: BotConfig, userId: string, card: unknown, idempotencyKey: string): Promise<void> {
    return imProviderForBot(bot).sendCardToUser(bot, userId, card, idempotencyKey);
  }

  private sendTextToUser(bot: BotConfig, userId: string, text: string, idempotencyKey?: string): Promise<void> {
    return imProviderForBot(bot).sendTextToUser(bot, userId, text, idempotencyKey);
  }

  private async sendOwnerEscalation(bot: BotConfig, pending: PendingEscalation): Promise<void> {
    const idempotencyKey = ownerEscalationIdempotencyKey(bot, pending);
    try {
      await this.sendCardToUser(bot, bot.ownerOpenId, escalationCard(bot, pending), idempotencyKey);
    } catch (error) {
      await this.logger.write("warn", "Owner 卡片发送失败，降级为文本私聊", String(error), bot.id);
      await this.sendTextToUser(bot, bot.ownerOpenId, escalationText(bot, pending), ownerEscalationIdempotencyKey(bot, pending, "-text"));
    }
  }

  private downloadMessageResources(bot: BotConfig, message: ChatMessage, outputDir: string): Promise<ChatMessage> {
    if (message.sourceAppId === "local-bot-chat" || message.resources.length === 0) return Promise.resolve(message);
    return imProviderForBot(bot).downloadMessageResources(bot, message, outputDir);
  }

  private async copyFinalReplyToDeliveryRoutes(bot: BotConfig, text: string): Promise<void> {
    for (const route of bot.deliveryRoutes ?? []) {
      if (!route.enabled || route.mode !== "copy-final-reply") continue;
      const routeBot = this.deliveryRouteBot(bot, route.provider);
      if (!routeBot) {
        await this.logger.write("warn", "结果转发跳过", `缺少 ${route.provider} connector: ${route.name || route.id}`, bot.id);
        continue;
      }
      const chatId = route.chatId.trim();
      if (!chatId) {
        await this.logger.write("warn", "结果转发跳过", `${route.name || route.id} 未配置 chat_id`, bot.id);
        continue;
      }
      try {
        await imProvider(route.provider).sendTextToChat(routeBot, chatId, text);
        await this.logger.write("info", "结果已转发", `${route.provider} / ${chatId}`, bot.id);
      } catch (error) {
        await this.logger.write("warn", "结果转发失败", `${route.provider} / ${String(error)}`, bot.id);
      }
    }
  }

  private async deliverCustomAppRequests(bot: BotConfig, deliveries: CustomAppDeliveryRequest[], source: string): Promise<void> {
    for (const delivery of deliveries) {
      const route = (bot.deliveryRoutes ?? []).find((item) => item.id === delivery.routeId && item.enabled);
      if (!route) {
        await this.logger.write("warn", "自定义应用投递跳过", `${source} / routeId ${delivery.routeId} 未配置或未启用`, bot.id);
        continue;
      }
      const routeBot = this.deliveryRouteBot(bot, route.provider);
      if (!routeBot) {
        await this.logger.write("warn", "自定义应用投递跳过", `${source} / ${route.provider} connector 不可用: ${route.name || route.id}`, bot.id);
        continue;
      }
      const chatId = route.chatId.trim();
      if (!chatId) {
        await this.logger.write("warn", "自定义应用投递跳过", `${source} / ${route.name || route.id} 未配置 chat_id`, bot.id);
        continue;
      }
      const text = String(delivery.text ?? "").trim();
      if (!text) {
        await this.logger.write("warn", "自定义应用投递跳过", `${source} / ${route.name || route.id} 内容为空`, bot.id);
        continue;
      }
      try {
        await imProvider(route.provider).sendTextToChat(routeBot, chatId, text);
        await this.logger.write("info", "自定义应用投递完成", `${source} / ${route.name || route.id} / ${route.provider} / ${chatId}`, bot.id);
      } catch (error) {
        await this.logger.write("warn", "自定义应用投递失败", `${source} / ${route.name || route.id} / ${String(error)}`, bot.id);
      }
    }
  }

  private deliveryRouteBot(bot: BotConfig, provider: BotConfig["provider"]): BotConfig | null {
    if ((provider ?? "lark") === primaryProvider(bot)) return bot;
    if (provider === "lark") return larkConnectorBot(bot);
    return null;
  }

  private async refreshAllScheduledTasks(): Promise<void> {
    await Promise.all(this.config.bots.map((bot) => this.refreshBotScheduledTimers(bot)));
  }

  private async refreshBotScheduledTimers(bot: BotConfig): Promise<void> {
    await hydrateBotScheduledTasks(bot);
    bot.scheduledTasks = refreshBotScheduledTasks(bot);
    for (const [key, timer] of this.scheduledTaskTimers.entries()) {
      if (!key.startsWith(`${bot.id}:`)) continue;
      clearTimeout(timer);
      this.scheduledTaskTimers.delete(key);
    }
    void persistBotScheduledTasks(bot);
    for (const task of bot.scheduledTasks ?? []) {
      if (!task.enabled || !task.nextRunAt) continue;
      const delay = Math.max(1000, Date.parse(task.nextRunAt) - Date.now());
      const timer = setTimeout(() => void this.runScheduledTask(bot.id, task.id), delay);
      this.scheduledTaskTimers.set(`${bot.id}:${task.id}`, timer);
    }
  }

  private async runScheduledTask(botId: string, taskId: string, trigger: "scheduled" | "manual" = "scheduled"): Promise<void> {
    const bot = this.config.bots.find((item) => item.id === botId);
    const task = bot?.scheduledTasks?.find((item) => item.id === taskId);
    if (!bot || !task) return;
    const startedAt = new Date();
    const runKey = `${bot.id}:${task.id}`;
    const workflowSteps: WorkflowStepExecutionEvent[] = [];
    if (this.activeScheduledRuns.has(runKey)) {
      await this.completeScheduledTask(bot, task, startedAt, "skipped", "上一次运行仍未结束", trigger);
      await this.refreshBotScheduledTimers(bot);
      return;
    }
    this.activeScheduledRuns.set(runKey, {
      botId: bot.id,
      botName: bot.name || bot.id,
      taskId: task.id,
      taskName: task.name || task.id,
      startedAt: startedAt.toISOString(),
      trigger
    });
    this.emitSnapshot();
    try {
      if (!bot.enabled) {
        await this.completeScheduledTask(bot, task, startedAt, "skipped", "Bot 已停用", trigger);
        return;
      }
      if (!task.enabled) {
        await this.completeScheduledTask(bot, task, startedAt, "skipped", "任务已停用", trigger);
        return;
      }
      if (!hasCompleteModelProvider(this.config)) {
        const detail = "模型配置不完整";
        await this.completeScheduledTask(bot, task, startedAt, "failed", detail, trigger);
        await this.notifyScheduledTaskFailure(bot, task, detail, trigger);
        return;
      }
      const limit = Math.max(1, Math.floor(this.config.runtime.maxConcurrentTasks || 1));
      const release = await this.taskLimiter.acquire(limit);
      try {
        const delivery = scheduledTaskDeliveryTarget(bot, task);
        const response = await this.executeScheduledTask(bot, task, startedAt, workflowSteps, delivery.chatId);
        await imProvider(delivery.provider).sendTextToChat(delivery.bot, delivery.chatId, response);
        await this.completeScheduledTask(bot, task, startedAt, "success", scheduledRunDetail(response, workflowSteps), trigger);
      } finally {
        release();
      }
    } catch (error) {
      const detail = scheduledRunDetail(String(error), workflowSteps);
      await this.completeScheduledTask(bot, task, startedAt, "failed", detail, trigger);
      await this.notifyScheduledTaskFailure(bot, task, detail, trigger);
    } finally {
      this.activeScheduledRuns.delete(runKey);
      if (trigger === "scheduled") await this.refreshBotScheduledTimers(bot);
      this.emitSnapshot();
    }
  }

  private async executeScheduledTask(bot: BotConfig, task: ScheduledTask, startedAt: Date, workflowSteps: WorkflowStepExecutionEvent[] = [], deliveryChatId = task.delivery.chatId): Promise<string> {
    const conversation = `scheduled:${task.id}`;
    const messageId = `scheduled-${task.id}-${startedAt.getTime()}`;
    const baseMessage: ChatMessage = {
      eventId: messageId,
      messageId,
      chatId: deliveryChatId,
      chatType: "scheduled",
      senderId: bot.id,
      messageType: "text",
      text: task.target.prompt,
      resources: [],
      receivedAt: startedAt.toISOString(),
      raw: { scheduledTaskId: task.id }
    };
    const allowed = new Set(bot.skillNames);
    const botSkills = this.skills.filter((skill) => allowed.has(skill.name));
    const botCapabilities = resolveBotCapabilities(bot, capabilityDefinitions(this.skills, this.customApps, this.suites, this.config.mcpServers));
    const botCapabilityPolicies = new Map(botCapabilityRefs(bot).map((ref) => [`${ref.kind}:${ref.id}`, ref.policy]));
    const botSuiteContexts = this.authorizedSuiteContexts(bot, botSkills);
    if (task.target.type === "command") {
      const result = await this.executeCommand(bot, {
        conversationKey: conversation,
        commandName: task.target.commandName ?? "",
        args: task.target.prompt,
        messageId,
        originalUserText: `/${task.target.commandName} ${task.target.prompt}`.trim(),
        baseMessage,
        botSkills,
        botCapabilities,
        botCapabilityPolicies,
        replyMode: "capture",
        trigger: "scheduled",
        suiteContexts: botSuiteContexts,
        onWorkflowStep: (event) => {
          workflowSteps.push(event);
          void this.logWorkflowStep(bot, event, `定时任务 ${task.name}`);
        }
      });
      if (!result.response) throw new Error(`定时任务 ${task.name} 的命令目标未返回结果`);
      return result.response;
    }
    if (task.target.type === "capability") {
      if (!task.target.capability) throw new Error(`定时任务 ${task.name} 缺少 capability 目标`);
      const approvalReason = capabilityOwnerApprovalReason(task.target.capability, botCapabilityPolicies, this.customApps, "scheduled");
      if (approvalReason) {
        await this.auditCapabilityUse(bot, {
          trigger: "scheduled",
          source: `定时任务 ${task.name}`,
          capability: auditCapability(task.target.capability.kind, task.target.capability.id),
          status: "approval-required",
          detail: approvalReason
        });
        throw new Error(`定时任务 ${task.name} 指向的能力需要 Owner 审批：${approvalReason}`);
      }
      const binding = resolveExecutableCapabilityBinding({
        bot,
        capability: task.target.capability,
        trigger: "scheduled",
        botSkills,
        customApps: this.customApps,
        mcpServers: this.config.mcpServers,
        suites: this.suites,
        suiteContexts: botSuiteContexts,
        capabilityPolicies: botCapabilityPolicies,
        errorLabel: `定时任务 ${task.name}`
      });
      const started = Date.now();
      try {
        const response = await executeCapabilityTarget({
          config: this.config,
          bot,
          conversationKey: conversation,
          messageId,
          originalUserText: `[scheduled] ${task.name}`,
          baseMessage,
          prompt: task.target.prompt,
          binding,
          resumeSessionId: this.sessionStore.get(bot, conversation),
          onProgress: (text) => {
            void this.logger.write("info", "Agent 工作过程", `定时任务 ${task.name} / ${text}`, bot.id);
          },
          onWorkflowStep: (event) => {
            workflowSteps.push(event);
            void this.logWorkflowStep(bot, event, `定时任务 ${task.name}`);
          },
          onCustomAppDeliveries: (deliveries, _response, source) => this.deliverCustomAppRequests(bot, deliveries, `定时任务 ${task.name} / ${source}`),
          onSessionSaved: (sessionId, assistant) => this.sessionStore.set(bot, conversation, sessionId, messageId, { user: `[scheduled] ${task.name}`, assistant })
        });
        await this.auditCapabilityUse(bot, {
          trigger: "scheduled",
          source: `定时任务 ${task.name}`,
          capability: auditCapability(binding.capability.kind, binding.capability.id, binding.capability.name),
          status: "success",
          durationMs: Date.now() - started
        });
        return response;
      } catch (error) {
        await this.auditCapabilityUse(bot, {
          trigger: "scheduled",
          source: `定时任务 ${task.name}`,
          capability: auditCapability(binding.capability.kind, binding.capability.id, binding.capability.name),
          status: "failed",
          detail: String(error instanceof Error ? error.message : error),
          durationMs: Date.now() - started
        });
        throw error;
      }
    }
    const result = await runClaude(this.config, bot, baseMessage, botSkills, conversation, this.sessionStore.get(bot, conversation), (progress) => {
      void this.logger.write("info", "Agent 工作过程", `定时任务 ${task.name} / ${progress.text}`, bot.id);
    }, botSuiteContexts);
    if (result.sessionId) {
      await this.sessionStore.set(bot, conversation, result.sessionId, messageId, { user: `[scheduled] ${task.name}`, assistant: result.response });
    }
    return result.response;
  }

  private async completeScheduledTask(bot: BotConfig, task: ScheduledTask, startedAt: Date, status: "success" | "failed" | "skipped", detail: string, trigger: "scheduled" | "manual" = "scheduled"): Promise<void> {
    const previousNextRunAt = task.nextRunAt;
    const previousRetryAt = task.retryAt;
    task.lastRunAt = startedAt.toISOString();
    task.lastStatus = status;
    const retryDetail = this.updateScheduledTaskRetryState(task, startedAt, status, detail, trigger);
    task.nextRunAt = trigger === "manual" && previousNextRunAt && !(status === "success" && previousRetryAt) ? previousNextRunAt : nextTaskRun(task, startedAt);
    const recordDetail = trigger === "manual" ? `手动触发\n${retryDetail}` : retryDetail;
    await persistBotScheduledTasks(bot);
    await appendScheduledTaskRun({
      taskId: task.id,
      botId: bot.id,
      startedAt: startedAt.toISOString(),
      finishedAt: new Date().toISOString(),
      status,
      detail: recordDetail
    });
    await this.logger.write(status === "success" ? "success" : status === "failed" ? "error" : "warn", "定时任务运行完成", `${task.name} / ${status}${trigger === "manual" ? " / 手动触发" : ""}`, bot.id);
  }

  private async notifyScheduledTaskFailure(bot: BotConfig, task: ScheduledTask, detail: string, trigger: "scheduled" | "manual"): Promise<void> {
    const text = [
      `定时任务失败：${task.name}`,
      `Bot：${bot.name}`,
      `触发：${trigger === "manual" ? "手动执行" : "计划执行"}`,
      `详情：${trimForLog(detail, 600)}`
    ].join("\n");
    try {
      const delivery = scheduledTaskDeliveryTarget(bot, task);
      await imProvider(delivery.provider).sendTextToChat(delivery.bot, delivery.chatId, text);
      await this.logger.write("warn", "已发送定时任务失败告警", `${task.name} / ${delivery.chatId}`, bot.id);
    } catch (error) {
      await this.logger.write("warn", "定时任务失败告警发送失败", `${task.name} / ${String(error)}`, bot.id);
    }
  }

  private updateScheduledTaskRetryState(task: ScheduledTask, startedAt: Date, status: "success" | "failed" | "skipped", detail: string, trigger: "scheduled" | "manual"): string {
    if (status === "success") {
      task.failureCount = 0;
      task.retryAt = undefined;
      task.pausedReason = undefined;
      return detail;
    }
    if (status !== "failed" || trigger === "manual") return detail;
    const maxRetries = Math.max(0, Math.floor(task.retry?.maxRetries ?? 0));
    const delayMinutes = Math.max(1, Math.floor(task.retry?.delayMinutes ?? 10));
    if (maxRetries <= 0) {
      task.failureCount = (task.failureCount ?? 0) + 1;
      task.retryAt = undefined;
      return detail;
    }
    task.failureCount = (task.failureCount ?? 0) + 1;
    if (task.failureCount <= maxRetries) {
      task.retryAt = new Date(startedAt.getTime() + delayMinutes * 60_000).toISOString();
      return `${detail}\n重试：第 ${task.failureCount}/${maxRetries} 次将在 ${task.retryAt} 执行`;
    }
    task.retryAt = undefined;
    task.pausedReason = `连续失败 ${task.failureCount} 次，已超过最大重试次数 ${maxRetries}`;
    return `${detail}\n暂停原因：${task.pausedReason}`;
  }

  private async executeCommand(bot: BotConfig, options: {
    conversationKey: string;
    commandName: string;
    args: string;
    messageId: string;
    originalUserText: string;
    baseMessage: ChatMessage;
    botSkills: SkillSummary[];
    botCapabilities: ReturnType<typeof resolveBotCapabilities>;
    botCapabilityPolicies: Map<string, ReturnType<typeof botCapabilityRefs>[number]["policy"]>;
    replyMode: "reply" | "capture";
    trigger?: "command" | "scheduled";
    suiteContexts: ClaudeSuiteContext[];
    sessionEvents?: SessionTranscriptEvent[];
    onWorkflowStep?: (event: WorkflowStepExecutionEvent) => void;
  }): Promise<{ handled: boolean; response?: string }> {
    const auditTrigger = options.trigger ?? "command";
    if (options.commandName === "help") {
      const response = commandHelpText(bot.commandBindings);
      if (options.replyMode === "reply") await this.replyToMessage(bot, options.messageId, response);
      return { handled: true, response };
    }
    let binding = findCommandBinding(bot.commandBindings, options.commandName);
    if (!binding && options.commandName === "wechat-read") {
      binding = {
        name: "wechat-read",
        aliases: ["wechat-unread"],
        enabled: true,
        description: "读取当前微信窗口可见未读",
        target: {
          type: "capability",
          capability: {
            kind: "app",
            id: "template.wechat-draft-assistant"
          }
        }
      };
    }
    if (!binding) {
      if (options.replyMode === "reply") {
        await this.replyToMessage(bot, options.messageId, `未找到命令 /${options.commandName}，请联系管理员确认该 Bot 是否已配置此命令。`);
      }
      return { handled: true };
    }
    const capability = options.botCapabilities.find((item) => item.kind === binding.target.capability.kind && item.id === binding.target.capability.id);
    if (!capability) {
      if (options.replyMode === "reply") {
        await this.replyToMessage(bot, options.messageId, `命令 /${options.commandName} 指向的能力当前未授权给该 Bot。`);
      }
      return { handled: true };
    }
    const approvalReason = capabilityOwnerApprovalReason(binding.target.capability, options.botCapabilityPolicies, this.customApps, auditTrigger === "scheduled" ? "scheduled" : "command");
    if (approvalReason) {
      await this.auditCapabilityUse(bot, {
        trigger: auditTrigger,
        source: auditTrigger === "scheduled" ? `定时命令 /${options.commandName}` : `命令 /${options.commandName}`,
        capability: auditCapability(binding.target.capability.kind, binding.target.capability.id, capability.name),
        status: "approval-required",
        detail: approvalReason
      });
      if (options.replyMode === "capture") throw new Error(`命令 /${options.commandName} 指向的能力需要 Owner 审批：${approvalReason}`);
      const response = await this.requestCapabilityOwnerApproval(bot, options.baseMessage, {
        label: `命令 /${options.commandName}`,
        capability: binding.target.capability,
        reason: approvalReason,
        userInput: options.originalUserText
      });
      await this.replyToMessage(bot, options.messageId, response);
      return { handled: true, response };
    }
    let executableBinding;
    try {
      executableBinding = resolveExecutableCapabilityBinding({
        bot,
        capability: binding.target.capability,
        trigger: "command",
        botSkills: options.botSkills,
        customApps: this.customApps,
        mcpServers: this.config.mcpServers,
        suites: this.suites,
        suiteContexts: options.suiteContexts,
        capabilityPolicies: options.botCapabilityPolicies,
        errorLabel: `命令 /${options.commandName}`
      });
    } catch (error) {
      if (options.replyMode === "reply") {
        await this.replyToMessage(bot, options.messageId, String(error instanceof Error ? error.message : error));
      }
      return { handled: true };
    }
    const started = Date.now();
    const response = await executeCapabilityTarget({
      config: this.config,
      bot,
      conversationKey: options.conversationKey,
      messageId: options.messageId,
      originalUserText: options.originalUserText,
      baseMessage: options.baseMessage,
      prompt: commandPrompt(binding, options.args),
      binding: executableBinding,
      resumeSessionId: this.sessionStore.get(bot, options.conversationKey),
      onProgress: (text) => {
        options.sessionEvents?.push({ time: new Date().toISOString(), type: "progress", title: "Agent 工作过程", body: `命令 /${options.commandName} / ${text}` });
        void this.logger.write("info", "Agent 工作过程", `命令 /${options.commandName} / ${text}`, bot.id);
      },
      onWorkflowStep: (event) => {
        options.onWorkflowStep?.(event);
        void this.logWorkflowStep(bot, event, `命令 /${options.commandName}`);
      },
      onCustomAppDeliveries: (deliveries, _response, source) => this.deliverCustomAppRequests(bot, deliveries, `命令 /${options.commandName} / ${source}`),
      onSessionSaved: (sessionId, assistant) => this.sessionStore.set(bot, options.conversationKey, sessionId, options.messageId, {
        user: options.originalUserText,
        assistant,
        events: options.sessionEvents
          ? [...options.sessionEvents, { time: new Date().toISOString(), type: "reply", title: "最终回复", body: assistant }]
          : undefined
      })
    }).then(async (value) => {
      await this.auditCapabilityUse(bot, {
        trigger: auditTrigger,
        source: auditTrigger === "scheduled" ? `定时命令 /${options.commandName}` : `命令 /${options.commandName}`,
        capability: auditCapability(executableBinding.capability.kind, executableBinding.capability.id, executableBinding.capability.name),
        status: "success",
        durationMs: Date.now() - started
      });
      return value;
    }).catch(async (error) => {
      await this.auditCapabilityUse(bot, {
        trigger: auditTrigger,
        source: auditTrigger === "scheduled" ? `定时命令 /${options.commandName}` : `命令 /${options.commandName}`,
        capability: auditCapability(executableBinding.capability.kind, executableBinding.capability.id, executableBinding.capability.name),
        status: "failed",
        detail: String(error instanceof Error ? error.message : error),
        durationMs: Date.now() - started
      });
      if (options.replyMode === "reply") await this.replyToMessage(bot, options.messageId, String(error instanceof Error ? error.message : error));
      return "";
    });
    if (!response) return { handled: true };
    if (options.replyMode === "reply") await this.replyToMessage(bot, options.messageId, response);
    await this.logger.write("success", "命令执行完成", `/${options.commandName} -> ${binding.target.capability.kind}:${binding.target.capability.id}`, bot.id);
    return { handled: true, response };
  }

  private async logWorkflowStep(bot: BotConfig, event: WorkflowStepExecutionEvent, label: string): Promise<void> {
    const statusText = event.status === "started" ? "开始" : event.status === "success" ? "完成" : "失败";
    const detail = [
      `${label} / ${event.workflowName} / ${event.stepName} / ${statusText}`,
      event.attempt && event.maxAttempts && event.maxAttempts > 1 ? `尝试: ${event.attempt}/${event.maxAttempts}` : "",
      event.output ? `输出摘要: ${trimForLog(event.output)}` : "",
      event.error ? `错误: ${trimForLog(event.error)}` : ""
    ].filter(Boolean).join("\n");
    await this.logger.write(event.status === "failed" ? "error" : "info", "Workflow 步骤", detail, bot.id);
  }

  private async auditCapabilityUse(bot: BotConfig, record: Omit<Parameters<typeof appendCapabilityAudit>[0], "at" | "botId">): Promise<void> {
    await appendCapabilityAudit({
      at: new Date().toISOString(),
      botId: bot.id,
      ...record
    }).catch((error) => this.logger.write("warn", "能力使用审计写入失败", String(error), bot.id));
  }

  private async requestCapabilityOwnerApproval(bot: BotConfig, message: ChatMessage, options: {
    label: string;
    capability: { kind: "skill" | "mcp" | "app" | "suite" | "workflow"; id: string };
    reason: string;
    userInput: string;
  }): Promise<string> {
    const ownerError = validateOwnerRecipient(bot);
    if (ownerError) return `${options.label} 指向的能力需要 Owner 审批，但目前无法联系配置的 Owner：${ownerError}`;
    const pending = await addEscalation(bot, {
      id: randomUUID().slice(0, 8),
      type: "approval",
      summary: [
        `${options.label} 请求执行能力 ${options.capability.kind}:${options.capability.id}`,
        `原因：${options.reason}`,
        `用户输入：${options.userInput}`
      ].join("\n")
    }, message);
    try {
      await this.sendOwnerEscalation(bot, pending);
      await this.logger.write("info", "已向 Owner 发送能力审批请求", `${pending.id} / ${options.capability.kind}:${options.capability.id}`, bot.id);
      return `${options.label} 需要 Owner 审批，我已私聊 Owner 跟进（请求 ${pending.id}）。`;
    } catch (error) {
      await completeEscalation(bot, pending.id);
      await this.logger.write("error", "向 Owner 发送能力审批请求失败", String(error), bot.id);
      return `${options.label} 需要 Owner 审批，但目前无法联系配置的 Owner。请管理员确认 Owner open_id 正确，并且该用户有应用使用权限。`;
    }
  }

  private async runTrackedBrowserAgentTask(task: BrowserAgentTaskRequest, options: {
    bot: BotConfig;
    workspace: string;
    conversationKey?: string;
    keepAliveExpiresAt?: string;
    onEarlyLoginScreenshot?: (screenshot: BrowserAgentTaskResult["screenshots"][number]) => Promise<void>;
  }): Promise<BrowserAgentTaskResult> {
    const runKey = options.conversationKey ? `${options.bot.id}:${options.conversationKey}` : "";
    if (runKey && task.manualAuthContinuation) {
      const activeRun = this.browserAgentRuns.get(runKey);
      if (activeRun) {
        await this.logger.write("info", "Browser Agent 扫码确认等待原任务释放会话", options.conversationKey ?? "", options.bot.id);
        const released = await Promise.race([
          activeRun.then(() => true, () => true),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 5_000))
        ]);
        if (!released) {
          await this.logger.write("warn", "Browser Agent 扫码确认等待原任务释放超时，继续复用保活会话", options.conversationKey ?? "", options.bot.id);
        }
      }
    }
    const browserRun = runBrowserAgentTask(this.config, task, {
      bot: options.bot,
      workspace: options.workspace,
      keepAliveExpiresAt: options.keepAliveExpiresAt,
      onEarlyLoginScreenshot: options.onEarlyLoginScreenshot
    });
    const trackedRun = browserRun.then(() => undefined, () => undefined);
    if (runKey) this.browserAgentRuns.set(runKey, trackedRun);
    return await browserRun.finally(() => {
      if (runKey && this.browserAgentRuns.get(runKey) === trackedRun) this.browserAgentRuns.delete(runKey);
    });
  }

  private async handleBrowserAgentTask(bot: BotConfig, message: ChatMessage, requestedTask: import("./types.js").BrowserAgentTaskRequest, workspace: string, options: { conversationKey?: string; originalUserText?: string } = {}): Promise<string> {
    const ref = botCapabilityRefs(bot).find((item) => item.enabled && item.kind === "runtime" && item.id === BROWSER_AGENT_CAPABILITY_ID);
    if (!ref || ref.policy?.allowAgentUse === false) {
      return "该请求需要使用浏览器 Agent 自动化，但当前 Bot 未授权“浏览器 Agent 自动化”。请管理员在 Bot 能力中显式授权后重试。";
    }
    let task = requestedTask;
    if (browserAgentUsesVisibleBrowser(task) && !browserAgentUserExplicitlyAllowsVisibleBrowser(message.text)) {
      const originalMode = task.browserMode;
      task = browserAgentHeadlessFallbackTask(task);
      await this.logger.write(
        "info",
        "Browser Agent 可见浏览器请求已强制降级",
        `${originalMode} -> isolated / 用户未明确要求拉起可见浏览器`,
        bot.id
      );
    }
    let activeGrant: OwnerApprovalGrant | null = null;
    let approvalScope = browserAgentApprovalScope(bot, message, task);
    const policyRequiresOwnerApproval = ref.policy?.requireOwnerApproval && !task.manualAuthContinuation && !task.approvalContinuation;
    if (browserAgentRequiresOwnerApproval(task) || policyRequiresOwnerApproval) {
      activeGrant = await getValidOwnerApprovalGrant(bot, approvalScope);
      if (activeGrant) {
        await this.logger.write("info", "Browser Agent 命中 Owner 免审批窗口", `${activeGrant.requestId} / 有效至 ${activeGrant.expiresAt}`, bot.id);
      } else {
        const ownerError = validateOwnerRecipient(bot);
        if (ownerError) return `浏览器 Agent 任务需要 Owner 确认，但目前无法联系配置的 Owner：${ownerError}`;
        const pending = await addEscalation(bot, {
          id: randomUUID().slice(0, 8),
          type: "approval",
          summary: browserAgentOwnerSummary(bot, task)
        }, message, { kind: "browser-agent", task, workspace, approvalScope, conversationKey: options.conversationKey, originalUserText: options.originalUserText ?? message.text });
        try {
          await this.sendOwnerEscalation(bot, pending);
          await this.logger.write("info", "已向 Owner 发送浏览器 Agent 审批请求", `${pending.id} / ${task.goal}`, bot.id);
          return [
            `这个请求需要浏览器 Agent 自动化，我已私聊 Owner 确认（请求 ${pending.id}）。`,
            `Owner 通过后，同一会话内同类操作默认 ${this.browserAgentApprovalTtlMinutes()} 分钟内免再次审批。`,
            task.browserMode === "user-chrome" ? "注意：如果 Owner 允许使用用户 Chrome，执行期间请不要操作电脑、鼠标、键盘或浏览器窗口，避免影响自动化点击和填写。" : "",
            "涉及提交、付款、删除、发布、发送消息、权限或密钥变更等敏感动作时，仍会在执行前暂停确认。"
          ].filter(Boolean).join("\n");
        } catch (error) {
          await completeEscalation(bot, pending.id);
          await this.logger.write("error", "向 Owner 发送浏览器 Agent 审批请求失败", String(error), bot.id);
          return "浏览器 Agent 任务需要 Owner 确认，但目前无法联系配置的 Owner。请管理员确认 Owner open_id 正确，并且该用户有应用使用权限。";
        }
      }
    }
    let earlyLoginScreenshotSent = false;
    const runtimeTask = activeGrant ? browserAgentRuntimeKeepAliveTask(task) : task;
    const browserResult = await this.runTrackedBrowserAgentTask(runtimeTask, {
      bot,
      workspace,
      conversationKey: options.conversationKey,
      keepAliveExpiresAt: activeGrant?.expiresAt,
      onEarlyLoginScreenshot: async (screenshot) => {
        await this.recordBrowserAgentContinuation(bot, message, runtimeTask, workspace, approvalScope, options, activeGrant?.expiresAt, "early-login");
        await this.sendBrowserAgentLoginScreenshot(bot, message.messageId, { screenshots: [screenshot], session: { key: "early", profileDir: "", keptAlive: true, keepAliveExpiresAt: activeGrant?.expiresAt }, summary: runtimeTask.goal, status: "success", steps: [], artifactsDir: "" }, runtimeTask);
        await this.sendBrowserAgentContinuationCard(bot, message.messageId, runtimeTask, options.conversationKey);
        earlyLoginScreenshotSent = true;
      }
    });
    await this.scheduleBrowserAgentKeepAliveRenewal(bot, message, approvalScope, browserResult, activeGrant);
    const loginScreenshotSent = earlyLoginScreenshotSent || await this.sendBrowserAgentLoginScreenshot(bot, message.messageId, browserResult, runtimeTask);
    if (loginScreenshotSent && !earlyLoginScreenshotSent) await this.sendBrowserAgentContinuationCard(bot, message.messageId, runtimeTask, options.conversationKey);
    const summaryVideoSuppressed = loginScreenshotSent || !this.shouldSendBrowserAgentSummaryVideo(runtimeTask, browserResult);
    const summaryVideoSent = summaryVideoSuppressed ? false : await this.sendBrowserAgentSummaryVideo(bot, message.messageId, browserResult);
    const actionApprovalReply = await this.requestBrowserAgentActionApproval(bot, message, runtimeTask, workspace, approvalScope, browserResult, options);
    await this.updateBrowserAgentContinuation(bot, message, runtimeTask, workspace, approvalScope, browserResult, options);
    return [formatBrowserAgentResult(browserResult, { summaryVideoSent, loginScreenshotSent, summaryVideoSuppressed }), actionApprovalReply].filter(Boolean).join("\n");
  }

  private async requestBrowserAgentActionApproval(
    bot: BotConfig,
    message: Pick<ChatMessage, "messageId" | "senderId"> & { text?: string },
    task: BrowserAgentTaskRequest,
    workspace: string,
    approvalScope: string,
    result: BrowserAgentTaskResult,
    options: { conversationKey?: string; originalUserText?: string } = {}
  ): Promise<string | null> {
    if (browserAgentResultLooksLikeManualAuthWait(result, task)) return null;
    const checkpoint = browserAgentApprovalCheckpoint(result, task);
    if (!checkpoint) return null;
    const ownerError = validateOwnerRecipient(bot);
    if (ownerError) {
      await this.logger.write("error", "Browser Agent 敏感动作暂停但 Owner 配置不正确", ownerError, bot.id);
      return `敏感动作已暂停，但目前无法联系配置的 Owner：${ownerError}`;
    }
    const continuationTask = browserAgentApprovalContinuationTask(task, result, checkpoint);
    const pending = await addEscalation(bot, {
      id: randomUUID().slice(0, 8),
      type: "approval",
      summary: browserAgentApprovalOwnerSummary(bot, task, result, checkpoint)
    }, message, {
      kind: "browser-agent",
      task: continuationTask,
      workspace,
      approvalScope,
      conversationKey: options.conversationKey,
      originalUserText: options.originalUserText ?? message.text ?? task.goal
    });
    try {
      await this.sendOwnerEscalation(bot, pending);
      await this.logger.write("info", "已向 Owner 发送 Browser Agent 敏感动作确认请求", `${pending.id} / ${checkpoint.proposedAction}`, bot.id);
      return `敏感动作已暂停，已私聊 Owner 发送互动卡片确认（请求 ${pending.id}）。Owner 通过后将复用当前浏览器会话继续执行一次确认/提交动作；拒绝则不会继续提交。`;
    } catch (error) {
      await completeEscalation(bot, pending.id);
      await this.logger.write("error", "向 Owner 发送 Browser Agent 敏感动作确认请求失败", String(error), bot.id);
      return "敏感动作已暂停，但目前无法联系配置的 Owner。请管理员确认 Owner open_id 正确，并且该用户有应用使用权限。";
    }
  }

  private async updateBrowserAgentContinuation(
    bot: BotConfig,
    message: Pick<ChatMessage, "messageId" | "text">,
    task: BrowserAgentTaskRequest,
    workspace: string,
    approvalScope: string,
    result: BrowserAgentTaskResult,
    options: { conversationKey?: string; originalUserText?: string } = {}
  ): Promise<void> {
    if (!options.conversationKey) return;
    if (browserAgentResultNeedsLoginScreenshot(result, task) && result.session?.keptAlive) {
      await this.recordBrowserAgentContinuation(bot, message, browserAgentContinuationSessionTask(task, result), workspace, approvalScope, options, result.session.keepAliveExpiresAt, result.session.key);
    } else {
      await clearBrowserAgentContinuation(bot, options.conversationKey);
    }
  }

  private async recordBrowserAgentContinuation(
    bot: BotConfig,
    message: Pick<ChatMessage, "messageId" | "text">,
    task: BrowserAgentTaskRequest,
    workspace: string,
    approvalScope: string,
    options: { conversationKey?: string; originalUserText?: string } = {},
    expiresAt?: string,
    sessionKey = "unknown"
  ): Promise<void> {
    if (!options.conversationKey) return;
    const existing = await getBrowserAgentContinuation(bot, options.conversationKey);
    const continuationTask = /用户已确认.*(扫码|认证|登录).*完成|扫码.*完成.*继续|已登录.*继续/i.test(task.goal);
    await setBrowserAgentContinuation(bot, {
      conversationKey: options.conversationKey,
      task: continuationTask && existing?.task ? existing.task : task,
      workspace,
      approvalScope,
      originalUserText: continuationTask && existing?.originalUserText ? existing.originalUserText : options.originalUserText ?? message.text,
      sourceMessageId: message.messageId,
      updatedAt: new Date().toISOString(),
      expiresAt
    });
    await this.logger.write("info", "Browser Agent 已记录扫码续跑状态", `${options.conversationKey} / ${sessionKey}`, bot.id);
  }

  private async sendBrowserAgentLoginScreenshot(bot: BotConfig, messageId: string, result: BrowserAgentTaskResult, task?: BrowserAgentTaskRequest): Promise<boolean> {
    if (this.localReplyCaptures.has(messageId)) return false;
    if (primaryProvider(bot) !== "lark") return false;
    if (!browserAgentResultNeedsLoginScreenshot(result, task)) return false;
    const screenshot = [...result.screenshots].reverse().find((item) => /\.(png|jpe?g|webp)$/i.test(item.path));
    if (!screenshot) return false;
    try {
      await replyImageToMessage(bot, messageId, screenshot.path);
      await this.logger.write("success", "Browser Agent 扫码截图已发送", screenshot.path, bot.id);
      return true;
    } catch (error) {
      await this.logger.write("warn", "Browser Agent 扫码截图发送失败", String(error), bot.id);
      return false;
    }
  }

  private async sendBrowserAgentContinuationCard(bot: BotConfig, messageId: string, task: BrowserAgentTaskRequest, conversationKey?: string): Promise<boolean> {
    if (this.localReplyCaptures.has(messageId)) return false;
    if (primaryProvider(bot) !== "lark") return false;
    try {
      await replyCardToMessage(bot, messageId, browserAgentContinuationCard(task, conversationKey));
      await this.logger.write("success", "Browser Agent 扫码续跑卡片已发送", messageId, bot.id);
      return true;
    } catch (error) {
      await this.logger.write("warn", "Browser Agent 扫码续跑卡片发送失败", String(error), bot.id);
      return false;
    }
  }

  private async sendBrowserAgentSummaryVideo(bot: BotConfig, messageId: string, result: BrowserAgentTaskResult): Promise<boolean> {
    if (this.localReplyCaptures.has(messageId)) return false;
    if (!result.summaryVideo) {
      await this.logger.write(
        result.screenshots.length > 0 ? "warn" : "info",
        "Browser Agent 操作过程视频未生成",
        `screenshots=${result.screenshots.length} / status=${result.status}${result.summaryVideoError ? ` / reason=${result.summaryVideoError}` : ""}`,
        bot.id
      );
      return false;
    }
    try {
      await replyVideoToMessage(bot, messageId, result.summaryVideo.path, result.summaryVideo.coverPath);
      await this.logger.write("success", "Browser Agent 操作过程视频已发送", result.summaryVideo.path, bot.id);
      return true;
    } catch (error) {
      await this.logger.write("warn", "Browser Agent 操作过程视频发送失败", String(error), bot.id);
      return false;
    }
  }

  private shouldSendBrowserAgentSummaryVideo(task: BrowserAgentTaskRequest, result: BrowserAgentTaskResult): boolean {
    if (task.sendSummaryVideo === false) return false;
    if (result.status === "failed" || result.status === "unavailable") return false;
    if (/browser-use\s*(没有返回最终文本结果|task finished without a final result)|Expected tool use in response but none found/i.test([result.summary, result.error ?? ""].join("\n"))) {
      return false;
    }
    return task.sendSummaryVideo === true || result.status === "success" || result.status === "completed" || result.status === "needs-approval";
  }

  private async scheduleBrowserAgentKeepAliveRenewal(
    bot: BotConfig,
    message: Pick<ChatMessage, "messageId" | "senderId">,
    approvalScope: string,
    result: BrowserAgentTaskResult,
    grant: OwnerApprovalGrant | null
  ): Promise<void> {
    const session = result.session;
    if (!grant || !session?.keptAlive || !session.keepAliveExpiresAt) return;
    const expiresAt = Date.parse(session.keepAliveExpiresAt);
    if (!Number.isFinite(expiresAt)) return;
    const timerKey = `${bot.id}:${approvalScope}:${session.key}`;
    const existing = this.browserAgentRenewalTimers.get(timerKey);
    if (existing) clearTimeout(existing);
    const leadMs = Math.min(5 * 60_000, Math.max(30_000, Math.floor(this.browserAgentApprovalTtlMs() / 6)));
    const delayMs = Math.max(1000, expiresAt - Date.now() - leadMs);
    const timer = setTimeout(() => {
      this.browserAgentRenewalTimers.delete(timerKey);
      void this.requestBrowserAgentKeepAliveRenewal(bot, message, approvalScope, result, grant);
    }, delayMs);
    this.browserAgentRenewalTimers.set(timerKey, timer);
    await this.logger.write("info", "Browser Agent 保活续期已调度", `${session.key} / ${new Date(expiresAt).toLocaleString("zh-CN")}`, bot.id);
  }

  private async requestBrowserAgentKeepAliveRenewal(
    bot: BotConfig,
    message: Pick<ChatMessage, "messageId" | "senderId">,
    approvalScope: string,
    result: BrowserAgentTaskResult,
    grant: OwnerApprovalGrant
  ): Promise<void> {
    const session = result.session;
    if (!session?.keptAlive || !session.keepAliveExpiresAt) return;
    const stillValid = await getValidOwnerApprovalGrant(bot, approvalScope);
    if (!stillValid || stillValid.expiresAt !== grant.expiresAt) return;
    const ownerError = validateOwnerRecipient(bot);
    if (ownerError) {
      await this.logger.write("warn", "Browser Agent 保活续期无法联系 Owner", ownerError, bot.id);
      return;
    }
    const expiresLabel = new Date(session.keepAliveExpiresAt).toLocaleString("zh-CN");
    const pending = await addEscalation(bot, {
      id: randomUUID().slice(0, 8),
      type: "approval",
      summary: [
        `Bot「${bot.name}」的浏览器 Agent 会话即将到达授权保活周期。`,
        `浏览器会话：${session.key}`,
        `当前授权有效至：${expiresLabel}`,
        "通过后将继续保持一个同等周期，便于扫码登录、人工授权和多轮操作继续复用状态；拒绝后将关闭该浏览器会话。若暂不处理，授权窗口会过期，但浏览器工作台和登录 profile 会保留，后续任务需要重新审批后再复用。"
      ].join("\n")
    }, message, {
      kind: "browser-agent-renewal",
      approvalScope,
      sessionKey: session.key,
      sessionMetadataPath: session.metadataPath,
      pid: session.pid
    });
    try {
      await this.sendOwnerEscalation(bot, pending);
      await this.logger.write("info", "已向 Owner 发送 Browser Agent 保活续期请求", `${pending.id} / ${session.key}`, bot.id);
    } catch (error) {
      await completeEscalation(bot, pending.id);
      await this.logger.write("error", "Browser Agent 保活续期请求发送失败", String(error), bot.id);
    }
  }

  private async handleBrowserAgentRenewalDecision(bot: BotConfig, message: ChatMessage, escalation: PendingEscalation, response: string): Promise<void> {
    const resume = escalation.resume;
    if (resume?.kind !== "browser-agent-renewal") return;
    if (isOwnerApprovalResponse(response)) {
      const grant = await grantOwnerApproval(bot, escalation, resume.approvalScope, this.browserAgentApprovalTtlMs());
      await this.updateBrowserAgentSessionMetadata(resume.sessionMetadataPath, {
        keptAlive: true,
        keepAliveExpiresAt: grant.expiresAt,
        renewedAt: new Date().toISOString(),
        closedAt: undefined,
        closedReason: undefined
      });
      const syntheticResult: BrowserAgentTaskResult = {
        status: "success",
        summary: "Browser Agent 会话保活已续期。",
        steps: [],
        screenshots: [],
        artifactsDir: "",
        session: {
          key: resume.sessionKey,
          profileDir: "",
          metadataPath: resume.sessionMetadataPath,
          pid: resume.pid,
          keptAlive: true,
          keepAliveExpiresAt: grant.expiresAt
        }
      };
      await this.scheduleBrowserAgentKeepAliveRenewal(bot, message, resume.approvalScope, syntheticResult, grant);
      await this.replyToMessage(bot, message.messageId, `已通过请求 ${escalation.id}，浏览器会话 ${resume.sessionKey} 将继续保活至 ${new Date(grant.expiresAt).toLocaleString("zh-CN")}。`);
      await completeEscalation(bot, escalation.id);
      await this.logger.write("success", "Browser Agent 保活续期已通过", `${resume.sessionKey} / ${grant.expiresAt}`, bot.id);
      return;
    }
    if (isOwnerRejectResponse(response)) {
      await this.closeBrowserAgentSession(resume.pid);
      await this.updateBrowserAgentSessionMetadata(resume.sessionMetadataPath, {
        keptAlive: false,
        closedAt: new Date().toISOString(),
        closedReason: "owner-renewal-rejected"
      });
      await this.replyToMessage(bot, message.messageId, `已拒绝请求 ${escalation.id}，浏览器会话 ${resume.sessionKey} 已关闭。`);
      await completeEscalation(bot, escalation.id);
      await this.logger.write("info", "Browser Agent 保活续期已拒绝并关闭会话", resume.sessionKey, bot.id);
      return;
    }
    await this.replyToMessage(bot, message.messageId, `请求 ${escalation.id} 需要回复“通过”或“拒绝”。`);
  }

  private async updateBrowserAgentSessionMetadata(metadataPath: string | undefined, patch: Record<string, unknown>): Promise<void> {
    if (!metadataPath) return;
    let current: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(await readFile(metadataPath, "utf8")) as Record<string, unknown>;
      if (parsed && typeof parsed === "object") current = parsed;
    } catch {
      current = {};
    }
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) delete current[key];
      else current[key] = value;
    }
    current.updatedAt = new Date().toISOString();
    await writeFile(metadataPath, `${JSON.stringify(current, null, 2)}\n`, { encoding: "utf8", mode: 0o600 }).catch(() => undefined);
  }

  private async closeBrowserAgentSession(pid: number | null | undefined): Promise<void> {
    if (!pid || !Number.isInteger(pid) || pid <= 1) return;
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      return;
    }
    setTimeout(() => {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // The browser already exited.
      }
    }, 3000);
  }

  private browserAgentApprovalTtlMinutes(): number {
    const minutes = Math.floor(Number(this.config?.runtime?.browserAgentApprovalTtlMinutes ?? 30));
    if (!Number.isFinite(minutes)) return 30;
    return Math.max(1, Math.min(1440, minutes));
  }

  private browserAgentApprovalTtlMs(): number {
    return this.browserAgentApprovalTtlMinutes() * 60_000;
  }

  private authorizedSuiteContexts(bot: BotConfig, botSkills: SkillSummary[]): ClaudeSuiteContext[] {
    const allowedApps = new Set(
      (bot.capabilityRefs ?? [])
        .filter((ref) => ref.enabled && ref.kind === "app" && ref.policy?.allowAgentUse !== false)
        .map((ref) => ref.id)
    );
    const allowedMcps = new Set(
      (bot.capabilityRefs ?? [])
        .filter((ref) => ref.enabled && ref.kind === "mcp" && ref.policy?.allowAgentUse !== false)
        .map((ref) => ref.id)
    );
    const allowedSuites = new Set(
      (bot.capabilityRefs ?? [])
        .filter((ref) => ref.enabled && ref.kind === "suite" && ref.policy?.allowAgentUse !== false)
        .map((ref) => ref.id)
    );
    return this.suites
      .filter((suite) => allowedSuites.has(suite.id))
      .map((suite) => ({
        suite,
        authorizedSkills: botSkills.filter((skill) => suite.skills.includes(skill.name)).map((skill) => skill.name),
        authorizedApps: suite.apps.filter((id) => allowedApps.has(id)),
        authorizedMcpServers: suite.mcpServers.filter((id) => allowedMcps.has(id))
      }));
  }

  private async loadProcessed(botId: string): Promise<void> {
    try {
      const values = JSON.parse(await readFile(processedPath(botId), "utf8")) as string[];
      this.processed.set(botId, new Set(values));
    } catch {
      this.processed.set(botId, new Set());
    }
  }

  private async saveProcessed(botId: string): Promise<void> {
    const values = [...(this.processed.get(botId) ?? [])].slice(-10000);
    await mkdir(path.dirname(processedPath(botId)), { recursive: true });
    await writeFile(processedPath(botId), `${JSON.stringify(values, null, 2)}\n`, "utf8");
  }
}

function processedPath(botId: string): string {
  return path.join(stateRoot(), "bots", botId, "processed.json");
}

function eventDelayMs(message: ChatMessage): number | null {
  if (!message.createdAt) return null;
  const created = parseMessageTimestamp(message.createdAt);
  if (!Number.isFinite(created)) return null;
  return Math.max(0, Date.parse(message.receivedAt) - created);
}

function messageTimestampIso(message: ChatMessage): string {
  const created = message.createdAt ? parseMessageTimestamp(message.createdAt) : NaN;
  if (Number.isFinite(created)) return new Date(created).toISOString();
  const received = Date.parse(message.receivedAt);
  return new Date(Number.isFinite(received) ? received : Date.now()).toISOString();
}

function parseMessageTimestamp(value: string): number {
  const raw = Number(value);
  return Number.isFinite(raw)
    ? raw < 10_000_000_000 ? raw * 1000 : raw
    : Date.parse(value);
}

function formatDelay(ms: number): string {
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

function scheduledRunDetail(response: string, workflowSteps: WorkflowStepExecutionEvent[]): string {
  if (workflowSteps.length === 0) return response;
  return [
    response,
    "",
    "Workflow steps:",
    ...workflowSteps.map((step) => {
      const status = step.status === "started" ? "started" : step.status === "success" ? "success" : "failed";
      const attempt = step.attempt && step.maxAttempts && step.maxAttempts > 1 ? ` attempt=${step.attempt}/${step.maxAttempts}` : "";
      const tail = step.error
        ? ` error=${trimForLog(step.error)}`
        : step.output ? ` output=${trimForLog(step.output)}` : "";
      return `- ${step.workflowName} / ${step.stepName}: ${status}${attempt}${tail}`;
    })
  ].join("\n");
}

function scheduledTaskDeliveryTarget(bot: BotConfig, task: ScheduledTask): { provider: ImProviderId; bot: BotConfig; chatId: string } {
  const raw = task.delivery.chatId.trim();
  const route = (bot.deliveryRoutes ?? []).find((item) => item.enabled && (item.id === raw || item.name === raw));
  if (route?.chatId.trim()) {
    const provider = route.provider ?? primaryProvider(bot);
    const routeBot = provider === primaryProvider(bot)
      ? bot
      : provider === "lark" ? larkConnectorBot(bot) : null;
    if (routeBot) {
      return {
        provider,
        bot: routeBot,
        chatId: route.chatId.trim()
      };
    }
  }
  return { provider: primaryProvider(bot), bot, chatId: raw };
}

function trimForLog(value: string, maxLength = 240): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength)}...` : normalized;
}
