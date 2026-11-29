import { parseSector } from "./sectors";

export type PanDirection = "left" | "right" | "up" | "down";

export type EsperCommand =
  | { action: "zoom_in"; amount: number }
  | { action: "zoom_out"; amount: number }
  | { action: "pan"; direction: PanDirection; amount: number }
  | { action: "move_to_sector"; sector: string; zoom?: number }
  | { action: "zoom_sector"; sector: string; zoom: number }
  | { action: "enhance"; mode?: "enhance" | "outpaint" }
  | { action: "outpaint" }
  | { action: "reset" }
  | { action: "hardcopy" }
  | { action: "undo" }
  | { action: "redo" }
  | { action: "compare" }
  | { action: "hold" }
  | { action: "noop"; message: string };

const VALID_DIRECTIONS = new Set<PanDirection>(["left", "right", "up", "down"]);

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/**
 * Validate and normalize an arbitrary JSON array/object from an LLM into typed EsperCommands.
 */
export function sanitizeCommands(raw: unknown): EsperCommand[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? [raw] : [];
  const result: EsperCommand[] = [];

  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const action = typeof record.action === "string" ? record.action.trim().toLowerCase() : "";

    switch (action) {
      case "zoom_in":
        result.push({ action: "zoom_in", amount: clampNumber(record.amount, 1, 10, 1) });
        break;
      case "zoom_out":
        result.push({ action: "zoom_out", amount: clampNumber(record.amount, 1, 10, 1) });
        break;
      case "pan": {
        const dir = typeof record.direction === "string" ? record.direction.trim().toLowerCase() : "";
        if (VALID_DIRECTIONS.has(dir as PanDirection)) {
          result.push({
            action: "pan",
            direction: dir as PanDirection,
            amount: clampNumber(record.amount, 1, 5, 1),
          });
        }
        break;
      }
      case "move_to_sector": {
        const parsed = typeof record.sector === "string" ? parseSector(record.sector) : null;
        if (parsed) {
          const zoom = record.zoom !== undefined ? clampNumber(record.zoom, 1, 100, 2) : undefined;
          result.push({ action: "move_to_sector", sector: parsed.code, zoom });
        }
        break;
      }
      case "zoom_sector": {
        const parsed = typeof record.sector === "string" ? parseSector(record.sector) : null;
        if (parsed) {
          result.push({
            action: "zoom_sector",
            sector: parsed.code,
            zoom: clampNumber(record.zoom, 1.5, 100, 5),
          });
        }
        break;
      }
      case "enhance":
        result.push({ action: "enhance" });
        break;
      case "outpaint":
        result.push({ action: "outpaint" });
        break;
      case "reset":
        result.push({ action: "reset" });
        break;
      case "hardcopy":
        result.push({ action: "hardcopy" });
        break;
      case "undo":
        result.push({ action: "undo" });
        break;
      case "redo":
        result.push({ action: "redo" });
        break;
      case "compare":
        result.push({ action: "compare" });
        break;
      case "hold":
        result.push({ action: "hold" });
        break;
      case "noop":
        result.push({
          action: "noop",
          message: typeof record.message === "string" && record.message.trim()
            ? record.message.trim().slice(0, 160)
            : "ACKNOWLEDGED",
        });
        break;
      default:
        break;
    }
  }

  return result;
}

/**
 * Fast deterministic parser for canonical ESPER commands (used for unit tests,
 * instant typed shortcuts, and offline fallback when AI is unavailable).
 */
