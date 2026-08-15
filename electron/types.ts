export type ImProviderId = "lark" | "wecom" | "dingtalk";
export type ImIdentity = "user" | "bot";
export type LarkIdentity = ImIdentity;

export type LarkUserOAuthTokenStatus = "missing" | "valid" | "expired" | "unknown";

export interface LarkUserOAuthStatus {
  tokenStatus: LarkUserOAuthTokenStatus;
  userName?: string;
  userOpenId?: string;
  expiresAt?: string;
  scopes?: string[];
  message?: string;
}

export interface PlatformConnectorConfig {
  enabled: boolean;
  cliPath?: string;
  profile?: string;
  appId: string;
  appSecret: string;
  oauthScopes?: string[];
  options?: Record<string, string>;
}

export interface BotDeliveryRoute {
  id: string;
  enabled: boolean;
  provider: ImProviderId;
  chatId: string;
  mode: "copy-final-reply";
  name?: string;
}

export interface CustomAppDeliveryRequest {
  routeId: string;
  text?: string;
  useReply?: boolean;
  label?: string;
}

export interface BotConfig {
  id: string;
  name: string;
  enabled: boolean;
  provider?: ImProviderId;
  cliPath: string;
  profile: string;
  appId: string;
  appSecret: string;
  receiveIdentity: ImIdentity;
  replyIdentity: ImIdentity;
  eventTypes: string[];
  providerOptions?: Record<string, string>;
  connectors?: {
    lark?: PlatformConnectorConfig;
    wecom?: PlatformConnectorConfig;
    dingtalk?: PlatformConnectorConfig;
  };
  deliveryRoutes?: BotDeliveryRoute[];
  oauthScopes?: string[];
  skillNames: string[];
  capabilityRefs?: BotCapabilityRef[];
  commandBindings?: BotCommandBinding[];
  scheduledTasks?: ScheduledTask[];
  pendingReaction: string;
  ownerOpenId: string;
  showProgress?: boolean;
  contextualReplyBetaEnabled?: boolean;
  maxBackfillMessages?: number;
  longTaskNoticeSeconds?: number;
  longTaskNoticeText?: string;
}

export type CapabilityKind = "skill" | "mcp" | "app" | "suite" | "workflow" | "command" | "scheduled-task" | "runtime";

export interface CapabilityPolicy {
  allowAgentUse?: boolean;
  allowCommandUse?: boolean;
  allowScheduledUse?: boolean;
  requireOwnerApproval?: boolean;
}

export interface BotCapabilityRef {
  kind: CapabilityKind;
  id: string;
  enabled: boolean;
  policy?: CapabilityPolicy;
  alias?: string;
}

export interface BotCommandBinding {
  name: string;
  aliases?: string[];
  enabled: boolean;
  description?: string;
  target: {
    type: "capability";
    capability: {
      kind: "skill" | "mcp" | "app" | "suite" | "workflow";
      id: string;
    };
  };
  promptTemplate?: string;
}

export interface FastWorkflow {
  id: string;
  name: string;
  enabled: boolean;
  /** Empty means the workflow is not routable until a Bot is explicitly selected. */
  botIds: string[];
  priority: number;
  triggers: {
    commands?: string[];
    keywords?: string[];
  };
  scope?: {
    chatTypes?: Array<"group" | "p2p">;
    chatIds?: string[];
    requireMention?: boolean;
  };
  action: {
    type: "reply" | "command";
    replyTemplate?: string;
    commandName?: string;
  };
  description?: string;
}

