export const GRID_COLS = "ABCDEFGHIJ";
export const GRID_SIZE = 10;

export interface SectorCoord {
  /** Zero-based column index (0 = A .. 9 = J) */
  col: number;
  /** Zero-based row index (0 = 1 .. 9 = 10) */
  row: number;
  /** Canonical formatted sector code, e.g. "E-5" */
  code: string;
}

/**
 * Parse a sector coordinate string such as "E-5", "b4", or "J10"
 * into zero-based grid indices. Returns null if out of bounds.
 */
export function parseSector(input: string): SectorCoord | null {
  const trimmed = input.trim().toUpperCase();
  const match = trimmed.match(/^([A-J])[\s\-:]?(\d{1,2})$/);
  if (!match) return null;

  const col = match[1].charCodeAt(0) - 65;
  const rowNum = Number.parseInt(match[2], 10);
  if (!Number.isFinite(rowNum) || rowNum < 1 || rowNum > GRID_SIZE) {
    return null;
  }

  const row = rowNum - 1;
  return {
    col,
    row,
    code: formatSector(col, row),
  };
}

/**
 * Format zero-based column and row indices into canonical "A-1" .. "J-10" notation.
 */
export function formatSector(col: number, row: number): string {
  const clampedCol = Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(col)));
  const clampedRow = Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(row)));
  return `${GRID_COLS[clampedCol]}-${clampedRow + 1}`;
}

/**
 * Compute normalized [0..1] center coordinates for a given sector.
 */
export function sectorToNormalizedCenter(sector: SectorCoord): { x: number; y: number } {
  return {
    x: (sector.col + 0.5) / GRID_SIZE,
    y: (sector.row + 0.5) / GRID_SIZE,
  };
}

/**
 * Step a sector coordinate by (dCol, dRow), clamped to the 10x10 grid.
 */
export function stepSector(sector: SectorCoord, dCol: number, dRow: number): SectorCoord {
  const col = Math.max(0, Math.min(GRID_SIZE - 1, sector.col + dCol));
  const row = Math.max(0, Math.min(GRID_SIZE - 1, sector.row + dRow));
  return { col, row, code: formatSector(col, row) };
}
