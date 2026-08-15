import type { AppConfig, BotConfig, BrowserWorkflowGovernanceConfig, ModelProviderConfig, SkillReviewRule } from "./types.js";
import { isValidCronExpression } from "./scheduled-task-core.js";
import { normalizeFastWorkflows } from "./fast-workflows.js";

export type LegacyConfig = Partial<AppConfig> & {
  lark?: Partial<Omit<BotConfig, "id" | "name" | "enabled" | "skillNames" | "pendingReaction" | "ownerOpenId">>;
};

export function mergeConfig(base: AppConfig, override: LegacyConfig): AppConfig {
  const legacyBot = override.lark?.appId
    ? [{
        id: "default",
        name: "默认机器人",
        enabled: true,
        provider: "lark",
        cliPath: override.lark.cliPath ?? "",
        profile: override.lark.profile ?? "",
        appId: override.lark.appId,
        appSecret: override.lark.appSecret ?? "",
        receiveIdentity: override.lark.receiveIdentity ?? "bot",
        replyIdentity: override.lark.replyIdentity ?? "bot",
        eventTypes: override.lark.eventTypes ?? ["im.message.receive_v1"],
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
        longTaskNoticeText: defaultLongTaskNoticeText()
      } satisfies BotConfig]
    : [];
  const bots = (override.bots ?? legacyBot).map((bot) => ({
    ...bot,
    skillNames: (bot.skillNames ?? []).filter((name) => name !== "*"),
    provider: normalizeProvider(bot.provider),
    providerOptions: normalizeProviderOptions(bot.providerOptions),
    eventTypes: normalizeEventTypes(bot.provider, bot.eventTypes),
    connectors: normalizeConnectors(bot.connectors),
    deliveryRoutes: normalizeDeliveryRoutes(bot.deliveryRoutes),
    capabilityRefs: normalizeCapabilityRefs(bot.capabilityRefs),
    commandBindings: normalizeCommandBindings(bot.commandBindings),
    scheduledTasks: normalizeScheduledTasks(bot.scheduledTasks, bot.id),
    oauthScopes: normalizeScopes(bot.oauthScopes),
    pendingReaction: bot.pendingReaction || "OnIt",
    ownerOpenId: bot.ownerOpenId || "",
    showProgress: bot.showProgress ?? false,
    contextualReplyBetaEnabled: bot.contextualReplyBetaEnabled ?? false,
    maxBackfillMessages: normalizeMaxBackfillMessages(bot.maxBackfillMessages),
    longTaskNoticeSeconds: normalizeLongTaskNoticeSeconds(bot.longTaskNoticeSeconds),
    longTaskNoticeText: bot.longTaskNoticeText?.trim() || defaultLongTaskNoticeText()
  }));
  return {
    ...base,
    ...override,
    bots,
    fastWorkflows: normalizeFastWorkflows(override.fastWorkflows ?? base.fastWorkflows, new Set(bots.map((bot) => bot.id))),
    mcpServers: normalizeMcpServers(override.mcpServers ?? base.mcpServers),
    ui: {
      ...base.ui,
      ...override.ui,
      theme: ["system", "light", "dark"].includes(String(override.ui?.theme ?? base.ui.theme))
        ? (override.ui?.theme ?? base.ui.theme)
        : base.ui.theme
    },
    skillMarket: { ...base.skillMarket, ...override.skillMarket },
    model: normalizeModelConfig(base.model, override.model),
    runtime: {
      ...base.runtime,
      ...override.runtime,
      maxAgentTurns: Math.max(10, Math.min(100, override.runtime?.maxAgentTurns ?? base.runtime.maxAgentTurns ?? 60)),
      browserAgentApprovalTtlMinutes: normalizeBrowserAgentApprovalTtlMinutes(
        override.runtime?.browserAgentApprovalTtlMinutes ?? base.runtime.browserAgentApprovalTtlMinutes
      ),
      browserWorkflowGovernance: normalizeBrowserWorkflowGovernance(
        base.runtime.browserWorkflowGovernance,
        override.runtime?.browserWorkflowGovernance
      ),
      customAppArtifacts: normalizeCustomAppArtifacts(override.runtime?.customAppArtifacts ?? base.runtime.customAppArtifacts),
      customAppReplyProcessing: normalizeCustomAppReplyProcessing(override.runtime?.customAppReplyProcessing ?? base.runtime.customAppReplyProcessing),
      customAppReplyProcessingByApp: normalizeCustomAppReplyProcessingByApp(
        override.runtime?.customAppReplyProcessingByApp ?? base.runtime.customAppReplyProcessingByApp
      ),
      skillReviewRules: normalizeSkillReviewRules(override.runtime?.skillReviewRules ?? base.runtime.skillReviewRules)
    }
  };
}

