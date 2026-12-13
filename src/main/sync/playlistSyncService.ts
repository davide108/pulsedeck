import crypto from 'node:crypto'
import fs from 'node:fs'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import QRCode from 'qrcode'
import type {
  PlaylistSyncCompletionReport,
  PlaylistSyncManifest,
  PlaylistSyncSessionState,
  PlaylistSyncSource,
  PlaylistSyncTrackItem,
  TrackRecord
} from '../../shared/types'
import type { Repositories } from '../db/repositories'
import { detectLanIpv4Urls } from '../party/partyService'
import type { ArtworkCache } from '../scanner/artworkCache'

const DEFAULT_SYNC_PORT = 4546
const MAX_PIN_ATTEMPTS = 10
const PIN_WINDOW_MS = 60_000
const MAX_COMPLETE_BODY_BYTES = 8 * 1024
const PROGRESS_EMIT_INTERVAL_MS = 250

const AUDIO_MIME_BY_EXT: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.opus': 'audio/opus'
}

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp'
}

function getAudioMimeType(filePath: string, format: string): string {
  const ext = path.extname(filePath).toLowerCase()
  if (AUDIO_MIME_BY_EXT[ext]) return AUDIO_MIME_BY_EXT[ext]
  const normalizedFormat = format.trim().toLowerCase().replace(/^\./, '')
  return AUDIO_MIME_BY_EXT[`.${normalizedFormat}`] ?? 'application/octet-stream'
}

function getImageMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase()
  return IMAGE_MIME_BY_EXT[ext] ?? 'image/jpeg'
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length === 0 || bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function sanitizeNonNegativeInt(value: unknown): number {
  const num = Number(value)
  if (!Number.isFinite(num) || num < 0) return 0
  return Math.floor(num)
}

interface SyncTrackEntry {
  index: number
  track: TrackRecord
  filePath: string
  filename: string
  mimeType: string
  fileSize: number
  artworkFilePath: string | null
  manifestItem: PlaylistSyncTrackItem
}

interface ActiveSyncSession {
  sessionId: string
  source: PlaylistSyncSource
  playlistName: string
  description: string | null
  totalBytes: number
  port: number
  primaryUrl: string | null
  syncUrl: string | null
  allUrls: string[]
  qrSvgDataUrl: string | null
  pin: string
  token: string
  server: http.Server
  sockets: Set<Socket>
  entriesById: Map<number, SyncTrackEntry>
  manifest: PlaylistSyncManifest
  manifestFetchedCount: number
  transferredTrackIds: Set<number>
  bytesSent: number
  activeTransferCount: number
  currentTransferTrackTitle: string | null
  lastProgressEmitMs: number
  lastClientActivityAt: number | null
  completion: PlaylistSyncCompletionReport | null
  failedPinAttemptsByIp: Map<string, { count: number; resetAt: number }>
}

export interface PlaylistSyncServiceDeps {
  repos: Repositories
  artworkCache: Pick<ArtworkCache, 'resolveSafePath'>
  onStateChanged?: (state: PlaylistSyncSessionState) => void
  preferredPort?: number
  bindHost?: string
}

const INACTIVE_STATE: PlaylistSyncSessionState = {
  active: false,
  sessionId: null,
  source: null,
  playlistName: null,
  totalTracks: 0,
  totalBytes: 0,
  port: null,
  primaryUrl: null,
  syncUrl: null,
  allUrls: [],
  qrSvgDataUrl: null,
  pin: '',
  token: '',
  manifestFetchedCount: 0,
  transferredTrackIds: [],
  bytesSent: 0,
  currentTransferTrackTitle: null,
  lastClientActivityAt: null,
  completion: null
}

/**
 * Ephemeral LAN HTTP server that exports a playlist or Liked Songs over local Wi-Fi
 * with QR/token/PIN auth, track file streaming (with HTTP Range support), and transfer progress telemetry.
 */
