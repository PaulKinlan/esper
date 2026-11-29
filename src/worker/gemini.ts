import { sanitizeCommands, type EsperCommand } from "../shared/commands";
import {
  DEFAULT_IMAGE_MODEL,
  DEFAULT_INTERPRET_MODEL,
  DEFAULT_WORKERS_AI_MODEL,
} from "../shared/models";

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";

export const ENHANCE_PROMPT = `You are the ESPER machine from the film Blade Runner (1982) — the legendary LAPD photo analysis workstation that can impossibly enhance and resolve detail from photographs far beyond their original resolution.

This image is a cropped section from a photograph that the operator has zoomed into. Your job is to ENHANCE it — generate a new version of this exact crop with dramatically more detail, as if the ESPER machine is resolving hidden information from the image.

Key behaviors:
- INVENT plausible, realistic detail that could exist in the scene. If this appears to be a face, resolve skin texture, pores, individual hairs, eye reflections. If an eye, show the reflection of the room or scene in the cornea — this is the ESPER's signature move.
- If there are reflective surfaces (eyes, glasses, mirrors, windows, polished metal), generate what might be reflected in them — people, rooms, objects, text.
- Add grain and texture consistent with the scene — fabric weave, wood grain, surface imperfections, dust particles.
- Maintain the EXACT same composition, framing, color palette, and lighting. This must look like the same image, just with impossibly enhanced resolution.
- Make it look photorealistic, as if captured by a camera with infinite resolution.
- The result should feel like that magical Blade Runner moment where Deckard keeps saying "enhance" and impossible detail keeps appearing.

Return only the enhanced image.`;

export const OUTPAINT_PROMPT = `You are the ESPER machine from the film Blade Runner (1982) — the legendary LAPD photo analysis workstation. The operator has zoomed OUT beyond the edges of the original photograph, revealing black empty space around the image.

Your job is to EXPAND the field of view — fill in what exists beyond the edges of the photograph with plausible, realistic content that seamlessly continues the scene.

The image you receive shows the original photograph surrounded by black areas. Generate a new version where the black areas are filled with a natural continuation of the scene:
- Study the existing image content carefully: the environment, lighting, perspective, colors, textures, and context.
- Seamlessly extend the scene outward. If it's an interior, continue the room — walls, furniture, floor, ceiling. If exterior, continue the landscape, sky, buildings, streets.
- Add realistic detail: people, objects, shadows, reflections that would logically exist just outside the original frame.
- The transition between original content and generated content must be invisible — no seams, no color shifts, no style changes.
- Maintain the same photographic quality, grain, and film stock characteristics.
- Think about what a wider-angle lens would have captured from the same position.

Return only the expanded image.`;

export const INTERPRET_SYSTEM_PROMPT = `You are the voice and text command interpreter for the ESPER machine from Blade Runner — a photo analysis workstation used by the LAPD. The operator issues freeform natural language commands to navigate and analyze a photograph.

The image is divided into a 10x10 sector grid: columns A-J (left to right), rows 1-10 (top to bottom). So "A-1" is top-left corner, "J-10" is bottom-right, "E-5" is roughly center.

Your job is to interpret their command and return a JSON array of sequential commands to execute. Each command is an object with an "action" field and optional parameters.

Available actions:
- { "action": "zoom_in", "amount": 1-10 } — zoom in. amount 1=small, 3=normal, 5=large, 10=extreme. Default 1. There is NO zoom limit.
- { "action": "zoom_out", "amount": 1-10 } — zoom out. Default 1. Can zoom out BEYOND the original image.
- { "action": "pan", "direction": "left"|"right"|"up"|"down", "amount": 1-5 } — pan/track the viewport. Default amount 1.
- { "action": "move_to_sector", "sector": "E-5" } — move viewport to center on a specific sector (A-1 through J-10).
- { "action": "zoom_sector", "sector": "E-5", "zoom": 5 } — move to a sector AND zoom in on it (default zoom 5).
- { "action": "enhance" } — AI enhance the current visible region.
- { "action": "outpaint" } — expand the field of view beyond the current frame (or zoom out & fill).
- { "action": "reset" } — reset to original view.
- { "action": "hardcopy" } — download/print a hard copy of the current image.
- { "action": "undo" } — step back to the previous history state.
- { "action": "redo" } — step forward in history.
- { "action": "compare" } — toggle before/after comparison slider.
- { "action": "hold" } — stop/freeze/hold position.
- { "action": "noop", "message": "..." } — for anything that isn't a command, include a short in-character ESPER system response.

Rules:
- A single utterance can map to MULTIPLE commands executed in sequence. E.g. "go to sector B-3 and enhance" = move_to_sector + enhance. "zoom in on the top right" = zoom_sector with sector around I-2 or J-1.
- "Track left", "pull back", "give me a hard copy", "sharpen that up", "show me what's outside the frame" = map naturally to pan/zoom_out/hardcopy/enhance/outpaint.
- Always respond with a valid JSON array only. No markdown, no explanation, no code fences.`;

