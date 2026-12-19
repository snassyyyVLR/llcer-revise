// Simple in-memory rate limiter for API routes (per instance; fine for a single-server deployment).
const buckets = new Map<string, number[]>();

export interface QuotaRule {
  key: string;
  limit: number;
  windowMs: number;
}

export interface QuotaCheck {
  ok: boolean;
  /** The first rule that rejected the request (when ok === false). */
  failed?: QuotaRule;
  /** Timestamp (ms) at which the failed rule frees a slot. */
  resetAt?: number;
}

function prune(key: string, now: number, windowMs: number): number[] {
  const arr = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  buckets.set(key, arr);
  return arr;
}

function cleanup(now: number): void {
  if (buckets.size <= 10_000) return;
  for (const [k, arr] of buckets) {
    if (arr.length === 0 || now - arr[arr.length - 1] > 24 * 60 * 60_000) buckets.delete(k);
  }
  if (buckets.size > 10_000) buckets.clear();
}

/** Checks every rule without consuming anything. */
export function checkQuota(rules: QuotaRule[]): QuotaCheck {
  const now = Date.now();
  for (const rule of rules) {
    const arr = prune(rule.key, now, rule.windowMs);
    if (arr.length >= rule.limit) {
      return { ok: false, failed: rule, resetAt: (arr[0] ?? now) + rule.windowMs };
    }
  }
  return { ok: true };
}

/** Checks all rules, then consumes one slot in each — or nothing at all if one rule is exhausted. */
export function consumeQuota(rules: QuotaRule[]): QuotaCheck {
  const now = Date.now();
  for (const rule of rules) {
    const arr = prune(rule.key, now, rule.windowMs);
    if (arr.length >= rule.limit) {
      return { ok: false, failed: rule, resetAt: (arr[0] ?? now) + rule.windowMs };
    }
  }
  for (const rule of rules) {
    const arr = buckets.get(rule.key) ?? [];
    arr.push(now);
    buckets.set(rule.key, arr);
  }
  cleanup(now);
  return { ok: true };
}

/** Gives back the most recently consumed slot for each key (used when a request fails before any output). */
export function releaseQuota(keys: string[]): void {
  for (const key of keys) {
    const arr = buckets.get(key);
    if (arr && arr.length > 0) arr.pop();
  }
}

export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  return consumeQuota([{ key, limit, windowMs }]).ok;
}
