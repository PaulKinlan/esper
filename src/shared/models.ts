export interface ModelOption {
  id: string;
  label: string;
  provider: "gemini" | "workers-ai";
  notes: string;
}

export const DEFAULT_IMAGE_MODEL = "gemini-nano-banana-2.1";
export const DEFAULT_INTERPRET_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_WORKERS_AI_MODEL = "@cf/google/gemma-4-26b-a4b-it";

export const IMAGE_MODELS: ModelOption[] = [
  {
    id: "gemini-nano-banana-2.1",
    label: "Gemini Nano Banana 2.1 (2026 Default)",
    provider: "gemini",
    notes: "Latest high-detail image enhance & outpaint model",
  },
  {
    id: "gemini-3-pro-image-preview",
    label: "Gemini 3 Pro Image Preview (Legacy)",
    provider: "gemini",
    notes: "Original ESPER Val Town image model",
  },
  {
    id: "gemini-2.5-flash-image",
    label: "Gemini 2.5 Flash Image",
    provider: "gemini",
    notes: "Fast fallback image generation model",
  },
];

export const INTERPRET_MODELS: ModelOption[] = [
  {
    id: "gemini-3.5-flash-lite",
    label: "Gemini 3.5 Flash-Lite (2026 Default)",
    provider: "gemini",
    notes: "Ultra-fast, low-latency command parsing",
  },
  {
    id: "gemini-3.8-flash",
    label: "Gemini 3.8 Flash",
    provider: "gemini",
    notes: "High-accuracy multimodal command reasoning",
  },
  {
    id: "@cf/google/gemma-4-26b-a4b-it",
    label: "Cloudflare Workers AI — Gemma 4 26B",
    provider: "workers-ai",
    notes: "Zero-key edge GPU command interpreter",
  },
  {
    id: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    label: "Cloudflare Workers AI — Llama 3.3 70B FP8",
    provider: "workers-ai",
    notes: "Edge GPU fallback interpreter",
  },
];
