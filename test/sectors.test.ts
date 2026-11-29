import { describe, expect, it } from "vitest";
import {
  formatSector,
  parseSector,
  sectorToNormalizedCenter,
  stepSector,
} from "../src/shared/sectors";

describe("Grid sector parsing & navigation", () => {
  it("parses canonical and relaxed sector strings", () => {
    expect(parseSector("A-1")).toEqual({ col: 0, row: 0, code: "A-1" });
    expect(parseSector("b4")).toEqual({ col: 1, row: 3, code: "B-4" });
    expect(parseSector("  j 10 ")).toEqual({ col: 9, row: 9, code: "J-10" });
    expect(parseSector("E:5")).toEqual({ col: 4, row: 4, code: "E-5" });
  });

  it("rejects out-of-bounds sector strings", () => {
    expect(parseSector("K-1")).toBeNull();
    expect(parseSector("A-0")).toBeNull();
    expect(parseSector("A-11")).toBeNull();
    expect(parseSector("invalid")).toBeNull();
  });

  it("computes normalized center coordinates", () => {
    const a1 = parseSector("A-1")!;
    expect(sectorToNormalizedCenter(a1)).toEqual({ x: 0.05, y: 0.05 });

    const j10 = parseSector("J-10")!;
    expect(sectorToNormalizedCenter(j10)).toEqual({ x: 0.95, y: 0.95 });
  });

  it("steps and clamps sectors within 10x10 grid", () => {
    const origin = parseSector("A-1")!;
    expect(stepSector(origin, -1, -1).code).toBe("A-1");
    expect(stepSector(origin, 1, 2).code).toBe("B-3");
    expect(formatSector(99, -5)).toBe("J-1");
  });
});