export interface ScheduledTask {
  id: string;
  botId: string;
  enabled: boolean;
  name: string;
  schedule: {
    type: "interval" | "daily" | "weekly" | "cron";
    timezone: string;
    everyMinutes?: number;
    timeOfDay?: string;
    weekdays?: number[];
    cronExpression?: string;
  };
  target: {
    type: "agent" | "command" | "capability";
    commandName?: string;
    capability?: {
      kind: "skill" | "mcp" | "app" | "suite" | "workflow";
      id: string;
    };
    prompt: string;
  };
  delivery: {
    type: "chat";
    chatId: string;
    replyIdentity?: "bot" | "user";
  };
  retry?: {
    maxRetries: number;
    delayMinutes: number;
  };
  lastRunAt?: string;
  nextRunAt?: string;
  lastStatus?: "success" | "failed" | "skipped";
  failureCount?: number;
  retryAt?: string;
  pausedReason?: string;
}

export interface ScheduledTaskRuntimeState {
  id: string;
  lastRunAt?: string;
  nextRunAt?: string;
  lastStatus?: "success" | "failed" | "skipped";
  failureCount?: number;
  retryAt?: string;
  pausedReason?: string;
}

export interface ScheduledTaskRunSummary {
  taskId: string;
  taskName: string;
  botId: string;
  botName: string;
  startedAt: string;
  finishedAt: string;
  status: "success" | "failed" | "skipped";
  detail?: string;
}

export interface CapabilityDefinition {
  kind: CapabilityKind;
  id: string;
  name: string;
  description: string;
  source: "builtin" | "local" | "market" | "config";
  enabled: boolean;
  version?: string;
  tags?: string[];
}

export interface CapabilityGovernanceDiagnostic {
  kind: "app" | "suite" | "workflow";
  id: string;
  name: string;
  status: "ok" | "warn" | "error";
  risk: "low" | "medium" | "high";
  issues: string[];
  recommendations: string[];
}

export interface CapabilityAuditRecord {
  at: string;
  botId: string;
  trigger: "agent" | "command" | "scheduled";
  source: string;
  capability: {
    kind: CapabilityKind;
    id: string;
    name?: string;
  };
  status: "success" | "failed" | "blocked" | "approval-required";
  detail?: string;
  durationMs?: number;
}

export interface CapabilityAuditSummary {
  botId: string;
  botName: string;
  trigger: CapabilityAuditRecord["trigger"];
  capability: CapabilityAuditRecord["capability"];
  total: number;
  success: number;
  failed: number;
  blocked: number;
  approvalRequired: number;
  lastStatus: CapabilityAuditRecord["status"];
  lastAt: string;
}

export interface CapabilityAuditReport {
  summaries: CapabilityAuditSummary[];
  recent: CapabilityAuditRecord[];
}

export interface McpServerConfig {
  id: string;
  name: string;
  enabled: boolean;
  transport: "stdio" | "http" | "sse";
  command: string;
  args: string[];
  url?: string;
  env: Array<{
    name: string;
    value: string;
    secret?: boolean;
  }>;
  cwd?: string;
  description?: string;
  timeoutMs?: number;
  alwaysLoad?: boolean;
}

export interface McpServerDiagnostic {
  id: string;
  name: string;
  status: "ok" | "warn" | "error";
  commandResolved?: string;
  authorizedBotNames: string[];
  issues: string[];
  protocol?: {
    status: "not-run" | "ok" | "failed";
    durationMs?: number;
    tools: string[];
    error?: string;
    stderrTail?: string;
    exitCode?: number | null;
    signal?: string | null;
  };
  lastProbe?: McpServerProbeSummary;
}

export interface PlatformConnectorDiagnostic {
  botId: string;
  botName: string;
  provider: ImProviderId;
  status: "ok" | "warn" | "error";
  issues: string[];
  recommendations: string[];
}

export interface WeComChatListItem {
  chatId: string;
  chatName?: string;
  lastMsgTime?: string;
  msgCount?: number;
}

export interface WeComChatListResult {
  beginTime: string;
  endTime: string;
  chats: WeComChatListItem[];
  output: string;
}