function normalizeBrowserWorkflowGovernance(
  base: BrowserWorkflowGovernanceConfig | undefined,
  override: Partial<BrowserWorkflowGovernanceConfig> | undefined
): BrowserWorkflowGovernanceConfig {
  const defaults: BrowserWorkflowGovernanceConfig = {
    enabled: true,
    defaultRuntimeOnly: true,
    defaultForbiddenTools: ["mcp__playwright__browser_*"],
    defaultConfirmationMode: "runtime-owner-approval",
    genericBackofficeTriggers: [
      "后台", "管理系统", "客户系统", "订单系统", "零售系统", "ERP", "CRM", "WMS", "进销存",
      "backoffice", "admin", "dashboard", "portal", "console"
    ],
    browserIntentTriggers: [
      "打开", "访问", "登录", "扫码", "二维码", "认证", "查询", "查看", "操作", "点击", "填写",
      "截图", "调整", "修改", "变更", "提交", "保存", "删除", "导出", "执行"
    ],
    manualAuthTriggers: ["扫码", "二维码", "企业微信登录", "微信登录", "OAuth", "SSO"],
    sensitiveActionTriggers: [
      "会员调整", "修改会员等级", "变更级别", "账号角色", "权限", "价格", "库存", "订单状态",
      "提交", "保存", "确认", "删除", "启用", "禁用", "导出"
    ]
  };
  const source = { ...defaults, ...(base ?? {}), ...(override ?? {}) };
  return {
    enabled: source.enabled !== false,
    defaultRuntimeOnly: source.defaultRuntimeOnly !== false,
    defaultForbiddenTools: normalizeStringList(source.defaultForbiddenTools, defaults.defaultForbiddenTools),
    defaultConfirmationMode: String(source.defaultConfirmationMode || defaults.defaultConfirmationMode).trim() || defaults.defaultConfirmationMode,
    genericBackofficeTriggers: normalizeStringList(source.genericBackofficeTriggers, defaults.genericBackofficeTriggers),
    browserIntentTriggers: normalizeStringList(source.browserIntentTriggers, defaults.browserIntentTriggers),
    manualAuthTriggers: normalizeStringList(source.manualAuthTriggers, defaults.manualAuthTriggers),
    sensitiveActionTriggers: normalizeStringList(source.sensitiveActionTriggers, defaults.sensitiveActionTriggers)
  };
}

function normalizeStringList(value: unknown, fallback: string[]): string[] {
  const source = Array.isArray(value) ? value : fallback;
  const result = source.map(String).map((item) => item.trim()).filter(Boolean);
  return [...new Set(result)].slice(0, 200);
}

