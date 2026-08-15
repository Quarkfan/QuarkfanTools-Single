import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { assistantWorkspaceRoot } from "./paths.js";
import type {
  AppConfig,
  BotCommandBinding,
  ScheduledTask,
  SystemAssistantChatResponse,
  SystemAssistantConfigChange,
  SystemAssistantDraft,
  SystemAssistantMessage,
  SystemAssistantNavigationAction,
  SystemAssistantState
} from "./types.js";

type StoredAssistantChat = SystemAssistantState["chats"][number];

export async function systemAssistantState(): Promise<SystemAssistantState> {
  await ensureAssistantRoots();
  return {
    chats: await readStoredChats(),
    drafts: await readDraftSummaries()
  };
}

export async function sendSystemAssistantMessage(config: AppConfig, input: { chatId?: string; text: string; useKernel?: boolean }): Promise<SystemAssistantChatResponse> {
  await ensureAssistantRoots();
  const text = String(input.text ?? "").trim();
  if (!text) throw new Error("请输入要询问或配置的内容。");
  const chat = await getOrCreateChat(input.chatId, text);
  chat.messages.push(assistantMessage("user", text));
  const drafts: SystemAssistantDraft[] = [];
  const responseLines: string[] = [];
  const navigationActions = navigationActionsForText(config, text);

  if (looksLikeConfigChangeRequest(text)) {
    const draft = await createAssistantConfigDraft(config, text);
    drafts.push(draft);
    responseLines.push(`已生成系统配置草稿「${draft.title}」。`);
    responseLines.push("我不会直接写入真实配置；请先检查草稿，确认后再应用。");
    if (draft.riskNotes.length) responseLines.push(`注意：${draft.riskNotes.join("；")}`);
  } else if (looksLikeTroubleshootingQuestion(text)) {
    responseLines.push(input.useKernel ? await answerWithKernelOrFallback(config, text, "troubleshooting", navigationActions) : answerTroubleshootingQuestion(config, text));
  } else {
    responseLines.push(input.useKernel ? await answerWithKernelOrFallback(config, text, "configuration", navigationActions) : answerConfigQuestion(config, text));
  }
  if (navigationActions.length) {
    responseLines.push("");
    responseLines.push("我也找到了可以直接打开的页面。");
  }

  const reply = assistantMessage("assistant", responseLines.join("\n"), drafts.map((draft) => draft.id), navigationActions);
  chat.messages.push(reply);
  await writeChat(chat);
  return { chatId: chat.id, message: reply, drafts };
}

export async function readSystemAssistantDraft(id: string): Promise<SystemAssistantDraft> {
  await ensureAssistantRoots();
  return readJson<SystemAssistantDraft>(draftFile(id));
}

export async function deleteSystemAssistantChat(id: string): Promise<SystemAssistantState> {
  await ensureAssistantRoots();
  const chatId = String(id ?? "").trim();
  if (!chatId) throw new Error("请选择要清理的问答会话。");
  await rm(path.join(assistantWorkspaceRoot(), "chats", `${safeId(chatId)}.json`), { force: true });
  return systemAssistantState();
}

export async function applySystemAssistantDraft(config: AppConfig, id: string): Promise<AppConfig> {
  const draft = await readSystemAssistantDraft(id);
  const next = structuredClone(config);
  for (const change of draft.changes) applyConfigChange(next, change);
  const applied: SystemAssistantDraft = {
    ...draft,
    status: "applied",
    updatedAt: new Date().toISOString()
  };
  await writeDraft(applied);
  return next;
}