export interface McpServerProbeSummary {
  serverId: string;
  serverName: string;
  probedAt: string;
  status: "ok" | "failed";
  durationMs?: number;
  tools: string[];
  error?: string;
  stderrTail?: string;
  exitCode?: number | null;
  signal?: string | null;
}

export interface AppConfig {
  bots: BotConfig[];
  fastWorkflows?: FastWorkflow[];
  mcpServers: McpServerConfig[];
  ui: {
    theme: "system" | "light" | "dark";
  };
  skillMarket: {
    enabled: boolean;
    repositoryUrl: string;
    branch: string;
    token: string;
  };
  model: {
    providerId: string;
    providerName: string;
    baseUrl: string;
    model: string;
    apiKeyEnv: string;
    apiKey: string;
    compatibilityMode?: ModelProviderCompatibilityMode;
    multimodalEnabled: boolean;
    providers?: ModelProviderConfig[];
    strategy?: {
      mode: "round-robin" | "random";
      failoverOnFailure: boolean;
    };
  };
  runtime: {
    sandbox: "read-only" | "workspace-write" | "danger-full-access";
    approvalPolicy: "untrusted" | "on-request" | "never";
    maxConcurrentTasks: number;
    maxAgentTurns?: number;
    browserAgentApprovalTtlMinutes?: number;
    browserWorkflowGovernance?: BrowserWorkflowGovernanceConfig;
    customAppArtifacts?: {
      autoCleanup: boolean;
      retentionDays: number;
    };
    customAppReplyProcessing?: {
      mode: "raw" | "summarize";
      prompt: string;
      maxInputChars: number;
    };
    customAppReplyProcessingByApp?: Record<string, {
      mode: "raw" | "summarize";
      prompt: string;
      maxInputChars: number;
    }>;
    skillReviewRules?: SkillReviewRule[];
  };
}

export interface BrowserWorkflowGovernanceConfig {
  enabled: boolean;
  defaultRuntimeOnly: boolean;
  defaultForbiddenTools: string[];
  defaultConfirmationMode: "runtime-owner-approval" | "manual" | string;
  genericBackofficeTriggers: string[];
  browserIntentTriggers: string[];
  manualAuthTriggers: string[];
  sensitiveActionTriggers: string[];
}

export interface SkillReviewRule {
  id: string;
  title: string;
  enabled: boolean;
  rule: string;
}

export interface ModelProviderConfig {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  apiKeyEnv: string;
  apiKey: string;
  compatibilityMode?: ModelProviderCompatibilityMode;
  multimodalEnabled: boolean;
  enabled: boolean;
}

export type ModelProviderCompatibilityMode = "anthropic" | "openai";

export type BrowserAgentMode = "isolated" | "managed-browser" | "user-chrome";
export type BrowserAgentAuthenticationFlow = "none" | "external-wait" | "credential-login" | "captcha-assisted" | "otp-assisted" | "manual-input" | "custom";

export interface BrowserAgentTaskRequest {
  goal: string;
  startUrl?: string;
  browserMode?: BrowserAgentMode;
  sessionKey?: string;
  authenticationType?: string;
  authenticationFlow?: BrowserAgentAuthenticationFlow;
  requiresExternalAuth?: boolean;
  persistSession?: boolean;
  keepAlive?: boolean;
  sendSummaryVideo?: boolean;
  manualAuthContinuation?: boolean;
  approvalContinuation?: boolean;
  locale?: string;
  requireOwnerApproval?: boolean;
  skillId?: string;
  source?: "skill" | "command" | "agent" | "manual";
  requester?: {
    chatId?: string;
    senderId?: string;
    messageId?: string;
  };
  artifacts?: Array<"screenshots" | "steps" | "trace" | "downloads">;
  riskPolicy?: "confirm-sensitive-actions" | "read-only" | "manual-only";
  maxSteps?: number;
}