export function parseLocalCommand(input: string): EsperCommand[] | null {
  const text = input.trim().toLowerCase();
  if (!text) return null;

  // Direct single-word or simple commands
  if (/^(stop|hold|freeze|wait|pause)$/.test(text)) return [{ action: "hold" }];
  if (/^(reset|home|pull back all the way|full frame)$/.test(text)) return [{ action: "reset" }];
  if (/^(hard\s*copy|print|save|download|snapshot|export)$/.test(text)) return [{ action: "hardcopy" }];
  if (/^(undo|back|step back)$/.test(text)) return [{ action: "undo" }];
  if (/^(redo|forward|step forward)$/.test(text)) return [{ action: "redo" }];
  if (/^(compare|split|before\s*(?:and|\/|&)\s*after)$/.test(text)) return [{ action: "compare" }];
  if (/^(outpaint|expand(?:\s+frame)?|zoom\s+out\s+and\s+expand)$/.test(text)) {
    return [{ action: "outpaint" }];
  }
  if (/^(enhance|sharpen|resolve|clean\s+that\s+up)$/.test(text)) {
    return [{ action: "enhance" }];
  }

  // "enhance B4" / "zoom B-4 and enhance" / "sector E5"
  const sectorEnhanceMatch = text.match(/^(?:enhance|resolve)\s+(?:sector\s+)?([a-j][\s\-:]?\d{1,2})$/i);
  if (sectorEnhanceMatch) {
    const sector = parseSector(sectorEnhanceMatch[1]);
    if (sector) {
      return [
        { action: "zoom_sector", sector: sector.code, zoom: 4 },
        { action: "enhance" },
      ];
    }
  }

  const sectorZoomMatch = text.match(/^(?:zoom(?:\s+in)?(?:\s+on)?|go\s+to|focus(?:\s+on)?|sector|move\s+to)\s+(?:sector\s+)?([a-j][\s\-:]?\d{1,2})(?:\s+and\s+(enhance|resolve))?$/i);
  if (sectorZoomMatch) {
    const sector = parseSector(sectorZoomMatch[1]);
    if (sector) {
      const cmds: EsperCommand[] = [{ action: "zoom_sector", sector: sector.code, zoom: 4 }];
      if (sectorZoomMatch[2]) cmds.push({ action: "enhance" });
      return cmds;
    }
  }

  // "zoom center" / "zoom in" / "zoom out"
  if (/^zoom\s+(?:in\s+on\s+)?center$/.test(text)) {
    return [{ action: "zoom_sector", sector: "E-5", zoom: 4 }];
  }
  if (/^zoom\s+in(?:\s+(\d+))?$/.test(text)) {
    const m = text.match(/^zoom\s+in(?:\s+(\d+))?$/);
    return [{ action: "zoom_in", amount: clampNumber(m?.[1], 1, 10, 2) }];
  }
  if (/^zoom\s+out(?:\s+(\d+))?$/.test(text)) {
    const m = text.match(/^zoom\s+out(?:\s+(\d+))?$/);
    return [{ action: "zoom_out", amount: clampNumber(m?.[1], 1, 10, 2) }];
  }

  // "track left" / "pan right 2" / "move up"
  const panMatch = text.match(/^(?:track|pan|move|pull)\s+(left|right|up|down)(?:\s+(\d+))?$/);
  if (panMatch) {
    return [{
      action: "pan",
      direction: panMatch[1] as PanDirection,
      amount: clampNumber(panMatch[2], 1, 5, 1),
    }];
  }

  return null;
}

/**
 * Format an array of EsperCommands into a concise telemetry summary string.
 */
export function formatCommandSummary(commands: EsperCommand[]): string {
  return commands
    .map((c) => {
      switch (c.action) {
        case "pan":
          return `TRACK ${c.direction.toUpperCase()}${c.amount > 1 ? ` x${c.amount}` : ""}`;
        case "zoom_in":
          return `ZOOM IN${c.amount > 1 ? ` x${c.amount}` : ""}`;
        case "zoom_out":
          return `PULL BACK${c.amount > 1 ? ` x${c.amount}` : ""}`;
        case "move_to_sector":
          return `CENTER → ${c.sector}${c.zoom ? ` @${c.zoom}x` : ""}`;
        case "zoom_sector":
          return `LOCK → ${c.sector} @${c.zoom}x`;
        case "outpaint":
          return "EXPAND FRAME";
        case "hardcopy":
          return "HARD COPY";
        case "noop":
          return c.message;
        default:
          return c.action.toUpperCase();
      }
    })
    .join(" → ");
}
