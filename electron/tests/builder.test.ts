import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { applyBuilderConfigDraft, builderState, createBrowserSkillDraft, createConfigDraftFromText, createSkillRevisionDraft, readBuilderDraft, runAuthExplorationLoop } from "../builder.js";
import { importSkillFolderWithStrategy } from "../skills.js";
import type { AppConfig } from "../types.js";

function config(): AppConfig {
  return {
    bots: [{
      id: "bot-1",
      name: "测试 Bot",
      enabled: true,
      provider: "lark",
      cliPath: "",
      profile: "",
      appId: "cli_test",
      appSecret: "secret",
      receiveIdentity: "bot",
      replyIdentity: "bot",
      eventTypes: ["im.message.receive_v1"],
      skillNames: ["yld365-oms-assistant"],
      capabilityRefs: [],
      commandBindings: [],
      scheduledTasks: [],
      pendingReaction: "OnIt",
      ownerOpenId: ""
    }],
    mcpServers: [],
    ui: { theme: "system" },
    skillMarket: { enabled: false, repositoryUrl: "", branch: "main", token: "" },
    model: {
      providerId: "openai",
      providerName: "OpenAI Compatible",
      baseUrl: "https://api.example/v1",
      model: "gpt-builder",
      apiKeyEnv: "OPENAI_API_KEY",
      apiKey: "key",
      compatibilityMode: "openai",
      multimodalEnabled: true,
      providers: [{
        id: "openai",
        name: "OpenAI Compatible",
        baseUrl: "https://api.example/v1",
        model: "gpt-builder",
        apiKeyEnv: "OPENAI_API_KEY",
        apiKey: "key",
        compatibilityMode: "openai",
        multimodalEnabled: true,
        enabled: true
      }],
      strategy: { mode: "round-robin", failoverOnFailure: false }
    },
    runtime: { sandbox: "workspace-write", approvalPolicy: "never", maxConcurrentTasks: 2, maxAgentTurns: 60 }
  };
}

async function withTempProject<T>(fn: (root: string) => Promise<T>): Promise<T> {
  const root = await mkdtemp(path.join(os.tmpdir(), "qft-builder-"));
  const previous = process.cwd();
  process.chdir(root);
  try {
    return await fn(root);
  } finally {
    process.chdir(previous);
    await rm(root, { recursive: true, force: true });
  }
}

test("creates Browser Workflow Kit skill draft files", async () => {
  await withTempProject(async (root) => {
    const draft = await createBrowserSkillDraft({
      name: "示例后台助手",
      startUrl: "https://admin.example.com/login",
      systemType: "客户后台",
      authFlow: "captcha-assisted",
      authType: "username-password-captcha",
      goals: ["查询订单状态"],
      triggers: ["示例后台"],
      allowManagedBrowser: true,
      allowUserChrome: false
    });

    assert.equal(draft.kind, "browser-skill");
    const workflow = draft.workflow as { authentication?: { flow?: string }; browserMode?: { default?: string } };
    assert.equal(workflow.authentication?.flow, "captcha-assisted");
    assert.equal(workflow.browserMode?.default, "isolated");
    assert.match(await readFile(path.join(root, "builder", "drafts", draft.id, "SKILL.md"), "utf8"), /默认必须使用 `isolated`/);
    assert.match(await readFile(path.join(root, "builder", "drafts", draft.id, "browser-workflow.json"), "utf8"), /captcha-assisted/);
    const state = await builderState();
    assert.equal(state.drafts.length, 1);
    assert.equal(state.drafts[0]?.id, draft.id);
  });
});

test("plans auth exploration without misclassifying headless support", async () => {
  await withTempProject(async () => {
    const draft = await createBrowserSkillDraft({
      name: "扫码后台助手",
      startUrl: "https://oms.example.com/login",
      authFlow: "external-wait",
      authType: "qr-or-manual",
      allowManagedBrowser: true
    });
    const report = await runAuthExplorationLoop(config(), {
      draftId: draft.id,
      execute: false,
      allowManagedBrowser: true,
      credentialsMode: "manual"
    });

    assert.equal(report.assessment.headlessSupported, null);
    assert.equal(report.assessment.recommendedMode, "isolated");
    assert.equal(report.assessment.requiresVisibleBrowser, false);
    assert.equal(report.attempts.length, 2);
    assert.deepEqual(report.attempts.map((attempt) => attempt.status), ["planned", "planned"]);
    const updated = await readBuilderDraft(draft.id);
    assert.equal(updated.kind, "browser-skill");
    assert.equal(updated.authExploration?.assessment.headlessSupported, null);
  });
});

