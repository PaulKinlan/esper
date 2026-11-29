export interface TileLayer {
  img: HTMLImageElement;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HistoryNode {
  id: string;
  parentId: string | null;
  label: string;
  mode: "ORIGINAL" | "ENHANCE" | "OUTPAINT";
  sector: string;
  zoom: number;
  panX: number;
  panY: number;
  imageWidth: number;
  imageHeight: number;
  baseImage: HTMLImageElement;
  tiles: TileLayer[];
  thumbnailUrl: string;
  timestamp: string;
}

/**
 * Create a compact thumbnail data URL for a history entry.
 */
export function createThumbnail(
  baseImage: HTMLImageElement,
  tiles: TileLayer[],
  width = 160,
  height = 100,
): string {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const ctx = c.getContext("2d");
  if (!ctx) return "";

  ctx.fillStyle = "#050608";
  ctx.fillRect(0, 0, width, height);

  const scale = Math.min(width / baseImage.naturalWidth, height / baseImage.naturalHeight);
  const drawW = baseImage.naturalWidth * scale;
  const drawH = baseImage.naturalHeight * scale;
  const ox = (width - drawW) / 2;
  const oy = (height - drawH) / 2;

  ctx.drawImage(baseImage, ox, oy, drawW, drawH);
  for (const tile of tiles) {
    ctx.drawImage(tile.img, ox + tile.x * scale, oy + tile.y * scale, tile.w * scale, tile.h * scale);
  }
  return c.toDataURL("image/jpeg", 0.78);
}

/**
 * Export a horizontal ESPER Zoom Lineage Contact Sheet PNG/JPEG containing
 * every step in the current session history with sector/magnification stamps.
 */
export function exportZoomStrip(nodes: HistoryNode[]): string | null {
  if (nodes.length === 0) return null;

  const frameW = 480;
  const frameH = 300;
  const headerH = 56;
  const footerH = 48;
  const gap = 20;
  const pad = 24;

  const totalW = pad * 2 + nodes.length * frameW + Math.max(0, nodes.length - 1) * gap;
  const totalH = headerH + frameH + footerH + pad * 2;

  const canvas = document.createElement("canvas");
  canvas.width = totalW;
  canvas.height = totalH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#06080c";
  ctx.fillRect(0, 0, totalW, totalH);

  // Header
  ctx.fillStyle = "#ff8a2b";
  ctx.font = "bold 22px monospace";
  ctx.fillText("LAPD ESPER // ZOOM LINEAGE HARD COPY", pad, pad + 24);
  ctx.fillStyle = "#19ff8c";
  ctx.font = "13px monospace";
  ctx.fillText(`FRAMES: ${nodes.length}   EXPORTED: ${new Date().toISOString()}`, pad, pad + 44);

  nodes.forEach((node, idx) => {
    const fx = pad + idx * (frameW + gap);
    const fy = pad + headerH;

    ctx.fillStyle = "#0c1018";
    ctx.fillRect(fx, fy, frameW, frameH);

    const scale = Math.min(frameW / node.imageWidth, frameH / node.imageHeight);
    const dw = node.imageWidth * scale;
    const dh = node.imageHeight * scale;
    const ox = fx + (frameW - dw) / 2;
    const oy = fy + (frameH - dh) / 2;

    ctx.save();
    ctx.beginPath();
    ctx.rect(fx, fy, frameW, frameH);
    ctx.clip();
    ctx.drawImage(node.baseImage, ox, oy, dw, dh);
    for (const tile of node.tiles) {
      ctx.drawImage(tile.img, ox + tile.x * scale, oy + tile.y * scale, tile.w * scale, tile.h * scale);
    }
    ctx.restore();

    ctx.strokeStyle = idx === nodes.length - 1 ? "#19ff8c" : "#ff7b1c";
    ctx.lineWidth = 2;
    ctx.strokeRect(fx, fy, frameW, frameH);

    ctx.fillStyle = "#ff9e44";
    ctx.font = "bold 13px monospace";
    ctx.fillText(`#${idx + 1} ${node.mode} — SECTOR ${node.sector} @ ${node.zoom.toFixed(2)}x`, fx, fy + frameH + 22);
    ctx.fillStyle = "#7a8699";
    ctx.font = "11px monospace";
    ctx.fillText(`${node.imageWidth}x${node.imageHeight}px • ${node.timestamp}`, fx, fy + frameH + 40);
  });

  return canvas.toDataURL("image/jpeg", 0.92);
}
