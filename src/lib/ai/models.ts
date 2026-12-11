export type Provider = "anthropic" | "openai" | "openrouter";

// Allow-list: the server refuses any model not named here (T10). The first entry is the default.
export const MODELS: Record<Provider, { id: string; label: string }[]> = {
  anthropic: [
    { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
  ],
  openai: [
    { id: "gpt-6.2-sol", label: "GPT-6.2 Sol" },
    { id: "gpt-6-luna", label: "GPT-6 Luna" },
    { id: "gpt-6.3-astra", label: "GPT-6.3 Astra" },
  ],
  openrouter: [
    { id: "anthropic/claude-opus-5.5", label: "Claude Opus 5.5 (OpenRouter)" },
    { id: "anthropic/claude-sonnet-5.5", label: "Claude Sonnet 5.5 (OpenRouter)" },
    { id: "openai/gpt-6.2-sol", label: "GPT-6.2 Sol (OpenRouter)" },
    { id: "deepseek/deepseek-v4.1-flash-1017", label: "DeepSeek V4.1 Flash (OpenRouter)" },
  ],
};

export const PROVIDERS = Object.keys(MODELS) as Provider[];
export const PROVIDER_NAMES: Record<Provider, string> = { anthropic: "Anthropic", openai: "OpenAI", openrouter: "OpenRouter" };

export const isAllowedModel = (provider: Provider, model: string) => MODELS[provider]?.some((m) => m.id === model) ?? false;
export const defaultModel = (provider: Provider) => MODELS[provider][0].id;
