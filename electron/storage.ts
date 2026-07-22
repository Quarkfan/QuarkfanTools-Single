import { readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { workspaceSessionId } from "./conversation.js";
import { stateRoot, workspaceRoot } from "./paths.js";
import { expireStaleFileCacheEntries, fileCacheEntries, removeFileCacheEntry, repairFileCacheIndex } from "./file-cache.js";
import type { AppConfig, CustomAppArtifactSummary, FileCacheRepairReport, SessionTranscriptTurn, StorageSession, StorageSessionDetail, StorageStats } from "./types.js";

const SESSION_IDLE_MS = 24 * 60 * 60 * 1000;

interface SessionRecord {
  sessionId: string;
  updatedAt: string;
  messageIds?: string[];
  transcript?: SessionTranscriptTurn[];
}

export async function storageStats(config?: AppConfig): Promise<StorageStats> {
  await expireStaleFileCacheEntries();
  if (config?.runtime.customAppArtifacts?.autoCleanup) {
    await clearExpiredCustomAppArtifactStorage(config);
  }
  const bots = await botIds();
  let sessionCount = 0;
  let expiredSessionCount = 0;
  let conversationBytes = 0;
  let messageCursorBytes = 0;
  const sessionEntries: StorageSession[] = [];
  const customAppArtifacts: CustomAppArtifactSummary[] = [];
  const cutoff = Date.now() - SESSION_IDLE_MS;
  const customAppCutoff = customAppArtifactCutoff(config);
  for (const botId of bots) {
    conversationBytes += await directorySize(path.join(stateRoot(), "bots", botId, "messages"));
    conversationBytes += await directorySize(path.join(stateRoot(), "bots", botId, "claude-home"));
    conversationBytes += await fileSize(path.join(stateRoot(), "bots", botId, "sessions.json"));
    messageCursorBytes += await fileSize(path.join(stateRoot(), "bots", botId, "message-cursors.json"));
    conversationBytes += await directorySize(path.join(workspaceRoot(), "bots", botId));
    for (const [key, record] of Object.entries(await readSessions(botId))) {
      sessionCount += 1;
      const expired = Date.parse(record.updatedAt) < cutoff;
      if (expired) expiredSessionCount += 1;
      sessionEntries.push({
        id: sessionStorageId(botId, key),
        botId,
        conversationKey: key,
        updatedAt: record.updatedAt,
        bytes: await sessionSize(botId, key, record),
        expired
      });
      customAppArtifacts.push(...await listSessionCustomAppArtifacts(botId, key, customAppCutoff));
    }
  }
  const cacheBytes = await directorySize(path.join(stateRoot(), "file-cache"));
  const customAppArtifactBytes = customAppArtifacts.reduce((sum, item) => sum + item.bytes, 0);
  return {
    totalBytes: conversationBytes + cacheBytes + messageCursorBytes,
    conversationBytes,
    cacheBytes,
    messageCursorBytes,
    customAppArtifactBytes,
    customAppArtifactCount: customAppArtifacts.length,
    expiredCustomAppArtifactCount: customAppArtifacts.filter((item) => item.expired).length,
    sessionCount,
    expiredSessionCount,
    botCount: bots.length,
    sessions: sessionEntries.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    cacheEntries: await fileCacheEntries(),
    customAppArtifacts: customAppArtifacts.sort((a, b) => Date.parse(b.updatedAt ?? "") - Date.parse(a.updatedAt ?? ""))
  };
}

export async function storageSessionDetail(id: string): Promise<StorageSessionDetail> {
  const session = (await storageStats()).sessions.find((item) => item.id === id);
  if (!session) throw new Error("会话不存在");
  const record = (await readSessions(session.botId))[session.conversationKey];
  if (!record) throw new Error("会话记录不存在");
  const workspace = path.join(workspaceRoot(), "bots", session.botId, "sessions", workspaceSessionId(session.conversationKey));
  return {
    ...session,
    sessionId: record.sessionId,
    messageIds: record.messageIds ?? [],
    transcript: record.transcript ?? [],
    files: await listSessionFiles(workspace, workspace)
  };
}

export async function storageSessionDetailsByChat(botId: string, chatId: string): Promise<StorageSessionDetail[]> {
  const sessions = (await storageStats()).sessions.filter((session) =>
    session.botId === botId &&
    (session.conversationKey === chatId || session.conversationKey.startsWith(`${chatId}:`))
  );
  const details = await Promise.all(sessions.map((session) => storageSessionDetail(session.id)));
  return details.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

async function listSessionFiles(root: string, current: string): Promise<Array<{ path: string; bytes: number }>> {
  const result: Array<{ path: string; bytes: number }> = [];
  for (const entry of await readdir(current, { withFileTypes: true }).catch(() => [])) {
    const target = path.join(current, entry.name);
    if (entry.isDirectory()) result.push(...await listSessionFiles(root, target));
    else result.push({ path: path.relative(root, target), bytes: await fileSize(target) });
    if (result.length >= 300) break;
  }
  return result;
}

async function fileSize(target: string): Promise<number> {
  return (await stat(target).catch(() => ({ size: 0 }))).size;
}

export async function clearExpiredStorage(): Promise<number> {
  const stats = await storageStats();
  return clearSelectedSessionStorage(stats.sessions.filter((session) => session.expired).map((session) => session.id));
}

export async function clearSelectedSessionStorage(ids: string[]): Promise<number> {
  const selected = new Set(ids);
  let removed = 0;
  for (const botId of await botIds()) {
    const sessions = await readSessions(botId);
    for (const [key, record] of Object.entries(sessions)) {
      if (!selected.has(sessionStorageId(botId, key))) continue;
      await removeSession(botId, key, record);
      delete sessions[key];
      removed += 1;
    }
    await writeSessions(botId, sessions);
  }
  return removed;
}

function sessionStorageId(botId: string, key: string): string {
  return `${botId}:${workspaceSessionId(key)}`;
}

async function sessionSize(botId: string, key: string, record: SessionRecord): Promise<number> {
  let total = await directorySize(path.join(workspaceRoot(), "bots", botId, "sessions", workspaceSessionId(key)));
  for (const messageId of record.messageIds ?? []) {
    total += await directorySize(path.join(stateRoot(), "bots", botId, "messages", messageId));
  }
  return total;
}

async function removeSession(botId: string, key: string, record: SessionRecord): Promise<void> {
  const workspace = path.join(workspaceRoot(), "bots", botId, "sessions", workspaceSessionId(key));
  await closeBrowserAgentSessionsUnder(workspace, "storage-session-cleanup");
  await rm(workspace, { recursive: true, force: true });
  await removeMatching(path.join(stateRoot(), "bots", botId, "claude-home"), record.sessionId);
  for (const messageId of record.messageIds ?? []) {
    await rm(path.join(stateRoot(), "bots", botId, "messages", messageId), { recursive: true, force: true });
  }
}

export async function clearAllSessionStorage(): Promise<void> {
  for (const botId of await botIds()) {
    await closeBrowserAgentSessionsUnder(path.join(workspaceRoot(), "bots", botId), "storage-all-cleanup");
    await Promise.all([
      rm(path.join(stateRoot(), "bots", botId, "messages"), { recursive: true, force: true }),
      rm(path.join(stateRoot(), "bots", botId, "claude-home"), { recursive: true, force: true }),
      rm(path.join(stateRoot(), "bots", botId, "sessions.json"), { force: true }),
      rm(path.join(workspaceRoot(), "bots", botId), { recursive: true, force: true })
    ]);
  }
}

export async function clearFileCacheStorage(): Promise<void> {
  await rm(path.join(stateRoot(), "file-cache"), { recursive: true, force: true });
}

export async function clearMessageCursorStorage(): Promise<void> {
  for (const botId of await botIds()) {
    await rm(path.join(stateRoot(), "bots", botId, "message-cursors.json"), { force: true });
  }
}

export async function clearFileCacheEntryStorage(cacheKey: string): Promise<boolean> {
  return removeFileCacheEntry(cacheKey);
}

export async function clearFileCacheEntriesStorage(cacheKeys: string[]): Promise<number> {
  let removed = 0;
  for (const cacheKey of [...new Set(cacheKeys.map((value) => String(value ?? "")).filter(Boolean))]) {
    if (await removeFileCacheEntry(cacheKey)) removed += 1;
  }
  return removed;
}

export async function repairFileCacheStorage(): Promise<FileCacheRepairReport> {
  return repairFileCacheIndex();
}

export async function clearExpiredCustomAppArtifactStorage(config?: AppConfig): Promise<number> {
  const stats = await storageStatsWithoutAutoCleanup(config);
  const expired = stats.customAppArtifacts.filter((item) => item.expired);
  await Promise.all(expired.map((item) => removeCustomAppArtifact(item)));
  return expired.length;
}

export async function clearAllCustomAppArtifactStorage(): Promise<number> {
  const stats = await storageStatsWithoutAutoCleanup();
  await Promise.all(stats.customAppArtifacts.map((item) => removeCustomAppArtifact(item)));
  return stats.customAppArtifacts.length;
}

export async function clearSelectedCustomAppArtifactStorage(ids: string[]): Promise<number> {
  const selected = new Set(ids.map((value) => String(value ?? "")).filter(Boolean));
  const stats = await storageStatsWithoutAutoCleanup();
  const targets = stats.customAppArtifacts.filter((item) => selected.has(item.id));
  await Promise.all(targets.map((item) => removeCustomAppArtifact(item)));
  return targets.length;
}

async function storageStatsWithoutAutoCleanup(config?: AppConfig): Promise<StorageStats> {
  const nextConfig = config
    ? { ...config, runtime: { ...config.runtime, customAppArtifacts: { ...(config.runtime.customAppArtifacts ?? { retentionDays: 7 }), autoCleanup: false } } }
    : undefined;
  return storageStats(nextConfig);
}

async function removeCustomAppArtifact(item: CustomAppArtifactSummary): Promise<void> {
  await rm(path.join(workspaceRoot(), "bots", item.botId, "sessions", workspaceSessionId(item.conversationKey), "apps", item.appId), { recursive: true, force: true });
}

function customAppArtifactCutoff(config?: AppConfig): number {
  const days = config?.runtime.customAppArtifacts?.retentionDays ?? 7;
  return Date.now() - Math.max(1, Math.min(90, days)) * 24 * 60 * 60 * 1000;
}

async function listSessionCustomAppArtifacts(botId: string, key: string, cutoff: number): Promise<CustomAppArtifactSummary[]> {
  const root = path.join(workspaceRoot(), "bots", botId, "sessions", workspaceSessionId(key), "apps");
  const result: CustomAppArtifactSummary[] = [];
  for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory()) continue;
    const target = path.join(root, entry.name);
    const measured = await directoryMeasure(target);
    result.push({
      id: `${botId}:${workspaceSessionId(key)}:${entry.name}`,
      botId,
      conversationKey: key,
      appId: entry.name,
      updatedAt: measured.updatedAt,
      bytes: measured.bytes,
      fileCount: measured.files,
      expired: measured.updatedAt ? Date.parse(measured.updatedAt) < cutoff : false
    });
  }
  return result;
}

