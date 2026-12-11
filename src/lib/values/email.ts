export type EmailResult = { kind: "ok"; value: string } | { kind: "typo"; value: string } | { kind: "invalid" };

const COMMON_DOMAINS = [
  "gmail.com", "hotmail.com", "yahoo.com", "outlook.com", "icloud.com", "live.com", "aol.com",
  "uol.com.br", "bol.com.br", "terra.com.br", "yahoo.com.br", "hotmail.com.br",
];

const MAX_LENGTH = 254; // RFC 5321 §4.5.3.1
const LOCAL_PART = /^[^\s@"(),:;<>[\\\]]{1,64}$/;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD = /^[a-z]{2,24}$/;

/** Levenshtein distance, stopping early once it passes `max`. */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...cur) > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

const nearestCommon = (domain: string) =>
  domain.length >= 5 && !COMMON_DOMAINS.includes(domain)
    ? COMMON_DOMAINS.find((d) => distance(domain, d, 2) <= 2)
    : undefined;

/** Normalise one address: trim, drop mailto:, lower-case the domain; spot typos in common domains. */
export function parseEmail(raw: string): EmailResult {
  const v = raw.trim().replace(/^mailto:/i, "");
  if (v.length > MAX_LENGTH) return { kind: "invalid" };
  const parts = v.split("@");
  if (parts.length !== 2) return { kind: "invalid" };
  const [local, domainRaw] = parts;
  const domain = domainRaw.toLowerCase();
  const labels = domain.split(".");
  if (!LOCAL_PART.test(local) || labels.length < 2 || !labels.every((l) => LABEL.test(l)) || !TLD.test(labels.at(-1)!))
    return { kind: "invalid" };
  const typo = nearestCommon(domain);
  return typo ? { kind: "typo", value: `${local}@${typo}` } : { kind: "ok", value: `${local}@${domain}` };
}
