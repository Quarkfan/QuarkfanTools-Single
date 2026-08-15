import { app } from "electron";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { access, chmod, copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { runTextModel, runVisionModel } from "./claude.js";
import { appendLarkSheetRows, downloadMessageResources, listRecentLarkChatMessages, syncLarkHotelCheckin, upsertLarkBaseRecord } from "./lark-cli.js";
import { workspaceSessionId } from "./conversation.js";
import { normalizeNodeArgs } from "./custom-app-entry.js";
import { normalizeCustomAppDeliveries, resolveReplyDeliveries } from "./custom-app-protocol.js";
import { selectRecentImageMessages } from "./custom-app-context.js";
import { workspaceRoot } from "./paths.js";
import type { AppConfig, BotConfig, CustomAppDeliveryRequest, CustomAppSummary, LarkMessage } from "./types.js";

export interface CustomAppRunResult {
  reply: string;
  deliveries: CustomAppDeliveryRequest[];
}

export async function runCustomApp(
  config: AppConfig,
  bot: BotConfig,
  customApp: CustomAppSummary,
  message: LarkMessage,
  conversationKey: string,
  input: string,
  trigger: "command" | "agent" | "scheduled"
): Promise<CustomAppRunResult> {
  const workspace = path.join(workspaceRoot(), "bots", bot.id, "sessions", workspaceSessionId(conversationKey), "apps", customApp.id);
  await mkdir(workspace, { recursive: true });
  const contextMessages = await customAppContextMessages(bot, customApp, message, workspace);
  const resources = await materializeCustomAppResources(contextMessages, workspace);
  const payload = {
    botId: bot.id,
    trigger,
    input,
    context: {
      messageId: message.messageId,
      workspace,
      resources,
      deliveryRoutes: (bot.deliveryRoutes ?? [])
        .filter((route) => route.enabled)
        .map((route) => ({
          id: route.id,
          name: route.name ?? route.id,
          provider: route.provider,
          mode: route.mode
        }))
    }
  };

  if (customApp.entry.type === "node") {
    const args = normalizeNodeArgs(customApp);
    return runProcess(config, bot, customApp, workspace, payload, process.execPath, args, {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1"
    });
  }

  if (customApp.entry.type === "executable") {
    const [firstArg, ...restArgs] = customApp.entry.args ?? [];
    const command = customApp.entry.command ? path.resolve(customApp.path, customApp.entry.command) : path.resolve(customApp.path, firstArg ?? "");
    const args = customApp.entry.command ? (customApp.entry.args ?? []) : restArgs;
    return runProcess(config, bot, customApp, workspace, payload, command, args, process.env);
  }

  throw new Error(`当前尚不支持直接执行 ${customApp.entry.type} 类型的自定义应用`);
}

async function runProcess(
  config: AppConfig,
  bot: BotConfig,
  customApp: CustomAppSummary,
  cwd: string,
  payload: Record<string, unknown>,
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv
): Promise<CustomAppRunResult> {
  let currentPayload = payload;
  let fallbackReply = "";
  let fallbackDeliveries: CustomAppDeliveryRequest[] = [];
  const maxPasses = 32;
  for (let pass = 0; pass < maxPasses; pass += 1) {
    const output = await runProcessOnce(customApp, cwd, currentPayload, command, args, env);
    if (!output) return { reply: `${customApp.name} 执行完成，但没有返回可回复内容。`, deliveries: [] };
    try {
      const parsed = JSON.parse(output) as {
        ok?: boolean;
        reply?: string;
        error?: string;
        visionRequest?: { imagePath?: string; prompt?: string };
        textRequest?: { prompt?: string };
        visionContinuation?: { input?: string; stage?: string; state?: unknown };
        modelContinuation?: { input?: string; stage?: string; state?: unknown };
        larkSheetRequest?: LarkWriteRequest;
        larkBaseRequest?: LarkWriteRequest;
        larkSheetContinuation?: { input?: string; stage?: string; state?: unknown };
        larkBaseContinuation?: { input?: string; stage?: string; state?: unknown };
        deliveries?: unknown;
      };
      if (parsed.ok === false) throw new Error(parsed.error || `${customApp.name} 执行失败`);
      const reply = parsed.reply?.trim() || `${customApp.name} 执行完成，但没有返回可回复内容。`;
      const deliveries = normalizeCustomAppDeliveries(parsed.deliveries);
      fallbackReply = reply;
      fallbackDeliveries = deliveries;
      const vision = await maybeRunVisionRequest(config, cwd, parsed.visionRequest);
      const text = await maybeRunTextRequest(config, parsed.textRequest);
      if ((parsed.visionContinuation && vision) || (parsed.modelContinuation && text)) {
        const continuation = parsed.visionContinuation ?? parsed.modelContinuation;
        const context = currentContext(currentPayload);
        currentPayload = {
          ...currentPayload,
          input: continuation?.input ?? currentPayload.input,
          context: {
            ...context,
            ...(vision ? { visionResult: vision, visionStage: continuation?.stage ?? "vision-continuation" } : {}),
            ...(text ? { modelResult: text, modelStage: continuation?.stage ?? "model-continuation" } : {}),
            modelState: continuation?.state
          }
        };
        continue;
      }
      const larkWriteRequest = parsed.larkSheetRequest ?? parsed.larkBaseRequest;
      const larkWriteContinuation = parsed.larkSheetContinuation ?? parsed.larkBaseContinuation;
      if (larkWriteRequest) {
        const writeResult = await performLarkWrite(bot, cwd, currentContext(currentPayload), larkWriteRequest);
        if (larkWriteContinuation) {
          const context = currentContext(currentPayload);
          currentPayload = {
            ...currentPayload,
            input: larkWriteContinuation.input ?? currentPayload.input,
            context: {
              ...context,
              larkWriteResult: writeResult,
              larkWriteStage: larkWriteContinuation.stage ?? "sheet-append",
              modelState: larkWriteContinuation.state
            }
          };
          continue;
        }
      }
      const processedReply = await postProcessCustomAppReply(config, customApp, vision ? `${reply}\n\n多模态识别结果：\n${vision}` : reply);
      return { reply: processedReply, deliveries: resolveReplyDeliveries(deliveries, processedReply) };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { reply: await postProcessCustomAppReply(config, customApp, `${customApp.name} 执行失败：${message}`), deliveries: [] };
    }
  }
  const reply = await postProcessCustomAppReply(config, customApp, fallbackReply || `${customApp.name} 执行完成，但多模态连续处理超过 ${maxPasses} 轮。`);
  return { reply, deliveries: resolveReplyDeliveries(fallbackDeliveries, reply) };
}

function currentContext(payload: Record<string, unknown>): Record<string, unknown> {
  return typeof payload.context === "object" && payload.context ? payload.context as Record<string, unknown> : {};
}

async function customAppContextMessages(bot: BotConfig, customApp: CustomAppSummary, message: LarkMessage, workspace: string): Promise<LarkMessage[]> {
  const policy = customApp.contextPolicy?.recentImages;
  if (!policy?.enabled || message.provider !== "lark" || !message.chatId || !message.senderId) return [message];
  let candidates: LarkMessage[] = [];
  for (const retryDelay of [0, 500, 1200]) {
    if (retryDelay > 0) await delay(retryDelay);
    const history = await listRecentLarkChatMessages(bot, message.chatId, policy.maxMessages);
    candidates = selectRecentImageMessages(history, message, policy);
    if (candidates.length > 0) break;
  }
  const downloaded: LarkMessage[] = [message];
  for (const candidate of candidates) {
    const prepared = await downloadMessageResources(bot, candidate, path.join(workspace, "context", safeIdentifier(candidate.messageId)));
    await Promise.all(prepared.resources.map((resource) => resource.localPath ? chmod(resource.localPath, 0o600) : Promise.resolve()));
    downloaded.push(prepared);
  }
  return downloaded;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function materializeCustomAppResources(messages: LarkMessage[], workspace: string): Promise<Array<{ key: string; type: "image" | "file"; name?: string; path: string; sha256: string; sourceMessageId: string; sourceCreatedAt?: string }>> {
  const inputDir = path.join(workspace, "input");
  await mkdir(inputDir, { recursive: true });
  const result: Array<{ key: string; type: "image" | "file"; name?: string; path: string; sha256: string; sourceMessageId: string; sourceCreatedAt?: string }> = [];
  const seen = new Set<string>();
  for (const message of messages) {
    for (const resource of message.resources) {
      if (!resource.localPath) continue;
      const sha256 = createHash("sha256").update(await readFile(resource.localPath)).digest("hex");
      if (seen.has(sha256)) continue;
      seen.add(sha256);
      const extension = path.extname(resource.localPath) || path.extname(resource.name ?? "");
      const fileName = `${sha256}${safeExtension(extension)}`;
      const targetPath = path.join(inputDir, fileName);
      await access(targetPath).catch(() => copyFile(resource.localPath!, targetPath));
      await chmod(targetPath, 0o600);
      result.push({
        key: resource.key,
        type: resource.type,
        name: resource.name,
        path: path.join("input", fileName),
        sha256,
        sourceMessageId: message.messageId,
        sourceCreatedAt: message.createdAt
      });
    }
  }
  return result;
}

function safeExtension(value: string): string {
  return /^\.[a-zA-Z0-9]{1,10}$/.test(value) ? value.toLowerCase() : ".bin";
}

async function postProcessCustomAppReply(config: AppConfig, customApp: CustomAppSummary, reply: string): Promise<string> {
  const processing = config.runtime.customAppReplyProcessingByApp?.[customApp.id]
    ?? config.runtime.customAppReplyProcessing;
  if (!processing || processing.mode !== "summarize") return reply;
  const maxInputChars = Math.max(1000, Math.min(60000, processing.maxInputChars));
  const source = reply.length > maxInputChars ? `${reply.slice(0, maxInputChars)}\n\n[已按配置截断，原始长度 ${reply.length} 字符]` : reply;
  const prompt = [
    processing.prompt,
    "",
    `自定义应用：${customApp.name} (${customApp.id})`,
    "原始返回内容如下：",
    source
  ].join("\n");
  try {
    const summary = await runTextModel(config, prompt);
    return summary || reply;
  } catch (error) {
    return `${reply}\n\n返回内容总结失败：${error instanceof Error ? error.message : String(error)}`;
  }
}

function runProcessOnce(
  customApp: CustomAppSummary,
  cwd: string,
  payload: unknown,
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk) => (stdout += String(chunk)));
    child.stderr?.on("data", (chunk) => (stderr += String(chunk)));
    child.on("exit", (code) => {
      if (code === 0) resolve(stdout.trim());
      else reject(new Error([stderr.trim(), stdout.trim()].filter(Boolean).join("\n") || `${customApp.name} exited ${code}`));
    });
    child.stdin?.end(`${JSON.stringify(payload)}\n`);
  });
}

