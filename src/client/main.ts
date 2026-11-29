import "./styles.css";
import {
  formatCommandSummary,
  parseLocalCommand,
  type EsperCommand,
  type PanDirection,
} from "../shared/commands";
import {
  DEFAULT_IMAGE_MODEL,
  DEFAULT_INTERPRET_MODEL,
  IMAGE_MODELS,
  INTERPRET_MODELS,
  type ModelOption,
} from "../shared/models";
import {
  formatSector,
  GRID_COLS,
  GRID_SIZE,
  parseSector,
  sectorToNormalizedCenter,
  stepSector,
  type SectorCoord,
} from "../shared/sectors";
import {
  createThumbnail,
  exportZoomStrip,
  type HistoryNode,
  type TileLayer,
} from "./history";
import { SAMPLE_PHOTOS } from "./samples";

interface ViewportInfo {
  srcX: number;
  srcY: number;
  srcW: number;
  srcH: number;
  viewLeft: number;
  viewTop: number;
  viewRight: number;
  viewBottom: number;
  viewW: number;
  viewH: number;
  imgScreenX: number;
  imgScreenY: number;
  imgDispW: number;
  imgDispH: number;
  scale: number;
  cw: number;
  ch: number;
  needsOutpaint: boolean;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: (track?: MediaStreamTrack) => void;
  stop: () => void;
}

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 200;
const ZOOM_STEP = 1.4;
const PAN_STEP_FACTOR = 0.15;

function byId<T = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required element #${id}`);
  return el as unknown as T;
}

const canvas = byId<HTMLCanvasElement>("viewport-canvas");
const ctx = canvas.getContext("2d")!;
const container = byId<HTMLDivElement>("viewport-container");
const sectorGridSvg = byId<SVGSVGElement>("sector-grid-svg");
const uploadOverlay = byId<HTMLElement>("upload-overlay");
const fileInput = byId<HTMLInputElement>("file-input");
const commandLog = byId<HTMLDivElement>("command-log");
const srLive = byId<HTMLDivElement>("sr-live");
const processing = byId<HTMLDivElement>("processing");
const processingLabel = byId<HTMLDivElement>("processing-label");

const compareOverlay = byId<HTMLDivElement>("compare-overlay");
const compareDivider = byId<HTMLDivElement>("compare-divider");
const compareRange = byId<HTMLInputElement>("compare-range");

const voiceOverlay = byId<HTMLDivElement>("voice-overlay");
const voiceLiveTranscript = byId<HTMLDivElement>("voice-live-transcript");
const voiceStateLabel = byId<HTMLDivElement>("voice-state-label");
const micSelect = byId<HTMLSelectElement>("mic-select");
const micLevelEl = byId<HTMLSpanElement>("mic-level");
const waveBars = Array.from(document.querySelectorAll<HTMLDivElement>(".wave-bar"));

const commandForm = byId<HTMLFormElement>("command-form");
const commandInput = byId<HTMLInputElement>("command-input");
const btnExec = byId<HTMLButtonElement>("btn-exec");
const quickChips = Array.from(document.querySelectorAll<HTMLButtonElement>(".chip-btn"));

const historyList = byId<HTMLOListElement>("history-list");
const btnExportStrip = byId<HTMLButtonElement>("btn-export-strip");
const imageModelSelect = byId<HTMLSelectElement>("image-model-select");
const interpretModelSelect = byId<HTMLSelectElement>("interpret-model-select");

const btnEnhance = byId<HTMLButtonElement>("btn-enhance");
const btnCompare = byId<HTMLButtonElement>("btn-compare");
const btnUndo = byId<HTMLButtonElement>("btn-undo");
const btnRedo = byId<HTMLButtonElement>("btn-redo");
const btnReset = byId<HTMLButtonElement>("btn-reset");
const btnHardcopy = byId<HTMLButtonElement>("btn-hardcopy");
const btnVoice = byId<HTMLButtonElement>("btn-voice");
const btnMotion = byId<HTMLButtonElement>("btn-motion");
const btnContrast = byId<HTMLButtonElement>("btn-contrast");
const btnLogout = byId<HTMLButtonElement>("btn-logout");

const authDialog = byId<HTMLDialogElement>("auth-dialog");
const authForm = byId<HTMLFormElement>("auth-form");
const passwordInput = byId<HTMLInputElement>("login-password");
const loginSubmitBtn = byId<HTMLButtonElement>("login-submit");
const loginError = byId<HTMLDivElement>("login-error");

const samplesDialog = byId<HTMLDialogElement>("samples-dialog");
const helpDialog = byId<HTMLDialogElement>("help-dialog");

const state = {
  authenticated: false,
  openAccess: false,
  imageLoaded: false,
  zoom: 1,
  panX: 0,
  panY: 0,
  imageWidth: 0,
  imageHeight: 0,
  targetSector: { col: 4, row: 4, code: "E-5" } as SectorCoord,
  listening: false,
  recognition: null as SpeechRecognitionLike | null,
  isDragging: false,
  dragStartX: 0,
  dragStartY: 0,
  panStartX: 0,
  panStartY: 0,
  animating: false,
  enhancing: false,
  comparing: false,
  comparePercent: 50,
  reducedMotion: false,
  highContrast: false,
};

let baseImage: HTMLImageElement | null = null;
let tiles: TileLayer[] = [];
let historyNodes: HistoryNode[] = [];
let historyIndex = -1;

const commandHistory: string[] = [];
let commandHistoryCursor = -1;

let micStream: MediaStream | null = null;
let micTrack: MediaStreamTrack | null = null;
let audioCtx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let levelRAF: number | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function announce(msg: string): void {
  srLive.textContent = msg;
}

function logCommand(type: "system" | "voice" | "error", text: string): void {
  const entry = document.createElement("div");
  entry.className = `command-entry ${type}`;
  const ts = new Date().toLocaleTimeString("en-US", { hour12: false });
  entry.textContent = `[${ts}] ${text}`;
  commandLog.appendChild(entry);
  while (commandLog.children.length > 7) {
    commandLog.removeChild(commandLog.firstChild!);
  }
  setTimeout(() => {
    if (entry.parentNode) {
      entry.style.transition = "opacity 1.5s";
      entry.style.opacity = "0";
      setTimeout(() => entry.remove(), 1500);
    }
  }, 8500);
}

// ===== ACCESSIBILITY PREFERENCES =====
function applyPreferences(): void {
  document.body.dataset.reducedMotion = String(state.reducedMotion);
  document.body.dataset.highContrast = String(state.highContrast);
  btnMotion.setAttribute("aria-pressed", String(state.reducedMotion));
  btnMotion.textContent = state.reducedMotion ? "FX OFF" : "CRT FX";
  btnContrast.setAttribute("aria-pressed", String(state.highContrast));
}

