export interface ParsedExternalUrl {
  provider: 'spotify' | 'youtube'
  normalizedUrl: string
  trackOrVideoId: string
}

export interface ResolvedExternalLinkMetadata {
  title: string
  artist: string
  artworkUrl: string | null
}

export interface ExternalCatalogResult {
  id: string
  title: string
  artist: string
  album: string | null
  durationSec: number | null
  artworkUrl: string | null
}

const MAX_URL_LENGTH = 512

const SPOTIFY_TRACK_PATH_RE =
  /^(?:\/intl-[a-z]{2}(?:-[a-z]{2})?)?\/track\/([A-Za-z0-9]{15,30})\/?$/i
const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{6,20}$/
const YOUTU_BE_PATH_RE = /^\/([A-Za-z0-9_-]{6,20})\/?$/

const YOUTUBE_ALLOWED_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com'
])

/**
 * Strips ASCII control characters, collapses whitespace, trims, and slices to maxLen.
 */
export function sanitizePlainText(input: unknown, maxLen: number): string {
  if (typeof input !== 'string' || maxLen <= 0) {
    return ''
  }
  return input
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen)
}

/**
 * Validates and normalizes external Spotify track and YouTube watch/short URLs.
 * Rejects playlists, albums, channels, non-HTTPS URLs, and URLs with credentials.
 */
export function parsePartyExternalUrl(raw: string): ParsedExternalUrl | null {
  if (typeof raw !== 'string') return null
  if (raw.length === 0 || raw.length > MAX_URL_LENGTH) return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return null

  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }

  if (url.protocol !== 'https:') return null
  if (url.username !== '' || url.password !== '') return null

  const host = url.hostname.toLowerCase()

  if (host === 'open.spotify.com') {
    const match = SPOTIFY_TRACK_PATH_RE.exec(url.pathname)
    if (!match) return null
    const id = match[1]
    return {
      provider: 'spotify',
      normalizedUrl: `https://open.spotify.com/track/${id}`,
      trackOrVideoId: id
    }
  }

  if (YOUTUBE_ALLOWED_HOSTS.has(host)) {
    if (url.pathname !== '/watch') return null
    const videoId = url.searchParams.get('v') ?? ''
    if (!YOUTUBE_VIDEO_ID_RE.test(videoId)) return null
    const canonicalHost = host === 'music.youtube.com' ? 'music.youtube.com' : 'www.youtube.com'
    return {
      provider: 'youtube',
      normalizedUrl: `https://${canonicalHost}/watch?v=${videoId}`,
      trackOrVideoId: videoId
    }
  }

  if (host === 'youtu.be') {
    const match = YOUTU_BE_PATH_RE.exec(url.pathname)
    if (!match) return null
    const videoId = match[1]
    return {
      provider: 'youtube',
      normalizedUrl: `https://www.youtube.com/watch?v=${videoId}`,
      trackOrVideoId: videoId
    }
  }

  return null
}
