import { describe, expect, it } from "vitest";
import { MODELS, isAllowedModel, defaultModel } from "./models";

describe("model allow-list (T10)", () => {
  it("T10 accepts only listed models per provider", () => {
    // 1. A request can't name an expensive model we didn't list, so cost stays predictable.
    expect(isAllowedModel("anthropic", "claude-opus-5-5")).toBe(true);
    expect(isAllowedModel("anthropic", "claude-fable-5-2")).toBe(false);
    expect(isAllowedModel("openai", "gpt-6.2-sol")).toBe(true);
    expect(isAllowedModel("openrouter", "anthropic/claude-opus-5.5")).toBe(true);
    expect(isAllowedModel("openrouter", "some/unknown-model")).toBe(false);
  });

  it("has a default model for every provider, and it is on the list", () => {
    for (const p of Object.keys(MODELS) as (keyof typeof MODELS)[])
      expect(MODELS[p].map((m) => m.id)).toContain(defaultModel(p));
  });
});
