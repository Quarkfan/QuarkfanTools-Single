import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { defaultConfigPath, localConfigPath } from "./paths.js";
import { mergeConfig, type LegacyConfig } from "./config-merge.js";
import type { AppConfig } from "./types.js";

export const FULL_CONFIG_EXPORT_FORMAT = "quarkfantools.full-config.v1";

export interface FullConfigExportBundle {
  format: typeof FULL_CONFIG_EXPORT_FORMAT;
  exportedAt: string;
  appVersion: string;
  warnings: string[];
  includes: string[];
  excludes: string[];
  config: AppConfig;
}

export const FULL_CONFIG_EXPORT_WARNINGS = [
  "该文件不做脱敏，会包含 MODEL PROVIDER API Key、飞书 App Secret、企业微信 Bot Secret、Skill 市场 Token、MCP 环境变量等配置中的敏感值。",
  "任何拿到该文件的人，都可能复现你的机器人配置、消耗你的模型额度，或在凭据仍有效时连接对应 IM / MCP / Skill 市场服务。",
  "该文件还会包含 Bot ID、chat_id、Owner open_id、投递路由、命令、定时任务、能力授权和本地路径，可能暴露组织结构、群聊标识和内部使用方式。",
  "请只通过可信渠道发给明确可信的支持人员；不要发到公开群、共享网盘、工单附件或未经授权的人。排查完成后应删除该文件，必要时轮换相关密钥。"
];

export const FULL_CONFIG_EXPORT_INCLUDES = [
  "config/local.json 归一化后的完整配置",
  "MODEL PROVIDER、Bot、飞书/企业微信历史配置、连接器、投递路由、Skill 市场、MCP、命令、定时任务定义和能力授权配置",
  "界面主题、Runtime 并发/Agent 步数、自定义应用产物保留和自定义应用回复后处理配置",
  "配置文件中保存的明文密钥、Secret、Token 和环境变量值"
];

export const FULL_CONFIG_EXPORT_EXCLUDES = [
  "飞书用户态 OAuth 状态、lark-cli HOME、Keychain 降级密钥和 Bot 运行状态",
  "会话上下文、workspace、附件、文件缓存、日志、Skill/自定义应用/套件目录内容",
  "macOS 钥匙串或其他系统级凭据"
];

export function buildFullConfigExportBundle(config: AppConfig, appVersion: string, exportedAt = new Date().toISOString()): FullConfigExportBundle {
  return {
    format: FULL_CONFIG_EXPORT_FORMAT,
    exportedAt,
    appVersion,
    warnings: FULL_CONFIG_EXPORT_WARNINGS,
    includes: FULL_CONFIG_EXPORT_INCLUDES,
    excludes: FULL_CONFIG_EXPORT_EXCLUDES,
    config
  };
}

export async function exportFullConfigBundle(config: AppConfig, appVersion: string, targetPath: string): Promise<void> {
  const bundle = buildFullConfigExportBundle(config, appVersion);
  await writeFile(targetPath, `${JSON.stringify(bundle, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
}

export function parseFullConfigImport(input: unknown, base: AppConfig): AppConfig {
  const maybeBundle = input as Partial<FullConfigExportBundle>;
  const rawConfig = maybeBundle && maybeBundle.format === FULL_CONFIG_EXPORT_FORMAT
    ? maybeBundle.config
    : input;
  if (!rawConfig || typeof rawConfig !== "object" || !Array.isArray((rawConfig as { bots?: unknown }).bots)) {
    throw new Error("选择的文件不是 QuarkfanTools 完整配置导出文件，也不是可识别的配置 JSON。");
  }
  return mergeConfig(base, rawConfig as LegacyConfig);
}

export async function importFullConfigBundle(sourcePath: string): Promise<{ config: AppConfig; backupPath: string | null }> {
  const base = JSON.parse(await readFile(defaultConfigPath(), "utf8")) as AppConfig;
  const parsed = JSON.parse(await readFile(sourcePath, "utf8")) as unknown;
  const config = parseFullConfigImport(parsed, base);
  const backupPath = await backupCurrentLocalConfig();
  await writeFile(localConfigPath(), `${JSON.stringify(config, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  return { config, backupPath };
}

async function backupCurrentLocalConfig(): Promise<string | null> {
  let current = "";
  try {
    current = await readFile(localConfigPath(), "utf8");
  } catch {
    return null;
  }
  const backupDir = path.join(path.dirname(localConfigPath()), "backups");
  const backupPath = path.join(backupDir, `full-config-import-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  await mkdir(backupDir, { recursive: true });
  await writeFile(backupPath, current, { encoding: "utf8", mode: 0o600 });
  return backupPath;
}