function normalizeModelConfig(base: AppConfig["model"], override: LegacyConfig["model"]): AppConfig["model"] {
  const merged = { ...base, ...override };
  const providerSource = override?.providers ?? (hasLegacyModelFields(override) ? [legacyModelProvider(merged, "anthropic")] : undefined);
  const providers = normalizeModelProviders(providerSource, merged, base.providers);
  const primary = providers.find((provider) => provider.enabled) ?? providers[0] ?? legacyModelProvider(merged, "anthropic");
  const mode = override?.strategy?.mode === "random" ? "random" : override?.strategy?.mode === "round-robin" ? "round-robin" : base.strategy?.mode ?? "round-robin";
  return {
    ...merged,
    providerId: primary.id,
    providerName: primary.name,
    baseUrl: primary.baseUrl,
    model: primary.model,
    apiKeyEnv: primary.apiKeyEnv,
    apiKey: primary.apiKey,
    compatibilityMode: primary.compatibilityMode,
    multimodalEnabled: primary.multimodalEnabled,
    providers,
    strategy: {
      mode,
      failoverOnFailure: override?.strategy?.failoverOnFailure ?? base.strategy?.failoverOnFailure ?? false
    }
  };
}

function hasLegacyModelFields(model: LegacyConfig["model"]): boolean {
  if (!model || typeof model !== "object") return false;
  return ["providerId", "providerName", "baseUrl", "model", "apiKeyEnv", "apiKey", "multimodalEnabled"].some((key) => key in model);
}

function normalizeModelProviders(providers: unknown, legacy: AppConfig["model"], baseProviders: AppConfig["model"]["providers"]): ModelProviderConfig[] {
  const source = Array.isArray(providers) ? providers : Array.isArray(baseProviders) && baseProviders.length > 0 ? baseProviders : [legacyModelProvider(legacy, "anthropic")];
  const seen = new Set<string>();
  const result: ModelProviderConfig[] = [];
  for (const item of source) {
    const provider = normalizeModelProvider(item, result.length);
    if (!provider || seen.has(provider.id)) continue;
    seen.add(provider.id);
    result.push(provider);
  }
  if (result.length === 0) result.push(legacyModelProvider(legacy, "anthropic"));
  return result;
}

function normalizeModelProvider(item: unknown, index: number): ModelProviderConfig | null {
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  const value = item as Record<string, unknown>;
  const id = sanitizeModelProviderId(value.id, index);
  const name = String(value.name ?? value.providerName ?? id).trim() || id;
  return {
    id,
    name,
    baseUrl: String(value.baseUrl ?? "").trim(),
    model: String(value.model ?? "").trim(),
    apiKeyEnv: String(value.apiKeyEnv ?? "ANTHROPIC_AUTH_TOKEN").trim() || "ANTHROPIC_AUTH_TOKEN",
    apiKey: String(value.apiKey ?? ""),
    compatibilityMode: normalizeModelProviderCompatibilityMode(value.compatibilityMode),
    multimodalEnabled: value.multimodalEnabled !== false,
    enabled: value.enabled !== false
  };
}

function legacyModelProvider(model: AppConfig["model"], fallbackId: string): ModelProviderConfig {
  return {
    id: sanitizeModelProviderId(model.providerId || fallbackId, 0),
    name: model.providerName || "Claude Compatible",
    baseUrl: model.baseUrl || "",
    model: model.model || "",
    apiKeyEnv: model.apiKeyEnv || "ANTHROPIC_AUTH_TOKEN",
    apiKey: model.apiKey || "",
    compatibilityMode: normalizeModelProviderCompatibilityMode(model.compatibilityMode),
    multimodalEnabled: model.multimodalEnabled !== false,
    enabled: true
  };
}

function sanitizeModelProviderId(value: unknown, index: number): string {
  const id = String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return id || `provider-${index + 1}`;
}

function normalizeModelProviderCompatibilityMode(value: unknown): ModelProviderConfig["compatibilityMode"] {
  return value === "openai" ? "openai" : "anthropic";
}

function normalizeBrowserAgentApprovalTtlMinutes(value: unknown): number {
  const minutes = Math.floor(Number(value ?? 30));
  if (!Number.isFinite(minutes)) return 30;
  return Math.max(1, Math.min(1440, minutes));
}

