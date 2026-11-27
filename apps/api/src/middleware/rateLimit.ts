import type { Context, MiddlewareHandler } from 'hono';
import type { AppBindings } from '../types.js';

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  disabled?: boolean;
}

function resolveClientIp(c: Context<AppBindings>): string {
  const forwarded = c.req.header('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = c.req.header('x-real-ip')?.trim();
  if (realIp) return realIp;
  return 'local';
}

export function createRateLimiter(
  options: RateLimiterOptions
): MiddlewareHandler<AppBindings> {
  const { windowMs, maxRequests, keyPrefix, disabled = false } = options;
  const buckets = new Map<string, number[]>();

  return async (c, next) => {
    if (disabled) {
      await next();
      return;
    }

    const now = Date.now();
    const cutoff = now - windowMs;
    const key = `${keyPrefix}:${resolveClientIp(c)}`;

    // Periodic lazy eviction so memory remains bounded without background timers
    if (buckets.size > 500) {
      for (const [k, stamps] of buckets.entries()) {
        const fresh = stamps.filter((t) => t > cutoff);
        if (fresh.length === 0) {
          buckets.delete(k);
        } else {
          buckets.set(k, fresh);
        }
      }
    }

    const existing = buckets.get(key) ?? [];
    const active = existing.filter((t) => t > cutoff);

    if (active.length >= maxRequests) {
      const oldest = active[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      buckets.set(key, active);
      c.header('Retry-After', String(retryAfterSec));
      return c.json({ error: '操作过于频繁，请稍后再试' }, 429);
    }

    active.push(now);
    buckets.set(key, active);
    await next();
  };
}
