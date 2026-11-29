import { describe, expect, it } from "vitest";
import {
  formatCommandSummary,
  parseLocalCommand,
  sanitizeCommands,
} from "../src/shared/commands";

describe("Local command parser", () => {
  it("parses canonical ESPER voice/text shortcuts", () => {
    expect(parseLocalCommand("enhance B4")).toEqual([
      { action: "zoom_sector", sector: "B-4", zoom: 4 },
      { action: "enhance" },
    ]);
    expect(parseLocalCommand("zoom center")).toEqual([
      { action: "zoom_sector", sector: "E-5", zoom: 4 },
    ]);
    expect(parseLocalCommand("track left")).toEqual([
      { action: "pan", direction: "left", amount: 1 },
    ]);
    expect(parseLocalCommand("outpaint")).toEqual([{ action: "outpaint" }]);
    expect(parseLocalCommand("hard copy")).toEqual([{ action: "hardcopy" }]);
    expect(parseLocalCommand("undo")).toEqual([{ action: "undo" }]);
    expect(parseLocalCommand("compare")).toEqual([{ action: "compare" }]);
  });

  it("returns null for freeform natural language that needs LLM interpretation", () => {
    expect(parseLocalCommand("zoom in on the reflection in her left eye")).toBeNull();
  });
});

describe("Command sanitizer", () => {
  it("clamps parameters and strips unknown actions", () => {
    const sanitized = sanitizeCommands([
      { action: "zoom_in", amount: 999 },
      { action: "pan", direction: "diagonal", amount: 2 },
      { action: "pan", direction: "right", amount: 3 },
      { action: "zoom_sector", sector: "g4", zoom: 8 },
      { action: "hack_mainframe" },
    ]);

    expect(sanitized).toEqual([
      { action: "zoom_in", amount: 10 },
      { action: "pan", direction: "right", amount: 3 },
      { action: "zoom_sector", sector: "G-4", zoom: 8 },
    ]);

    expect(formatCommandSummary(sanitized)).toBe("ZOOM IN x10 → TRACK RIGHT x3 → LOCK → G-4 @8x");
  });
});