export interface BrowserAgentTaskResult {
  status: "success" | "completed" | "failed" | "needs-approval" | "unavailable";
  summary: string;
  steps: Array<string | {
    index: number;
    action: string;
    url?: string;
    screenshot?: string;
  }>;
  screenshots: Array<{
    type: "initial" | "step" | "final" | "error" | "approval";
    path: string;
    caption: string;
  }>;
  summaryVideo?: {
    path: string;
    coverPath: string;
    caption: string;
  };
  summaryVideoError?: string;
  artifactsDir: string;
  session?: {
    key: string;
    profileDir: string;
    metadataPath?: string;
    cdpUrl?: string;
    pid?: number | null;
    keptAlive?: boolean;
    keepAliveExpiresAt?: string;
    browserMode?: BrowserAgentMode;
    executablePath?: string;
    chromeProfile?: {
      userDataDir?: string;
      profileDirectory?: string;
      profileName?: string;
    } | null;
    actualUserDataDir?: string | null;
    actualProfileDirectory?: string | null;
  };
  approval?: {
    reason: string;
    proposedAction: string;
  };
  diagnostics?: {
    currentUrl?: string;
    currentTitle?: string;
    earlyManualAuthReturn?: boolean;
    historyUrls?: string[];
    historyActions?: string[];
    historyErrors?: string[];
    tracePath?: string;
  };
  error?: string;
}

export type BuilderDraftKind = "skill" | "browser-skill" | "config";
export type BuilderDraftStatus = "draft" | "validated" | "published" | "applied" | "failed";
export type BuilderChatMessageRole = "user" | "assistant" | "system";

export interface BuilderChatMessage {
  id: string;
  role: BuilderChatMessageRole;
  text: string;
  createdAt: string;
  draftIds?: string[];
  actionIds?: string[];
}

export interface BrowserSkillBuilderInput {
  name: string;
  id?: string;
  description?: string;
  startUrl: string;
  systemType?: string;
  authFlow: BrowserAgentAuthenticationFlow;
  authType?: string;
  sessionKey?: string;
  goals?: string[];
  triggers?: string[];
  excludeTriggers?: string[];
  sensitiveActions?: string[];
  sendSummaryVideo?: boolean;
  allowManagedBrowser?: boolean;
  allowUserChrome?: boolean;
}

export interface BrowserModeAssessment {
  headlessSupported: boolean | null;
  recommendedMode: BrowserAgentMode;
  fallbackMode?: BrowserAgentMode;
  requiresVisibleBrowser: boolean;
  reason: string;
  evidence: string[];
}

export interface AuthExplorationAttempt {
  id: string;
  browserMode: BrowserAgentMode;
  status: "planned" | "running" | "success" | "failed" | "unavailable";
  startedAt?: string;
  finishedAt?: string;
  summary: string;
  classification?: "headlessBlocked" | "captchaFailed" | "manualRequired" | "credentialRejected" | "navigationLoop" | "sessionNotPersisted" | "authenticated" | "unknown";
  currentUrl?: string;
  currentTitle?: string;
  screenshotPaths?: string[];
  result?: BrowserAgentTaskResult;
}

export interface AuthExplorationReport {
  id: string;
  draftId: string;
  createdAt: string;
  updatedAt: string;
  startUrl: string;
  authFlow: BrowserAgentAuthenticationFlow;
  allowManagedBrowser: boolean;
  allowUserChrome: boolean;
  credentialsMode: "provided" | "manual" | "none";
  attempts: AuthExplorationAttempt[];
  assessment: BrowserModeAssessment;
  referencePath?: string;
}

export interface BuilderDraftSummary {
  id: string;
  kind: BuilderDraftKind;
  title: string;
  status: BuilderDraftStatus;
  createdAt: string;
  updatedAt: string;
  path: string;
  summary: string;
}

export interface BuilderSkillFile {
  path: string;
  content: string;
}