export class PlaylistSyncService {
  private readonly repos: Repositories
  private readonly artworkCache: Pick<ArtworkCache, 'resolveSafePath'>
  private readonly onStateChangedCallback: (state: PlaylistSyncSessionState) => void
  private readonly preferredPort: number
  private readonly bindHost: string

  private session: ActiveSyncSession | null = null

  constructor(deps: PlaylistSyncServiceDeps) {
    this.repos = deps.repos
    this.artworkCache = deps.artworkCache
    this.onStateChangedCallback = deps.onStateChanged ?? (() => {})
    this.preferredPort = deps.preferredPort ?? DEFAULT_SYNC_PORT
    this.bindHost = deps.bindHost ?? '0.0.0.0'
  }

  getState(): PlaylistSyncSessionState {
    if (!this.session) {
      return { ...INACTIVE_STATE, allUrls: [], transferredTrackIds: [] }
    }
    return {
      active: true,
      sessionId: this.session.sessionId,
      source: this.session.source,
      playlistName: this.session.playlistName,
      totalTracks: this.session.manifest.totalTracks,
      totalBytes: this.session.totalBytes,
      port: this.session.port,
      primaryUrl: this.session.primaryUrl,
      syncUrl: this.session.syncUrl,
      allUrls: [...this.session.allUrls],
      qrSvgDataUrl: this.session.qrSvgDataUrl,
      pin: this.session.pin,
      token: this.session.token,
      manifestFetchedCount: this.session.manifestFetchedCount,
      transferredTrackIds: Array.from(this.session.transferredTrackIds),
      bytesSent: this.session.bytesSent,
      currentTransferTrackTitle: this.session.currentTransferTrackTitle,
      lastClientActivityAt: this.session.lastClientActivityAt,
      completion: this.session.completion ? { ...this.session.completion } : null
    }
  }

  private emitState(): void {
    try {
      this.onStateChangedCallback(this.getState())
    } catch {
      // Ignore subscriber errors
    }
  }

