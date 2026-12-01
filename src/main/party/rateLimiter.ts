export interface RateLimitResult {
  allowed: boolean
  retryAfterSec: number
}

/**
 * Sliding-window rate limiter and duplicate-request cooldown tracker for Party Mode.
 */
export class PartyRateLimiter {
  private readonly windows = new Map<string, number[]>()
  private readonly dedupeTimestamps = new Map<string, number>()

  checkAndRecord(key: string, maxCount: number, windowMs: number): RateLimitResult {
    const now = Date.now()
    const safeMax = Math.max(1, Math.floor(maxCount))
    const safeWindow = Math.max(1000, Math.floor(windowMs))
    const cutoff = now - safeWindow

    const existing = this.windows.get(key)
    const active = existing ? existing.filter((ts) => ts > cutoff) : []

    if (active.length >= safeMax) {
      this.windows.set(key, active)
      const oldest = active[0] ?? now
      const retryAfterSec = Math.max(1, Math.ceil((oldest + safeWindow - now) / 1000))
      return { allowed: false, retryAfterSec }
    }

    active.push(now)
    this.windows.set(key, active)
    return { allowed: true, retryAfterSec: 0 }
  }

  checkDuplicate(dedupeKey: string, cooldownMs: number): boolean {
    if (cooldownMs <= 0) return false
    const lastSeen = this.dedupeTimestamps.get(dedupeKey)
    if (lastSeen === undefined) return false
    if (Date.now() - lastSeen < cooldownMs) {
      return true
    }
    this.dedupeTimestamps.delete(dedupeKey)
    return false
  }

  recordTrackKey(dedupeKey: string): void {
    this.dedupeTimestamps.set(dedupeKey, Date.now())
  }

  clear(): void {
    this.windows.clear()
    this.dedupeTimestamps.clear()
  }
}
