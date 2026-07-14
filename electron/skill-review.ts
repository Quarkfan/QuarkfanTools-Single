import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { discoverSkills } from "./skills.js";
import type { AppConfig, SkillReviewFinding, SkillReviewResult, SkillReviewRule, SkillSummary } from "./types.js";

const PROFESSIONAL_QA_RULE_ID = "professional-qa-source-attribution";

const SOURCE_ATTRIBUTION_SECTION = [
  "## 专业知识问答来源标注",
  "",
  "当问题涉及专业知识问答时，回答前必须先检索本 Skill 的 `knowledge/` 目录中的内部知识，再结合外部标准知识或通用专业来源进行核对。最终回答必须明确区分：",
  "",
  "- **内部知识**：标注来自 `knowledge/` 的具体文件名和段落或小节。",
  "- **外部知识**：标注参考的外部标准、指南、共识或通用来源类型。",
  "",
  "如果内部知识与外部知识不一致，必须说明差异，并优先提示不确定性和需要人工确认的部分。"
].join("\n");

export async function reviewSkillWithRules(config: AppConfig, skillName: string): Promise<SkillReviewResult> {
  const skill = await findSkill(skillName);
  const rules = enabledSkillReviewRules(config);
  const reviewedAt = new Date().toISOString();
  if (rules.length === 0) {
    return {
      skillName: skill.name,
      reviewedAt,
      status: "passed",
      summary: "当前没有启用的 Skill 校验规则。",
      findings: []
    };
  }
  const content = await readFile(skill.path, "utf8");
  const files = await skillFileList(path.dirname(skill.path), path.dirname(skill.path));
  const prompt = buildSkillReviewPrompt(skill, content, files, rules);
  let modelResult: SkillReviewResult | null = null;
  let raw = "";
  try {
    const { runTextModel } = await import("./claude.js");
    raw = await runTextModel(config, prompt);
    modelResult = parseModelReview(raw, skill.name, reviewedAt, rules);
  } catch (error) {
    raw = `MODEL_REVIEW_UNAVAILABLE: ${error instanceof Error ? error.message : String(error)}`;
  }
  const findings = mergeFindings(modelResult?.findings ?? [], deterministicFindings(skill, content, files, rules));
  const status = findings.some((finding) => finding.status === "failed")
    ? "failed"
    : findings.some((finding) => finding.status === "needs-review") ? "needs-review" : "passed";
  return {
    skillName: skill.name,
    reviewedAt,
    status,
    summary: modelResult?.summary || reviewSummary(status),
    findings,
    raw
  };
}

export async function applySkillReviewFix(config: AppConfig, skillName: string, ruleIds?: string[]): Promise<SkillReviewResult> {
  const skill = await findSkill(skillName);
  if (skill.source !== "local") throw new Error("只能一键修改本地导入的 Skill；内置或市场 Skill 请先复制到本地后再改。");
  const requested = new Set(ruleIds?.length ? ruleIds : enabledSkillReviewRules(config).map((rule) => rule.id));
  const content = await readFile(skill.path, "utf8");
  let next = content;
  if (requested.has(PROFESSIONAL_QA_RULE_ID) && !hasSourceAttributionInstruction(content)) {
    next = `${content.replace(/\s+$/g, "")}\n\n${SOURCE_ATTRIBUTION_SECTION}\n`;
  }
  if (next !== content) await writeFile(skill.path, next, "utf8");
  return reviewSkillWithRules(config, skillName);
}

export function enabledSkillReviewRules(config: AppConfig): SkillReviewRule[] {
  return (config.runtime.skillReviewRules ?? []).filter((rule) => rule.enabled && rule.rule.trim());
}

export function buildSkillReviewPrompt(skill: SkillSummary, skillMd: string, files: string[], rules: SkillReviewRule[]): string {
  return [
    "你是 QuarkfanTools Runtime 内核中的 Skill 规则评审 session。请只评审给定 Skill 是否符合自然语言规则，不要执行工具，不要改写文件。",
    "请输出严格 JSON，不要 Markdown 代码块。JSON 结构：",
    "{\"summary\":\"一句话总结\",\"findings\":[{\"ruleId\":\"规则ID\",\"status\":\"passed|failed|needs-review\",\"message\":\"评审说明\",\"suggestedPatch\":\"可选，一键修改建议\",\"autoFixAvailable\":true/false}]}",
    "",
    `Skill: ${skill.name}`,
    `Description: ${skill.description || "未提供"}`,
    `Source: ${skill.source}`,
    `Files:\n${files.slice(0, 120).map((file) => `- ${file}`).join("\n") || "- 无"}`,
    "",
    "Rules:",
    ...rules.map((rule) => `- ${rule.id} / ${rule.title}: ${rule.rule}`),
    "",
    "SKILL.md:",
    skillMd.slice(0, 30000)
  ].join("\n");
}