function normalizeCustomAppArtifacts(value: unknown): NonNullable<AppConfig["runtime"]["customAppArtifacts"]> {
  const input = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const retentionDays = Math.floor(Number(input.retentionDays ?? 7));
  return {
    autoCleanup: input.autoCleanup === true,
    retentionDays: Number.isFinite(retentionDays) ? Math.max(1, Math.min(90, retentionDays)) : 7
  };
}

function normalizeCustomAppReplyProcessing(value: unknown): NonNullable<AppConfig["runtime"]["customAppReplyProcessing"]> {
  const input = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const prompt = String(input.prompt ?? "").trim();
  const maxInputChars = Math.floor(Number(input.maxInputChars ?? 12000));
  return {
    mode: input.mode === "summarize" ? "summarize" : "raw",
    prompt: prompt || "请把下面自定义应用返回的运行结果总结成适合直接回复用户的中文内容。保留关键事实、风险提示和下一步建议；不要编造未出现的信息。",
    maxInputChars: Number.isFinite(maxInputChars) ? Math.max(1000, Math.min(60000, maxInputChars)) : 12000
  };
}

function normalizeCustomAppReplyProcessingByApp(value: unknown): NonNullable<AppConfig["runtime"]["customAppReplyProcessingByApp"]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: NonNullable<AppConfig["runtime"]["customAppReplyProcessingByApp"]> = {};
  for (const [appId, processing] of Object.entries(value as Record<string, unknown>)) {
    const id = appId.trim();
    if (!/^[a-z0-9._-]+$/.test(id)) continue;
    result[id] = normalizeCustomAppReplyProcessing(processing);
  }
  return result;
}

function normalizeSkillReviewRules(value: unknown): SkillReviewRule[] {
  const source = Array.isArray(value) ? value : [];
  const defaults = defaultSkillReviewRules();
  const byId = new Map<string, SkillReviewRule>();
  for (const rule of defaults) byId.set(rule.id, rule);
  for (const item of source) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const input = item as Record<string, unknown>;
    const id = String(input.id ?? "").trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
    const rule = String(input.rule ?? "").trim();
    if (!id || !rule) continue;
    byId.set(id, {
      id,
      title: String(input.title ?? id).trim() || id,
      enabled: input.enabled !== false,
      rule
    });
  }
  return [...byId.values()];
}

function defaultSkillReviewRules(): SkillReviewRule[] {
  return [
    {
      id: "professional-qa-source-attribution",
      title: "专业知识问答来源标注",
      enabled: true,
      rule: "在涉及专业知识问答的 Skill（如皮肤知识）中，SKILL.md 增加引用来源标注指令：要求 Agent 回答时先检索 Skill knowledge/ 目录中的内部知识，再结合外部标准知识，并在回答中明确标注\"内部知识\"与\"外部知识\"的来源区分。内部知识引用需标注具体来源文件和段落，外部知识需标注参考标准或通用来源。"
    },
    {
      id: "browser-agent-skill-contract",
      title: "Browser Workflow Kit 结构规范",
      enabled: true,
      rule: "涉及 BROWSER_AGENT_TASK、browser-use、网页后台、OMS、政务查询、客户系统操作或浏览器自主操作的 Skill，必须遵守 docs/browser-agent-skill-architecture.md 的 Browser Workflow Kit：业务流程沉到 Skill 自己的 SKILL.md、knowledge/ 和 references/；默认 browserMode 为 isolated；提供稳定 sessionKey；声明 authentication.type 和 authentication.flow，用结构化流程区分 external-wait、credential-login、captcha-assisted、otp-assisted、manual-input 等认证形态；声明敏感动作 Owner 确认、最大步骤/重试/终止条件；客户侧结果不得暴露本机产物目录、截图绝对路径或视频路径；必须提供 browser-workflow.json 描述入口、登录后页面、认证、敏感动作和终止条件，并按 runtime.browserWorkflowGovernance 声明 runtimeOnly、forbiddenTools 和 confirmationMode；如声明 scripts，只能使用 Skill 目录内 scripts/ 相对路径、node/python runtime、受限权限和有限 timeout。"
    }
  ];
}