function initPreferences(): void {
  const prefersReduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const savedMotion = localStorage.getItem("esper-reduced-motion");
  const savedContrast = localStorage.getItem("esper-high-contrast");
  state.reducedMotion = savedMotion !== null ? savedMotion === "true" : prefersReduced;
  state.highContrast = savedContrast === "true";
  applyPreferences();

  btnMotion.onclick = () => {
    state.reducedMotion = !state.reducedMotion;
    localStorage.setItem("esper-reduced-motion", String(state.reducedMotion));
    applyPreferences();
    announce(state.reducedMotion ? "Reduced motion enabled" : "CRT effects enabled");
  };
  btnContrast.onclick = () => {
    state.highContrast = !state.highContrast;
    localStorage.setItem("esper-high-contrast", String(state.highContrast));
    applyPreferences();
    announce(state.highContrast ? "High contrast phosphor mode enabled" : "Standard phosphor mode enabled");
  };
}

// ===== MODELS =====
function populateSelect(select: HTMLSelectElement, models: ModelOption[], defaultId: string): void {
  select.innerHTML = "";
  for (const m of models) {
    const opt = document.createElement("option");
    opt.value = m.id;
    opt.textContent = m.label;
    opt.title = m.notes;
    select.appendChild(opt);
  }
  select.value = defaultId;
}

async function loadModelsConfig(): Promise<void> {
  populateSelect(imageModelSelect, IMAGE_MODELS, DEFAULT_IMAGE_MODEL);
  populateSelect(interpretModelSelect, INTERPRET_MODELS, DEFAULT_INTERPRET_MODEL);

  try {
    const resp = await fetch("/api/models");
    if (!resp.ok) return;
    const data = (await resp.json()) as {
      defaults?: { imageModel?: string; interpretModel?: string };
      imageModels?: ModelOption[];
      interpretModels?: ModelOption[];
    };
    if (data.imageModels?.length) {
      populateSelect(
        imageModelSelect,
        data.imageModels,
        data.defaults?.imageModel || DEFAULT_IMAGE_MODEL,
      );
    }
    if (data.interpretModels?.length) {
      populateSelect(
        interpretModelSelect,
        data.interpretModels,
        data.defaults?.interpretModel || DEFAULT_INTERPRET_MODEL,
      );
    }
  } catch {
    // Keep client defaults
  }
}

// ===== AUTHENTICATION =====
async function checkAuth(): Promise<void> {
  try {
    const resp = await fetch("/api/auth/status");
    const data = (await resp.json()) as { authenticated?: boolean; open?: boolean };
    if (data.authenticated) {
      state.authenticated = true;
      state.openAccess = Boolean(data.open);
      btnLogout.classList.toggle("hidden", state.openAccess);
      if (authDialog.open) authDialog.close();
      await loadModelsConfig();
      logCommand("system", "ESPER MACHINE ONLINE — ACCESS VERIFIED");
      return;
    }
  } catch {
    // Show auth dialog on error
  }

  state.authenticated = false;
  if (!authDialog.open) {
    authDialog.showModal();
  }
  passwordInput.focus();
}

authDialog.addEventListener("cancel", (e) => {
  if (!state.authenticated) {
    e.preventDefault();
  }
});

authForm.onsubmit = async (e) => {
  e.preventDefault();
  const pw = passwordInput.value.trim();
  if (!pw) {
    loginError.textContent = "ENTER ACCESS CODE";
    return;
  }
  loginError.style.color = "var(--amber-bright)";
  loginError.textContent = "AUTHENTICATING...";
  loginSubmitBtn.disabled = true;

  try {
    const resp = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: pw }),
    });
    const data = (await resp.json()) as { ok?: boolean; error?: string };
    if (resp.ok && data.ok) {
      state.authenticated = true;
      loginError.style.color = "var(--emerald)";
      loginError.textContent = "ACCESS GRANTED";
      passwordInput.value = "";
      await loadModelsConfig();
      setTimeout(() => {
        if (authDialog.open) authDialog.close();
        loginError.textContent = "";
        loginSubmitBtn.disabled = false;
        logCommand("system", "ESPER MACHINE ONLINE — LAPD ACCESS GRANTED");
        announce("Workstation unlocked");
      }, 280);
    } else {
      loginError.style.color = "var(--danger)";
      loginError.textContent = data.error || "ACCESS DENIED";
      loginSubmitBtn.disabled = false;
      passwordInput.value = "";
      passwordInput.focus();
    }
  } catch {
    loginError.style.color = "var(--danger)";
    loginError.textContent = "CONNECTION ERROR";
    loginSubmitBtn.disabled = false;
  }
};

btnLogout.onclick = async () => {
  await fetch("/api/logout", { method: "POST" }).catch(() => {});
  state.authenticated = false;
  authDialog.showModal();
  passwordInput.focus();
};