export interface BrowserSkillDraft extends BuilderDraftSummary {
  kind: "browser-skill";
  skillId: string;
  skillName: string;
  input: BrowserSkillBuilderInput;
  files: BuilderSkillFile[];
  workflow: Record<string, unknown>;
  validation: {
    status: "ok" | "warn" | "error";
    issues: string[];
  };
  authExploration?: AuthExplorationReport;
  publishedSkillPath?: string;
}

export interface BuilderConfigChange {
  type: "add-oauth-scope" | "authorize-skill" | "authorize-capability" | "add-command" | "add-scheduled-task";
  botId: string;
  summary: string;
  payload: Record<string, unknown>;
  risk: "low" | "medium" | "high";
}

export interface BuilderConfigDraft extends BuilderDraftSummary {
  kind: "config";
  changes: BuilderConfigChange[];
  beforeSummary: string;
  afterSummary: string;
}

export interface BuilderGenericSkillDraft extends BuilderDraftSummary {
  kind: "skill";
  skillId: string;
  skillName: string;
  files: BuilderSkillFile[];
  validation: {
    status: "ok" | "warn" | "error";
    issues: string[];
  };
  publishedSkillPath?: string;
}

export type BuilderDraft = BrowserSkillDraft | BuilderConfigDraft | BuilderGenericSkillDraft;

export interface BuilderState {
  chats: Array<{
    id: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    messages: BuilderChatMessage[];
  }>;
  drafts: BuilderDraftSummary[];
}

export interface BuilderChatResponse {
  chatId: string;
  message: BuilderChatMessage;
  drafts: BuilderDraft[];
}

export type SystemAssistantMessageRole = "user" | "assistant" | "system";
export type SystemAssistantDraftStatus = "draft" | "applied" | "failed";

export interface SystemAssistantMessage {
  id: string;
  role: SystemAssistantMessageRole;
  text: string;
  createdAt: string;
  draftIds?: string[];
  navigationActions?: SystemAssistantNavigationAction[];
}

export interface SystemAssistantNavigationAction {
  id: string;
  label: string;
  target:
    | { view: "console"; section?: "bots" | "botLogs" | "botChats"; botId?: string }
    | { view: "config"; section?: "model" | "system" | "customApps" | "market" | "mcp" | "bots"; botId?: string }
    | { view: "capabilities"; section?: "overview" | "diagnostics" | "mcp" | "suites" | "apps" | "audit" }
    | { view: "scheduled"; section?: "tasks" | "runs" }
    | { view: "skills" | "storage" | "builder" };
}

export interface SystemAssistantConfigChange {
  type: "add-oauth-scope" | "add-command" | "add-scheduled-task";
  botId: string;
  summary: string;
  payload: Record<string, unknown>;
}

export interface SystemAssistantDraft {
  id: string;
  kind: "config";
  title: string;
  status: SystemAssistantDraftStatus;
  createdAt: string;
  updatedAt: string;
  changes: SystemAssistantConfigChange[];
  riskNotes: string[];
}

export interface SystemAssistantState {
  chats: Array<{
    id: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    messages: SystemAssistantMessage[];
  }>;
  drafts: Array<{
    id: string;
    title: string;
    status: SystemAssistantDraftStatus;
    updatedAt: string;
    changeCount: number;
  }>;
}

export interface SystemAssistantChatResponse {
  chatId: string;
  message: SystemAssistantMessage;
  drafts: SystemAssistantDraft[];
}

export interface SkillSummary {
  name: string;
  description: string;
  path: string;
  knowledgePath: string | null;
  source: "local" | "market" | "builtin";
  hasBrowserWorkflow?: boolean;
}

