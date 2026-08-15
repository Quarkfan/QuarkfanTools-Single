import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const appDir = path.dirname(fileURLToPath(import.meta.url));

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { raw += chunk; });
process.stdin.on("end", () => {
  try {
    process.stdout.write(JSON.stringify(handle(JSON.parse(raw))));
  } catch (error) {
    process.stdout.write(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
  }
});

function handle(payload) {
  const manifest = readJson(path.join(appDir, "app.json"), {});
  const config = manifest.hotelCheckin || {};
  const context = payload.context || {};
  const state = context.modelState || {};
  const workspace = String(context.workspace || "");
  const allResources = uniqueImages(context.resources);
  const messageId = String(context.messageId || "");
  const receiptPath = path.join(workspace, "write-receipts.json");
  const receipts = readJson(receiptPath, {});
  const consumedPath = path.join(workspace, "consumed-images.json");
  const consumed = readJson(consumedPath, { version: 1, hashes: {} });
  consumed.hashes ||= {};
  const resources = allResources.filter((image) => !consumed.hashes[image.sha256]);

  if (context.larkWriteResult) {
    const result = context.larkWriteResult;
    receipts[messageId] = {
      status: result.status || "unknown",
      completedAt: new Date().toISOString(),
      writes: result.writes || [],
      guests: result.guests || []
    };
    writePrivateJson(receiptPath, receipts);
    for (const hash of Array.isArray(state.selectedHashes) ? state.selectedHashes : []) {
      consumed.hashes[String(hash)] = { consumedAt: new Date().toISOString(), messageId };
    }
    writePrivateJson(consumedPath, consumed);
    return { ok: true, reply: checkinReply(result.guests || [], result.idempotent === true) };
  }
  if (receipts[messageId]) {
    return { ok: true, reply: checkinReply(receipts[messageId].guests || [], true) };
  }
  if (allResources.length > 0 && resources.length === 0) {
    return { ok: true, reply: "当前发送者最近的签到图片都已处理，没有新的待签到资料。请先发送新图片，再 @机器人说‘签到’。" };
  }
  if (resources.length === 0) {
    return { ok: true, reply: "未找到当前发送者在签到指令之前的身份证和房号图片。请先发送清晰照片，再 @机器人说‘签到’。" };
  }

  const recognitionPath = path.join(workspace, "recognition-cache.json");
  const recognitionCache = readJson(recognitionPath, { version: 1, entries: {} });
  recognitionCache.entries ||= {};
  if (context.visionResult && state.pendingHash) {
    const recognized = parseJsonObject(context.visionResult);
    if (recognized && recognized.imageType) {
      recognitionCache.entries[state.pendingHash] = { recognizedAt: new Date().toISOString(), result: recognized };
      writePrivateJson(recognitionPath, recognitionCache);
    }
  }

  const pending = resources.find((image) => !recognitionCache.entries[image.sha256]);
  if (pending) {
    return {
      ok: true,
      reply: "正在检查当前发送者最近的未处理签到图片。",
      visionRequest: {
        imagePath: pending.path,
        prompt: [
          "你是活动酒店签到图片分类与 OCR 模块。只分析当前图片，不得利用文件名或猜测不可见内容。",
          "只返回 JSON，不要 Markdown。结构：",
          '{"imageType":"id_front|id_back|room_note|mixed|other|unclear","guests":[{"idNumber":string|null,"confidence":number}],"roomNumbers":[string],"confidence":number,"needsManualReview":boolean,"reasons":[string]}',
          "id_front 是含姓名和公民身份号码的一面；id_back 是国徽/签发机关一面；room_note 是手写纸条、门牌或打印房号；mixed 同图包含证件号码与房号。",
          "身份证号码只能逐字符 OCR：18 位时前 17 位必须为数字、末位可为 X，不得把 O 自动改成 0；也允许 15 位旧号码。不清楚就返回 null。",
          "本活动房号只由阿拉伯数字组成，不含英文字母。若手写末位形似 P，但数字上下文和笔画可解释为 9，应输出 9；不要仅因不存在的字母候选要求人工核验。无法区分两个数字时才标记人工核验。",
          "去掉‘房间’等说明词。一张图片可能包含多个证件正面，guests 应逐项返回。",
          "reasons 只列出需要人工核验的问题；识别清晰、号码明确等正向说明不要写入 reasons，无问题时返回空数组。"
        ].join("\n")
      },
      visionContinuation: { stage: "hotel-checkin-image-classification", state: { pendingHash: pending.sha256 } }
    };
  }
  const selected = resources;
  const confirmed = selected.map((image) => recognitionCache.entries[image.sha256]?.result).filter(Boolean);
  if (!candidateIsComplete(confirmed)) {
    const hasId = confirmed.some((item) => validIds(item).length > 0);
    const hasRoom = confirmed.some((item) => validRooms(item).length > 0);
    return { ok: true, reply: `签到资料不完整，未写表。已确认：身份证号${hasId ? "有" : "无"}，房号${hasRoom ? "有" : "无"}。请补发缺失或更清晰的照片后重新 @机器人说‘签到’。` };
  }

  const recognitions = selected.map((image) => ({
    sourceMessageId: image.sourceMessageId,
    sourceCreatedAt: image.sourceCreatedAt,
    result: recognitionCache.entries[image.sha256]?.result
  })).filter((item) => item.result);
  const batchKey = selected.map((image) => image.sha256).sort().join(":");
  const normalizedPath = path.join(workspace, "normalization-cache.json");
  const normalizedCache = readJson(normalizedPath, { version: 1, entries: {} });
  normalizedCache.entries ||= {};
  if (context.modelResult) {
    const normalized = parseJsonObject(context.modelResult);
    if (normalized) {
      normalizedCache.entries[batchKey] = { normalizedAt: new Date().toISOString(), result: normalized };
      writePrivateJson(normalizedPath, normalizedCache);
    }
  }
  const extracted = normalizedCache.entries[batchKey]?.result;
  if (!extracted) {
    return {
      ok: true,
      reply: "图片识别完成，正在核对身份证号与房号。",
      textRequest: {
        prompt: [
          "你是活动酒店签到资料核验器。根据当前指令前所有未处理图片的分类/OCR 结果整理全部入住人，只返回 JSON，不要 Markdown。",
          '输出：{"guests":[{"idNumber":string|null,"roomNumber":string|null,"confidence":number}],"needsManualReview":boolean,"reasons":[string]}。',
          "同一 sourceMessageId 的图片属于同一消息批次。整理所有批次中的不同身份证号；同一身份证号去重。只有一个明确房号时可分配给全部入住人；多个房号应按同消息批次或明确证据配对，无法可靠配对才 needsManualReview=true。",
          "身份证号必须是明确 OCR 得到的 15 位，或前 17 位数字且末位数字/X 的 18 位号码；不得猜测或补全。房号只由阿拉伯数字组成，不存在字母房号；形似 P 的末位在数字上下文中应按 9 归一化，不要仅因此要求人工核验。房号冲突、证件冲突或低置信度必须人工核验。",
          "reasons 只列出导致 needsManualReview=true 的失败原因；清晰可辨、逐位明确、字迹清晰等正向证据不要放入 reasons，无需人工核验时必须返回空数组。",
          JSON.stringify(recognitions)
        ].join("\n")
      },
      modelContinuation: { stage: "hotel-checkin-normalize", state: { batchKey } }
    };
  }

  const validation = validateExtraction(extracted);
  if (!validation.ok) {
    return { ok: true, reply: `签到资料未能可靠核对，未写表。${validation.reasons.join("；")}` };
  }
  if (!config.writeEnabled || !config.spreadsheetToken || !validSheetConfig(config.sheets)) {
    return { ok: true, reply: "已可靠识别身份证号和房号，但报名人员表/入住分房信息配置未完成或写入开关未开启，因此没有写表。" };
  }
  return {
    ok: true,
    reply: `已识别 ${validation.guests.length} 位入住人，正在匹配报名与分房信息并原子更新签到状态。`,
    larkSheetRequest: {
      operation: "hotel-checkin-sync",
      spreadsheetToken: config.spreadsheetToken,
      hotelCheckinConfig: { ...config.sheets, statusValue: String(config.statusValue || "已签到") },
      guests: validation.guests
    },
    larkSheetContinuation: { stage: "hotel-checkin-sheet-sync", state: { batchKey, selectedHashes: selected.map((image) => image.sha256) } }
  };
}

function candidateIsComplete(results) {
  return results.some((item) => validIds(item).length > 0) && results.some((item) => validRooms(item).length > 0);
}

function validIds(result) {
  return (Array.isArray(result?.guests) ? result.guests : [])
    .map((guest) => String(guest?.idNumber || "").replace(/\s/g, "").toUpperCase())
    .filter((id) => /^(?:\d{15}|\d{17}[\dX])$/.test(id));
}

function validRooms(result) {
  return (Array.isArray(result?.roomNumbers) ? result.roomNumbers : [])
    .map(normalizeRoomNumber)
    .filter((item) => /^\d{2,8}$/.test(item));
}

function validateExtraction(extracted) {
  const modelReasons = Array.isArray(extracted?.reasons) ? extracted.reasons.map(String).map((item) => item.trim()).filter(Boolean) : [];
  const reasons = [];
  const guests = Array.isArray(extracted?.guests) ? extracted.guests.map((guest) => ({
    idNumber: String(guest?.idNumber || "").replace(/\s/g, "").toUpperCase(),
    roomNumber: normalizeRoomNumber(guest?.roomNumber),
    confidence: Number(guest?.confidence || 0)
  })) : [];
  if (extracted?.needsManualReview === true) {
    const unresolved = modelReasons.filter((reason) => !isResolvedNumericRoomAmbiguity(reason, guests));
    if (unresolved.length > 0 || modelReasons.length === 0) reasons.push(...unresolved, "模型要求人工核验");
  }
  if (guests.length === 0) reasons.push("没有完整入住人信息");
  for (const guest of guests) {
    if (!/^(?:\d{15}|\d{17}[\dX])$/.test(guest.idNumber)) reasons.push("身份证号码格式无效");
    if (!guest.roomNumber) reasons.push("房号缺失");
    else if (!/^\d{2,8}$/.test(guest.roomNumber)) reasons.push("房号格式无效");
    if (guest.confidence < 0.75) reasons.push("识别置信度不足");
  }
  if (new Set(guests.map((guest) => guest.idNumber)).size !== guests.length) reasons.push("入住人证件重复");
  return { ok: reasons.length === 0, reasons: [...new Set(reasons)], guests: guests.map(({ idNumber, roomNumber }) => ({ idNumber, roomNumber })) };
}

function normalizeRoomNumber(value) {
  const compact = String(value || "")
    .trim()
    .replace(/房(?:间|号)?/g, "")
    .replace(/[\s_-]/g, "")
    .toUpperCase();
  if (!/^[\dP]{2,8}$/.test(compact)) return compact;
  return compact.replace(/P/g, "9");
}

function isResolvedNumericRoomAmbiguity(reason, guests) {
  if (!guests.length || !guests.every((guest) => /^\d{2,8}$/.test(guest.roomNumber))) return false;
  const text = String(reason || "");
  if (/冲突|多个房号|无法配对|身份证|证件/.test(text)) return false;
  return /房号/.test(text) && /(?:字母|字符|字迹|形状|模糊|可能为|P)/i.test(text);
}

function validSheetConfig(sheets) {
  return Boolean(sheets?.registration?.sheetId && sheets?.registration?.range && sheets?.room?.sheetId && sheets?.room?.range);
}

function uniqueImages(resources) {
  const seen = new Set();
  return (Array.isArray(resources) ? resources : []).filter((item) => {
    if (item?.type !== "image" || !item.path || !item.sha256 || seen.has(item.sha256)) return false;
    seen.add(item.sha256);
    return true;
  });
}

function checkinReply(guests, idempotent) {
  if (!Array.isArray(guests) || guests.length === 0) return "签到写入完成，但未返回人员摘要，请工作人员核对两张表。";
  const blocks = guests.map((guest) => [
    `姓名：${guest.name || "未读取"}`,
    `房号：${guest.roomNumber || "未读取"}`,
    `衣服尺码：${guest.clothingSize || "没有"}`
  ].join("\n"));
  return `${idempotent ? "✅ 签到状态已存在" : "✅ 签到成功"}\n${blocks.join("\n\n")}`;
}

function parseJsonObject(value) {
  const match = String(value || "").match(/\{[\s\S]*\}/);
  if (!match) return null;
  try { return JSON.parse(match[0]); } catch { return null; }
}

function readJson(filePath, fallback) {
  if (!filePath) return fallback;
  try { return JSON.parse(fs.readFileSync(filePath, "utf8")); } catch { return fallback; }
}

function writePrivateJson(filePath, value) {
  if (!filePath) return;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(temporary, filePath);
  fs.chmodSync(filePath, 0o600);
}