// ===== CANVAS & VIEWPORT RENDERING =====
function resizeCanvas(): void {
  const dpr = window.devicePixelRatio || 1;
  const cw = container.clientWidth;
  const ch = container.clientHeight;
  canvas.width = Math.max(1, Math.floor(cw * dpr));
  canvas.height = Math.max(1, Math.floor(ch * dpr));
  canvas.style.width = `${cw}px`;
  canvas.style.height = `${ch}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function drawLayers(
  targetCtx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  layerList: TileLayer[],
  imgScreenX: number,
  imgScreenY: number,
  scale: number,
): void {
  targetCtx.drawImage(
    img,
    imgScreenX,
    imgScreenY,
    img.naturalWidth * scale,
    img.naturalHeight * scale,
  );
  for (const tile of layerList) {
    targetCtx.drawImage(
      tile.img,
      imgScreenX + tile.x * scale,
      imgScreenY + tile.y * scale,
      tile.w * scale,
      tile.h * scale,
    );
  }
}

function renderViewport(): void {
  const cw = container.clientWidth;
  const ch = container.clientHeight;
  if (!cw || !ch) return;
  ctx.clearRect(0, 0, cw, ch);
  if (!state.imageLoaded || !baseImage) return;

  const fitScale = Math.min(cw / state.imageWidth, ch / state.imageHeight);
  const scale = fitScale * state.zoom;
  const imgScreenX = (cw - state.imageWidth * scale) / 2 + state.panX;
  const imgScreenY = (ch - state.imageHeight * scale) / 2 + state.panY;

  const prevNode = historyIndex > 0 ? historyNodes[historyIndex - 1] : null;
  if (state.comparing && prevNode) {
    const splitX = (state.comparePercent / 100) * cw;

    // Left side: previous state
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, splitX, ch);
    ctx.clip();
    const prevFit = Math.min(cw / prevNode.imageWidth, ch / prevNode.imageHeight);
    const prevScale = prevFit * state.zoom;
    const prevScreenX = (cw - prevNode.imageWidth * prevScale) / 2 + state.panX;
    const prevScreenY = (ch - prevNode.imageHeight * prevScale) / 2 + state.panY;
    drawLayers(ctx, prevNode.baseImage, prevNode.tiles, prevScreenX, prevScreenY, prevScale);
    ctx.restore();

    // Right side: current enhanced state
    ctx.save();
    ctx.beginPath();
    ctx.rect(splitX, 0, cw - splitX, ch);
    ctx.clip();
    drawLayers(ctx, baseImage, tiles, imgScreenX, imgScreenY, scale);
    ctx.restore();

    compareDivider.style.left = `${state.comparePercent}%`;
  } else {
    drawLayers(ctx, baseImage, tiles, imgScreenX, imgScreenY, scale);
  }
}

// ===== SVG 10x10 SECTOR GRID =====
function buildSectorGrid(): void {
  sectorGridSvg.innerHTML = "";
  const ns = "http://www.w3.org/2000/svg";
  const cell = 100;

  for (let row = 0; row < GRID_SIZE; row++) {
    for (let col = 0; col < GRID_SIZE; col++) {
      const code = formatSector(col, row);
      const rect = document.createElementNS(ns, "rect");
      rect.setAttribute("x", String(col * cell));
      rect.setAttribute("y", String(row * cell));
      rect.setAttribute("width", String(cell));
      rect.setAttribute("height", String(cell));
      rect.setAttribute("class", "sector-hit");
      rect.setAttribute("data-sector", code);

      rect.addEventListener("click", () => {
        if (!state.imageLoaded || state.isDragging) return;
        const parsed = parseSector(code);
        if (parsed) {
          state.targetSector = parsed;
          highlightTargetSector();
          moveToSector(code, Math.max(3, state.zoom * 1.4));
        }
      });
      sectorGridSvg.appendChild(rect);

      if (row === 0 || col === 0) {
        const text = document.createElementNS(ns, "text");
        text.setAttribute("x", String(col * cell + 6));
        text.setAttribute("y", String(row * cell + 16));
        text.setAttribute("class", "grid-label");
        text.textContent = row === 0 && col === 0 ? "A-1" : row === 0 ? GRID_COLS[col] : String(row + 1);
        sectorGridSvg.appendChild(text);
      }
    }
  }
  highlightTargetSector();
}

function highlightTargetSector(): void {
  const rects = sectorGridSvg.querySelectorAll<SVGRectElement>(".sector-hit");
  for (const r of rects) {
    r.classList.toggle("target", r.getAttribute("data-sector") === state.targetSector.code);
  }
  byId("hud-target").textContent = state.targetSector.code;
}

// ===== CONTROLS & HUD SYNC =====
function updateControlsState(): void {
  const loaded = state.imageLoaded;
  btnEnhance.disabled = !loaded || state.enhancing;
  btnReset.disabled = !loaded;
  btnHardcopy.disabled = !loaded;
  commandInput.disabled = !loaded;
  btnExec.disabled = !loaded;
  for (const chip of quickChips) chip.disabled = !loaded;

  btnUndo.disabled = historyIndex <= 0;
  btnRedo.disabled = historyIndex < 0 || historyIndex >= historyNodes.length - 1;
  btnCompare.disabled = historyIndex <= 0;
  btnExportStrip.disabled = historyNodes.length === 0;

  if (historyIndex <= 0 && state.comparing) {
    toggleCompare(false);
  }
}

function getCurrentSectorCode(): string {
  if (!state.imageLoaded || !state.imageWidth || !state.imageHeight) return "—";
  const cw = container.clientWidth;
  const ch = container.clientHeight;
  const fitScale = Math.min(cw / state.imageWidth, ch / state.imageHeight);
  const imgDispW = state.imageWidth * fitScale * state.zoom;
  const imgDispH = state.imageHeight * fitScale * state.zoom;
  const imgLeft = (cw - imgDispW) / 2;
  const imgTop = (ch - imgDispH) / 2;
  const relX = ((cw / 2 - state.panX) - imgLeft) / imgDispW;
  const relY = ((ch / 2 - state.panY) - imgTop) / imgDispH;
  const col = Math.max(0, Math.min(9, Math.floor(relX * 10)));
  const row = Math.max(0, Math.min(9, Math.floor(relY * 10)));
  return formatSector(col, row);
}

function updateHUD(): void {
  byId("hud-zoom").textContent = `${state.zoom.toFixed(2)}x`;
  byId("hud-pos").textContent = `${Math.round(state.panX)}, ${Math.round(state.panY)}`;
  byId("hud-sector").textContent = getCurrentSectorCode();

  if (!state.imageLoaded) {
    byId("hud-mode").textContent = "STANDBY";
  } else {
    const info = getViewportInfo();
    byId("hud-mode").textContent = info.needsOutpaint ? "OUTPAINT READY" : "ENHANCE READY";
    btnEnhance.textContent = info.needsOutpaint ? "OUTPAINT" : "ENHANCE";
  }
}

// ===== HISTORY TREE =====
function renderHistoryPanel(): void {
  historyList.innerHTML = "";
  if (historyNodes.length === 0) {
    const empty = document.createElement("li");
    empty.className = "history-empty";
    empty.textContent = "NO PHOTOGRAPH LOADED";
    historyList.appendChild(empty);
    updateControlsState();
    return;
  }

  historyNodes.forEach((node, idx) => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `history-item-btn${idx === historyIndex ? " current" : ""}`;
    btn.setAttribute("aria-current", idx === historyIndex ? "step" : "false");

    const thumb = document.createElement("img");
    thumb.src = node.thumbnailUrl;
    thumb.alt = `Step ${idx + 1}: ${node.mode} at sector ${node.sector}`;

    const info = document.createElement("div");
    info.className = "history-item-info";

    const title = document.createElement("div");
    title.className = "history-item-title";
    title.textContent = `#${idx + 1} ${node.mode} — ${node.sector}`;

    const meta = document.createElement("div");
    meta.className = "history-item-meta";
    meta.textContent = `${node.zoom.toFixed(2)}x • ${node.timestamp}`;

    info.appendChild(title);
    info.appendChild(meta);
    btn.appendChild(thumb);
    btn.appendChild(info);
    btn.onclick = () => jumpToHistory(idx);
    li.appendChild(btn);
    historyList.appendChild(li);
  });

  updateControlsState();
}

function pushHistoryNode(
  mode: HistoryNode["mode"],
  label: string,
  img: HTMLImageElement,
  tileSnapshot: TileLayer[],
): void {
  if (!state.imageLoaded) return;
  // Truncate forward branch when branching from an earlier step
  if (historyIndex < historyNodes.length - 1) {
    historyNodes = historyNodes.slice(0, historyIndex + 1);
  }
  const parentId = historyIndex >= 0 ? historyNodes[historyIndex].id : null;
  const node: HistoryNode = {
    id: crypto.randomUUID(),
    parentId,
    label,
    mode,
    sector: getCurrentSectorCode(),
    zoom: state.zoom,
    panX: state.panX,
    panY: state.panY,
    imageWidth: img.naturalWidth,
    imageHeight: img.naturalHeight,
    baseImage: img,
    tiles: tileSnapshot.map((t) => ({ ...t })),
    thumbnailUrl: createThumbnail(img, tileSnapshot),
    timestamp: new Date().toLocaleTimeString("en-US", { hour12: false }),
  };
  historyNodes.push(node);
  historyIndex = historyNodes.length - 1;
  renderHistoryPanel();
}

