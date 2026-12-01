import { afterEach, describe, expect, it, vi } from 'vitest'
import { PartyRateLimiter } from '../src/main/party/rateLimiter'
import { parsePartyExternalUrl, sanitizePlainText } from '../src/main/party/urlValidator'

describe('Party Mode URL & Input Security', () => {
  describe('sanitizePlainText', () => {
    it('strips control characters, collapses whitespace, and enforces max length', () => {
      expect(sanitizePlainText('  DJ\u0000  Alex\n\t\r  Rocks\u007F  ', 16)).toBe('DJ Alex Rocks')
      expect(sanitizePlainText('ABCDEFGHIJKLMNOPQRSTUVWXYZ', 10)).toBe('ABCDEFGHIJ')
      expect(sanitizePlainText(12345 as unknown, 10)).toBe('')
    })
  })

  describe('parsePartyExternalUrl', () => {
    it('accepts allowlisted Spotify track URLs and strips tracking query params', () => {
      const parsed = parsePartyExternalUrl(
        'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=abc123&utm_source=copy'
      )
      expect(parsed).toEqual({
        provider: 'spotify',
        trackOrVideoId: '4cOdK2wGLETKBW3PvgPWqT',
        normalizedUrl: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT'
      })

      const intlParsed = parsePartyExternalUrl(
        'https://open.spotify.com/intl-it/track/11dFghVXANMlKmJXsNCbNl'
      )
      expect(intlParsed).toEqual({
        provider: 'spotify',
        trackOrVideoId: '11dFghVXANMlKmJXsNCbNl',
        normalizedUrl: 'https://open.spotify.com/track/11dFghVXANMlKmJXsNCbNl'
      })
    })

    it('accepts allowlisted YouTube, youtu.be, and YT Music URLs while stripping playlist params', () => {
      expect(
        parsePartyExternalUrl(
          'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL12345&index=3'
        )
      ).toEqual({
        provider: 'youtube',
        trackOrVideoId: 'dQw4w9WgXcQ',
        normalizedUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
      })

      expect(parsePartyExternalUrl('https://youtu.be/dQw4w9WgXcQ?t=42')).toEqual({
        provider: 'youtube',
        trackOrVideoId: 'dQw4w9WgXcQ',
        normalizedUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
      })

      expect(
        parsePartyExternalUrl('https://music.youtube.com/watch?v=abcDEF_1234&si=xyz')
      ).toEqual({
        provider: 'youtube',
        trackOrVideoId: 'abcDEF_1234',
        normalizedUrl: 'https://music.youtube.com/watch?v=abcDEF_1234'
      })
    })

    it('rejects non-HTTPS schemes, embedded credentials, non-track Spotify URLs, and arbitrary domains', () => {
      const blocked = [
        'http://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
        'file:///etc/passwd',
        'javascript:alert(1)',
        'https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ',
        'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
        'https://open.spotify.com/album/1234567890abcdef',
        'https://evil.example.com/watch?v=dQw4w9WgXcQ',
        'https://youtube.com/playlist?list=PL1234567890',
        `https://www.youtube.com/watch?v=${'a'.repeat(520)}`
      ]

      for (const candidate of blocked) {
        expect(parsePartyExternalUrl(candidate)).toBeNull()
      }
    })
  })

  describe('PartyRateLimiter', () => {
    afterEach(() => {
      vi.useRealTimers()
    })

    it('enforces per-key sliding-window request caps and resets after window elapses', () => {
      vi.useFakeTimers()
      vi.setSystemTime(1_000_000)
      const limiter = new PartyRateLimiter()

      expect(limiter.checkAndRecord('guest:g1', 2, 60_000).allowed).toBe(true)
      vi.advanceTimersByTime(100)
      expect(limiter.checkAndRecord('guest:g1', 2, 60_000).allowed).toBe(true)

      vi.advanceTimersByTime(100)
      const blocked = limiter.checkAndRecord('guest:g1', 2, 60_000)
      expect(blocked.allowed).toBe(false)
      expect(blocked.retryAfterSec).toBeGreaterThan(0)

      // Different key remains allowed
      expect(limiter.checkAndRecord('guest:g2', 2, 60_000).allowed).toBe(true)

      // Original key allowed after window expires
      vi.advanceTimersByTime(60_005)
      expect(limiter.checkAndRecord('guest:g1', 2, 60_000).allowed).toBe(true)
    })

    it('tracks duplicate-track cooldowns', () => {
      vi.useFakeTimers()
      vi.setSystemTime(2_000_000)
      const limiter = new PartyRateLimiter()

      expect(limiter.checkDuplicate('track:42', 20 * 60_000)).toBe(false)
      limiter.recordTrackKey('track:42')
      vi.advanceTimersByTime(10_000)
      expect(limiter.checkDuplicate('track:42', 20 * 60_000)).toBe(true)
      vi.advanceTimersByTime(20 * 60_000)
      expect(limiter.checkDuplicate('track:42', 20 * 60_000)).toBe(false)
    })
  })
})
