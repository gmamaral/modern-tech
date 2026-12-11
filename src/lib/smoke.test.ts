import { describe, expect, it } from "vitest";

describe("test runner", () => {
  it("runs", () => {
    // 1. The runner is wired up, so every next step can start with a failing test.
    expect(1 + 1).toBe(2);
  });
});