function jumpToHistory(idx: number): void {
  const node = historyNodes[idx];
  if (!node) return;
  historyIndex = idx;
  baseImage = node.baseImage;
  tiles = node.tiles.map((t) => ({ ...t }));
  state.imageWidth = node.imageWidth;
  state.imageHeight = node.imageHeight;
  state.zoom = node.zoom;
  state.panX = node.panX;
  state.panY = node.panY;
  renderViewport();
  updateHUD();
  renderHistoryPanel();
  logCommand("system", `HISTORY JUMP → #${idx + 1} ${node.mode} (${node.sector})`);
  announce(`Restored step ${idx + 1}: ${node.mode}`);
}

function undoHistory(): void {
  if (historyIndex > 0) {
    jumpToHistory(historyIndex - 1);
  }
}

function redoHistory(): void {
  if (historyIndex < historyNodes.length - 1) {
    jumpToHistory(historyIndex + 1);
  }
}

// ===== BEFORE/AFTER COMPARE =====
function toggleCompare(force?: boolean): void {
  if (historyIndex <= 0) {
    state.comparing = false;
  } else {
    state.comparing = force !== undefined ? force : !state.comparing;
  }
  compareOverlay.classList.toggle("hidden", !state.comparing);
  btnCompare.setAttribute("aria-pressed", String(state.comparing));
  renderViewport();
  if (state.comparing) {
    announce("Before and after comparison enabled");
  }
}

compareRange.oninput = () => {
  state.comparePercent = Number(compareRange.value);
  renderViewport();
};

// ===== IMAGE LOADING & SAMPLES =====
function loadImage(src: string, label = "UPLOADED FRAME"): Promise<void> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      baseImage = img;
      tiles = [];
      historyNodes = [];
      historyIndex = -1;
      state.imageWidth = img.naturalWidth;
      state.imageHeight = img.naturalHeight;
      state.imageLoaded = true;
      state.zoom = 1;
      state.panX = 0;
      state.panY = 0;
      state.comparing = false;
      compareOverlay.classList.add("hidden");

      uploadOverlay.classList.add("hidden");
      if (samplesDialog.open) samplesDialog.close();

      resizeCanvas();
      pushHistoryNode("ORIGINAL", label, img, []);
      renderViewport();
      updateHUD();
      updateControlsState();
      logCommand("system", `PHOTOGRAPH LOADED — ${state.imageWidth}x${state.imageHeight}`);
      announce(`Photograph loaded, ${state.imageWidth} by ${state.imageHeight} pixels`);
      resolve();
    };
    img.onerror = () => reject(new Error("Failed to decode image"));
    img.src = src;
  });
}

function renderSampleCards(targetGrid: HTMLElement): void {
  targetGrid.innerHTML = "";
  for (const sample of SAMPLE_PHOTOS) {
    const previewUrl = sample.render();
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sample-card";
    btn.setAttribute("role", "listitem");

    const img = document.createElement("img");
    img.src = previewUrl;
    img.alt = `${sample.title} sample photograph`;

    const meta = document.createElement("div");
    meta.className = "sample-meta";
    meta.textContent = `${sample.caseId} • SECTOR ${sample.suggestedSector}`;

    const title = document.createElement("div");
    title.className = "sample-title";
    title.textContent = sample.title;

    const sub = document.createElement("div");
    sub.className = "sample-sub";
    sub.textContent = sample.subtitle;

    btn.appendChild(img);
    btn.appendChild(meta);
    btn.appendChild(title);
    btn.appendChild(sub);
    btn.onclick = async () => {
      await loadImage(previewUrl, sample.title);
      const sec = parseSector(sample.suggestedSector);
      if (sec) {
        state.targetSector = sec;
        highlightTargetSector();
      }
    };
    targetGrid.appendChild(btn);
  }
}

function initSamples(): void {
  const starterGrid = byId<HTMLDivElement>("starter-sample-grid");
  const modalGrid = byId<HTMLDivElement>("modal-sample-grid");
  renderSampleCards(starterGrid);
  renderSampleCards(modalGrid);

  byId("btn-samples").onclick = () => samplesDialog.showModal();
  byId("btn-close-samples").onclick = () => samplesDialog.close();
}

function readImageFile(file: File): void {
  if (!file.type.startsWith("image/")) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    const result = ev.target?.result;
    if (typeof result === "string") {
      loadImage(result, file.name);
    }
  };
  reader.readAsDataURL(file);
}

byId("btn-upload").onclick = () => fileInput.click();
byId("btn-upload-inner").onclick = () => fileInput.click();
fileInput.onchange = () => {
  const file = fileInput.files?.[0];
  if (file) readImageFile(file);
  fileInput.value = "";
};

container.ondragover = (e) => {
  e.preventDefault();
  container.classList.add("drag-over");
};
container.ondragleave = () => container.classList.remove("drag-over");
container.ondrop = (e) => {
  e.preventDefault();
  container.classList.remove("drag-over");
  const file = e.dataTransfer?.files?.[0];
  if (file) readImageFile(file);
};

window.addEventListener("paste", (e) => {
  if (!state.authenticated) return;
  const items = e.clipboardData?.items;
  if (!items) return;
  for (const item of Array.from(items)) {
    if (item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (file) {
        readImageFile(file);
        break;
      }
    }
  }
});

// ===== PAN & ZOOM =====
function animateTo(props: Partial<{ zoom: number; panX: number; panY: number }>, duration = 380): void {
  const effectiveDuration = state.reducedMotion ? 0 : duration;
  if (effectiveDuration <= 0) {
    if (props.zoom !== undefined) state.zoom = props.zoom;
    if (props.panX !== undefined) state.panX = props.panX;
    if (props.panY !== undefined) state.panY = props.panY;
    renderViewport();
    updateHUD();
    return;
  }

  state.animating = true;
  const start = { zoom: state.zoom, panX: state.panX, panY: state.panY };
  const target = { ...start, ...props };
  const startTime = performance.now();

  function frame(now: number): void {
    const t = Math.min(1, (now - startTime) / effectiveDuration);
    const ease = t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
    state.zoom = start.zoom + (target.zoom - start.zoom) * ease;
    state.panX = start.panX + (target.panX - start.panX) * ease;
    state.panY = start.panY + (target.panY - start.panY) * ease;
    renderViewport();
    updateHUD();
    if (t < 1) {
      requestAnimationFrame(frame);
    } else {
      state.animating = false;
    }
  }
  requestAnimationFrame(frame);
}

function zoomToward(newZoom: number): void {
  const ratio = newZoom / state.zoom;
  animateTo({
    zoom: newZoom,
    panX: state.panX * ratio,
    panY: state.panY * ratio,
  });
}

function zoomIn(amount = 1): void {
  if (!state.imageLoaded) return;
  let z = state.zoom;
  for (let i = 0; i < amount; i++) z *= ZOOM_STEP;
  z = Math.min(MAX_ZOOM, z);
  zoomToward(z);
  logCommand("system", `ZOOM IN — ${z.toFixed(2)}x`);
}