function defaultLongTaskNoticeText(): string {
  return "这个问题还在处理中，我会继续完成并在结果出来后回复。";
}

function normalizeLongTaskNoticeSeconds(value: unknown): number {
  const seconds = Math.floor(Number(value ?? 0));
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.max(5, Math.min(3600, seconds));
}

function normalizeMaxBackfillMessages(value: unknown): number {
  const parsed = Math.floor(Number(value ?? 50));
  if (!Number.isFinite(parsed)) return 50;
  return Math.max(1, Math.min(500, parsed));
}

function normalizeScopes(scopes: unknown): string[] {
  if (!Array.isArray(scopes)) return [];
  return [...new Set(scopes
    .flatMap((scope) => String(scope).split(/[\s,]+/))
    .map((scope) => scope.trim())
    .filter(Boolean))];
}

function normalizeProvider(provider: unknown): BotConfig["provider"] {
  return ["lark", "wecom", "dingtalk"].includes(String(provider ?? "lark"))
    ? String(provider ?? "lark") as BotConfig["provider"]
    : "lark";
}

function normalizeEventTypes(provider: unknown, eventTypes: unknown): string[] {
  if (normalizeProvider(provider) === "wecom") {
    return Array.isArray(eventTypes) && eventTypes.some(Boolean) ? eventTypes.map(String).filter(Boolean) : ["message.receive"];
  }
  const values = Array.isArray(eventTypes) && eventTypes.some(Boolean) ? eventTypes.map(String).filter(Boolean) : ["im.message.receive_v1"];
  return [...new Set([...values, "im.message.receive_v1", "card.action.trigger"])];
}

function normalizeProviderOptions(options: unknown): Record<string, string> {
  if (!options || typeof options !== "object" || Array.isArray(options)) return {};
  return Object.fromEntries(Object.entries(options as Record<string, unknown>)
    .map(([key, value]) => [key.trim(), String(value ?? "").trim()])
    .filter(([key, value]) => key && value));
}

function normalizeConnectors(connectors: unknown): BotConfig["connectors"] {
  if (!connectors || typeof connectors !== "object" || Array.isArray(connectors)) return {};
  const value = connectors as Record<string, unknown>;
  return {
    lark: normalizeConnector(value.lark),
    wecom: normalizeConnector(value.wecom),
    dingtalk: normalizeConnector(value.dingtalk)
  };
}

function normalizeConnector(connector: unknown): NonNullable<BotConfig["connectors"]>["lark"] | undefined {
  if (!connector || typeof connector !== "object" || Array.isArray(connector)) return undefined;
  const value = connector as Record<string, unknown>;
  const appId = String(value.appId ?? "").trim();
  const appSecret = String(value.appSecret ?? "");
  if (!appId || !appSecret) return undefined;
  return {
    enabled: value.enabled !== false,
    cliPath: typeof value.cliPath === "string" ? value.cliPath.trim() : undefined,
    profile: typeof value.profile === "string" ? value.profile.trim() : undefined,
    appId,
    appSecret,
    oauthScopes: normalizeScopes(value.oauthScopes),
    options: normalizeProviderOptions(value.options)
  };
}

function normalizeDeliveryRoutes(routes: unknown): BotConfig["deliveryRoutes"] {
  if (!Array.isArray(routes)) return [];
  const seen = new Set<string>();
  const result: NonNullable<BotConfig["deliveryRoutes"]> = [];
  for (const route of routes) {
    if (!route || typeof route !== "object") continue;
    const value = route as Record<string, unknown>;
    const id = String(value.id ?? "").trim();
    const provider = normalizeProvider(value.provider);
    const chatId = String(value.chatId ?? "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push({
      id,
      enabled: value.enabled !== false,
      provider: provider ?? "lark",
      chatId,
      mode: "copy-final-reply",
      name: typeof value.name === "string" && value.name.trim() ? value.name.trim() : undefined
    });
  }
  return result;
}