function deterministicFindings(skill: SkillSummary, content: string, files: string[], rules: SkillReviewRule[]): SkillReviewFinding[] {
  return rules.map((rule) => {
    if (rule.id !== PROFESSIONAL_QA_RULE_ID) {
      return {
        ruleId: rule.id,
        ruleTitle: rule.title,
        status: "needs-review",
        message: "该自然语言规则需要模型评审；本地规则引擎没有专用判断器。",
        autoFixAvailable: false
      };
    }
    const likelyProfessionalQa = isLikelyProfessionalQaSkill(skill, content, files);
    if (!likelyProfessionalQa) {
      return {
        ruleId: rule.id,
        ruleTitle: rule.title,
        status: "passed",
        message: "未识别为明显专业知识问答 Skill；默认规则不强制修改。",
        autoFixAvailable: false
      };
    }
    if (hasSourceAttributionInstruction(content)) {
      return {
        ruleId: rule.id,
        ruleTitle: rule.title,
        status: "passed",
        message: "已包含内部知识与外部知识来源标注要求。",
        autoFixAvailable: false
      };
    }
    return {
      ruleId: rule.id,
      ruleTitle: rule.title,
      status: "failed",
      message: "该 Skill 看起来涉及专业知识问答，但 SKILL.md 未明确要求区分内部知识和外部知识来源。",
      suggestedPatch: SOURCE_ATTRIBUTION_SECTION,
      autoFixAvailable: true
    };
  });
}

function mergeFindings(modelFindings: SkillReviewFinding[], localFindings: SkillReviewFinding[]): SkillReviewFinding[] {
  const result = new Map<string, SkillReviewFinding>();
  for (const finding of modelFindings) result.set(finding.ruleId, finding);
  for (const finding of localFindings) {
    const existing = result.get(finding.ruleId);
    if (!existing || severity(finding.status) > severity(existing.status) || finding.autoFixAvailable) {
      result.set(finding.ruleId, finding);
    }
  }
  return [...result.values()];
}

function parseModelReview(raw: string, skillName: string, reviewedAt: string, rules: SkillReviewRule[]): SkillReviewResult | null {
  const jsonText = extractJson(raw);
  if (!jsonText) return null;
  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    const findingsRaw = Array.isArray(parsed.findings) ? parsed.findings : [];
    const ruleTitles = new Map(rules.map((rule) => [rule.id, rule.title]));
    const findings: SkillReviewFinding[] = findingsRaw
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item))
      .map((item) => {
        const ruleId = String(item.ruleId ?? "").trim();
        const status = normalizeStatus(item.status);
        return {
          ruleId,
          ruleTitle: String(item.ruleTitle ?? ruleTitles.get(ruleId) ?? ruleId),
          status,
          message: String(item.message ?? "").trim() || "模型未提供说明。",
          suggestedPatch: typeof item.suggestedPatch === "string" ? item.suggestedPatch : undefined,
          autoFixAvailable: item.autoFixAvailable === true
        };
      })
      .filter((finding) => finding.ruleId);
    const status = findings.some((finding) => finding.status === "failed")
      ? "failed"
      : findings.some((finding) => finding.status === "needs-review") ? "needs-review" : "passed";
    return {
      skillName,
      reviewedAt,
      status,
      summary: String(parsed.summary ?? "").trim() || reviewSummary(status),
      findings,
      raw
    };
  } catch {
    return null;
  }
}

function extractJson(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) return trimmed;
  const match = trimmed.match(/\{[\s\S]*\}/);
  return match?.[0] ?? null;
}

function normalizeStatus(value: unknown): SkillReviewFinding["status"] {
  return value === "passed" || value === "failed" || value === "needs-review" ? value : "needs-review";
}

function severity(status: SkillReviewFinding["status"]): number {
  return status === "failed" ? 2 : status === "needs-review" ? 1 : 0;
}

function reviewSummary(status: SkillReviewResult["status"]): string {
  if (status === "passed") return "Skill 已通过当前启用规则。";
  if (status === "failed") return "Skill 存在不符合当前规则的内容。";
  return "Skill 需要进一步人工确认。";
}

function isLikelyProfessionalQaSkill(skill: SkillSummary, content: string, files: string[]): boolean {
  const text = `${skill.name} ${skill.description} ${content} ${files.join(" ")}`.toLowerCase();
  return /专业|医学|医疗|皮肤|药|法律|财务|税务|健康|诊断|治疗|问答|knowledge\//i.test(text);
}

function hasSourceAttributionInstruction(content: string): boolean {
  return /内部知识/.test(content)
    && /外部知识/.test(content)
    && /(来源文件|具体来源|knowledge\/|段落|小节)/i.test(content)
    && /(标准|指南|共识|通用来源|参考)/.test(content);
}

async function findSkill(skillName: string): Promise<SkillSummary> {
  const skill = (await discoverSkills()).find((item) => item.name === skillName);
  if (!skill) throw new Error("Skill 不存在");
  return skill;
}

async function skillFileList(root: string, current: string): Promise<string[]> {
  const result: string[] = [];
  for (const entry of await readdir(current, { withFileTypes: true }).catch(() => [])) {
    if (entry.name === ".git") continue;
    const target = path.join(current, entry.name);
    if (entry.isDirectory()) result.push(...await skillFileList(root, target));
    else result.push(path.relative(root, target));
    if (result.length >= 200) break;
  }
  return result;
}