function zoomOut(amount = 1): void {
  if (!state.imageLoaded) return;
  let z = state.zoom;
  for (let i = 0; i < amount; i++) z /= ZOOM_STEP;
  z = Math.max(MIN_ZOOM, z);
  zoomToward(z);
  logCommand("system", `PULL BACK — ${z.toFixed(2)}x`);
}

function panDirection(dir: PanDirection, amount = 1): void {
  if (!state.imageLoaded) return;
  const step = Math.max(container.clientWidth, container.clientHeight) * PAN_STEP_FACTOR * amount;
  const moves: Record<PanDirection, [number, number]> = {
    left: [step, 0],
    right: [-step, 0],
    up: [0, step],
    down: [0, -step],
  };
  const [dx, dy] = moves[dir];
  animateTo({ panX: state.panX + dx, panY: state.panY + dy });
  logCommand("system", `TRACK ${dir.toUpperCase()}${amount > 1 ? ` x${amount}` : ""}`);
}

function resetView(): void {
  if (!state.imageLoaded) return;
  animateTo({ zoom: 1, panX: 0, panY: 0 }, 520);
  logCommand("system", "VIEW RESET");
}

function moveToSector(sectorStr: string, zoomLevel?: number): void {
  if (!state.imageLoaded) return;
  const sector = parseSector(sectorStr);
  if (!sector) {
    logCommand("error", `INVALID SECTOR: ${sectorStr}`);
    return;
  }
  state.targetSector = sector;
  highlightTargetSector();

  const cw = container.clientWidth;
  const ch = container.clientHeight;
  const fitScale = Math.min(cw / state.imageWidth, ch / state.imageHeight);
  const targetZoom = zoomLevel || Math.max(2.5, state.zoom);
  const center = sectorToNormalizedCenter(sector);
  const imgDispW = state.imageWidth * fitScale * targetZoom;
  const imgDispH = state.imageHeight * fitScale * targetZoom;
  const panX = imgDispW * (0.5 - center.x);
  const panY = imgDispH * (0.5 - center.y);

  animateTo({ zoom: targetZoom, panX, panY }, 650);
  logCommand("system", `LOCK SECTOR ${sector.code} — ${targetZoom.toFixed(1)}x`);
  announce(`Locked onto sector ${sector.code} at ${targetZoom.toFixed(1)}x magnification`);
}

// ===== MOUSE & KEYBOARD =====
container.onmousedown = (e) => {
  if (!state.imageLoaded || (e.target as HTMLElement).tagName === "BUTTON") return;
  if ((e.target as HTMLElement).id === "compare-range") return;
  state.isDragging = true;
  state.dragStartX = e.clientX;
  state.dragStartY = e.clientY;
  state.panStartX = state.panX;
  state.panStartY = state.panY;
};

window.addEventListener("mousemove", (e) => {
  if (!state.isDragging) return;
  state.panX = state.panStartX + (e.clientX - state.dragStartX);
  state.panY = state.panStartY + (e.clientY - state.dragStartY);
  renderViewport();
  updateHUD();
});

window.addEventListener("mouseup", () => {
  state.isDragging = false;
});

container.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    if (!state.imageLoaded) return;
    if (e.deltaY < 0) zoomIn();
    else zoomOut();
  },
  { passive: false },
);

window.addEventListener("keydown", (e) => {
  const activeTag = document.activeElement?.tagName;
  const isTyping = activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT";

  if (e.key === "?" && !isTyping) {
    e.preventDefault();
    helpDialog.showModal();
    return;
  }
  if (e.key === "/" && !isTyping && state.imageLoaded) {
    e.preventDefault();
    commandInput.focus();
    return;
  }
  if (isTyping || !state.imageLoaded) return;

  if (e.shiftKey && e.key.startsWith("Arrow")) {
    e.preventDefault();
    const deltas: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const [dc, dr] = deltas[e.key] || [0, 0];
    state.targetSector = stepSector(state.targetSector, dc, dr);
    highlightTargetSector();
    announce(`Target sector ${state.targetSector.code}`);
    return;
  }

  switch (e.key) {
    case "Enter":
      e.preventDefault();
      moveToSector(state.targetSector.code, Math.max(3, state.zoom * 1.4));
      break;
    case "+":
    case "=":
      zoomIn();
      break;
    case "-":
      zoomOut();
      break;
    case "ArrowLeft":
      e.preventDefault();
      panDirection("left");
      break;
    case "ArrowRight":
      e.preventDefault();
      panDirection("right");
      break;
    case "ArrowUp":
      e.preventDefault();
      panDirection("up");
      break;
    case "ArrowDown":
      e.preventDefault();
      panDirection("down");
      break;
    case "r":
    case "R":
      resetView();
      break;
    case "e":
    case "E":
      void enhance();
      break;
    case "b":
    case "B":
      toggleCompare();
      break;
    case "z":
    case "Z":
      undoHistory();
      break;
    case "y":
    case "Y":
      redoHistory();
      break;
  }
});

// ===== ENHANCE & OUTPAINT =====
function getViewportInfo(): ViewportInfo {
  const cw = container.clientWidth;
  const ch = container.clientHeight;
  const fitScale = Math.min(cw / state.imageWidth, ch / state.imageHeight);
  const scale = fitScale * state.zoom;
  const imgDispW = state.imageWidth * scale;
  const imgDispH = state.imageHeight * scale;
  const imgScreenX = (cw - imgDispW) / 2 + state.panX;
  const imgScreenY = (ch - imgDispH) / 2 + state.panY;

  const viewLeft = -imgScreenX / scale;
  const viewTop = -imgScreenY / scale;
  const viewRight = (cw - imgScreenX) / scale;
  const viewBottom = (ch - imgScreenY) / scale;

  const srcX = Math.max(0, viewLeft);
  const srcY = Math.max(0, viewTop);
  const srcRight = Math.min(state.imageWidth, viewRight);
  const srcBottom = Math.min(state.imageHeight, viewBottom);
  const srcW = Math.max(1, srcRight - srcX);
  const srcH = Math.max(1, srcBottom - srcY);

  const needsOutpaint =
    viewLeft < -1 || viewTop < -1 || viewRight > state.imageWidth + 1 || viewBottom > state.imageHeight + 1;

  return {
    srcX,
    srcY,
    srcW,
    srcH,
    viewLeft,
    viewTop,
    viewRight,
    viewBottom,
    viewW: viewRight - viewLeft,
    viewH: viewBottom - viewTop,
    imgScreenX,
    imgScreenY,
    imgDispW,
    imgDispH,
    scale,
    cw,
    ch,
    needsOutpaint,
  };
}

