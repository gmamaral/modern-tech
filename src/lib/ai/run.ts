import type { Batch } from "./schema";
import { SYSTEM_PROMPT, buildUserMessage } from "./prompt";
import { validateAiOutput, type Validated } from "./validate";
import type { Provider } from "./models";

/** Sends one prompt to one model and returns its raw text. Injected, so tests use a fake model. */
export type CallModel = (provider: Provider, model: string, system: string, user: string) => Promise<string>;

export async function runBatch(batch: Batch, target: { provider: Provider; model: string }, call: CallModel): Promise<Validated> {
  const text = await call(target.provider, target.model, SYSTEM_PROMPT, buildUserMessage(batch));
  return validateAiOutput(text, batch);
}
