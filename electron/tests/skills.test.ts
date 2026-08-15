import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { analyzeSkillImport, discoverSkills, importSkillFolderWithStrategy } from "../skills.js";

test("discovers built-in video tools skill", async () => {
  const skills = await discoverSkills();
  const videoTools = skills.find((skill) => skill.name === "video-tools");
  assert.equal(videoTools?.source, "builtin");
  assert.match(videoTools?.description ?? "", /video/i);
});

test("discovers built-in nmpa cosmetics search skill", async () => {
  const skills = await discoverSkills();
  const nmpa = skills.find((skill) => skill.name === "nmpa-cosmetics-search");
  assert.ok(nmpa);
  assert.match(nmpa.description, /国家药监局|化妆品/);
  assert.match(nmpa.description, /不要用于 OMS|OMS/);
  const skillText = await readFile(path.resolve("builtin-skills/nmpa-cosmetics-search/SKILL.md"), "utf8");
  assert.match(skillText, /触发边界/);
  assert.match(skillText, /OMS、ERP、CRM/);
  assert.match(skillText, /browser-tools/);
  assert.match(skillText, /没有明确.*药监局.*备案.*标签样稿/s);
  assert.match(skillText, /产品标签样稿/);
  assert.match(skillText, /knowledge\/|知识库/);
  assert.match(skillText, /完整产品名称/);
  assert.match(skillText, /mojie-product-source\.md/);
  assert.match(skillText, /applink\.feishu\.cn\/client\/message\/link\/open/);
  assert.match(skillText, /魔介玻色因.*简称|简称.*魔介玻色因/s);
  assert.match(skillText, /不能用简称|不能直接用简称/);
  assert.match(skillText, /search-result\.html/);
  assert.match(skillText, /home-index\.html#category=hzp/);
  assert.match(skillText, /高级搜索页.*跳到药品类目/s);
  assert.match(skillText, /hzpba\.nmpa\.gov\.cn\/gccx/);
  assert.match(skillText, /产品名称、备案编号、备案人企业名称/);
  assert.match(skillText, /最多尝试 3/);
  assert.match(skillText, /连续 2 次/);
  assert.match(skillText, /页面刷新或重绘/);
  assert.match(skillText, /等待页面稳定 2-5 秒/);
  assert.match(skillText, /PageDown|鼠标滚轮/);
  assert.match(skillText, /单标签页|一个浏览器标签页/);
  assert.match(skillText, /页面刷新最多 1 次/);
  assert.match(skillText, /验证码/);
  assert.match(skillText, /多模态大模型/);
  assert.match(skillText, /标签样稿最重要/);
  assert.match(skillText, /类别.*搜索框.*放大镜/s);
  assert.match(skillText, /introJs|浮窗|遮罩/);
  assert.match(skillText, /managed-browser/);
  assert.match(skillText, /不能在只看到入口页后结束任务/);
  const mojieKnowledge = await readFile(path.resolve("builtin-skills/nmpa-cosmetics-search/knowledge/mojie-product-source.md"), "utf8");
  assert.match(mojieKnowledge, /AmojsraPgEvlalndIxdCTSQ/);
  assert.match(mojieKnowledge, /完整产品名称/);
  assert.match(mojieKnowledge, /备案编号/);
  assert.match(mojieKnowledge, /备案人企业名称/);
});

test("discovers built-in yld365 oms assistant skill", async () => {
  const skills = await discoverSkills();
  const oms = skills.find((skill) => skill.name === "yld365-oms-assistant");
  assert.ok(oms);
  assert.equal(oms.source, "builtin");
  assert.equal(oms.hasBrowserWorkflow, true);
  assert.match(oms.description, /OMS|a\.yld365\.cn|扫码/);
  const skillText = await readFile(path.resolve("builtin-skills/yld365-oms-assistant/SKILL.md"), "utf8");
  assert.match(skillText, /https:\/\/a\.yld365\.cn\/login\/login/);
  assert.match(skillText, /https:\/\/a\.yld365\.cn\/welcome/);
  assert.match(skillText, /二维码/);
  assert.match(skillText, /好了|已登录|认证成功/);
  assert.match(skillText, /超时了|二维码过期/);
  assert.match(skillText, /左侧.*菜单.*右侧.*页面/s);
  assert.match(skillText, /knowledge\//);
  assert.match(skillText, /browserMode":"isolated/);
  assert.match(skillText, /用户明确要求.*managed-browser/s);
  assert.match(skillText, /Owner/);
  assert.match(skillText, /操作过程视频/);
  const workflow = JSON.parse(await readFile(path.resolve("builtin-skills/yld365-oms-assistant/browser-workflow.json"), "utf8"));
  assert.equal(workflow.authentication.type, "qr-or-manual");
  assert.equal(workflow.authentication.flow, "external-wait");
  assert.equal(workflow.keepAliveForAuth, true);
  const menuReference = await readFile(path.resolve("builtin-skills/yld365-oms-assistant/knowledge/menu-structure-reference.md"), "utf8");
  assert.match(menuReference, /a\.yld365\.cn\/welcome/);
  assert.match(menuReference, /实际页面.*为准/);
  assert.match(menuReference, /会员|订单|商品|权限/);
});

test("discovers built-in yld365 mobiao assistant skill", async () => {
  const skills = await discoverSkills();
  const mobiao = skills.find((skill) => skill.name === "yld365-mobiao-assistant");
  assert.ok(mobiao);
  assert.equal(mobiao.source, "builtin");
  assert.equal(mobiao.hasBrowserWorkflow, true);
  assert.match(mobiao.description, /魔表|魔介魔数据|f-admin\.yld365\.cn/);
  const skillText = await readFile(path.resolve("builtin-skills/yld365-mobiao-assistant/SKILL.md"), "utf8");
  assert.match(skillText, /https:\/\/f-admin\.yld365\.cn\/login/);
  assert.match(skillText, /魔表/);
  assert.match(skillText, /魔介魔数据/);
  assert.match(skillText, /在线表单管理系统/);
  assert.match(skillText, /用户名.*密码/s);
  assert.match(skillText, /只用于本次/);
  assert.match(skillText, /验证码/);
  assert.match(skillText, /不要单独访问验证码图片地址/);
  assert.match(skillText, /不要刷新页面来取验证码/);
  assert.match(skillText, /最多尝试 3 次/);
  assert.match(skillText, /browserMode":"isolated/);
  assert.match(skillText, /用户没有明确要求可见浏览器.*绝对不要输出/s);
  assert.match(skillText, /yld365-oms-assistant/);
  assert.match(skillText, /Owner/);
  assert.match(skillText, /sendSummaryVideo":false/);
  assert.match(skillText, /不要主动要求 Runtime 发送操作过程视频/);
  const workflow = JSON.parse(await readFile(path.resolve("builtin-skills/yld365-mobiao-assistant/browser-workflow.json"), "utf8"));
  assert.equal(workflow.defaultBrowserMode, "isolated");
  assert.equal(workflow.sessionKey, "yld365-mobiao");
  assert.equal(workflow.sessionIdentity.type, "business-workbench");
  assert.equal(workflow.authentication.type, "username-password-captcha");
  assert.equal(workflow.authentication.flow, "captcha-assisted");
  assert.ok(workflow.triggers.includes("魔表"));
  assert.ok(workflow.excludeTriggers.includes("a.yld365.cn"));
  assert.equal(workflow.output.sendSummaryVideo, false);
  assert.equal(workflow.output.hideLocalPaths, true);
});

test("resolves local skill import conflicts by keeping or overwriting", async () => {
  const unique = `qft-test-skill-${Date.now()}`;
  const sourceRoot = await mkdir(path.join(os.tmpdir(), `${unique}-source`), { recursive: true }).then(() => path.join(os.tmpdir(), `${unique}-source`));
  const newRoot = await mkdir(path.join(os.tmpdir(), `${unique}-new`), { recursive: true }).then(() => path.join(os.tmpdir(), `${unique}-new`));
  const targetRoot = path.resolve("skills", path.basename(sourceRoot));
  try {
    await writeSkill(sourceRoot, unique, "old version");
    await writeSkill(newRoot, unique, "new version");
    await importSkillFolderWithStrategy(sourceRoot, "overwrite");

    const conflict = await analyzeSkillImport(newRoot);
    assert.equal(conflict.hasConflict, true);
    assert.equal(conflict.reason, "same-name");

    const kept = await importSkillFolderWithStrategy(newRoot, "keep");
    assert.equal(path.resolve(kept), path.resolve(targetRoot));
    assert.match(await readFile(path.join(targetRoot, "SKILL.md"), "utf8"), /old version/);

    await importSkillFolderWithStrategy(newRoot, "overwrite");
    assert.match(await readFile(path.join(targetRoot, "SKILL.md"), "utf8"), /new version/);
  } finally {
    await Promise.all([
      rm(sourceRoot, { recursive: true, force: true }),
      rm(newRoot, { recursive: true, force: true }),
      rm(targetRoot, { recursive: true, force: true })
    ]);
  }
});

async function writeSkill(root: string, name: string, body: string): Promise<void> {
  await mkdir(root, { recursive: true });
  await writeFile(path.join(root, "SKILL.md"), [
    "---",
    `name: ${name}`,
    "description: test skill",
    "---",
    "",
    body,
    ""
  ].join("\n"));
}