function captureViewport(targetSize: number): { canvas: HTMLCanvasElement; info: ViewportInfo } {
  const info = getViewportInfo();
  const captureCanvas = document.createElement("canvas");
  const captureCtx = captureCanvas.getContext("2d")!;

  if (info.needsOutpaint) {
    const aspect = info.cw / info.ch;
    if (aspect >= 1) {
      captureCanvas.width = targetSize;
      captureCanvas.height = Math.max(64, Math.round(targetSize / aspect));
    } else {
      captureCanvas.height = targetSize;
      captureCanvas.width = Math.max(64, Math.round(targetSize * aspect));
    }
    captureCtx.fillStyle = "#000";
    captureCtx.fillRect(0, 0, captureCanvas.width, captureCanvas.height);

    const scaleToCapture = captureCanvas.width / info.cw;
    captureCtx.drawImage(
      baseImage!,
      info.imgScreenX * scaleToCapture,
      info.imgScreenY * scaleToCapture,
      info.imgDispW * scaleToCapture,
      info.imgDispH * scaleToCapture,
    );

    for (const tile of tiles) {
      captureCtx.drawImage(
        tile.img,
        (info.imgScreenX + tile.x * info.scale) * scaleToCapture,
        (info.imgScreenY + tile.y * info.scale) * scaleToCapture,
        tile.w * info.scale * scaleToCapture,
        tile.h * info.scale * scaleToCapture,
      );
    }
  } else {
    const aspect = info.srcW / info.srcH;
    if (aspect >= 1) {
      captureCanvas.width = targetSize;
      captureCanvas.height = Math.max(64, Math.round(targetSize / aspect));
    } else {
      captureCanvas.height = targetSize;
      captureCanvas.width = Math.max(64, Math.round(targetSize * aspect));
    }

    const cropScaleX = captureCanvas.width / info.srcW;
    const cropScaleY = captureCanvas.height / info.srcH;

    captureCtx.drawImage(
      baseImage!,
      info.srcX,
      info.srcY,
      info.srcW,
      info.srcH,
      0,
      0,
      captureCanvas.width,
      captureCanvas.height,
    );

    for (const tile of tiles) {
      const iLeft = Math.max(tile.x, info.srcX);
      const iTop = Math.max(tile.y, info.srcY);
      const iRight = Math.min(tile.x + tile.w, info.srcX + info.srcW);
      const iBottom = Math.min(tile.y + tile.h, info.srcY + info.srcH);
      if (iLeft >= iRight || iTop >= iBottom) continue;

      const tileSrcX = ((iLeft - tile.x) / tile.w) * tile.img.naturalWidth;
      const tileSrcY = ((iTop - tile.y) / tile.h) * tile.img.naturalHeight;
      const tileSrcW = ((iRight - iLeft) / tile.w) * tile.img.naturalWidth;
      const tileSrcH = ((iBottom - iTop) / tile.h) * tile.img.naturalHeight;

      captureCtx.drawImage(
        tile.img,
        tileSrcX,
        tileSrcY,
        tileSrcW,
        tileSrcH,
        (iLeft - info.srcX) * cropScaleX,
        (iTop - info.srcY) * cropScaleY,
        (iRight - iLeft) * cropScaleX,
        (iBottom - iTop) * cropScaleY,
      );
    }
  }

  return { canvas: captureCanvas, info };
}

async function enhance(forcedMode?: "enhance" | "outpaint"): Promise<void> {
  if (!state.imageLoaded || state.enhancing || !baseImage) return;
  const info = getViewportInfo();
  const mode = forcedMode || (info.needsOutpaint ? "outpaint" : "enhance");

  if (mode === "outpaint" && !info.needsOutpaint) {
    // Zoom out first so outpainting has margins to reconstruct
    zoomOut(2);
    await sleep(420);
  }

  state.enhancing = true;
  updateControlsState();
  processingLabel.textContent = mode === "outpaint" ? "EXPANDING FIELD OF VIEW..." : "RESOLVING DETAIL...";
  processing.classList.add("active");
  container.classList.add("enhancing");

  const sector = getCurrentSectorCode();
  logCommand(
    "system",
    `${mode === "outpaint" ? "EXPANDING FIELD OF VIEW" : "ENHANCING"} — SECTOR ${sector} @ ${state.zoom.toFixed(1)}x`,
  );
  announce(`${mode === "outpaint" ? "Outpainting" : "Enhancing"} sector ${sector}`);

  try {
    const { canvas: captureCanvas, info: latestInfo } = captureViewport(1024);
    const base64 = captureCanvas.toDataURL("image/jpeg", 0.86).split(",")[1];
    const selectedModel = imageModelSelect.value || DEFAULT_IMAGE_MODEL;

    const resp = await fetch("/api/enhance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        imageData: base64,
        mimeType: "image/jpeg",
        mode,
        model: selectedModel,
      }),
    });

    if (resp.status === 401) {
      authDialog.showModal();
      throw new Error("SESSION EXPIRED — RE-AUTHENTICATE");
    }

    const data = (await resp.json()) as { image?: string; mimeType?: string; model?: string; error?: string };
    if (!resp.ok || data.error || !data.image) {
      throw new Error(data.error || "NO IMAGE RETURNED");
    }

    const resultImg = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("FAILED TO DECODE AI IMAGE"));
      img.src = `data:${data.mimeType || "image/png"};base64,${data.image}`;
    });

    if (mode === "outpaint") {
      const newLeft = Math.min(0, Math.floor(latestInfo.viewLeft));
      const newTop = Math.min(0, Math.floor(latestInfo.viewTop));
      const newRight = Math.max(state.imageWidth, Math.ceil(latestInfo.viewRight));
      const newBottom = Math.max(state.imageHeight, Math.ceil(latestInfo.viewBottom));
      const newW = newRight - newLeft;
      const newH = newBottom - newTop;

      const fc = document.createElement("canvas");
      fc.width = newW;
      fc.height = newH;
      const fctx = fc.getContext("2d")!;
      fctx.drawImage(resultImg, 0, 0, newW, newH);

      const offsetX = -newLeft;
      const offsetY = -newTop;
      fctx.drawImage(baseImage, offsetX, offsetY, state.imageWidth, state.imageHeight);
      for (const tile of tiles) {
        fctx.drawImage(tile.img, offsetX + tile.x, offsetY + tile.y, tile.w, tile.h);
      }

      const newBase = await new Promise<HTMLImageElement>((resolve) => {
        const b = new Image();
        b.onload = () => resolve(b);
        b.src = fc.toDataURL("image/jpeg", 0.92);
      });

      const shiftedTiles = tiles.map((t) => ({ ...t, x: t.x + offsetX, y: t.y + offsetY }));
      state.panX -= newLeft * latestInfo.scale;
      state.panY -= newTop * latestInfo.scale;
      baseImage = newBase;
      tiles = shiftedTiles;
      state.imageWidth = newW;
      state.imageHeight = newH;

      pushHistoryNode("OUTPAINT", `OUTPAINT ${sector}`, newBase, shiftedTiles);
      renderViewport();
      updateHUD();
      logCommand("system", `FIELD OF VIEW EXPANDED — ${newW}x${newH} (${data.model || selectedModel})`);
      announce(`Field of view expanded to ${newW} by ${newH}`);
    } else {
      const nextTiles = [
        ...tiles,
        {
          img: resultImg,
          x: latestInfo.srcX,
          y: latestInfo.srcY,
          w: latestInfo.srcW,
          h: latestInfo.srcH,
        },
      ];
      tiles = nextTiles;
      pushHistoryNode("ENHANCE", `ENHANCE ${sector}`, baseImage, nextTiles);
      renderViewport();
      updateHUD();
      logCommand(
        "system",
        `ENHANCE COMPLETE — SECTOR ${sector} — TILE #${tiles.length} (${data.model || selectedModel})`,
      );
      announce(`Enhancement complete on sector ${sector}`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "ENHANCE ERROR";
    logCommand("error", msg);
    announce(msg);
  } finally {
    state.enhancing = false;
    processing.classList.remove("active");
    updateControlsState();
    setTimeout(() => container.classList.remove("enhancing"), 1400);
  }
}