  async startPlaylist(source: PlaylistSyncSource): Promise<PlaylistSyncSessionState> {
    await this.stopSessionInternal(false)

    let playlistName = 'Liked Songs'
    let description: string | null = 'Liked tracks from PulseDeck'
    let queryTracks: TrackRecord[] = []

    if (source.type === 'playlist') {
      const playlist = this.repos.playlists.list().find((p) => p.id === source.playlistId)
      if (!playlist) {
        throw new Error('Selected playlist no longer exists.')
      }
      playlistName = playlist.name
      description = playlist.description ?? null
      queryTracks = this.repos.tracks.query({
        playlistId: source.playlistId,
        includeMissing: false
      })
    } else if (source.type === 'tracks') {
      const seenIds = new Set<number>()
      const resolvedTracks: TrackRecord[] = []
      for (const rawId of source.trackIds) {
        const id = Number(rawId)
        if (!Number.isInteger(id) || id <= 0 || seenIds.has(id)) continue
        seenIds.add(id)
        const track = this.repos.tracks.getById(id)
        if (track && !track.isMissing) {
          resolvedTracks.push(track)
        }
      }
      queryTracks = resolvedTracks
      const customName = source.name?.trim()
      if (customName) {
        playlistName = customName
      } else if (resolvedTracks.length === 1) {
        playlistName = resolvedTracks[0].title
      } else {
        playlistName = `${resolvedTracks.length} Selected Songs`
      }
      description =
        resolvedTracks.length === 1
          ? resolvedTracks[0].artist
          : 'Selected songs sent from PulseDeck Desktop'
    } else {
      queryTracks = this.repos.tracks.query({
        smartView: 'liked',
        includeMissing: false
      })
    }

    const entriesById = new Map<number, SyncTrackEntry>()
    const manifestTracks: PlaylistSyncTrackItem[] = []
    let totalBytes = 0

    for (const track of queryTracks) {
      if (entriesById.has(track.id)) continue
      let stat: fs.Stats
      try {
        stat = fs.statSync(track.filePath)
      } catch {
        continue
      }
      if (!stat.isFile()) continue

      const filename = path.basename(track.filePath)
      const mimeType = getAudioMimeType(track.filePath, track.format)
      const artworkFilePath = track.artworkPath
        ? this.artworkCache.resolveSafePath(track.artworkPath)
        : null
      const hasArtwork = Boolean(artworkFilePath && fs.existsSync(artworkFilePath))
      const resolvedArtworkPath = hasArtwork ? artworkFilePath : null

      const index = manifestTracks.length
      const manifestItem: PlaylistSyncTrackItem = {
        index,
        trackId: track.id,
        filename,
        format: track.format,
        mimeType,
        fileSize: stat.size,
        title: track.title,
        artist: track.artist,
        album: track.album,
        albumArtist: track.albumArtist,
        genre: track.genre,
        year: track.year,
        trackNumber: track.trackNumber,
        duration: track.duration,
        hasArtwork,
        downloadPath: `/api/sync/v1/tracks/${track.id}/file`,
        artworkPath: hasArtwork ? `/api/sync/v1/tracks/${track.id}/artwork` : null
      }

      entriesById.set(track.id, {
        index,
        track,
        filePath: track.filePath,
        filename,
        mimeType,
        fileSize: stat.size,
        artworkFilePath: resolvedArtworkPath,
        manifestItem
      })
      manifestTracks.push(manifestItem)
      totalBytes += stat.size
    }

    if (manifestTracks.length === 0) {
      throw new Error(
        source.type === 'tracks'
          ? 'No playable audio files found on disk for the selected songs.'
          : 'No playable audio files found on disk for this playlist.'
      )
    }

    if (source.type === 'tracks' && !source.name?.trim()) {
      if (manifestTracks.length === 1) {
        playlistName = manifestTracks[0].title
        description = manifestTracks[0].artist
      } else {
        playlistName = `${manifestTracks.length} Selected Songs`
      }
    }

    const sessionId = crypto.randomUUID()
    const token = crypto.randomBytes(12).toString('hex')
    const pin = String(crypto.randomInt(1000, 10000))

    const { server, sockets, boundPort } = await this.listenWithFallback()
    const lan = detectLanIpv4Urls(boundPort)
    const fallbackUrl = `http://127.0.0.1:${boundPort}`
    const primaryUrl = lan.primaryUrl ?? fallbackUrl
    const allUrls = lan.allUrls.length > 0 ? lan.allUrls : [fallbackUrl]
    const syncUrl = `${primaryUrl}/sync?token=${token}`

    let qrSvgDataUrl: string | null = null
    try {
      const svg = await QRCode.toString(syncUrl, {
        type: 'svg',
        margin: 1,
        color: { dark: '#0f172a', light: '#ffffff' }
      })
      qrSvgDataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
    } catch {
      qrSvgDataUrl = null
    }

    const manifest: PlaylistSyncManifest = {
      protocolVersion: 1,
      sessionId,
      hostName: os.hostname() || 'PulseDeck PC',
      sourceType: source.type,
      playlistName,
      description,
      totalTracks: manifestTracks.length,
      totalBytes,
      tracks: manifestTracks
    }

    this.session = {
      sessionId,
      source,
      playlistName,
      description,
      totalBytes,
      port: boundPort,
      primaryUrl,
      syncUrl,
      allUrls,
      qrSvgDataUrl,
      pin,
      token,
      server,
      sockets,
      entriesById,
      manifest,
      manifestFetchedCount: 0,
      transferredTrackIds: new Set<number>(),
      bytesSent: 0,
      activeTransferCount: 0,
      currentTransferTrackTitle: null,
      lastProgressEmitMs: 0,
      lastClientActivityAt: null,
      completion: null,
      failedPinAttemptsByIp: new Map()
    }

    this.emitState()
    return this.getState()
  }

