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
const FETCH_TIMEOUT_MS = 5000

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

function sanitizeHttpsImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return null
    }
    return parsed.toString()
  } catch {
    return null
  }
}

function upgradeMzstaticArtworkUrl(raw: unknown): string | null {
  const safe = sanitizeHttpsImageUrl(raw)
  if (!safe) return null
  try {
    const parsed = new URL(safe)
    const host = parsed.hostname.toLowerCase()
    if (host === 'mzstatic.com' || host.endsWith('.mzstatic.com')) {
      parsed.pathname = parsed.pathname.replace(/\/\d+x\d+bb\.(?:jpg|jpeg|png|webp)$/i, '/300x300bb.jpg')
      return parsed.toString()
    }
    return safe
  } catch {
    return null
  }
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

/**
 * Fetches lightweight title/artist/artwork metadata via Spotify or YouTube oEmbed.
 * Never throws; returns safe defaults on failure or timeout.
 */
export async function resolveExternalLinkMetadata(
  parsed: ParsedExternalUrl
): Promise<ResolvedExternalLinkMetadata> {
  const defaults: ResolvedExternalLinkMetadata =
    parsed.provider === 'spotify'
      ? { title: 'Spotify Track', artist: 'Spotify', artworkUrl: null }
      : { title: 'YouTube Track', artist: 'YouTube', artworkUrl: null }

  const oembedUrl =
    parsed.provider === 'spotify'
      ? `https://open.spotify.com/oembed?url=${encodeURIComponent(parsed.normalizedUrl)}`
      : `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(parsed.normalizedUrl)}`

  try {
    const response = await fetch(oembedUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
    })
    if (!response.ok) {
      return defaults
    }
    const data = (await response.json()) as Record<string, unknown>
    const title = sanitizePlainText(data.title, 180) || defaults.title
    const artist = sanitizePlainText(data.author_name, 140) || defaults.artist
    const artworkUrl = sanitizeHttpsImageUrl(data.thumbnail_url)
    return { title, artist, artworkUrl }
  } catch {
    return defaults
  }
}

/**
 * Searches the public iTunes Search API for songs not in the local library.
 * Returns an empty array on invalid queries, timeouts, or network errors.
 */
export async function searchExternalCatalog(query: string): Promise<ExternalCatalogResult[]> {
  const cleanQuery = sanitizePlainText(query, 120)
  if (cleanQuery.length < 2) {
    return []
  }

  const endpoint = `https://itunes.apple.com/search?media=music&entity=song&limit=6&term=${encodeURIComponent(cleanQuery)}`

  try {
    const response = await fetch(endpoint, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
    })
    if (!response.ok) {
      return []
    }

    const data = (await response.json()) as { results?: unknown }
    if (!Array.isArray(data.results)) {
      return []
    }

    const results: ExternalCatalogResult[] = []
    for (const rawItem of data.results) {
      if (!rawItem || typeof rawItem !== 'object') continue
      const item = rawItem as Record<string, unknown>
      const rawId = item.trackId
      const id =
        typeof rawId === 'number' && Number.isFinite(rawId)
          ? String(Math.floor(rawId))
          : sanitizePlainText(rawId, 40)
      const title = sanitizePlainText(item.trackName, 180)
      const artist = sanitizePlainText(item.artistName, 140)
      if (!id || !title || !artist) continue

      const album = sanitizePlainText(item.collectionName, 160) || null
      const durationMs = item.trackTimeMillis
      const durationSec =
        typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs > 0
          ? Math.round(durationMs / 1000)
          : null
      const artworkUrl = upgradeMzstaticArtworkUrl(item.artworkUrl100)

      results.push({
        id,
        title,
        artist,
        album,
        durationSec,
        artworkUrl
      })
    }

    return results
  } catch {
    return []
  }
}