// ===== HARD COPY & STRIP EXPORT =====
function downloadDataUrl(url: string, filename: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
}

function takeHardCopy(): void {
  if (!state.imageLoaded) return;
  logCommand("system", "HARDCOPY OUTPUT INITIATED");
  const url = canvas.toDataURL("image/jpeg", 0.95);
  downloadDataUrl(url, `esper-frame-${getCurrentSectorCode().toLowerCase()}.jpg`);
  announce("Hard copy frame downloaded");
}

btnExportStrip.onclick = () => {
  const stripUrl = exportZoomStrip(historyNodes);
  if (stripUrl) {
    downloadDataUrl(stripUrl, "esper-zoom-lineage.jpg");
    logCommand("system", `EXPORTED ZOOM LINEAGE STRIP (${historyNodes.length} FRAMES)`);
    announce("Zoom lineage strip downloaded");
  }
};

// ===== VOICE & TEXT COMMAND EXECUTION =====
async function executeCommand(cmd: EsperCommand): Promise<void> {
  switch (cmd.action) {
    case "zoom_in":
      zoomIn(cmd.amount);
      break;
    case "zoom_out":
      zoomOut(cmd.amount);
      break;
    case "pan":
      panDirection(cmd.direction, cmd.amount);
      break;
    case "enhance":
      await enhance();
      break;
    case "outpaint":
      await enhance("outpaint");
      break;
    case "move_to_sector":
      moveToSector(cmd.sector, cmd.zoom);
      break;
    case "zoom_sector":
      moveToSector(cmd.sector, cmd.zoom);
      break;
    case "reset":
      resetView();
      break;
    case "hardcopy":
      takeHardCopy();
      break;
    case "undo":
      undoHistory();
      break;
    case "redo":
      redoHistory();
      break;
    case "compare":
      toggleCompare();
      break;
    case "hold":
      logCommand("system", "HOLDING POSITION");
      break;
    case "noop":
      logCommand("system", cmd.message);
      break;
  }
}

function setVoiceState(s: "inactive" | "listening" | "speaking" | "processing"): void {
  voiceOverlay.classList.remove("speaking");
  voiceStateLabel.classList.remove("processing");
  switch (s) {
    case "inactive":
      voiceOverlay.classList.remove("active");
      voiceStateLabel.textContent = "VOICE INACTIVE";
      voiceLiveTranscript.textContent = "—";
      voiceLiveTranscript.className = "";
      break;
    case "listening":
      voiceOverlay.classList.add("active");
      voiceStateLabel.textContent = "LISTENING — SPEAK A COMMAND";
      break;
    case "speaking":
      voiceOverlay.classList.add("active", "speaking");
      voiceStateLabel.textContent = "RECEIVING AUDIO";
      break;
    case "processing":
      voiceOverlay.classList.add("active");
      voiceStateLabel.textContent = "INTERPRETING COMMAND...";
      voiceStateLabel.classList.add("processing");
      break;
  }
}

async function processNaturalCommand(text: string, source: "voice" | "text"): Promise<void> {
  const trimmed = text.trim();
  if (!trimmed) return;

  byId("hud-transcript").textContent = trimmed;
  if (source === "voice") setVoiceState("processing");

  try {
    let commands: EsperCommand[] | null = null;
    let modelUsed = interpretModelSelect.value || DEFAULT_INTERPRET_MODEL;

    // Fast path for crisp direct commands typed into console
    const quick = source === "text" ? parseLocalCommand(trimmed) : null;
    if (quick) {
      commands = quick;
      modelUsed = "direct";
    } else {
      const resp = await fetch("/api/interpret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript: trimmed, model: modelUsed }),
      });

      if (resp.status === 401) {
        authDialog.showModal();
        throw new Error("SESSION EXPIRED — RE-AUTHENTICATE");
      }

      const data = (await resp.json()) as {
        commands?: EsperCommand[];
        model?: string;
        error?: string;
      };
      if (!resp.ok || data.error) {
        commands = parseLocalCommand(trimmed);
        if (!commands) throw new Error(data.error || "INTERPRET FAILED");
      } else {
        commands = data.commands || [];
        if (data.model) modelUsed = data.model;
      }
    }

    if (!commands || commands.length === 0) {
      logCommand("system", "NO ACTIONABLE COMMAND");
    } else {
      const summary = formatCommandSummary(commands);
      if (source === "voice") {
        voiceLiveTranscript.textContent = `⚡ ${summary}`;
        voiceLiveTranscript.className = "final";
      }
      logCommand("system", `⚡ ${summary} [${modelUsed}]`);
      for (let i = 0; i < commands.length; i++) {
        if (i > 0) await sleep(260);
        await executeCommand(commands[i]);
      }
    }
  } catch (err) {
    logCommand("error", err instanceof Error ? err.message : "COMMAND ERROR");
  } finally {
    if (source === "voice") {
      await sleep(400);
      setVoiceState(state.listening ? "listening" : "inactive");
    }
  }
}

// Command Console Input
commandForm.onsubmit = async (e) => {
  e.preventDefault();
  const text = commandInput.value.trim();
  if (!text) return;
  commandHistory.unshift(text);
  if (commandHistory.length > 30) commandHistory.pop();
  commandHistoryCursor = -1;
  commandInput.value = "";
  logCommand("voice", `> ${text}`);
  await processNaturalCommand(text, "text");
};

commandInput.addEventListener("keydown", (e) => {
  if (e.key === "ArrowUp" && commandHistory.length > 0) {
    e.preventDefault();
    commandHistoryCursor = Math.min(commandHistory.length - 1, commandHistoryCursor + 1);
    commandInput.value = commandHistory[commandHistoryCursor];
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    commandHistoryCursor = Math.max(-1, commandHistoryCursor - 1);
    commandInput.value = commandHistoryCursor >= 0 ? commandHistory[commandHistoryCursor] : "";
  }
});

for (const chip of quickChips) {
  chip.onclick = () => {
    const cmd = chip.dataset.cmd;
    if (cmd) {
      logCommand("voice", `> ${cmd}`);
      void processNaturalCommand(cmd, "text");
    }
  };
}