async function maybeRunVisionRequest(
  config: AppConfig,
  workspace: string,
  request: { imagePath?: string; prompt?: string } | undefined
): Promise<string> {
  if (!request?.imagePath || !request.prompt) return "";
  const imagePath = path.resolve(workspace, request.imagePath);
  const relative = path.relative(workspace, imagePath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    return "已拒绝多模态识别：图片路径不在当前自定义应用 workspace 内。";
  }
  try {
    return await runVisionModel(config, request.prompt, imagePath);
  } catch (error) {
    return `多模态识别失败：${error instanceof Error ? error.message : String(error)}`;
  }
}

async function maybeRunTextRequest(config: AppConfig, request: { prompt?: string } | undefined): Promise<string> {
  if (!request?.prompt?.trim()) return "";
  try {
    return await runTextModel(config, request.prompt);
  } catch (error) {
    return `文本整理失败：${error instanceof Error ? error.message : String(error)}`;
  }
}

interface LarkWriteRequest {
  operation?: string;
  baseToken?: string;
  tableId?: string;
  fields?: unknown;
  recordId?: string;
  spreadsheetToken?: string;
  targets?: Array<{ sheetId?: string; headers?: string[]; values?: string[]; rows?: string[][] }>;
  hotelCheckinConfig?: unknown;
  guests?: Array<{ idNumber?: string; roomNumber?: string }>;
}