test("applies conversational config draft for oauth scopes and commands", async () => {
  await withTempProject(async () => {
    const draft = await createConfigDraftFromText(
      config(),
      "给测试 Bot 增加 base:record:read，并创建 /oms 命令调用 yld365-oms-assistant"
    );

    assert.equal(draft.kind, "config");
    assert.equal(draft.changes.length, 2);
    const next = await applyBuilderConfigDraft(config(), draft.id);
    const bot = next.bots[0];
    assert.ok(bot.oauthScopes?.includes("base:record:read"));
    assert.ok(bot.skillNames.includes("yld365-oms-assistant"));
    assert.equal(bot.commandBindings?.[0]?.name, "oms");
    assert.equal(bot.commandBindings?.[0]?.target.type, "capability");
  });
});

test("creates revision draft from an existing browser skill", async () => {
  await withTempProject(async (root) => {
    const skillRoot = path.join(root, "skills", "sample-browser");
    await mkdir(skillRoot, { recursive: true });
    await writeFile(path.join(skillRoot, "SKILL.md"), [
      "---",
      "name: 示例浏览器助手",
      "description: 示例已有能力",
      "---",
      "",
      "# 示例浏览器助手",
      ""
    ].join("\n"));
    await writeFile(path.join(skillRoot, "browser-workflow.json"), JSON.stringify({
      id: "sample-browser",
      sessionKey: "sample-browser",
      entry: { startUrl: "https://admin.example.com/login" },
      authentication: { type: "credential-login", flow: "credential-login" },
      triggers: ["示例后台"],
      sensitiveActions: ["提交"]
    }, null, 2));

    const draft = await createSkillRevisionDraft("示例浏览器助手", "增加触发词：「订单查询」，敏感动作：「导出客户数据」，认证改成验证码登录", { target: "browser-workflow" });

    assert.equal(draft.kind, "browser-skill");
    assert.equal(draft.skillName, "示例浏览器助手");
    const skillFile = draft.files.find((file) => file.path === "SKILL.md");
    assert.doesNotMatch(skillFile?.content ?? "", /能力工厂修改记录/);
    const workflowFile = draft.files.find((file) => file.path === "browser-workflow.json");
    const workflow = JSON.parse(workflowFile?.content ?? "{}") as { authentication?: { flow?: string }; triggers?: string[]; sensitiveActions?: string[] };
    assert.equal(workflow.authentication?.flow, "captcha-assisted");
    assert.ok(workflow.triggers?.includes("订单查询"));
    assert.ok(workflow.sensitiveActions?.includes("导出客户数据"));
  });
});

test("creates skill instruction revision without mutating browser workflow", async () => {
  await withTempProject(async (root) => {
    const skillRoot = path.join(root, "skills", "sample-browser");
    await mkdir(skillRoot, { recursive: true });
    await writeFile(path.join(skillRoot, "SKILL.md"), [
      "---",
      "name: 示例浏览器助手",
      "description: 示例已有能力",
      "---",
      "",
      "# 示例浏览器助手",
      ""
    ].join("\n"));
    const workflowContent = JSON.stringify({
      id: "sample-browser",
      sessionKey: "sample-browser",
      entry: { startUrl: "https://admin.example.com/login" },
      authentication: { type: "credential-login", flow: "credential-login" },
      triggers: ["示例后台"],
      sensitiveActions: ["提交"]
    }, null, 2);
    await writeFile(path.join(skillRoot, "browser-workflow.json"), workflowContent);

    const draft = await createSkillRevisionDraft("示例浏览器助手", "补充回答时必须说明适用边界", { target: "skill" });

    assert.equal(draft.kind, "skill");
    assert.equal(draft.skillName, "示例浏览器助手");
    assert.match(draft.files.find((file) => file.path === "SKILL.md")?.content ?? "", /补充回答时必须说明适用边界/);
    assert.equal(draft.files.find((file) => file.path === "browser-workflow.json")?.content, workflowContent);
    assert.match(draft.files.find((file) => file.path === "references/builder-revisions.md")?.content ?? "", /Skill 指令层/);
  });
});

test("creates revision draft from an externally imported local skill", async () => {
  await withTempProject(async (root) => {
    const externalRoot = path.join(root, "external-source", "external-qa");
    await mkdir(path.join(externalRoot, "knowledge"), { recursive: true });
    await writeFile(path.join(externalRoot, "SKILL.md"), [
      "---",
      "name: 外部导入问答助手",
      "description: 从外部目录导入的能力",
      "---",
      "",
      "# 外部导入问答助手",
      ""
    ].join("\n"));
    await writeFile(path.join(externalRoot, "knowledge", "rules.md"), "# 规则\n\n- 旧规则\n");
    await importSkillFolderWithStrategy(externalRoot, "overwrite");

    const draft = await createSkillRevisionDraft("外部导入问答助手", "补充回答时必须说明适用边界");

    assert.equal(draft.kind, "skill");
    assert.equal(draft.skillName, "外部导入问答助手");
    assert.match(draft.summary, /local Skill/);
    assert.match(draft.files.find((file) => file.path === "SKILL.md")?.content ?? "", /补充回答时必须说明适用边界/);
    assert.match(draft.files.find((file) => file.path === "knowledge/rules.md")?.content ?? "", /旧规则/);
  });
});