async function createAssistantConfigDraft(config: AppConfig, text: string): Promise<SystemAssistantDraft> {
  const bot = findMentionedBot(config, text) ?? config.bots[0];
  if (!bot) throw new Error("当前没有 Bot，无法生成 Bot 配置草稿。");
  const changes: SystemAssistantConfigChange[] = [];
  const scopes = [...text.matchAll(/\b(?:base|im|docs|drive|wiki|calendar|bitable|contact|task|vc|mail):[a-z0-9_.:-]+\b/gi)].map((item) => item[0]);
  for (const scope of scopes) {
    changes.push({
      type: "add-oauth-scope",
      botId: bot.id,
      summary: `给 ${bot.name} 增加用户态 OAuth 额外权限 ${scope}`,
      payload: { scope }
    });
  }
  const commandName = text.match(/\/([a-zA-Z0-9_-]+)/)?.[1];
  if (commandName) {
    const targetSkill = findMentionedSkill(config, text) ?? bot.skillNames[0] ?? "";
    changes.push({
      type: "add-command",
      botId: bot.id,
      summary: `给 ${bot.name} 创建 /${commandName} 命令${targetSkill ? `，调用 ${targetSkill}` : ""}`,
      payload: { commandName, targetSkill, promptTemplate: "{{args}}" }
    });
  }
  if (/定时|每天|每周|cron|提醒|自动/i.test(text)) {
    changes.push({
      type: "add-scheduled-task",
      botId: bot.id,
      summary: `给 ${bot.name} 创建一个默认停用的定时任务`,
      payload: {
        name: text.match(/(?:叫|名为|名称)([^，。,\n]+)/)?.[1]?.trim() || "系统问答助手创建的定时任务",
        schedule: inferSchedule(text),
        prompt: text,
        chatId: inferChatId(text)
      }
    });
  }
  if (!changes.length) {
    throw new Error("我还不能从这句话里识别出可写入的配置变更。请明确说明要给哪个 Bot 增加 scope、创建 /命令 或创建定时任务。");
  }
  const now = new Date().toISOString();
  const draft: SystemAssistantDraft = {
    id: `assistant-config-${Date.now()}-${randomUUID().slice(0, 8)}`,
    kind: "config",
    title: inferDraftTitle(changes),
    status: "draft",
    createdAt: now,
    updatedAt: now,
    changes,
    riskNotes: riskNotesForChanges(changes)
  };
  await writeDraft(draft);
  return draft;
}

function looksLikeConfigChangeRequest(text: string): boolean {
  if (/打开|跳到|进入|定位|去看|带我去|配置页面|页面|窗口/i.test(text) && !/增加|新增|添加|设置为|修改为|改成|创建|开通|启用|挂载|授权给/i.test(text)) return false;
  return /增加|新增|添加|设置|修改|改成|创建|开通|启用|挂载|授权|配置|帮我/i.test(text)
    && /scope|权限|OAuth|命令|\/[a-zA-Z0-9_-]+|定时|每天|每周|chat_id|oc_[a-zA-Z0-9_]+|base:|im:/i.test(text);
}

function looksLikeTroubleshootingQuestion(text: string): boolean {
  return /为什么|失败|报错|不能|无法|没反应|卡住|超时|排查|诊断|怎么修|问题|异常|missing|required scope|invalid_client|not found|timeout|permission/i.test(text);
}

function answerConfigQuestion(config: AppConfig, text: string): string {
  const lines: string[] = ["我按当前本机配置做只读回答，不会修改配置。"];
  if (/Bot|机器人|配置|有哪些|多少|当前|现在|显示|列/i.test(text)) {
    lines.push("");
    lines.push("Bot：");
    if (!config.bots.length) lines.push("- 当前没有配置 Bot。");
    for (const bot of config.bots) {
      lines.push(`- ${bot.name}（${bot.id}）：${bot.enabled ? "启用" : "停用"} / ${bot.provider ?? "lark"} / Skills ${bot.skillNames.length} / 命令 ${(bot.commandBindings ?? []).length} / 定时 ${(bot.scheduledTasks ?? []).length}`);
    }
  }
  if (/模型|Provider|model|base url/i.test(text)) {
    lines.push("");
    lines.push("模型：");
    lines.push(`- 当前 Provider：${config.model.providerName || config.model.providerId || "未命名"} / ${config.model.model || "未填写模型"} / ${config.model.compatibilityMode ?? "anthropic"}`);
    lines.push(`- Provider 数量：${(config.model.providers ?? []).length || 1} / 策略 ${config.model.strategy?.mode ?? "round-robin"} / 失败切换 ${config.model.strategy?.failoverOnFailure ? "开启" : "关闭"}`);
  }
  if (/scope|权限|OAuth|授权/i.test(text)) {
    lines.push("");
    lines.push("用户态 OAuth 额外权限：");
    for (const bot of config.bots) lines.push(`- ${bot.name}：${bot.oauthScopes?.join(", ") || "无"}`);
    lines.push("- “已授权”只代表 token 可用，不代表包含任务所需全部 scope。缺 scope 后需要加入额外权限并重新授权。");
  }
  if (/Skill|能力|命令|定时|MCP|投递/i.test(text)) {
    lines.push("");
    lines.push("能力入口：");
    lines.push(`- 全局 MCP：${config.mcpServers.length}`);
    for (const bot of config.bots) {
      lines.push(`- ${bot.name}：Skills ${bot.skillNames.join(", ") || "无"}；命令 ${(bot.commandBindings ?? []).map((item) => `/${item.name}`).join(", ") || "无"}；定时 ${(bot.scheduledTasks ?? []).map((item) => item.name).join(", ") || "无"}`);
    }
  }
  if (lines.length === 1) {
    lines.push("");
    lines.push(systemConfigurationSummary(config));
  }
  lines.push("");
  lines.push("要修改配置时，请明确说“给某个 Bot 增加 base:record:read”或“创建 /xxx 命令调用某个 Skill”，我会生成独立配置草稿。");
  return lines.join("\n");
}

