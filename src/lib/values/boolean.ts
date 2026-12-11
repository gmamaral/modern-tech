export type BooleanStyle = [string, string];
export type BooleanResult = { kind: "ok"; value: string } | { kind: "invalid" };

// Each pair is one style; the index says which pair a token belongs to and whether it is true.
const PAIRS: [string[], string[]][] = [
  [["yes"], ["no"]],
  [["y"], ["n"]],
  [["true"], ["false"]],
  [["t"], ["f"]],
  [["1"], ["0"]],
  [["sim"], ["não", "nao"]],
];

function lookup(token: string): { pair: number; truth: boolean } | null {
  const k = token.trim().toLowerCase();
  for (let pair = 0; pair < PAIRS.length; pair++) {
    if (PAIRS[pair][0].includes(k)) return { pair, truth: true };
    if (PAIRS[pair][1].includes(k)) return { pair, truth: false };
  }
  return null;
}

/** The column's most used pair, in its most used casing. */
export function inferBooleanStyle(values: string[]): BooleanStyle {
  const pairCount = new Array(PAIRS.length).fill(0);
  const spelling = new Map<string, number>();
  for (const v of values) {
    const hit = lookup(v);
    if (!hit) continue;
    pairCount[hit.pair]++;
    spelling.set(v.trim(), (spelling.get(v.trim()) ?? 0) + 1);
  }
  const pair = pairCount.indexOf(Math.max(...pairCount));
  const casing = (canonical: string) => {
    let best = canonical;
    let n = 0;
    for (const [s, c] of spelling) if (s.toLowerCase() === canonical && c > n) [best, n] = [s, c];
    return best;
  };
  return [casing(PAIRS[pair][0][0]), casing(PAIRS[pair][1][0])];
}

export function parseBoolean(raw: string, style: BooleanStyle): BooleanResult {
  const hit = lookup(raw);
  return hit ? { kind: "ok", value: hit.truth ? style[0] : style[1] } : { kind: "invalid" };
}