  async stop(): Promise<PlaylistSyncSessionState> {
    return this.stopSessionInternal(true)
  }

  async shutdown(): Promise<void> {
    await this.stopSessionInternal(false)
  }

  private async stopSessionInternal(emit: boolean): Promise<PlaylistSyncSessionState> {
    const current = this.session
    this.session = null

    if (current) {
      for (const socket of current.sockets) {
        try {
          socket.destroy()
        } catch {
          // Ignore socket cleanup errors
        }
      }
      current.sockets.clear()
      await new Promise<void>((resolve) => {
        try {
          current.server.close(() => resolve())
        } catch {
          resolve()
        }
      })
    }

    if (emit) {
      this.emitState()
    }
    return this.getState()
  }

  private async listenWithFallback(): Promise<{
    server: http.Server
    sockets: Set<Socket>
    boundPort: number
  }> {
    try {
      return await this.bindServer(this.preferredPort)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code
      if (code === 'EADDRINUSE' && this.preferredPort !== 0) {
        return this.bindServer(0)
      }
      throw err
    }
  }

  private bindServer(port: number): Promise<{
    server: http.Server
    sockets: Set<Socket>
    boundPort: number
  }> {
    const sockets = new Set<Socket>()
    const server = http.createServer((req, res) => {
      void this.handleHttpRequest(req, res)
    })

    server.on('connection', (socket) => {
      sockets.add(socket)
      socket.on('close', () => {
        sockets.delete(socket)
      })
    })

    return new Promise((resolve, reject) => {
      const onError = (err: NodeJS.ErrnoException): void => {
        server.off('listening', onListening)
        for (const s of sockets) {
          try {
            s.destroy()
          } catch {
            // Ignore cleanup errors
          }
        }
        reject(err)
      }

      const onListening = (): void => {
        server.off('error', onError)
        const addr = server.address() as AddressInfo | null
        resolve({
          server,
          sockets,
          boundPort: addr?.port ?? port
        })
      }

      server.once('error', onError)
      server.once('listening', onListening)
      server.listen(port, this.bindHost)
    })
  }

  private applyCorsHeaders(res: ServerResponse): void {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Sync-Token, X-Sync-Pin')
    res.setHeader('X-Content-Type-Options', 'nosniff')
  }