function answerTroubleshootingQuestion(config: AppConfig, text: string): string {
  const lines: string[] = ["我先给排查路径，不会修改配置。"];
  if (/scope|权限|OAuth|missing|required scope|base:|im:/i.test(text)) {
    lines.push("- 如果报 `missing required scope(s)`，把错误里缺失的 scope 加到对应 Bot 的“用户态 OAuth 额外权限”，保存后重新点击用户态 OAuth，并确认飞书开放平台已开通。");
    lines.push("- 当前各 Bot 额外 scope：");
    for (const bot of config.bots) lines.push(`  - ${bot.name}: ${bot.oauthScopes?.join(", ") || "无"}`);
  } else if (/读|文档|多维|base|云盘|导出|download|export/i.test(text)) {
    lines.push("- 文档、云盘、多维表格读取依赖用户态 OAuth，不等同于 Bot 能回复消息。先看 Bot 编辑弹窗 OAuth 状态，再看缺失 scope。");
    lines.push("- 下载/导出应走受控 helper；Agent 裸调 `lark-cli drive +download/+export` 会被拦截。");
  } else if (/浏览器|browser|chrome|无头|扫码|验证码|登录|oms|魔表/i.test(text)) {
    lines.push("- 浏览器任务默认必须走 `isolated` 无头隔离模式。用户没有明确要求可见浏览器时，不能拉起 Chrome，也不会向 Owner 请求窗口。");
    lines.push("- OMS 这类扫码/外部认证是 `external-wait`；魔表这类账号密码验证码是 `credential-login` 或 `captcha-assisted`。不要用“登录页”或 `/login` 泛化触发扫码早退。");
    lines.push("- 是否允许无头模式应通过能力工厂里的认证探索 Loop 记录证据，不在系统问答助手里直接判定。");
  } else if (/没反应|卡住|超时|timeout|运行中|排队/i.test(text)) {
    lines.push(`- 当前并发上限：${config.runtime.maxConcurrentTasks}，单次 Agent 最大步数：${config.runtime.maxAgentTurns ?? 60}。`);
    lines.push("- 从 Bot 行进入“日志”，看最后一次消息是否卡在模型、飞书 API、Owner 审批、Browser Agent 或回复投递。");
  } else if (/invalid_client/i.test(text)) {
    lines.push("- `invalid_client` 通常是飞书 Bot 配置或 per-Bot HOME 凭据状态问题。保存 Bot 配置后重新初始化，并在对应 Bot 里重新做用户态 OAuth。");
  } else {
    lines.push("- 先定位层级：消息入口、Bot 路由、OAuth/飞书权限、模型 Provider、Skill 授权、Browser Agent、MCP/自定义应用、最终回复。");
    lines.push("- 可以继续贴具体错误文本，我会按当前配置给更窄的排查步骤。");
  }
  return lines.join("\n");
}

async function answerWithKernelOrFallback(config: AppConfig, text: string, mode: "configuration" | "troubleshooting", navigationActions: SystemAssistantNavigationAction[]): Promise<string> {
  const fallback = mode === "troubleshooting" ? answerTroubleshootingQuestion(config, text) : answerConfigQuestion(config, text);
  try {
    const { runTextModel } = await import("./claude.js");
    return await runTextModel(config, systemAssistantKernelPrompt(config, text, mode, navigationActions, fallback));
  } catch {
    return [
      fallback,
      "",
      "内核暂不可用，已使用本地规则回答。可检查模型 Provider 配置或网络连接。"
    ].join("\n");
  }
}

