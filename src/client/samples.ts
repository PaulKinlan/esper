export interface SamplePhoto {
  id: string;
  title: string;
  caseId: string;
  subtitle: string;
  suggestedSector: string;
  render: () => string;
}

function createCanvas(w = 1600, h = 1000): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  return { canvas, ctx };
}

function addFilmGrain(ctx: CanvasRenderingContext2D, w: number, h: number, intensity = 14): void {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  let seed = 1337;
  for (let i = 0; i < d.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const noise = ((seed & 0xff) / 255 - 0.5) * intensity;
    d[i] = Math.max(0, Math.min(255, d[i] + noise));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + noise));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + noise));
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Sample 1: Leon's Apartment 9732 — Classic ESPER interior with Venetian blinds,
 * reflective vanity mirror, glass table, and warm/cyan neon contrast.
 */
function renderLeonsApartment(): string {
  const w = 1600;
  const h = 1000;
  const { canvas, ctx } = createCanvas(w, h);

  // Background wall gradient
  const wall = ctx.createLinearGradient(0, 0, w, h);
  wall.addColorStop(0, "#0b111a");
  wall.addColorStop(0.55, "#191514");
  wall.addColorStop(1, "#09090d");
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, w, h);

  // Left Venetian blind window with cyan/amber street glow
  const winX = 90;
  const winY = 110;
  const winW = 420;
  const winH = 580;
  const glow = ctx.createLinearGradient(winX, winY, winX + winW, winY + winH);
  glow.addColorStop(0, "#104c63");
  glow.addColorStop(0.5, "#ff7b29");
  glow.addColorStop(1, "#0d2536");
  ctx.fillStyle = glow;
  ctx.fillRect(winX, winY, winW, winH);

  // Slats
  ctx.fillStyle = "rgba(8, 10, 14, 0.85)";
  for (let y = winY + 12; y < winY + winH; y += 22) {
    ctx.fillRect(winX, y, winW, 11);
  }
  // Light shafts across floor
  ctx.fillStyle = "rgba(255, 138, 55, 0.08)";
  ctx.beginPath();
  ctx.moveTo(winX + winW, winY);
  ctx.lineTo(w * 0.72, h);
  ctx.lineTo(winX, h);
  ctx.lineTo(winX, winY + winH);
  ctx.closePath();
  ctx.fill();

  // Convex mirror / reflection frame in sector G-4 / H-4
  const mx = 1080;
  const my = 310;
  ctx.save();
  ctx.beginPath();
  ctx.arc(mx, my, 155, 0, Math.PI * 2);
  ctx.fillStyle = "#2b211a";
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = "#8a5a30";
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(mx, my, 140, 0, Math.PI * 2);
  ctx.clip();
  const mirrorGrad = ctx.createRadialGradient(mx - 30, my - 30, 15, mx, my, 150);
  mirrorGrad.addColorStop(0, "#384e5c");
  mirrorGrad.addColorStop(0.5, "#1d2730");
  mirrorGrad.addColorStop(1, "#080b10");
  ctx.fillStyle = mirrorGrad;
  ctx.fillRect(mx - 150, my - 150, 300, 300);

  // Mysterious silhouette + warm lamp inside mirror reflection
  ctx.fillStyle = "rgba(255, 162, 82, 0.75)";
  ctx.beginPath();
  ctx.arc(mx - 58, my - 25, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#0a0d12";
  ctx.beginPath();
  ctx.arc(mx + 22, my - 10, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(mx - 16, my + 18, 76, 125);
  ctx.restore();

  // Desk & glass bottle / framed photo in foreground
  ctx.fillStyle = "#17110d";
  ctx.fillRect(0, 720, w, 280);
  ctx.fillStyle = "#291d15";
  ctx.fillRect(540, 680, 620, 48);

  // Glowing CRT monitor silhouette on desk
  ctx.fillStyle = "#0d1b1e";
  ctx.fillRect(610, 500, 210, 175);
  ctx.strokeStyle = "#3f5357";
  ctx.lineWidth = 8;
  ctx.strokeRect(610, 500, 210, 175);
  ctx.fillStyle = "#19ff8c";
  ctx.font = "bold 16px monospace";
  ctx.fillText("VK-TEST // 9732", 638, 548);
  ctx.fillStyle = "rgba(25,255,140,0.4)";
  ctx.fillRect(635, 568, 150, 3);
  ctx.fillRect(635, 584, 110, 3);
  ctx.fillRect(635, 600, 130, 3);

  // Glass tumbler catching light
  ctx.strokeStyle = "rgba(180, 235, 255, 0.7)";
  ctx.lineWidth = 3;
  ctx.strokeRect(930, 610, 46, 68);
  ctx.fillStyle = "rgba(255, 140, 40, 0.35)";
  ctx.fillRect(932, 642, 42, 34);

  addFilmGrain(ctx, w, h, 16);
  return canvas.toDataURL("image/jpeg", 0.92);
}

/**
 * Sample 2: Sector 4 Overpass — Rainy cyberpunk alley with neon kanji signage,
 * wet asphalt reflections, and a distant spinner craft.
 */
function renderSectorOverpass(): string {
  const w = 1600;
  const h = 1000;
  const { canvas, ctx } = createCanvas(w, h);

  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.65);
  sky.addColorStop(0, "#050811");
  sky.addColorStop(0.6, "#141d2e");
  sky.addColorStop(1, "#2a1612");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Megastructure towers
  const towers = [
    [0, 110, 270, 610, "#0b101b"],
    [250, 60, 240, 660, "#0f1522"],
    [1080, 40, 260, 680, "#0e1320"],
    [1310, 90, 290, 630, "#090d16"],
    [580, 180, 440, 500, "#121724"],
  ] as const;

  for (const [x, y, bw, bh, color] of towers) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, bw, bh);
    // Tiny lit windows
    for (let wy = y + 24; wy < y + bh - 40; wy += 24) {
      for (let wx = x + 18; wx < x + bw - 20; wx += 28) {
        if ((wx * 7 + wy * 13) % 5 === 0) {
          ctx.fillStyle = (wx + wy) % 3 === 0 ? "rgba(255, 145, 50, 0.6)" : "rgba(90, 210, 255, 0.5)";
          ctx.fillRect(wx, wy, 12, 8);
        }
      }
    }
  }

  // Neon signs
  ctx.save();
  ctx.shadowColor = "#ff5500";
  ctx.shadowBlur = 24;
  ctx.strokeStyle = "#ff7722";
  ctx.lineWidth = 4;
  ctx.strokeRect(290, 210, 170, 260);
  ctx.fillStyle = "#ff9944";
  ctx.font = "bold 36px monospace";
  ctx.fillText("龍門", 332, 300);
  ctx.font = "bold 20px monospace";
  ctx.fillText("NOODLE", 328, 355);
  ctx.fillText("SECTOR 4", 318, 395);

  ctx.shadowColor = "#00e5ff";
  ctx.strokeStyle = "#33eeff";
  ctx.strokeRect(1110, 180, 190, 120);
  ctx.fillStyle = "#7af5ff";
  ctx.font = "bold 26px monospace";
  ctx.fillText("TYRELL", 1148, 232);
  ctx.font = "16px monospace";
  ctx.fillText("OFF-WORLD", 1146, 266);
  ctx.restore();

  // Spinner silhouette hovering in center-upper sky (E-3 / F-3)
  ctx.save();
  ctx.fillStyle = "#080a0f";
  ctx.beginPath();
  ctx.moveTo(730, 310);
  ctx.lineTo(860, 295);
  ctx.lineTo(905, 322);
  ctx.lineTo(855, 342);
  ctx.lineTo(725, 336);
  ctx.closePath();
  ctx.fill();
  // Headlights / thruster glow
  ctx.fillStyle = "#66f2ff";
  ctx.fillRect(722, 320, 14, 6);
  ctx.fillStyle = "#ff4d1a";
  ctx.fillRect(888, 316, 16, 6);
  ctx.restore();

  // Wet street asphalt & reflections
  const street = ctx.createLinearGradient(0, 680, 0, h);
  street.addColorStop(0, "#0a0e16");
  street.addColorStop(1, "#04060a");
  ctx.fillStyle = street;
  ctx.fillRect(0, 680, w, 320);

  for (let i = 0; i < 45; i++) {
    const ry = 695 + i * 7;
    ctx.fillStyle = i % 2 === 0 ? "rgba(255, 110, 30, 0.16)" : "rgba(40, 220, 255, 0.14)";
    ctx.fillRect(280 + (i % 5) * 20, ry, 210, 3);
    ctx.fillRect(1080 - (i % 4) * 15, ry, 230, 3);
  }

  // Diagonal rain streaks
  ctx.strokeStyle = "rgba(180, 220, 255, 0.14)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 320; i++) {
    const rx = (i * 97) % w;
    const ry = (i * 193) % h;
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx - 14, ry + 42);
    ctx.stroke();
  }

  addFilmGrain(ctx, w, h, 14);
  return canvas.toDataURL("image/jpeg", 0.92);
}