function normalizeCapabilityRefs(refs: unknown): BotConfig["capabilityRefs"] {
  if (!Array.isArray(refs)) return [];
  const seen = new Set<string>();
  const result: NonNullable<BotConfig["capabilityRefs"]> = [];
  for (const ref of refs) {
    if (!ref || typeof ref !== "object") continue;
    const value = ref as Record<string, unknown>;
    const kind = String(value.kind ?? "");
    const id = String(value.id ?? "").trim();
    if (!["skill", "mcp", "app", "suite", "workflow", "command", "scheduled-task", "runtime"].includes(kind) || !id) continue;
    const key = `${kind}:${id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const normalized: NonNullable<BotConfig["capabilityRefs"]>[number] = {
      kind: kind as NonNullable<BotConfig["capabilityRefs"]>[number]["kind"],
      id,
      enabled: value.enabled !== false
    };
    if (typeof value.alias === "string" && value.alias.trim()) normalized.alias = value.alias.trim();
    normalized.policy = normalizeCapabilityPolicy(
      normalized.kind,
      value.policy && typeof value.policy === "object" ? value.policy as Record<string, unknown> : null
    );
    result.push(normalized);
  }
  return result;
}

function normalizeCommandBindings(bindings: unknown): BotConfig["commandBindings"] {
  if (!Array.isArray(bindings)) return [];
  const seen = new Set<string>();
  const result: NonNullable<BotConfig["commandBindings"]> = [];
  for (const binding of bindings) {
    if (!binding || typeof binding !== "object") continue;
    const value = binding as Record<string, unknown>;
    const name = String(value.name ?? "").trim().toLowerCase();
    const target = value.target && typeof value.target === "object" ? value.target as Record<string, unknown> : null;
    const capability = target?.capability && typeof target.capability === "object" ? target.capability as Record<string, unknown> : null;
    const kind = String(capability?.kind ?? "");
    const id = String(capability?.id ?? "").trim();
    if (!/^[a-z0-9_-]+$/.test(name) || ["new", "continue", "owner", "help"].includes(name) || !["skill", "mcp", "app", "suite", "workflow"].includes(kind) || !id) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    result.push({
      name,
      aliases: normalizeCommandAliases(value.aliases, name),
      enabled: value.enabled !== false,
      description: typeof value.description === "string" && value.description.trim() ? value.description.trim() : undefined,
      promptTemplate: typeof value.promptTemplate === "string" && value.promptTemplate.trim() ? value.promptTemplate.trim() : undefined,
      target: {
        type: "capability",
        capability: {
          kind: kind as "skill" | "mcp" | "app" | "suite" | "workflow",
          id
        }
      }
    });
  }
  return result;
}

function normalizeCommandAliases(aliases: unknown, commandName: string): string[] {
  if (!Array.isArray(aliases)) return [];
  return [...new Set(aliases
    .flatMap((alias) => String(alias).split(/[\s,]+/))
    .map((alias) => alias.trim().toLowerCase().replace(/^\//, ""))
    .filter((alias) => /^[a-z0-9_-]+$/.test(alias) && alias !== commandName && !["new", "continue", "owner", "help"].includes(alias)))];
}

function normalizeScheduledTasks(tasks: unknown, botId: string): BotConfig["scheduledTasks"] {
  if (!Array.isArray(tasks)) return [];
  const seen = new Set<string>();
  const result: NonNullable<BotConfig["scheduledTasks"]> = [];
  for (const task of tasks) {
    if (!task || typeof task !== "object") continue;
    const value = task as Record<string, unknown>;
    const id = String(value.id ?? "").trim();
    const name = String(value.name ?? "").trim();
    if (!id || !name || seen.has(id)) continue;
    const schedule = value.schedule && typeof value.schedule === "object" ? value.schedule as Record<string, unknown> : null;
    const scheduleType = String(schedule?.type ?? "");
    const timezone = String(schedule?.timezone ?? "").trim() || "Asia/Shanghai";
    if (!["interval", "daily", "weekly", "cron"].includes(scheduleType)) continue;
    const target = value.target && typeof value.target === "object" ? value.target as Record<string, unknown> : null;
    const targetType = String(target?.type ?? "");
    const prompt = String(target?.prompt ?? "").trim();
    if (!["agent", "command", "capability"].includes(targetType) || !prompt) continue;
    const delivery = value.delivery && typeof value.delivery === "object" ? value.delivery as Record<string, unknown> : null;
    const chatId = String(delivery?.chatId ?? "").trim();
    if (String(delivery?.type ?? "chat") !== "chat" || !chatId) continue;
    const normalized: NonNullable<BotConfig["scheduledTasks"]>[number] = {
      id,
      botId,
      enabled: value.enabled !== false,
      name,
      schedule: {
        type: scheduleType as NonNullable<BotConfig["scheduledTasks"]>[number]["schedule"]["type"],
        timezone
      },
      target: {
        type: targetType as NonNullable<BotConfig["scheduledTasks"]>[number]["target"]["type"],
        prompt
      },
      delivery: {
        type: "chat",
        chatId,
        replyIdentity: delivery?.replyIdentity === "user" ? "user" : delivery?.replyIdentity === "bot" ? "bot" : undefined
      }
    };
    const retry = value.retry && typeof value.retry === "object" ? value.retry as Record<string, unknown> : null;
    if (retry) {
      const maxRetries = Math.max(0, Math.min(20, Math.floor(Number(retry.maxRetries ?? 0) || 0)));
      const delayMinutes = Math.max(1, Math.min(24 * 60, Math.floor(Number(retry.delayMinutes ?? 10) || 10)));
      if (maxRetries > 0) normalized.retry = { maxRetries, delayMinutes };
    }
    if (scheduleType === "interval") {
      const everyMinutes = Math.max(5, Math.min(7 * 24 * 60, Number(schedule?.everyMinutes ?? 60) || 60));
      normalized.schedule.everyMinutes = everyMinutes;
    }
    if (scheduleType === "daily" || scheduleType === "weekly") {
      const timeOfDay = String(schedule?.timeOfDay ?? "").trim();
      if (!/^\d{2}:\d{2}$/.test(timeOfDay)) continue;
      normalized.schedule.timeOfDay = timeOfDay;
    }
    if (scheduleType === "weekly") {
      const weekdays = Array.isArray(schedule?.weekdays)
        ? [...new Set(schedule.weekdays.map((item) => Number(item)).filter((item) => Number.isInteger(item) && item >= 0 && item <= 6))]
        : [];
      if (weekdays.length === 0) continue;
      normalized.schedule.weekdays = weekdays;
    }
    if (scheduleType === "cron") {
      const cronExpression = String(schedule?.cronExpression ?? "").trim().replace(/\s+/g, " ");
      if (!isValidCronExpression(cronExpression)) continue;
      normalized.schedule.cronExpression = cronExpression;
    }
    if (targetType === "command") {
      const commandName = String(target?.commandName ?? "").trim().toLowerCase();
      if (!/^[a-z0-9_-]+$/.test(commandName)) continue;
      normalized.target.commandName = commandName;
    }
    if (targetType === "capability") {
      const capability = target?.capability && typeof target.capability === "object" ? target.capability as Record<string, unknown> : null;
      const kind = String(capability?.kind ?? "");
      const capabilityId = String(capability?.id ?? "").trim();
      if (!["skill", "mcp", "app", "suite", "workflow"].includes(kind) || !capabilityId) continue;
      normalized.target.capability = {
        kind: kind as "skill" | "mcp" | "app" | "suite" | "workflow",
        id: capabilityId
      };
    }
    result.push(normalized);
    seen.add(id);
  }
  return result;
}

function normalizeCapabilityPolicy(kind: NonNullable<BotConfig["capabilityRefs"]>[number]["kind"], policy: Record<string, unknown> | null) {
  const defaults = defaultCapabilityPolicy(kind);
  if (!policy) return defaults;
  return {
    allowAgentUse: typeof policy.allowAgentUse === "boolean" ? policy.allowAgentUse : defaults.allowAgentUse,
    allowCommandUse: typeof policy.allowCommandUse === "boolean" ? policy.allowCommandUse : defaults.allowCommandUse,
    allowScheduledUse: typeof policy.allowScheduledUse === "boolean" ? policy.allowScheduledUse : defaults.allowScheduledUse,
    requireOwnerApproval: typeof policy.requireOwnerApproval === "boolean" ? policy.requireOwnerApproval : defaults.requireOwnerApproval
  };
}

function defaultCapabilityPolicy(kind: NonNullable<BotConfig["capabilityRefs"]>[number]["kind"]) {
  switch (kind) {
    case "skill":
      return { allowAgentUse: true, allowCommandUse: true, allowScheduledUse: true, requireOwnerApproval: false };
    case "app":
      return { allowAgentUse: true, allowCommandUse: true, allowScheduledUse: true, requireOwnerApproval: false };
    case "suite":
      return { allowAgentUse: true, allowCommandUse: true, allowScheduledUse: true, requireOwnerApproval: false };
    case "workflow":
      return { allowAgentUse: true, allowCommandUse: true, allowScheduledUse: true, requireOwnerApproval: false };
    case "mcp":
      return { allowAgentUse: true, allowCommandUse: false, allowScheduledUse: false, requireOwnerApproval: false };
    case "runtime":
      return { allowAgentUse: false, allowCommandUse: false, allowScheduledUse: false, requireOwnerApproval: false };
    default:
      return { allowAgentUse: true, allowCommandUse: false, allowScheduledUse: false, requireOwnerApproval: false };
  }
}

function normalizeMcpServers(servers: unknown): AppConfig["mcpServers"] {
  if (!Array.isArray(servers)) return [];
  const seen = new Set<string>();
  const result: AppConfig["mcpServers"] = [];
  for (const server of servers) {
    if (!server || typeof server !== "object") continue;
    const value = server as Record<string, unknown>;
    const id = String(value.id ?? "").trim();
    const name = String(value.name ?? "").trim();
    const command = String(value.command ?? "").trim();
    const transport = ["stdio", "http", "sse"].includes(String(value.transport ?? "")) ? String(value.transport) as "stdio" | "http" | "sse" : "stdio";
    const url = typeof value.url === "string" && value.url.trim() ? value.url.trim() : undefined;
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    const normalized: AppConfig["mcpServers"][number] = {
      id,
      name,
      enabled: value.enabled !== false,
      transport,
      command,
      args: Array.isArray(value.args) ? value.args.map((item) => String(item).trim()).filter(Boolean) : [],
      env: Array.isArray(value.env)
        ? value.env
          .map((item) => item && typeof item === "object" ? item as Record<string, unknown> : null)
          .filter((item): item is Record<string, unknown> => Boolean(item))
          .map((item) => ({
            name: String(item.name ?? "").trim(),
            value: String(item.value ?? ""),
            secret: item.secret === true
          }))
          .filter((item) => item.name)
        : [],
      cwd: typeof value.cwd === "string" && value.cwd.trim() ? value.cwd.trim() : undefined,
      description: typeof value.description === "string" && value.description.trim() ? value.description.trim() : undefined,
      timeoutMs: Number(value.timeoutMs) >= 1000 ? Number(value.timeoutMs) : undefined,
      alwaysLoad: value.alwaysLoad === true
    };
    if (transport !== "stdio") normalized.url = url;
    result.push(normalized);
  }
  return result;
}