function systemAssistantKernelPrompt(config: AppConfig, text: string, mode: "configuration" | "troubleshooting", navigationActions: SystemAssistantNavigationAction[], fallback: string): string {
  return [
    "你是 QuarkfanTools 单机版的系统问答助手，运行在应用内全局浮窗。",
    "你的任务是帮助用户理解当前本机配置、定位问题、说明下一步操作。用中文回答，简洁但不要机械。",
    "你不能声称已经修改配置、启动 Bot、打开网页、运行浏览器、重新授权或执行命令。真正的写入、页面跳转和草稿应用由应用的白名单按钮完成。",
    "如果用户问配置，只能依据下面的脱敏配置摘要回答；不要编造不存在的 Bot、scope、命令、MCP、模型 Provider 或文件。",
    "如果用户排障，要结合 QuarkfanTools 规则：OAuth 已授权只代表 token 可用，不代表 scope 足够；缺 scope 要加到 Bot 用户态 OAuth 额外权限后重新授权，并确认飞书开放平台已开通；Browser Agent 默认 isolated，无明确要求不能拉起 Chrome；OMS 是 external-wait，魔表是 credential-login/captcha-assisted，两类链路不能混。",
    "如果已有可打开页面的按钮，在回答中提示用户可点击下方按钮，不要输出内部 action id。",
    "不要输出 Markdown 表格，不要输出 JSON。",
    "",
    `回答模式：${mode}`,
    "",
    "脱敏配置摘要：",
    systemConfigurationSummary(config),
    "",
    "Bot 明细：",
    config.bots.map((bot) => [
      `- ${bot.name} (${bot.id}) enabled=${bot.enabled} provider=${bot.provider ?? "lark"}`,
      `  skills=${bot.skillNames.join(", ") || "无"}`,
      `  oauthScopes=${bot.oauthScopes?.join(", ") || "无"}`,
      `  commands=${(bot.commandBindings ?? []).map((item) => `/${item.name}`).join(", ") || "无"}`,
      `  scheduled=${(bot.scheduledTasks ?? []).map((item) => item.name).join(", ") || "无"}`
    ].join("\n")).join("\n") || "- 无 Bot",
    "",
    "模型 Provider 摘要：",
    (config.model.providers ?? []).map((provider) => `- ${provider.name} (${provider.id}) enabled=${provider.enabled} compatibility=${provider.compatibilityMode ?? "anthropic"} model=${provider.model || "未填写"}`).join("\n") || `- ${config.model.providerName || config.model.providerId || "未命名"} model=${config.model.model || "未填写"}`,
    "",
    `可用页面按钮：${navigationActions.map((action) => action.label).join("、") || "无"}`,
    "",
    "本地规则参考回答：",
    fallback,
    "",
    "用户问题：",
    text
  ].join("\n");
}

function navigationActionsForText(config: AppConfig, text: string): SystemAssistantNavigationAction[] {
  const actions: SystemAssistantNavigationAction[] = [];
  const bot = findMentionedBot(config, text);
  const wantsOpen = /打开|跳到|进入|定位|去看|带我去|配置页面|页面|窗口/i.test(text);
  if (!wantsOpen && !/怎么配置|在哪|哪里/i.test(text)) return actions;
  if (/模型|Provider|base url|api key/i.test(text)) {
    actions.push({ id: "config-model", label: "打开模型配置", target: { view: "config", section: "model" } });
  }
  if (/Bot|机器人|OAuth|scope|权限|授权|命令/i.test(text)) {
    actions.push({ id: "config-bots", label: bot ? `打开 ${bot.name} 配置` : "打开 Bot 配置", target: { view: "config", section: "bots", botId: bot?.id } });
  }
  if (/MCP|mcp/i.test(text)) {
    actions.push({ id: "config-mcp", label: "打开 MCP 配置", target: { view: "config", section: "mcp" } });
  }
  if (/技能市场|Skill 市场|市场|仓库/i.test(text)) {
    actions.push({ id: "config-market", label: "打开技能市场配置", target: { view: "config", section: "market" } });
  }
  if (/自定义应用|custom app/i.test(text)) {
    actions.push({ id: "config-custom-apps", label: "打开自定义应用配置", target: { view: "config", section: "customApps" } });
  }
  if (/定时|计划任务|每天|每周|cron/i.test(text)) {
    actions.push({ id: "scheduled-tasks", label: "打开定时任务中心", target: { view: "scheduled", section: "tasks" } });
  }
  if (/日志|运行台|对话|排查|报错|失败/i.test(text)) {
    actions.push({ id: "console-logs", label: bot ? `打开 ${bot.name} 日志` : "打开运行台日志", target: { view: "console", section: "botLogs", botId: bot?.id } });
  }
  if (/能力治理|能力审计|审计|capability/i.test(text)) {
    actions.push({ id: "capabilities", label: "打开能力治理", target: { view: "capabilities", section: "overview" } });
  }
  if (/storage|存储|缓存|清理/i.test(text)) {
    actions.push({ id: "storage", label: "打开存储管理", target: { view: "storage" } });
  }
  return actions.filter((action, index, list) => list.findIndex((item) => item.id === action.id) === index);
}

