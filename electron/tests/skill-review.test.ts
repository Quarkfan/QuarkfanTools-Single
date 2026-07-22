import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { applySkillReviewFix, reviewSkillWithRules } from "../skill-review.js";
import type { AppConfig } from "../types.js";

const defaultRule = {
  id: "professional-qa-source-attribution",
  title: "专业知识问答来源标注",
  enabled: true,
  rule: "在涉及专业知识问答的 Skill（如皮肤知识）中，SKILL.md 增加引用来源标注指令：要求 Agent 回答时先检索 Skill knowledge/ 目录中的内部知识，再结合外部标准知识，并在回答中明确标注\"内部知识\"与\"外部知识\"的来源区分。内部知识引用需标注具体来源文件和段落，外部知识需标注参考标准或通用来源。"
};

const browserRule = {
  id: "browser-agent-skill-contract",
  title: "浏览器自动化 Skill 结构规范",
  enabled: true,
  rule: "涉及 BROWSER_AGENT_TASK、browser-use、网页后台、OMS、政务查询、客户系统操作或浏览器自主操作的 Skill，必须遵守 docs/browser-agent-skill-architecture.md。"
};

test("reviews professional QA skill and applies source attribution fix", async () => {
  const name = `qft-test-skin-knowledge-${Date.now()}`;
  const root = path.resolve("skills", name);
  try {
    await mkdir(path.join(root, "knowledge"), { recursive: true });
    await writeFile(path.join(root, "SKILL.md"), [
      "---",
      `name: ${name}`,
      "description: 皮肤知识问答 Skill",
      "---",
      "",
      "回答用户的皮肤护理问题。",
      ""
    ].join("\n"));
    await writeFile(path.join(root, "knowledge", "acne.md"), "## 痤疮\n内部资料段落。\n");

    const before = await reviewSkillWithRules(testConfig(), name);
    assert.equal(before.status, "failed");
    assert.equal(before.findings[0]?.ruleId, "professional-qa-source-attribution");
    assert.equal(before.findings[0]?.autoFixAvailable, true);

    const after = await applySkillReviewFix(testConfig(), name, ["professional-qa-source-attribution"]);
    assert.equal(after.status, "passed");
    const content = await readFile(path.join(root, "SKILL.md"), "utf8");
    assert.match(content, /内部知识/);
    assert.match(content, /外部知识/);
    assert.match(content, /knowledge\//);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("reviews browser agent skill contract with deterministic fallback", async () => {
  const name = `qft-test-browser-oms-${Date.now()}`;
  const root = path.resolve("skills", name);
  try {
    await mkdir(path.join(root, "knowledge"), { recursive: true });
    await writeFile(path.join(root, "SKILL.md"), [
      "---",
      `name: ${name}`,
      "description: OMS 后台浏览器自动化 Skill",
      "---",
      "",
      "需要操作 OMS 时输出 BROWSER_AGENT_TASK。",
      ""
    ].join("\n"));

    const before = await reviewSkillWithRules(testConfig([browserRule]), name);
    assert.equal(before.status, "failed");
    assert.equal(before.findings[0]?.ruleId, "browser-agent-skill-contract");
    assert.match(before.findings[0]?.message ?? "", /browser-workflow\.json/);

    await writeFile(path.join(root, "SKILL.md"), [
      "---",
      `name: ${name}`,
      "description: OMS 后台浏览器自动化 Skill",
      "---",
      "",
      "需要操作 OMS 时最终只输出 BROWSER_AGENT_TASK，由 Runtime 执行。",
      "默认 browserMode 必须是 isolated，所有任务使用稳定 sessionKey。",
      "看到扫码、二维码、登录或人工认证时截图等待；用户确认后续跑并复用会话继续原始目标。",
      "提交、保存、删除、修改会员等级、导出等敏感动作必须 Owner 审批确认。",
      "必须设置 maxSteps，出现重复错误、连续无变化或重试达到上限时停止，不要无限循环。",
      "不要在客户侧回复中暴露本机产物目录、截图路径、视频路径或本机文件地址。",
      ""
    ].join("\n"));
    await mkdir(path.join(root, "scripts"), { recursive: true });
    await writeFile(path.join(root, "scripts", "captcha-crop.mjs"), "export default async function run() { return {}; }\n");
    await writeFile(path.join(root, "browser-workflow.json"), JSON.stringify({
      id: name,
      triggers: ["OMS"],
      startUrl: "https://example.com/login",
      postLoginUrl: "https://example.com/welcome",
      defaultBrowserMode: "isolated",
      runtimeOnly: true,
      forbiddenTools: ["mcp__playwright__browser_*"],
      confirmationMode: "runtime-owner-approval",
      sessionKey: "oms:example.com",
      authentication: {
        type: "qr-or-manual",
        flow: "external-wait",
        signals: ["二维码", "扫码"],
        continuePhrases: ["好了", "扫码完成"]
      },
      sensitiveActions: ["保存", "修改会员等级"],
      stopConditions: ["连续 2 次页面无变化时停止"],
      output: { hideLocalPaths: true },
      scripts: [{
        id: "captcha-crop",
        description: "裁剪当前页面验证码区域，供验证码辅助流程使用。",
        runtime: "node",
        entry: "scripts/captcha-crop.mjs",
        permissions: ["read-artifact", "write-artifact", "network-denied"],
        when: ["captcha-assisted"],
        timeoutMs: 10000
      }]
    }, null, 2));

    const after = await reviewSkillWithRules(testConfig([browserRule]), name);
    assert.equal(after.status, "passed");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rejects unsafe browser workflow script declarations", async () => {
  const name = `qft-test-browser-script-${Date.now()}`;
  const root = path.resolve("skills", name);
  try {
    await mkdir(root, { recursive: true });
    await writeFile(path.join(root, "SKILL.md"), [
      "---",
      `name: ${name}`,
      "description: 客户系统浏览器自动化 Skill",
      "---",
      "",
      "需要操作客户系统时最终只输出 BROWSER_AGENT_TASK，由 Runtime 执行。",
      "默认 browserMode 必须是 isolated，所有任务使用稳定 sessionKey。",
      "看到扫码、二维码、登录或人工认证时截图等待；用户确认后续跑并复用会话继续原始目标。",
      "提交、保存、删除、修改会员等级、导出等敏感动作必须 Owner 审批确认。",
      "必须设置 maxSteps，出现重复错误、连续无变化或重试达到上限时停止，不要无限循环。",
      "不要在客户侧回复中暴露本机产物目录、截图路径、视频路径或本机文件地址。",
      ""
    ].join("\n"));
    await writeFile(path.join(root, "browser-workflow.json"), JSON.stringify({
      id: name,
      triggers: ["客户后台"],
      startUrl: "https://example.com/login",
      postLoginUrl: "https://example.com/welcome",
      defaultBrowserMode: "isolated",
      runtimeOnly: true,
      forbiddenTools: ["mcp__playwright__browser_*"],
      confirmationMode: "runtime-owner-approval",
      sessionKey: "customer-console",
      authentication: {
        type: "qr-or-manual",
        flow: "external-wait",
        signals: ["二维码"],
        continuePhrases: ["好了"]
      },
      sensitiveActions: ["保存"],
      stopConditions: ["连续 2 次页面无变化时停止"],
      output: { hideLocalPaths: true },
      scripts: [{
        id: "escape",
        runtime: "shell",
        entry: "../escape.sh",
        permissions: ["network-full"],
        timeoutMs: 120000
      }]
    }, null, 2));

    const result = await reviewSkillWithRules(testConfig([browserRule]), name);
    assert.equal(result.status, "failed");
    assert.match(result.findings[0]?.message ?? "", /scripts\[0\]/);
    assert.match(result.findings[0]?.message ?? "", /runtime 必须为 node 或 python/);
    assert.match(result.findings[0]?.message ?? "", /entry 必须指向 Skill 目录内的 scripts\//);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

function testConfig(skillReviewRules = [defaultRule]): AppConfig {
  return {
    bots: [],
    mcpServers: [],
    ui: { theme: "system" },
    skillMarket: { enabled: false, repositoryUrl: "", branch: "main", token: "" },
    model: {
      providerId: "anthropic",
      providerName: "Claude Compatible",
      baseUrl: "",
      model: "",
      apiKeyEnv: "ANTHROPIC_AUTH_TOKEN",
      apiKey: "",
      multimodalEnabled: true,
      providers: [{
        id: "anthropic",
        name: "Claude Compatible",
        baseUrl: "",
        model: "",
        apiKeyEnv: "ANTHROPIC_AUTH_TOKEN",
        apiKey: "",
        multimodalEnabled: true,
        enabled: true
      }],
      strategy: { mode: "round-robin", failoverOnFailure: false }
    },
    runtime: {
      sandbox: "workspace-write",
      approvalPolicy: "never",
      maxConcurrentTasks: 2,
      maxAgentTurns: 60,
      customAppArtifacts: { autoCleanup: false, retentionDays: 7 },
      customAppReplyProcessing: {
        mode: "raw",
        prompt: "",
        maxInputChars: 12000
      },
      skillReviewRules
    }
  };
}
