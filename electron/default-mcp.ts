import path from "node:path";
import type { McpServerConfig as ClaudeMcpServerConfig } from "@anthropic-ai/claude-agent-sdk";
import type { BrowserWorkflowGovernanceConfig } from "./types.js";

export const DEFAULT_PLAYWRIGHT_ALLOWED_TOOLS = [
  "mcp__playwright__browser_click",
  "mcp__playwright__browser_close",
  "mcp__playwright__browser_console_messages",
  "mcp__playwright__browser_drag",
  "mcp__playwright__browser_evaluate",
  "mcp__playwright__browser_file_upload",
  "mcp__playwright__browser_fill_form",
  "mcp__playwright__browser_handle_dialog",
  "mcp__playwright__browser_hover",
  "mcp__playwright__browser_navigate",
  "mcp__playwright__browser_navigate_back",
  "mcp__playwright__browser_network_request",
  "mcp__playwright__browser_network_requests",
  "mcp__playwright__browser_press_key",
  "mcp__playwright__browser_resize",
  "mcp__playwright__browser_select_option",
  "mcp__playwright__browser_snapshot",
  "mcp__playwright__browser_take_screenshot",
  "mcp__playwright__browser_tabs",
  "mcp__playwright__browser_type",
  "mcp__playwright__browser_wait_for"
];

export interface BrowserWorkflowRuntimePolicy {
  skillName: string;
  title?: string;
  sessionKey?: string;
  startUrl?: string;
  postLoginUrl?: string;
  authenticationType?: string;
  authenticationFlow?: string;
  requiresExternalAuth?: boolean;
  runtimeOnly: boolean;
  triggers: string[];
  excludeTriggers: string[];
  forbiddenTools: string[];
  confirmationMode?: string;
}

export function matchingBrowserWorkflowRuntimePolicies(text: string, policies: BrowserWorkflowRuntimePolicy[] = []): BrowserWorkflowRuntimePolicy[] {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return [];
  return policies.filter((policy) => {
    if (!policy.runtimeOnly && !policy.forbiddenTools.some((tool) => tool === "mcp__playwright__browser_*")) return false;
    if (policy.excludeTriggers.some((trigger) => trigger && normalized.includes(trigger.toLowerCase()))) return false;
    return policy.triggers.some((trigger) => trigger && normalized.includes(trigger.toLowerCase()));
  });
}

export function requiresBrowserAgentRuntime(
  text: string,
  policies: BrowserWorkflowRuntimePolicy[] = [],
  governance: BrowserWorkflowGovernanceConfig = defaultBrowserWorkflowGovernance()
): boolean {
  if (governance.enabled === false) return false;
  if (matchingBrowserWorkflowRuntimePolicies(text, policies).length > 0) return true;
  const normalized = text.trim();
  if (!normalized) return false;
  const hasOmsTarget = textHasAny(normalized, ["a.yld365.cn", "赢丽多", "魔介 OMS", "MJ 后台", "新零售商城后台", "OMS"]);
  const hasBackofficeTarget = textHasAny(normalized, governance.genericBackofficeTriggers);
  const hasBrowserIntent = textHasAny(normalized, governance.browserIntentTriggers);
  const hasSensitiveIntent = textHasAny(normalized, governance.sensitiveActionTriggers);
  const hasManualAuthIntent = textHasAny(normalized, governance.manualAuthTriggers);
  if (hasOmsTarget) return true;
  return hasBackofficeTarget && (hasBrowserIntent || hasSensitiveIntent || hasManualAuthIntent);
}

export function defaultBrowserWorkflowGovernance(): BrowserWorkflowGovernanceConfig {
  return {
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
}

function textHasAny(text: string, needles: string[]): boolean {
  const normalized = text.toLowerCase();
  return needles.some((needle) => {
    const value = needle.trim().toLowerCase();
    if (!value) return false;
    if (/^[a-z0-9._-]+$/i.test(value)) return new RegExp(`(^|[^a-z0-9])${escapeRegExp(value)}([^a-z0-9]|$)`, "i").test(text);
    return normalized.includes(value);
  });
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface DefaultPlaywrightMcpOptions {
  workspace: string;
  electronExecutable: string;
  packaged: boolean;
  resourcesPath: string;
  cwd: string;
}

export function defaultPlaywrightMcpServer(options: DefaultPlaywrightMcpOptions): ClaudeMcpServerConfig {
  return {
    type: "stdio",
    command: options.electronExecutable,
    args: [
      playwrightMcpCliPath(options),
      "--headless",
      "--isolated",
      "--browser",
      "chrome",
      "--output-dir",
      path.join(options.workspace, ".playwright"),
      "--output-mode",
      "file"
    ],
    env: {
      ELECTRON_RUN_AS_NODE: "1"
    },
    timeout: 30000
  };
}

function playwrightMcpCliPath(options: Pick<DefaultPlaywrightMcpOptions, "packaged" | "resourcesPath" | "cwd">): string {
  const nodeModulesRoot = options.packaged
    ? path.join(options.resourcesPath, "app.asar", "node_modules")
    : path.join(options.cwd, "node_modules");
  return path.join(nodeModulesRoot, "@playwright", "mcp", "cli.js");
}

export function playwrightHeadlessShellPath(options: Pick<DefaultPlaywrightMcpOptions, "packaged" | "resourcesPath" | "cwd">): string {
  void options;
  return "";
}
