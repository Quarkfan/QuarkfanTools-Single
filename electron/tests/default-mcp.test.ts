import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { DEFAULT_PLAYWRIGHT_ALLOWED_TOOLS, defaultPlaywrightMcpServer, matchingBrowserWorkflowRuntimePolicies, playwrightHeadlessShellPath, requiresBrowserAgentRuntime } from "../default-mcp.js";

test("builds default Playwright MCP server with isolated headless fallback Chrome", () => {
  const workspace = path.join(process.cwd(), "tmp-workspace");
  const server = defaultPlaywrightMcpServer({
    workspace,
    electronExecutable: "/Applications/QuarkfanTools.app/Contents/MacOS/QuarkfanTools",
    packaged: true,
    resourcesPath: "/Applications/QuarkfanTools.app/Contents/Resources",
    cwd: "/repo"
  });

  assert.equal(server.type, "stdio");
  assert.equal(server.command, "/Applications/QuarkfanTools.app/Contents/MacOS/QuarkfanTools");
  assert.deepEqual(server.env, { ELECTRON_RUN_AS_NODE: "1" });
  assert.ok(server.args?.[0]?.endsWith(path.join("app.asar", "node_modules", "@playwright", "mcp", "cli.js")));
  assert.ok(server.args?.includes("--headless"));
  assert.ok(server.args?.includes("--isolated"));
  assert.deepEqual(server.args?.slice(server.args.indexOf("--browser"), server.args.indexOf("--browser") + 2), ["--browser", "chrome"]);
  assert.deepEqual(server.args?.slice(server.args.indexOf("--output-dir"), server.args.indexOf("--output-dir") + 2), ["--output-dir", path.join(workspace, ".playwright")]);
});

test("ignores legacy bundled Playwright headless shell when available", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "qft-playwright-runtime-"));
  const shell = path.join(root, "runtime", "playwright", process.arch, "chromium_headless_shell-1229", "chrome-headless-shell-mac-arm64", "chrome-headless-shell");
  await mkdir(path.dirname(shell), { recursive: true });
  await writeFile(shell, "");

  assert.equal(playwrightHeadlessShellPath({ packaged: true, resourcesPath: root, cwd: "/repo" }), "");
  const server = defaultPlaywrightMcpServer({
    workspace: path.join(root, "workspace"),
    electronExecutable: "/Applications/QuarkfanTools.app/Contents/MacOS/QuarkfanTools",
    packaged: true,
    resourcesPath: root,
    cwd: "/repo"
  }) as { args?: string[] };
  assert.ok(!server.args?.includes("--executable-path"));
  assert.deepEqual(server.args?.slice(server.args.indexOf("--browser"), server.args.indexOf("--browser") + 2), ["--browser", "chrome"]);
});

test("allows core Playwright browser MCP tools", () => {
  assert.ok(DEFAULT_PLAYWRIGHT_ALLOWED_TOOLS.includes("mcp__playwright__browser_navigate"));
  assert.ok(DEFAULT_PLAYWRIGHT_ALLOWED_TOOLS.includes("mcp__playwright__browser_snapshot"));
  assert.ok(DEFAULT_PLAYWRIGHT_ALLOWED_TOOLS.includes("mcp__playwright__browser_take_screenshot"));
});

test("routes OMS and sensitive backoffice browser work to Browser Agent Runtime", () => {
  assert.equal(requiresBrowserAgentRuntime("操作oms系统，把手机号16621041826的账号 操作会员调整 变更级别为大区"), true);
  assert.equal(requiresBrowserAgentRuntime("访问 https://a.yld365.cn/login/login 并等待扫码"), true);
  assert.equal(requiresBrowserAgentRuntime("打开客户后台查询订单并截图"), true);
  assert.equal(requiresBrowserAgentRuntime("打开普通官网看一下首页文案"), false);
});

test("routes future browser workflow skills by declarative runtime-only policy", () => {
  const policies = [{
    skillName: "customer-crm-assistant",
    title: "客户 CRM 后台",
    runtimeOnly: true,
    triggers: ["客户 CRM", "crm.example.com"],
    excludeTriggers: ["普通网页"],
    forbiddenTools: ["mcp__playwright__browser_*"],
    confirmationMode: "runtime-owner-approval"
  }];
  assert.equal(requiresBrowserAgentRuntime("打开客户 CRM 查询会员等级", policies), true);
  assert.equal(matchingBrowserWorkflowRuntimePolicies("访问 crm.example.com 执行只读检查", policies)[0]?.skillName, "customer-crm-assistant");
  assert.equal(requiresBrowserAgentRuntime("打开普通官网看一下首页文案", policies), false);
});

test("routes generic browser work with configurable governance triggers", () => {
  const governance = {
    enabled: true,
    defaultRuntimeOnly: true,
    defaultForbiddenTools: ["mcp__playwright__browser_*"],
    defaultConfirmationMode: "runtime-owner-approval",
    genericBackofficeTriggers: ["业务中台"],
    browserIntentTriggers: ["巡检"],
    manualAuthTriggers: ["短信验证码"],
    sensitiveActionTriggers: ["冻结账户"]
  };
  assert.equal(requiresBrowserAgentRuntime("进入业务中台做巡检", [], governance), true);
  assert.equal(requiresBrowserAgentRuntime("进入业务中台等待短信验证码", [], governance), true);
  assert.equal(requiresBrowserAgentRuntime("进入业务中台冻结账户", [], governance), true);
  assert.equal(requiresBrowserAgentRuntime("进入业务中台看看介绍", [], governance), false);
  assert.equal(requiresBrowserAgentRuntime("进入业务中台做巡检", [], { ...governance, enabled: false }), false);
});
