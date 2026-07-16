import { normalizeBrowserAgentTaskRequest } from "./browser-agent.js";
import type { BrowserAgentTaskRequest } from "./types.js";

export function parseBrowserAgentTask(text: string): BrowserAgentTaskRequest | null {
  const match = text.trim().match(/^BROWSER_AGENT_TASK:\s*(\{[\s\S]*\})\s*$/);
  if (!match) return null;
  try {
    const task = normalizeBrowserAgentTaskRequest(JSON.parse(match[1]));
    return task.goal ? task : null;
  } catch {
    return null;
  }
}