export interface CustomAppSummary {
  id: string;
  name: string;
  description: string;
  version: string;
  path: string;
  source: "local" | "builtin";
  entry: {
    type: "node" | "executable" | "webview" | "mcp-adapter" | "workflow";
    command?: string;
    args?: string[];
  };
  capabilities: {
    agentCallable: boolean;
    commandCallable: boolean;
    scheduledCallable: boolean;
    hasUi: boolean;
  };
  permissions: {
    network: boolean;
    filesystem: string[];
    requiresOwnerApproval: boolean;
    commandApproval?: "policy" | "direct";
    desktopAutomation?: {
      screenCapture: boolean;
      accessibility: boolean;
      clipboard: boolean;
      keyboardInput: boolean;
      autoSend: boolean;
    };
  };
  contextPolicy?: {
    recentImages?: {
      enabled: boolean;
      maxMessages: number;
      sameSender: boolean;
      beforeTrigger: boolean;
    };
  };
  lifecycle?: {
    installedAt?: string;
    updatedAt?: string;
    status: "installed" | "upgraded" | "legacy";
    templateOrigin?: {
      id: string;
      version: string;
    };
  };
  availableUpgrades?: Array<{
    id: string;
    kind: "compatibility" | "builtin-template";
    title: string;
    description: string;
    fromVersion?: string;
    toVersion?: string;
  }>;
  diagnostics?: CustomAppDiagnostic[];
}

export interface CustomAppDiagnostic {
  status: "ok" | "warn" | "error";
  message: string;
}

export interface SuiteWorkflowSummary {
  id: string;
  name: string;
  prompt: string;
  steps: SuiteWorkflowStepSummary[];
}

export interface SuiteWorkflowStepSummary {
  id: string;
  name: string;
  type: "prompt" | "capability";
  prompt: string;
  input?: string;
  condition?: WorkflowStepCondition;
  continueOnError?: boolean;
  repeat?: {
    maxTimes: number;
    until?: WorkflowStepCondition;
  };
  timeoutSeconds?: number;
  retry?: {
    maxAttempts: number;
  };
  capability?: {
    kind: "skill" | "mcp" | "app" | "suite";
    id: string;
  };
}

export interface WorkflowStepCondition {
  if?: string;
  equals?: string;
  includes?: string;
  matches?: string;
  not?: boolean;
}

export interface SuiteSummary {
  id: string;
  name: string;
  description: string;
  version: string;
  publisher?: string;
  trusted: boolean;
  tags: string[];
  path: string;
  source: "local" | "builtin";
  skills: string[];
  apps: string[];
  mcpServers: string[];
  instructions?: string;
  workflows: SuiteWorkflowSummary[];
  lifecycle?: {
    installedAt?: string;
    updatedAt?: string;
    status: "installed" | "upgraded" | "legacy";
  };
  diagnostics?: SuiteDiagnostic[];
}

export interface SuiteDiagnostic {
  status: "ok" | "warn" | "error";
  message: string;
}

export interface ChatMessage {
  eventId: string;
  messageId: string;
  chatId: string;
  chatType: string;
  senderId: string;
  messageType: string;
  text: string;
  resources: ChatMessageResource[];
  createdAt?: string;
  receivedAt: string;
  provider?: ImProviderId;
  sourceAppId?: string;
  mentions?: LarkMention[];
  contextualReplyBeta?: boolean;
  raw: unknown;
}

export type LarkMessage = ChatMessage;

export interface LarkBotIdentity {
  appName?: string;
  openId?: string;
}

export interface LarkMention {
  key?: string;
  name?: string;
  tenantKey?: string;
  id?: {
    openId?: string;
    userId?: string;
    unionId?: string;
    appId?: string;
  };
}

export interface ChatMessageResource {
  key: string;
  type: "image" | "file";
  name?: string;
  localPath?: string;
}

export type LarkMessageResource = ChatMessageResource;

export interface RuntimeSnapshot {
  running: boolean;
  runningBotIds: string[];
  connectedBotIds: string[];
  activeTasks: number;
  queuedTasks: number;
  activeScheduledTasks: Array<{
    botId: string;
    botName: string;
    taskId: string;
    taskName: string;
    startedAt: string;
    trigger: "scheduled" | "manual";
  }>;
  skills: SkillSummary[];
  customApps: CustomAppSummary[];
  suites: SuiteSummary[];
  capabilities: CapabilityDefinition[];
  capabilityDiagnostics: CapabilityGovernanceDiagnostic[];
  config: AppConfig;
}