// ===== WEB SPEECH API VOICE CONTROL =====
async function enumerateMics(): Promise<void> {
  try {
    const temp = await navigator.mediaDevices.getUserMedia({ audio: true });
    temp.getTracks().forEach((t) => t.stop());
    const devices = await navigator.mediaDevices.enumerateDevices();
    const inputs = devices.filter((d) => d.kind === "audioinput");
    micSelect.innerHTML = '<option value="">System Default</option>';
    inputs.forEach((d, i) => {
      const opt = document.createElement("option");
      opt.value = d.deviceId;
      opt.textContent = d.label || `Microphone ${i + 1}`;
      micSelect.appendChild(opt);
    });
    const saved = localStorage.getItem("esper-mic-id");
    if (saved) micSelect.value = saved;
  } catch {
    logCommand("error", "MIC ACCESS DENIED");
  }
}

function stopLevelMonitor(): void {
  if (levelRAF) {
    cancelAnimationFrame(levelRAF);
    levelRAF = null;
  }
  if (micStream) {
    micStream.getTracks().forEach((t) => t.stop());
    micStream = null;
  }
  micTrack = null;
  if (audioCtx) {
    audioCtx.close().catch(() => {});
    audioCtx = null;
    analyser = null;
  }
  waveBars.forEach((b) => {
    b.style.height = "4px";
  });
  micLevelEl.textContent = "—";
}

async function startLevelMonitor(): Promise<void> {
  stopLevelMonitor();
  const deviceId = micSelect.value;
  const constraints = deviceId ? { audio: { deviceId: { exact: deviceId } } } : { audio: true };
  try {
    micStream = await navigator.mediaDevices.getUserMedia(constraints);
    micTrack = micStream.getAudioTracks()[0] || null;
    if (!micTrack) return;
    localStorage.setItem("esper-mic-id", deviceId);

    audioCtx = new AudioContext();
    const source = audioCtx.createMediaStreamSource(new MediaStream([micTrack]));
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.6;
    source.connect(analyser);

    const bufLen = analyser.frequencyBinCount;
    const data = new Uint8Array(bufLen);
    const numBars = waveBars.length;
    let peak = 0;

    const tick = () => {
      if (!analyser) return;
      levelRAF = requestAnimationFrame(tick);
      analyser.getByteFrequencyData(data);
      const bandSize = Math.max(1, Math.floor(bufLen / numBars));
      let maxLvl = 0;
      for (let i = 0; i < numBars; i++) {
        let sum = 0;
        for (let j = 0; j < bandSize; j++) sum += data[i * bandSize + j];
        const avg = sum / bandSize;
        if (avg > maxLvl) maxLvl = avg;
        waveBars[i].style.height = `${Math.max(3, (avg / 255) * 22)}px`;
      }
      peak = peak * 0.9 + maxLvl * 0.1;
      micLevelEl.textContent = peak > 2 ? String(Math.round(peak)) : "SILENT";
      micLevelEl.style.color = peak > 100 ? "var(--emerald)" : peak > 2 ? "var(--amber-bright)" : "var(--danger)";
    };
    tick();
  } catch {
    // Non-fatal mic monitor fallback
  }
}

function initRecognition(): void {
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
  if (!SR) {
    logCommand("error", "SPEECH RECOGNITION UNAVAILABLE IN THIS BROWSER");
    return;
  }

  const rec = new SR();
  rec.continuous = true;
  rec.interimResults = true;
  rec.lang = "en-US";
  state.recognition = rec;

  rec.onstart = () => setVoiceState("listening");
  rec.onspeechstart = () => setVoiceState("speaking");
  rec.onspeechend = () => {
    if (state.listening) setVoiceState("listening");
  };
  rec.onresult = (event) => {
    let finalText = "";
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const t = event.results[i][0].transcript.trim();
      if (event.results[i].isFinal) finalText = t;
      else interim = t;
    }
    if (interim) {
      voiceLiveTranscript.textContent = interim;
      voiceLiveTranscript.className = "interim";
      byId("hud-transcript").textContent = interim;
      setVoiceState("speaking");
    }
    if (finalText) {
      voiceLiveTranscript.textContent = `"${finalText}"`;
      voiceLiveTranscript.className = "final";
      logCommand("voice", `▶ ${finalText}`);
      void processNaturalCommand(finalText, "voice");
    }
  };
  rec.onerror = (event) => {
    if (event.error === "no-speech" || event.error === "aborted") return;
    logCommand("error", `VOICE ERROR: ${event.error}`);
  };
  rec.onend = () => {
    if (state.listening) {
      setVoiceState("listening");
      setTimeout(() => {
        if (state.listening && state.recognition) {
          try {
            if (micTrack && micTrack.readyState === "live") state.recognition.start(micTrack);
            else state.recognition.start();
          } catch {
            // Ignore restart race
          }
        }
      }, 250);
    } else {
      setVoiceState("inactive");
    }
  };
}

async function toggleVoice(): Promise<void> {
  if (state.listening) {
    state.listening = false;
    try {
      state.recognition?.stop();
    } catch {
      // ignore
    }
    stopLevelMonitor();
    byId("voice-dot").classList.remove("listening");
    byId("voice-status").textContent = "VOICE OFF";
    btnVoice.setAttribute("aria-pressed", "false");
    setVoiceState("inactive");
    logCommand("system", "VOICE CONTROL DEACTIVATED");
    return;
  }

  if (!state.recognition) initRecognition();
  if (!state.recognition) return;
  if (micSelect.options.length <= 1) await enumerateMics();
  await startLevelMonitor();

  state.listening = true;
  try {
    if (micTrack) state.recognition.start(micTrack);
    else state.recognition.start();
  } catch (err) {
    state.listening = false;
    stopLevelMonitor();
    logCommand("error", `VOICE START FAILED: ${err instanceof Error ? err.message : "ERROR"}`);
    return;
  }

  byId("voice-dot").classList.add("listening");
  byId("voice-status").textContent = "LISTENING";
  btnVoice.setAttribute("aria-pressed", "true");
  logCommand("system", "VOICE CONTROL ACTIVATED");
}

micSelect.onchange = async () => {
  localStorage.setItem("esper-mic-id", micSelect.value);
  if (state.listening) {
    state.listening = false;
    try {
      state.recognition?.stop();
    } catch {
      // ignore
    }
    await sleep(200);
    await startLevelMonitor();
    state.listening = true;
    try {
      if (micTrack) state.recognition?.start(micTrack);
      else state.recognition?.start();
    } catch {
      // ignore
    }
  }
};

// ===== BUTTON HOOKS & BOOT =====
btnEnhance.onclick = () => void enhance();
btnCompare.onclick = () => toggleCompare();
btnUndo.onclick = undoHistory;
btnRedo.onclick = redoHistory;
btnReset.onclick = resetView;
btnHardcopy.onclick = takeHardCopy;
btnVoice.onclick = () => void toggleVoice();
byId("btn-help").onclick = () => helpDialog.showModal();
byId("btn-close-help").onclick = () => helpDialog.close();

window.addEventListener("resize", () => {
  resizeCanvas();
  if (state.imageLoaded) {
    renderViewport();
    updateHUD();
  }
});

initPreferences();
buildSectorGrid();
initSamples();
resizeCanvas();
updateControlsState();
updateHUD();
void checkAuth();
