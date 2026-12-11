import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { WIRE_SCHEMA } from "./schema";
import type { CallModel } from "./run";
import type { Provider } from "./models";

// Reply cap, including the model's reasoning tokens (T10).
export const MAX_OUTPUT_TOKENS = 8192;
const TIMEOUT_MS = 30_000;

const KEY_ENV: Record<Provider, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
};

const key = (p: Provider) => process.env[KEY_ENV[p]] || undefined;

/** Providers with a key configured. Names only: the keys never leave this module. */
export const availableProviders = (): Provider[] => (Object.keys(KEY_ENV) as Provider[]).filter((p) => key(p));

/** A provider failure with a short code, safe to log and to map to a generic message. */
export class ProviderError extends Error {
  constructor(public code: "no_key" | "refusal" | "empty" | "upstream") {
    super(code);
  }
}

// Server-side refusal fallback is available on these models (not on Haiku).
const SUPPORTS_FALLBACK = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);

async function callAnthropic(model: string, system: string, user: string): Promise<string> {
  const client = new Anthropic({ apiKey: key("anthropic"), timeout: TIMEOUT_MS, maxRetries: 1 });
  const response = await client.beta.messages.create({
    model,
    max_tokens: MAX_OUTPUT_TOKENS,
    system,
    messages: [{ role: "user", content: user }],
    output_config: { effort: "low", format: { type: "json_schema", schema: WIRE_SCHEMA } },
    ...(SUPPORTS_FALLBACK.has(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
  });
  if (response.stop_reason === "refusal") throw new ProviderError("refusal");
  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  if (!text) throw new ProviderError("empty");
  return text;
}

async function callOpenAiCompatible(provider: "openai" | "openrouter", model: string, system: string, user: string) {
  const client = new OpenAI({
    apiKey: key(provider),
    timeout: TIMEOUT_MS,
    maxRetries: 1,
    ...(provider === "openrouter" ? { baseURL: "https://openrouter.ai/api/v1" } : {}),
  });
  const body = {
    model,
    messages: [
      { role: "system" as const, content: system },
      { role: "user" as const, content: user },
    ],
    max_completion_tokens: MAX_OUTPUT_TOKENS,
    response_format: { type: "json_schema" as const, json_schema: { name: "suggestions", strict: true, schema: WIRE_SCHEMA } },
    // OpenRouter: only route to hosts that honour the JSON schema.
    ...(provider === "openrouter" ? { provider: { require_parameters: true } } : {}),
  };
  const completion = await client.chat.completions.create(body as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming);
  const message = completion.choices[0]?.message;
  if (message?.refusal) throw new ProviderError("refusal");
  if (!message?.content) throw new ProviderError("empty");
  return message.content;
}

/** The real model call. Throws ProviderError; never includes the prompt or the key in an error. */
export const callModel: CallModel = async (provider, model, system, user) => {
  if (!key(provider)) throw new ProviderError("no_key");
  try {
    return provider === "anthropic"
      ? await callAnthropic(model, system, user)
      : await callOpenAiCompatible(provider, model, system, user);
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    throw new ProviderError("upstream");
  }
};