function applyConfigChange(config: AppConfig, change: SystemAssistantConfigChange): void {
  const bot = config.bots.find((item) => item.id === change.botId);
  if (!bot) throw new Error(`Bot 不存在：${change.botId}`);
  if (change.type === "add-oauth-scope") {
    const scope = String(change.payload.scope ?? "").trim();
    if (!scope) return;
    bot.oauthScopes = [...new Set([...(bot.oauthScopes ?? []), scope])];
    return;
  }
  if (change.type === "add-command") {
    const commandName = String(change.payload.commandName ?? "").trim().replace(/^\//, "");
    const targetSkill = String(change.payload.targetSkill ?? "").trim();
    if (!commandName || !targetSkill) throw new Error("创建命令需要明确目标 Skill。");
    bot.skillNames = [...new Set([...(bot.skillNames ?? []), targetSkill])];
    const binding: BotCommandBinding = {
      name: commandName,
      aliases: [],
      enabled: true,
      description: `由系统问答助手创建，调用 ${targetSkill}`,
      target: { type: "capability", capability: { kind: "skill", id: targetSkill } },
      promptTemplate: String(change.payload.promptTemplate ?? "{{args}}")
    };
    bot.commandBindings = [...(bot.commandBindings ?? []).filter((item) => item.name !== commandName), binding];
    return;
  }
  if (change.type === "add-scheduled-task") {
    const task: ScheduledTask = {
      id: `assistant-task-${Date.now()}`,
      botId: bot.id,
      enabled: false,
      name: String(change.payload.name ?? "系统问答助手创建的定时任务"),
      schedule: change.payload.schedule as ScheduledTask["schedule"] ?? { type: "daily", timezone: "Asia/Shanghai", timeOfDay: "09:00" },
      target: { type: "agent", prompt: String(change.payload.prompt ?? "") },
      delivery: { type: "chat", chatId: String(change.payload.chatId ?? ""), replyIdentity: bot.replyIdentity },
      retry: { maxRetries: 0, delayMinutes: 5 }
    };
    bot.scheduledTasks = [...(bot.scheduledTasks ?? []), task];
  }
}

function findMentionedBot(config: AppConfig, text: string) {
  return config.bots.find((bot) => text.includes(bot.name) || text.includes(bot.id));
}

function findMentionedSkill(config: AppConfig, text: string): string | undefined {
  const names = new Set(config.bots.flatMap((bot) => bot.skillNames));
  return [...names].find((name) => text.includes(name));
}

function inferDraftTitle(changes: SystemAssistantConfigChange[]): string {
  const first = changes[0];
  if (!first) return "系统配置变更";
  return changes.length === 1 ? first.summary : `${first.summary} 等 ${changes.length} 项`;
}

function riskNotesForChanges(changes: SystemAssistantConfigChange[]): string[] {
  const notes: string[] = [];
  if (changes.some((item) => item.type === "add-oauth-scope")) notes.push("新增 OAuth scope 需要重新授权，并确认飞书开放平台已开通");
  if (changes.some((item) => item.type === "add-command")) notes.push("新增命令默认启用，会改变 Bot 可响应的命令入口");
  if (changes.some((item) => item.type === "add-scheduled-task")) notes.push("定时任务默认停用，需补齐投递 chat_id 后再启用");
  return notes;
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

function systemConfigurationSummary(config: AppConfig): string {
  return [
    `- Bot：${config.bots.length} 个（启用 ${config.bots.filter((bot) => bot.enabled).length} 个）`,
    `- 模型：${config.model.providerName || config.model.providerId || "未命名"} / ${config.model.model || "未填写模型"} / Provider ${(config.model.providers ?? []).length || 1} 个`,
    `- MCP：${config.mcpServers.length} 个`,
    `- Runtime：sandbox=${config.runtime.sandbox} / approval=${config.runtime.approvalPolicy} / 并发=${config.runtime.maxConcurrentTasks} / turns=${config.runtime.maxAgentTurns ?? 60}`,
    `- Skill 市场：${config.skillMarket.enabled ? "启用" : "停用"} / ${config.skillMarket.repositoryUrl || "未配置仓库"}`
  ].join("\n");
}

async function ensureAssistantRoots(): Promise<void> {
  await Promise.all([
    mkdir(path.join(assistantWorkspaceRoot(), "chats"), { recursive: true }),
    mkdir(path.join(assistantWorkspaceRoot(), "drafts"), { recursive: true })
  ]);
}

async function getOrCreateChat(id: string | undefined, firstText: string): Promise<StoredAssistantChat> {
  if (id) {
    try {
      return await readChat(id);
    } catch {
      // Fall through and create a new chat if the selected one no longer exists.
    }
  }
  const now = new Date().toISOString();
  return {
    id: `assistant-chat-${Date.now()}-${randomUUID().slice(0, 8)}`,
    title: firstText.slice(0, 30) || "系统问答",
    createdAt: now,
    updatedAt: now,
    messages: []
  };
}

function assistantMessage(role: SystemAssistantMessage["role"], text: string, draftIds: string[] = [], navigationActions: SystemAssistantNavigationAction[] = []): SystemAssistantMessage {
  return {
    id: `${role}-${Date.now()}-${randomUUID().slice(0, 8)}`,
    role,
    text,
    createdAt: new Date().toISOString(),
    draftIds: draftIds.length ? draftIds : undefined,
    navigationActions: navigationActions.length ? navigationActions : undefined
  };
}

async function readStoredChats(): Promise<StoredAssistantChat[]> {
  const root = path.join(assistantWorkspaceRoot(), "chats");
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const chats = await Promise.all(entries.filter((entry) => entry.isFile() && entry.name.endsWith(".json")).map((entry) => readJson<StoredAssistantChat>(path.join(root, entry.name)).catch(() => null)));
  return chats.filter(Boolean).sort((a, b) => b!.updatedAt.localeCompare(a!.updatedAt)) as StoredAssistantChat[];
}

async function readChat(id: string): Promise<StoredAssistantChat> {
  return readJson<StoredAssistantChat>(path.join(assistantWorkspaceRoot(), "chats", `${safeId(id)}.json`));
}

async function writeChat(chat: StoredAssistantChat): Promise<void> {
  chat.updatedAt = new Date().toISOString();
  await writeJson(path.join(assistantWorkspaceRoot(), "chats", `${safeId(chat.id)}.json`), chat);
}

async function readDraftSummaries(): Promise<SystemAssistantState["drafts"]> {
  const root = path.join(assistantWorkspaceRoot(), "drafts");
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const drafts = await Promise.all(entries.filter((entry) => entry.isFile() && entry.name.endsWith(".json")).map((entry) => readJson<SystemAssistantDraft>(path.join(root, entry.name)).catch(() => null)));
  return drafts.filter(Boolean).sort((a, b) => b!.updatedAt.localeCompare(a!.updatedAt)).map((draft) => ({
    id: draft!.id,
    title: draft!.title,
    status: draft!.status,
    updatedAt: draft!.updatedAt,
    changeCount: draft!.changes.length
  }));
}

async function writeDraft(draft: SystemAssistantDraft): Promise<void> {
  await writeJson(draftFile(draft.id), draft);
}

function draftFile(id: string): string {
  return path.join(assistantWorkspaceRoot(), "drafts", `${safeId(id)}.json`);
}

async function readJson<T>(filePath: string): Promise<T> {
  return JSON.parse(await readFile(filePath, "utf8")) as T;
}

async function writeJson(filePath: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
}

function safeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_.-]/g, "_");
}