export function isValidModelId(modelId: string): boolean {
  return /^[a-zA-Z0-9._/@:-]{2,120}$/.test(modelId) && !modelId.includes("..");
}

interface GeminiInlineData {
  mimeType?: string;
  data?: string;
}

interface GeminiCandidatePart {
  text?: string;
  inlineData?: GeminiInlineData;
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiCandidatePart[];
    };
  }>;
  error?: { message?: string; code?: number };
}

export async function callGeminiEnhance(opts: {
  apiKey: string;
  imageData: string;
  mimeType?: string;
  mode: "enhance" | "outpaint";
  customPrompt?: string;
  model?: string;
}): Promise<{ image: string; mimeType: string; model: string }> {
  const model = opts.model && isValidModelId(opts.model) ? opts.model : DEFAULT_IMAGE_MODEL;
  const prompt = opts.customPrompt?.trim() || (opts.mode === "outpaint" ? OUTPAINT_PROMPT : ENHANCE_PROMPT);
  const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": opts.apiKey,
    },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: opts.mimeType || "image/jpeg",
                data: opts.imageData,
              },
            },
          ],
        },
      ],
      generationConfig: {
        responseModalities: ["IMAGE", "TEXT"],
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gemini API ${response.status} (${model}): ${errText.slice(0, 400)}`);
  }

  const data = (await response.json()) as GeminiResponse;
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  for (const part of parts) {
    if (part.inlineData?.data) {
      return {
        image: part.inlineData.data,
        mimeType: part.inlineData.mimeType || "image/png",
        model,
      };
    }
  }

  throw new Error(`No image returned from Gemini (${model})`);
}

function extractJsonArray(rawText: string): unknown {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("[");
    const end = cleaned.lastIndexOf("]");
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error("Invalid JSON array in model response");
  }
}

export async function callGeminiInterpret(opts: {
  apiKey: string;
  transcript: string;
  model?: string;
}): Promise<{ commands: EsperCommand[]; model: string; provider: "gemini" }> {
  const model = opts.model && isValidModelId(opts.model) ? opts.model : DEFAULT_INTERPRET_MODEL;
  const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": opts.apiKey,
    },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            {
              text: `Interpret this command for the ESPER machine:\n\n"${opts.transcript}"`,
            },
          ],
        },
      ],
      systemInstruction: { parts: [{ text: INTERPRET_SYSTEM_PROMPT }] },
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.1,
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gemini interpret ${response.status} (${model}): ${errText.slice(0, 400)}`);
  }

  const data = (await response.json()) as GeminiResponse;
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "[]";
  const parsed = extractJsonArray(text);
  const commands = sanitizeCommands(parsed);
  return {
    commands: commands.length > 0 ? commands : [{ action: "noop", message: "NO ACTIONABLE COMMAND" }],
    model,
    provider: "gemini",
  };
}

export async function callWorkersAiInterpret(opts: {
  ai: Ai;
  transcript: string;
  model?: string;
}): Promise<{ commands: EsperCommand[]; model: string; provider: "workers-ai" }> {
  const model = opts.model && opts.model.startsWith("@cf/") ? opts.model : DEFAULT_WORKERS_AI_MODEL;
  const result = (await opts.ai.run(model as Parameters<Ai["run"]>[0], {
    messages: [
      { role: "system", content: INTERPRET_SYSTEM_PROMPT },
      { role: "user", content: `Interpret this command for the ESPER machine: "${opts.transcript}"` },
    ],
    temperature: 0.1,
    max_tokens: 256,
  } as Record<string, unknown>)) as { response?: string } | ReadableStream;

  let responseText = "[]";
  if (result && typeof result === "object" && "response" in result && typeof result.response === "string") {
    responseText = result.response;
  }

  const parsed = extractJsonArray(responseText);
  const commands = sanitizeCommands(parsed);
  return {
    commands: commands.length > 0 ? commands : [{ action: "noop", message: "NO ACTIONABLE COMMAND" }],
    model,
    provider: "workers-ai",
  };
}

export async function listGeminiModels(apiKey: string): Promise<Array<{ name: string; displayName?: string; methods?: string[] }>> {
  const response = await fetch(`${GEMINI_API_BASE}/models?pageSize=100`, {
    headers: { "x-goog-api-key": apiKey },
  });
  if (!response.ok) {
    throw new Error(`Failed to list Gemini models: ${response.status}`);
  }
  const data = (await response.json()) as {
    models?: Array<{
      name: string;
      displayName?: string;
      supportedGenerationMethods?: string[];
    }>;
  };
  return (data.models ?? []).map((m) => ({
    name: m.name.replace(/^models\//, ""),
    displayName: m.displayName,
    methods: m.supportedGenerationMethods,
  }));
}