async function directoryMeasure(root: string): Promise<{ bytes: number; files: number; updatedAt?: string }> {
  let bytes = 0;
  let files = 0;
  let updatedMs = 0;
  for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    const target = path.join(root, entry.name);
    if (entry.isDirectory()) {
      const nested = await directoryMeasure(target);
      bytes += nested.bytes;
      files += nested.files;
      updatedMs = Math.max(updatedMs, nested.updatedAt ? Date.parse(nested.updatedAt) : 0);
    } else {
      const info = await stat(target).catch(() => null);
      if (!info) continue;
      bytes += info.size;
      files += 1;
      updatedMs = Math.max(updatedMs, info.mtimeMs);
    }
  }
  const dirInfo = await stat(root).catch(() => null);
  if (dirInfo) updatedMs = Math.max(updatedMs, dirInfo.mtimeMs);
  return { bytes, files, updatedAt: updatedMs ? new Date(updatedMs).toISOString() : undefined };
}

async function botIds(): Promise<string[]> {
  const roots = [path.join(stateRoot(), "bots"), path.join(workspaceRoot(), "bots")];
  const ids = new Set<string>();
  for (const root of roots) {
    for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
      if (entry.isDirectory()) ids.add(entry.name);
    }
  }
  return [...ids];
}

async function readSessions(botId: string): Promise<Record<string, SessionRecord>> {
  try {
    return JSON.parse(await readFile(path.join(stateRoot(), "bots", botId, "sessions.json"), "utf8")) as Record<string, SessionRecord>;
  } catch {
    return {};
  }
}