/**
 * Sample 3: Tyrell Lab Ocular Scan — Extreme macro eye study with
 * faint architectural reflections inside the cornea for ESPER zoom testing.
 */
function renderOcularScan(): string {
  const w = 1600;
  const h = 1000;
  const { canvas, ctx } = createCanvas(w, h);

  // Skin / eyelid tone
  const skin = ctx.createRadialGradient(800, 500, 120, 800, 500, 900);
  skin.addColorStop(0, "#4e3326");
  skin.addColorStop(0.6, "#2c1c16");
  skin.addColorStop(1, "#0d0908");
  ctx.fillStyle = skin;
  ctx.fillRect(0, 0, w, h);

  const cx = 800;
  const cy = 500;

  // Sclera almond shape
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(310, cy);
  ctx.quadraticCurveTo(cx, 170, 1290, cy);
  ctx.quadraticCurveTo(cx, 830, 310, cy);
  ctx.closePath();
  ctx.clip();

  const sclera = ctx.createRadialGradient(cx, cy, 180, cx, cy, 520);
  sclera.addColorStop(0, "#e6ddd5");
  sclera.addColorStop(0.75, "#bba69a");
  sclera.addColorStop(1, "#5c3b32");
  ctx.fillStyle = sclera;
  ctx.fillRect(280, 150, 1040, 700);

  // Iris
  const irisRadius = 225;
  const iris = ctx.createRadialGradient(cx, cy, 65, cx, cy, irisRadius);
  iris.addColorStop(0, "#235a58");
  iris.addColorStop(0.45, "#428b79");
  iris.addColorStop(0.85, "#1c3f3d");
  iris.addColorStop(1, "#091718");
  ctx.beginPath();
  ctx.arc(cx, cy, irisRadius, 0, Math.PI * 2);
  ctx.fillStyle = iris;
  ctx.fill();

  // Radial iris fibers
  for (let a = 0; a < 180; a++) {
    const rad = (a * Math.PI * 2) / 180;
    ctx.strokeStyle = a % 3 === 0 ? "rgba(210, 240, 190, 0.2)" : "rgba(15, 45, 45, 0.35)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * 76, cy + Math.sin(rad) * 76);
    ctx.lineTo(cx + Math.cos(rad) * (irisRadius - 8), cy + Math.sin(rad) * (irisRadius - 8));
    ctx.stroke();
  }

  // Pupil with hidden window/city reflection
  ctx.beginPath();
  ctx.arc(cx, cy, 82, 0, Math.PI * 2);
  ctx.fillStyle = "#040608";
  ctx.fill();

  // Specular corneal reflection showing distant arched window + figure
  ctx.fillStyle = "rgba(170, 235, 255, 0.55)";
  ctx.beginPath();
  ctx.ellipse(cx - 48, cy - 42, 34, 22, -0.35, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(255, 175, 95, 0.45)";
  ctx.fillRect(cx + 22, cy - 26, 26, 34);
  ctx.fillStyle = "rgba(12, 16, 22, 0.85)";
  ctx.fillRect(cx + 31, cy - 12, 8, 20);
  ctx.restore();

  // Eyelid shadow rim
  ctx.strokeStyle = "#0b0706";
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(310, cy);
  ctx.quadraticCurveTo(cx, 170, 1290, cy);
  ctx.stroke();

  addFilmGrain(ctx, w, h, 18);
  return canvas.toDataURL("image/jpeg", 0.92);
}

export const SAMPLE_PHOTOS: SamplePhoto[] = [
  {
    id: "leons-apartment",
    title: "LEON'S APARTMENT",
    caseId: "CASE #9732-A",
    subtitle: "Interior mirror & CRT desk reflection",
    suggestedSector: "G-4",
    render: renderLeonsApartment,
  },
  {
    id: "sector-overpass",
    title: "SECTOR 4 OVERPASS",
    caseId: "CASE #4419-N",
    subtitle: "Rainy neon alley & spinner craft",
    suggestedSector: "F-3",
    render: renderSectorOverpass,
  },
  {
    id: "ocular-scan",
    title: "TYRELL OCULAR SCAN",
    caseId: "VOIGHT-KAMPFF #08",
    subtitle: "Corneal reflection macro test",
    suggestedSector: "E-5",
    render: renderOcularScan,
  },
];