async function performLarkWrite(
  bot: BotConfig,
  workspace: string,
  context: Record<string, unknown>,
  request: LarkWriteRequest
): Promise<unknown> {
  if (request.operation === "hotel-checkin-sync") {
    if (!request.hotelCheckinConfig || typeof request.hotelCheckinConfig !== "object" || Array.isArray(request.hotelCheckinConfig)) {
      throw new Error("酒店签到缺少受控表格配置");
    }
    return syncLarkHotelCheckin(bot, {
      spreadsheetToken: request.spreadsheetToken ?? "",
      config: request.hotelCheckinConfig as Parameters<typeof syncLarkHotelCheckin>[1]["config"],
      guests: (request.guests ?? []).map((guest) => ({ idNumber: guest.idNumber ?? "", roomNumber: guest.roomNumber ?? "" }))
    });
  }
  if (request.operation === "sheet-append-row") {
    const targets = request.targets ?? [];
    if (targets.length === 0 || targets.length > 2) throw new Error("电子表格追加目标必须是 1-2 个工作表");
    const result = await appendLarkSheetRows(bot, {
      spreadsheetToken: request.spreadsheetToken ?? "",
      targets: targets.map((target) => ({
        sheetId: target.sheetId ?? "",
        headers: target.headers ?? [],
        rows: target.rows ?? (target.values ? [target.values] : [])
      }))
    });
    if (result.status === "partial") {
      const compensationDir = path.join(workspace, "compensation");
      await mkdir(compensationDir, { recursive: true });
      const fileName = `${safeIdentifier(String(context.messageId ?? "message"))}-${Date.now()}.json`;
      const compensationPath = path.join(compensationDir, fileName);
      const failedTarget = targets.find((target) => target.sheetId === result.failedTarget?.sheetId);
      await writeFile(compensationPath, `${JSON.stringify({
        createdAt: new Date().toISOString(),
        messageId: context.messageId,
        spreadsheetToken: request.spreadsheetToken,
        completedWrites: result.writes.map((item) => ({ sheetId: item.sheetId, range: item.range, rowCount: item.rowCount })),
        failedTarget,
        error: result.failedTarget?.message
      }, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
      return { ...result, compensationFile: path.join("compensation", fileName) };
    }
    return result;
  }
  if (request.operation !== "record-upsert") throw new Error("自定义应用只允许请求多维表格 record-upsert 操作");
  if (!request.fields || typeof request.fields !== "object" || Array.isArray(request.fields)) {
    throw new Error("多维表格写入未提供有效 fields 对象");
  }
  return upsertLarkBaseRecord(bot, {
    baseToken: request.baseToken ?? "",
    tableId: request.tableId ?? "",
    fields: request.fields as Record<string, unknown>,
    recordId: request.recordId
  });
}

function safeIdentifier(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "message";
}
