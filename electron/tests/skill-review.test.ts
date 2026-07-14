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

function testConfig(): AppConfig {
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
      skillReviewRules: [defaultRule]
    }
  };
}
