import { normalizeBrowserAgentTaskRequest } from "./browser-agent.js";
import type { BrowserAgentTaskRequest } from "./types.js";

export function parseBrowserAgentTask(text: string): BrowserAgentTaskRequest | null {
  const jsonText = extractBrowserAgentTaskJson(text);
  if (!jsonText) return null;
  const candidates = [jsonText, repairUnescapedStringQuotes(jsonText)];
  try {
    for (const candidate of candidates) {
      try {
        const task = normalizeBrowserAgentTaskRequest(sanitizeBrowserAgentTaskValue(JSON.parse(candidate)));
        if (task.goal) return task;
      } catch {
        // Try the next repair candidate.
      }
    }
  } catch {
    return null;
  }
  return null;
}

function extractBrowserAgentTaskJson(text: string): string | null {
  const marker = "BROWSER_AGENT_TASK:";
  const markerIndex = text.indexOf(marker);
  if (markerIndex < 0) return null;
  const jsonStart = text.indexOf("{", markerIndex + marker.length);
  if (jsonStart < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = jsonStart; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === "\"") {
        inString = false;
      }
      continue;
    }
    if (char === "\"") {
      inString = true;
      continue;
    }
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(jsonStart, index + 1);
    }
  }
  return extractBrowserAgentTaskJsonLoose(text, jsonStart);
}

function extractBrowserAgentTaskJsonLoose(text: string, jsonStart: number): string | null {
  const jsonEnd = text.lastIndexOf("}");
  return jsonEnd > jsonStart ? text.slice(jsonStart, jsonEnd + 1) : null;
}

function repairUnescapedStringQuotes(text: string): string {
  let output = "";
  let inString = false;
  let escaped = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (!inString) {
      output += char;
      if (char === "\"") inString = true;
      continue;
    }
    if (escaped) {
      output += char;
      escaped = false;
      continue;
    }
    if (char === "\\") {
      output += char;
      escaped = true;
      continue;
    }
    if (char === "\"") {
      const nextSignificant = nextNonWhitespace(text, index + 1);
      if (nextSignificant === ":" || nextSignificant === "," || nextSignificant === "}" || nextSignificant === "]") {
        output += char;
        inString = false;
      } else {
        output += "\\\"";
      }
      continue;
    }
    output += char;
  }
  return output;
}

function nextNonWhitespace(text: string, start: number): string {
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]!;
    if (!/\s/.test(char)) return char;
  }
  return "";
}

function sanitizeBrowserAgentTaskValue(value: unknown): unknown {
  if (typeof value === "string") {
    return value.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_match, label: string, url: string) => {
      const trimmedLabel = String(label).trim();
      if (/^https?:\/\//i.test(trimmedLabel)) return url;
      if (/^[a-z0-9.-]+\.[a-z]{2,}(?:\/.*)?$/i.test(trimmedLabel)) return trimmedLabel;
      return `${trimmedLabel} ${url}`;
    });
  }
  if (Array.isArray(value)) return value.map(sanitizeBrowserAgentTaskValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, sanitizeBrowserAgentTaskValue(entry)]));
}