export interface StorageStats {
  totalBytes: number;
  conversationBytes: number;
  cacheBytes: number;
  messageCursorBytes: number;
  customAppArtifactBytes: number;
  customAppArtifactCount: number;
  expiredCustomAppArtifactCount: number;
  sessionCount: number;
  expiredSessionCount: number;
  botCount: number;
  sessions: StorageSession[];
  cacheEntries: FileCacheEntrySummary[];
  customAppArtifacts: CustomAppArtifactSummary[];
}

export interface FileCacheEntrySummary {
  cacheKey: string;
  sourceType: "lark-message-resource" | "lark-drive-file" | "lark-drive-export";
  botIds: string[];
  fileName: string;
  bytes: number;
  cachedAt?: string;
  hash: string;
  label: string;
  freshnessKey?: string;
  freshness: {
    status: "fresh" | "stale" | "unknown";
    reason: string;
    ageDays?: number;
  };
}

export interface FileCacheRepairReport {
  removedEntries: number;
  removedHashes: number;
  repairedEntries: number;
}

export interface CustomAppArtifactSummary {
  id: string;
  botId: string;
  conversationKey: string;
  appId: string;
  updatedAt?: string;
  bytes: number;
  expired: boolean;
  fileCount: number;
}

export interface StorageSession {
  id: string;
  botId: string;
  conversationKey: string;
  updatedAt: string;
  bytes: number;
  expired: boolean;
}

export type SessionTranscriptEventType = "received" | "progress" | "notice" | "reply" | "error";

export interface SessionTranscriptEvent {
  time: string;
  type: SessionTranscriptEventType;
  title: string;
  body: string;
}

export interface SessionTranscriptTurn {
  time: string;
  messageId: string;
  user: string;
  assistant: string;
  events?: SessionTranscriptEvent[];
}

export interface StorageSessionDetail extends StorageSession {
  sessionId: string;
  messageIds: string[];
  transcript: SessionTranscriptTurn[];
  files: Array<{ path: string; bytes: number }>;
}

export interface LarkChatListItem {
  chatId: string;
  name: string;
  type: "group" | "p2p" | "unknown";
  lastMessageAt?: string;
}

export interface LarkChatListResult {
  chats: LarkChatListItem[];
  fetchedAt: string;
}

export interface LocalBotChatResult {
  botId: string;
  conversationKey: string;
  messageId: string;
  replies: string[];
}

export interface LocalBotChatAttachmentInput {
  path: string;
  name?: string;
  type?: "image" | "file";
}

export interface SkillPreview {
  name: string;
  description: string;
  source: SkillSummary["source"];
  content: string;
  files: string[];
}

export interface SkillReviewFinding {
  ruleId: string;
  ruleTitle: string;
  status: "passed" | "failed" | "needs-review";
  message: string;
  suggestedPatch?: string;
  autoFixAvailable?: boolean;
}

export interface SkillReviewResult {
  skillName: string;
  reviewedAt: string;
  status: "passed" | "failed" | "needs-review";
  summary: string;
  findings: SkillReviewFinding[];
  raw?: string;
}

export interface CustomAppPreview {
  app: CustomAppSummary;
  manifest: string;
  files: string[];
}

export interface SuitePreview {
  suite: SuiteSummary;
  manifest: string;
  files: string[];
}

export interface LogEntry {
  id: string;
  time: string;
  level: "info" | "warn" | "error" | "success";
  message: string;
  detail?: string;
  botId?: string;
}

export interface AppInfo {
  version: string;
  releases: Array<{
    version: string;
    date: string;
    highlights: string[];
  }>;
}