async function writeSessions(botId: string, sessions: Record<string, SessionRecord>): Promise<void> {
  const target = path.join(stateRoot(), "bots", botId, "sessions.json");
  if (Object.keys(sessions).length === 0) {
    await rm(target, { force: true });
    return;
  }
  await writeFile(target, `${JSON.stringify(sessions, null, 2)}\n`, "utf8");
}

async function directorySize(root: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    const target = path.join(root, entry.name);
    if (entry.isDirectory()) total += await directorySize(target);
    else total += (await stat(target).catch(() => ({ size: 0 }))).size;
  }
  return total;
}

async function removeMatching(root: string, needle: string): Promise<void> {
  for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    const target = path.join(root, entry.name);
    if (entry.name.includes(needle)) {
      await rm(target, { recursive: true, force: true });
    } else if (entry.isDirectory()) {
      await removeMatching(target, needle);
    }
  }
}

async function closeBrowserAgentSessionsUnder(root: string, reason: string): Promise<void> {
  const sessionFiles = await browserAgentSessionFiles(root);
  await Promise.all(sessionFiles.map((target) => closeBrowserAgentSessionMetadata(target, reason)));
}

async function browserAgentSessionFiles(root: string): Promise<string[]> {
  const result: string[] = [];
  const visit = async (current: string): Promise<void> => {
    for (const entry of await readdir(current, { withFileTypes: true }).catch(() => [])) {
      const target = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await visit(target);
      } else if (entry.name === "session.json" && target.includes(`${path.sep}.browser-agent-sessions${path.sep}`)) {
        result.push(target);
      }
    }
  };
  await visit(root);
  return result;
}

async function closeBrowserAgentSessionMetadata(target: string, reason: string): Promise<void> {
  const metadata = await readBrowserAgentSessionMetadata(target);
  if (!metadata) return;
  const pid = Number(metadata.pid);
  if (metadata.keptAlive === true && browserAgentMetadataBelongsToSession(target, metadata) && Number.isInteger(pid) && pid > 0) {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // The browser may have already exited; cleanup should still remove storage.
    }
  }
  await writeFile(target, `${JSON.stringify({
    ...metadata,
    keptAlive: false,
    closedAt: new Date().toISOString(),
    closedReason: reason
  }, null, 2)}\n`, "utf8").catch(() => undefined);
}

async function readBrowserAgentSessionMetadata(target: string): Promise<Record<string, unknown> | null> {
  try {
    const parsed = JSON.parse(await readFile(target, "utf8")) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function browserAgentMetadataBelongsToSession(target: string, metadata: Record<string, unknown>): boolean {
  const sessionRoot = path.dirname(path.resolve(target));
  const profileDir = typeof metadata.profileDir === "string" ? path.resolve(metadata.profileDir) : "";
  return profileDir === path.join(sessionRoot, "profile") || profileDir.startsWith(`${sessionRoot}${path.sep}`);
}