  private sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
    if (res.headersSent) return
    const payload = JSON.stringify(body)
    this.applyCorsHeaders(res)
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(payload, 'utf8'),
      'Cache-Control': 'no-store'
    })
    res.end(payload)
  }

  private getClientIp(req: IncomingMessage): string {
    return req.socket.remoteAddress || 'unknown'
  }

  private authorizeRequest(
    req: IncomingMessage,
    url: URL,
    session: ActiveSyncSession
  ): { ok: true } | { ok: false; status: number; message: string } {
    const tokenParam = url.searchParams.get('token') ?? ''
    const tokenHeader =
      typeof req.headers['x-sync-token'] === 'string' ? req.headers['x-sync-token'].trim() : ''
    const candidateToken = tokenHeader || tokenParam

    if (candidateToken && timingSafeStringEqual(candidateToken, session.token)) {
      return { ok: true }
    }

    const pinParam = url.searchParams.get('pin') ?? ''
    const pinHeader =
      typeof req.headers['x-sync-pin'] === 'string' ? req.headers['x-sync-pin'].trim() : ''
    const candidatePin = pinHeader || pinParam

    const ip = this.getClientIp(req)
    const now = Date.now()
    const attemptState = session.failedPinAttemptsByIp.get(ip)

    if (attemptState && now < attemptState.resetAt && attemptState.count >= MAX_PIN_ATTEMPTS) {
      return {
        ok: false,
        status: 429,
        message: 'Too many invalid PIN attempts. Please wait a minute.'
      }
    }

    if (candidatePin) {
      if (timingSafeStringEqual(candidatePin, session.pin)) {
        session.failedPinAttemptsByIp.delete(ip)
        return { ok: true }
      }

      if (session.failedPinAttemptsByIp.size > 256) {
        session.failedPinAttemptsByIp.clear()
      }
      const prevCount =
        attemptState && now < attemptState.resetAt ? attemptState.count : 0
      const resetAt =
        attemptState && now < attemptState.resetAt ? attemptState.resetAt : now + PIN_WINDOW_MS
      session.failedPinAttemptsByIp.set(ip, { count: prevCount + 1, resetAt })
      return { ok: false, status: 401, message: 'Invalid sync PIN.' }
    }

    return { ok: false, status: 401, message: 'Missing sync token or PIN.' }
  }

  private async handleHttpRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const session = this.session
    if (!session) {
      this.sendJson(res, 503, { error: 'No active playlist sync session.' })
      return
    }

    if (req.method === 'OPTIONS') {
      this.applyCorsHeaders(res)
      res.writeHead(204)
      res.end()
      return
    }

    let url: URL
    try {
      url = new URL(req.url ?? '/', `http://${req.headers.host || 'localhost'}`)
    } catch {
      this.sendJson(res, 400, { error: 'Malformed request URL.' })
      return
    }

    if (req.method === 'GET' && url.pathname === '/sync') {
      this.handleSyncHelperPage(res, session)
      return
    }

    if (!url.pathname.startsWith('/api/sync/v1/')) {
      this.sendJson(res, 404, { error: 'Not found.' })
      return
    }

    const auth = this.authorizeRequest(req, url, session)
    if (!auth.ok) {
      this.sendJson(res, auth.status, { error: auth.message })
      return
    }

    session.lastClientActivityAt = Date.now()

    if (req.method === 'GET' && url.pathname === '/api/sync/v1/manifest') {
      session.manifestFetchedCount += 1
      this.emitState()
      this.sendJson(res, 200, session.manifest)
      return
    }

    if (req.method === 'POST' && url.pathname === '/api/sync/v1/complete') {
      await this.handleCompleteReport(req, res, session)
      return
    }

    const trackMatch = /^\/api\/sync\/v1\/tracks\/(\d+)\/(file|artwork)$/.exec(url.pathname)
    if (req.method === 'GET' && trackMatch) {
      const trackId = Number(trackMatch[1])
      const resource = trackMatch[2]
      const entry = session.entriesById.get(trackId)
      if (!entry) {
        this.sendJson(res, 404, { error: 'Track not part of this sync session.' })
        return
      }

      if (resource === 'file') {
        await this.streamTrackFile(req, res, session, entry)
      } else {
        await this.streamTrackArtwork(res, entry)
      }
      return
    }

    this.sendJson(res, 404, { error: 'Unknown sync endpoint.' })
  }

  private handleSyncHelperPage(res: ServerResponse, session: ActiveSyncSession): void {
    const syncUrl = session.syncUrl ?? `http://127.0.0.1:${session.port}/sync?token=${session.token}`
    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>PulseDeck Wi-Fi Playlist Sync</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #090a0f; color: #e2e8f0; display: flex; min-height: 100vh; align-items: center; justify-content: center; padding: 20px; box-sizing: border-box; }
    .card { width: 100%; max-width: 440px; background: #121521; border: 1px solid rgba(255,255,255,0.12); border-radius: 18px; padding: 24px; box-shadow: 0 20px 60px rgba(0,0,0,0.5); }
    .badge { display: inline-block; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #818cf8; background: rgba(99,102,241,0.15); border: 1px solid rgba(99,102,241,0.35); border-radius: 999px; padding: 4px 10px; }
    h1 { margin: 12px 0 6px; font-size: 20px; color: #ffffff; }
    p { margin: 0 0 14px; font-size: 13px; line-height: 1.5; color: #94a3b8; }
    .box { background: rgba(0,0,0,0.35); border: 1px solid rgba(255,255,255,0.09); border-radius: 12px; padding: 12px; margin-bottom: 12px; }
    .label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; margin-bottom: 4px; }
    .value { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 13px; color: #f8fafc; word-break: break-all; }
    .pin { font-size: 26px; font-weight: 700; letter-spacing: 0.22em; color: #38bdf8; }
  </style>
</head>
<body>
  <main class="card">
    <span class="badge">PulseDeck Wi-Fi Sync</span>
    <h1>${escapeHtml(session.playlistName)}</h1>
    <p>Scan this QR code from <strong>PulseDeck Mobile → Playlists → Import from PC</strong>, or enter the host address and 4-digit PIN below inside the mobile app.</p>
    <div class="box">
      <div class="label">${session.source.type === 'tracks' ? 'Selection' : 'Playlist'}</div>
      <div class="value">${escapeHtml(session.playlistName)} (${session.manifest.totalTracks} ${session.manifest.totalTracks === 1 ? 'track' : 'tracks'})</div>
    </div>
    <div class="box">
      <div class="label">Host Sync Link</div>
      <div class="value">${escapeHtml(syncUrl)}</div>
    </div>
    <div class="box">
      <div class="label">4-Digit PIN</div>
      <div class="value pin">${escapeHtml(session.pin)}</div>
    </div>
  </main>
</body>
</html>`

    this.applyCorsHeaders(res)
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': Buffer.byteLength(html, 'utf8'),
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'none'"
    })
    res.end(html)
  }

  private async streamTrackFile(
    req: IncomingMessage,
    res: ServerResponse,
    session: ActiveSyncSession,
    entry: SyncTrackEntry
  ): Promise<void> {
    let stat: fs.Stats
    try {
      stat = await fs.promises.stat(entry.filePath)
      if (!stat.isFile()) {
        this.sendJson(res, 404, { error: 'Audio file is unavailable.' })
        return
      }
    } catch {
      this.sendJson(res, 404, { error: 'Audio file no longer exists on disk.' })
      return
    }

    const totalSize = stat.size
    const encodedFilename = encodeURIComponent(entry.filename)
    const rangeHeader = req.headers.range

    let start = 0
    let end = totalSize > 0 ? totalSize - 1 : 0
    let statusCode = 200

    if (typeof rangeHeader === 'string' && rangeHeader.trim().length > 0) {
      const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim())
      if (!match || totalSize === 0) {
        this.applyCorsHeaders(res)
        res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` })
        res.end()
        return
      }

      const rawStart = match[1]
      const rawEnd = match[2]

      if (rawStart === '' && rawEnd !== '') {
        const suffixLen = Number(rawEnd)
        if (!Number.isFinite(suffixLen) || suffixLen <= 0) {
          this.applyCorsHeaders(res)
          res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` })
          res.end()
          return
        }
        start = Math.max(0, totalSize - suffixLen)
        end = totalSize - 1
      } else {
        start = rawStart ? Number(rawStart) : 0
        end = rawEnd ? Math.min(Number(rawEnd), totalSize - 1) : totalSize - 1
      }

      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || end >= totalSize) {
        this.applyCorsHeaders(res)
        res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` })
        res.end()
        return
      }

      statusCode = 206
    }

    const contentLength = totalSize === 0 ? 0 : end - start + 1
    this.applyCorsHeaders(res)
    const headers: Record<string, string | number> = {
      'Content-Type': entry.mimeType,
      'Content-Length': contentLength,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodedFilename}`
    }
    if (statusCode === 206) {
      headers['Content-Range'] = `bytes ${start}-${end}/${totalSize}`
    }

    res.writeHead(statusCode, headers)

    if (contentLength === 0) {
      session.transferredTrackIds.add(entry.track.id)
      this.emitState()
      res.end()
      return
    }

    session.activeTransferCount += 1
    session.currentTransferTrackTitle = entry.track.title
    this.emitState()

    await new Promise<void>((resolve) => {
      const readStream = fs.createReadStream(entry.filePath, { start, end })
      let finishedCleanly = false

      readStream.on('data', (chunk) => {
        if (this.session !== session) return
        session.bytesSent += chunk.length
        session.lastClientActivityAt = Date.now()
        const now = Date.now()
        if (now - session.lastProgressEmitMs >= PROGRESS_EMIT_INTERVAL_MS) {
          session.lastProgressEmitMs = now
          this.emitState()
        }
      })

      readStream.on('end', () => {
        finishedCleanly = true
      })

      readStream.on('error', () => {
        if (!res.headersSent) {
          this.sendJson(res, 500, { error: 'Failed reading audio file.' })
        } else {
          res.destroy()
        }
      })

      res.on('close', () => {
        readStream.destroy()
        if (this.session === session) {
          session.activeTransferCount = Math.max(0, session.activeTransferCount - 1)
          if (session.activeTransferCount === 0) {
            session.currentTransferTrackTitle = null
          }
          if (finishedCleanly && (statusCode === 200 || end === totalSize - 1)) {
            session.transferredTrackIds.add(entry.track.id)
          }
          this.emitState()
        }
        resolve()
      })

      readStream.pipe(res)
    })
  }

  private async streamTrackArtwork(res: ServerResponse, entry: SyncTrackEntry): Promise<void> {
    if (!entry.artworkFilePath) {
      this.sendJson(res, 404, { error: 'Artwork not available.' })
      return
    }

    let stat: fs.Stats
    try {
      stat = await fs.promises.stat(entry.artworkFilePath)
      if (!stat.isFile()) {
        this.sendJson(res, 404, { error: 'Artwork not found.' })
        return
      }
    } catch {
      this.sendJson(res, 404, { error: 'Artwork not found.' })
      return
    }

    this.applyCorsHeaders(res)
    res.writeHead(200, {
      'Content-Type': getImageMimeType(entry.artworkFilePath),
      'Content-Length': stat.size,
      'Cache-Control': 'no-store'
    })

    await new Promise<void>((resolve) => {
      const stream = fs.createReadStream(entry.artworkFilePath!)
      stream.on('error', () => {
        res.destroy()
      })
      res.on('close', () => {
        stream.destroy()
        resolve()
      })
      stream.pipe(res)
    })
  }

  private async handleCompleteReport(
    req: IncomingMessage,
    res: ServerResponse,
    session: ActiveSyncSession
  ): Promise<void> {
    const chunks: Buffer[] = []
    let received = 0

    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      received += buf.length
      if (received > MAX_COMPLETE_BODY_BYTES) {
        this.sendJson(res, 413, { error: 'Payload too large.' })
        return
      }
      chunks.push(buf)
    }

    let parsed: Record<string, unknown> = {}
    if (chunks.length > 0) {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim()
        if (raw) {
          const val = JSON.parse(raw) as unknown
          if (!val || typeof val !== 'object' || Array.isArray(val)) {
            this.sendJson(res, 400, { error: 'Invalid JSON payload.' })
            return
          }
          parsed = val as Record<string, unknown>
        }
      } catch {
        this.sendJson(res, 400, { error: 'Malformed JSON body.' })
        return
      }
    }

    const rawDeviceName =
      typeof parsed.deviceName === 'string' ? parsed.deviceName.trim().slice(0, 80) : ''

    session.completion = {
      matchedCount: sanitizeNonNegativeInt(parsed.matchedCount),
      downloadedCount: sanitizeNonNegativeInt(parsed.downloadedCount),
      skippedCount: sanitizeNonNegativeInt(parsed.skippedCount),
      deviceName: rawDeviceName.length > 0 ? rawDeviceName : null,
      completedAt: Date.now()
    }
    session.lastClientActivityAt = Date.now()
    this.emitState()

    this.sendJson(res, 200, { ok: true })
  }
}
