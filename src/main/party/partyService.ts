import crypto from 'node:crypto'
import fs from 'node:fs'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import QRCode from 'qrcode'
import type {
  PartyClearScope,
  PartyGuestRequest,
  PartyModerationAction,
  PartyPlaybackSnapshot,
  PartyRecapTopArtist,
  PartyRecapTopTrack,
  PartyRequestSource,
  PartySessionRecap,
  PartySessionState,
  PartySettings,
  PartyToolStatus,
  TrackRecord
} from '../../shared/types'
import type { Repositories } from '../db/repositories'
import type { ArtworkCache } from '../scanner/artworkCache'
import type { FolderScanner } from '../scanner/folderScanner'
import { renderGuestWebAppHtml } from './guestWebApp'
import { type CommandRunner, PartyDownloader } from './partyDownloader'
import { PartyRateLimiter } from './rateLimiter'
import { detectPartyTools } from './toolDetector'
import {
  parsePartyExternalUrl,
  resolveExternalLinkMetadata,
  sanitizePlainText,
  searchExternalCatalog
} from './urlValidator'

const MAX_JSON_BODY_BYTES = 16 * 1024
const SSE_HEARTBEAT_INTERVAL_MS = 20_000
const PIN_MAX_FAILURES_PER_MIN = 10
const SEARCH_MAX_PER_MIN = 30
const RATE_LIMIT_WINDOW_MS = 60_000

const VIRTUAL_ADAPTER_RE =
  /vethernet|hyper-v|wsl|docker|vbox|vmware|virtualbox|loopback|tailscale|zerotier|hamachi|tun|tap|utun|bridge/i
const PREFERRED_ADAPTER_RE = /wi-fi|wifi|wlan|en0|eth0|ethernet/i

const ACCEPTED_RECAP_STATUSES = new Set(['approved', 'queued', 'playing', 'played'])
const IGNORED_RECAP_ARTISTS = new Set([
  'unknown artist',
  'external search',
  'youtube',
  'spotify'
])

const GUEST_CSP = [
  "default-src 'self'",
  "img-src 'self' https: data:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'"
].join('; ')

interface GuestSession {
  guestId: string
  token: string
  nickname: string
  createdAt: number
}

interface SseClient {
  res: ServerResponse
  guestId: string | null
}

export interface PartyServiceDeps {
  userDataDir: string
  repos: Repositories
  scanner: Pick<FolderScanner, 'scanFolder'>
  artworkCache: Pick<ArtworkCache, 'resolveSafePath'>
  onStateChanged?: (state: PartySessionState) => void
  onTracksChanged?: () => void
  runner?: CommandRunner
}

function scoreLanInterface(ifName: string, address: string): number {
  let score = 0
  if (VIRTUAL_ADAPTER_RE.test(ifName)) {
    score -= 100
  }
  if (PREFERRED_ADAPTER_RE.test(ifName)) {
    score += 15
  }
  if (address.startsWith('192.168.')) {
    score += 40
  } else if (address.startsWith('10.')) {
    score += 30
  } else if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) {
    score += 25
  } else if (address.startsWith('169.254.')) {
    score -= 50
  }
  return score
}

/**
 * Discovers non-internal IPv4 LAN URLs, preferring physical Wi-Fi/Ethernet adapters
 * and private RFC1918 ranges over virtual adapters (WSL, Hyper-V, Docker, VPNs).
 */
export function detectLanIpv4Urls(port: number): {
  primaryUrl: string | null
  allUrls: string[]
} {
  const interfaces = os.networkInterfaces()
  const candidates: Array<{ address: string; score: number }> = []
  const seen = new Set<string>()

  for (const [ifName, entries] of Object.entries(interfaces)) {
    if (!entries) continue
    for (const entry of entries) {
      const family = entry.family as string | number
      const isIpv4 = family === 'IPv4' || family === 4
      if (!isIpv4 || entry.internal || !entry.address) continue
      if (seen.has(entry.address)) continue
      seen.add(entry.address)
      candidates.push({
        address: entry.address,
        score: scoreLanInterface(ifName, entry.address)
      })
    }
  }

  candidates.sort((a, b) => b.score - a.score)
  const allUrls = candidates.map((c) => `http://${c.address}:${port}`)
  return {
    primaryUrl: allUrls[0] ?? null,
    allUrls
  }
}

function normalizeMatchText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function constantTimePinMatch(expected: string, candidate: string): boolean {
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(candidate, 'utf8')
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

function generateFreshPin(previousPin?: string): string {
  for (let i = 0; i < 8; i++) {
    const candidate = crypto.randomInt(0, 10_000).toString().padStart(4, '0')
    if (candidate !== previousPin) {
      return candidate
    }
  }
  return crypto.randomInt(0, 10_000).toString().padStart(4, '0')
}

function isToolReadyForSource(
  source: PartyRequestSource,
  tools: PartyToolStatus | null
): boolean {
  if (!tools) return false
  if (source === 'youtube-url') {
    return tools.ytDlp.available
  }
  if (source === 'spotify-url' || source === 'missing-search') {
    return tools.spotdl.available || tools.ytDlp.available
  }
  return true
}

function sanitizePartySettingsPatch(
  current: PartySettings,
  patch: Partial<PartySettings>
): PartySettings {
  const merged = { ...current, ...patch }
  const cleanPin = typeof merged.pin === 'string' ? merged.pin.replace(/\D+/g, '') : ''
  return {
    port:
      typeof merged.port === 'number' && Number.isFinite(merged.port)
        ? Math.max(1024, Math.min(65535, Math.round(merged.port)))
        : current.port,
    requirePin: typeof merged.requirePin === 'boolean' ? merged.requirePin : current.requirePin,
    pin: cleanPin.length === 4 ? cleanPin : current.pin,
    autoApprove: typeof merged.autoApprove === 'boolean' ? merged.autoApprove : current.autoApprove,
    allowMissingDownloads:
      typeof merged.allowMissingDownloads === 'boolean'
        ? merged.allowMissingDownloads
        : current.allowMissingDownloads,
    allowMissingBookmarks:
      typeof merged.allowMissingBookmarks === 'boolean'
        ? merged.allowMissingBookmarks
        : current.allowMissingBookmarks,
    autoCleanDownloads:
      typeof merged.autoCleanDownloads === 'boolean'
        ? merged.autoCleanDownloads
        : current.autoCleanDownloads,
    maxRequestsPerGuestPerMin:
      typeof merged.maxRequestsPerGuestPerMin === 'number' &&
      Number.isFinite(merged.maxRequestsPerGuestPerMin)
        ? Math.max(1, Math.min(30, Math.round(merged.maxRequestsPerGuestPerMin)))
        : current.maxRequestsPerGuestPerMin,
    duplicateCooldownMinutes:
      typeof merged.duplicateCooldownMinutes === 'number' &&
      Number.isFinite(merged.duplicateCooldownMinutes)
        ? Math.max(0, Math.min(180, Math.round(merged.duplicateCooldownMinutes)))
        : current.duplicateCooldownMinutes,
    hasSeenDependencyPrompt:
      typeof merged.hasSeenDependencyPrompt === 'boolean'
        ? merged.hasSeenDependencyPrompt
        : current.hasSeenDependencyPrompt,
    spotdlPath:
      typeof merged.spotdlPath === 'string' ? merged.spotdlPath.trim().slice(0, 512) : '',
    ytDlpPath:
      typeof merged.ytDlpPath === 'string' ? merged.ytDlpPath.trim().slice(0, 512) : '',
    ffmpegPath:
      typeof merged.ffmpegPath === 'string' ? merged.ffmpegPath.trim().slice(0, 512) : ''
  }
}

function getArtworkMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '.png') return 'image/png'
  if (ext === '.webp') return 'image/webp'
  return 'image/jpeg'
}

/**
 * Main-process LAN Party Mode engine: HTTP server, SSE live sync, guest auth/rate-limiting,
 * request moderation, upvoting, and serialized download orchestration.
 */
export class PartyService {
  private readonly repos: Repositories
  private readonly artworkCache: Pick<ArtworkCache, 'resolveSafePath'>
  private readonly onStateChangedCallback: (state: PartySessionState) => void
  private readonly onTracksChangedCallback: () => void
  private readonly downloader: PartyDownloader
  private readonly rateLimiter = new PartyRateLimiter()

  private settings: PartySettings
  private tools: PartyToolStatus | null = null
  private active = false
  private port: number | null = null
  private primaryUrl: string | null = null
  private allUrls: string[] = []
  private qrSvgDataUrl: string | null = null
  private downloadedFilesCount = 0
  private downloadsOccurredThisSession = false
  private sessionId: string | null = null
  private sessionStartedAt: number | null = null
  private readonly sessionUniqueGuestIds = new Set<string>()
  private sessionDownloadedCount = 0
  private lastRecap: PartySessionRecap | null = null

  private server: http.Server | null = null
  private readonly sockets = new Set<Socket>()
  private readonly sseClients = new Set<SseClient>()
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null

  private readonly guestsByToken = new Map<string, GuestSession>()
  private readonly pinBlockedUntil = new Map<string, number>()
  private requests: PartyGuestRequest[] = []
  private readonly trackVoters = new Map<number, Set<string>>()
  private readonly requesterByTrackId: Record<number, string> = {}

  private playbackSnapshot: PartyPlaybackSnapshot = {
    nowPlaying: null,
    upNext: []
  }

  constructor(deps: PartyServiceDeps) {
    this.repos = deps.repos
    this.artworkCache = deps.artworkCache
    this.onStateChangedCallback = deps.onStateChanged ?? (() => {})
    this.onTracksChangedCallback = deps.onTracksChanged ?? (() => {})
    this.settings = this.repos.settings.getAll().party

    this.downloader = new PartyDownloader({
      userDataDir: deps.userDataDir,
      repos: deps.repos,
      scanner: deps.scanner,
      emitTracksChanged: () => this.onTracksChangedCallback(),
      getSettings: () => this.getPartySettings(),
      getTools: () => this.tools,
      runner: deps.runner
    })
  }

  getState(): PartySessionState {
    const votesByTrackId: Record<number, number> = {}
    for (const [trackId, voters] of this.trackVoters.entries()) {
      if (voters.size > 0) {
        votesByTrackId[trackId] = voters.size
      }
    }

    return {
      active: this.active,
      port: this.port,
      primaryUrl: this.primaryUrl,
      allUrls: [...this.allUrls],
      qrSvgDataUrl: this.qrSvgDataUrl,
      pin: this.settings.pin,
      connectedGuests: this.countConnectedGuests(),
      settings: { ...this.settings },
      tools: this.tools ? { ...this.tools } : null,
      requests: this.requests.map((r) => ({
        ...r,
        voteGuestIds: [...r.voteGuestIds]
      })),
      votesByTrackId,
      requesterByTrackId: { ...this.requesterByTrackId },
      downloadedFilesCount: this.downloadedFilesCount,
      lastRecap: this.lastRecap
        ? {
            ...this.lastRecap,
            topArtist: this.lastRecap.topArtist ? { ...this.lastRecap.topArtist } : null,
            mostUpvotedTrack: this.lastRecap.mostUpvotedTrack
              ? { ...this.lastRecap.mostUpvotedTrack }
              : null
          }
        : null
    }
  }

  async start(bindHost = '0.0.0.0', portOverride?: number): Promise<PartySessionState> {
    if (this.active && this.server) {
      return this.getState()
    }

    this.settings = this.repos.settings.getAll().party
    const freshPin = generateFreshPin(this.settings.pin)
    this.settings = { ...this.settings, pin: freshPin }
    this.repos.settings.set('party', this.settings)
    const requestedPort =
      typeof portOverride === 'number' && Number.isInteger(portOverride) && portOverride >= 0
        ? portOverride
        : this.settings.port

    const server = http.createServer((req, res) => {
      void this.handleHttpRequest(req, res)
    })

    server.on('connection', (socket) => {
      this.sockets.add(socket)
      socket.on('close', () => {
        this.sockets.delete(socket)
      })
    })

    await new Promise<void>((resolve, reject) => {
      const onError = (err: NodeJS.ErrnoException): void => {
        server.off('listening', onListening)
        if (err.code === 'EADDRINUSE') {
          reject(new Error(`Port ${requestedPort} is already in use. Choose another port in Party settings.`))
        } else if (err.code === 'EACCES') {
          reject(new Error(`Permission denied binding to port ${requestedPort}.`))
        } else {
          reject(err)
        }
      }

      const onListening = (): void => {
        server.off('error', onError)
        resolve()
      }

      server.once('error', onError)
      server.once('listening', onListening)
      server.listen(requestedPort, bindHost)
    })

    const addr = server.address() as AddressInfo | null
    const boundPort = addr?.port ?? requestedPort
    const lan = detectLanIpv4Urls(boundPort)

    let qrSvgDataUrl: string | null = null
    if (lan.primaryUrl) {
      try {
        const svg = await QRCode.toString(lan.primaryUrl, {
          type: 'svg',
          margin: 1,
          color: { dark: '#0f172a', light: '#ffffff' }
        })
        qrSvgDataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
      } catch {
        qrSvgDataUrl = null
      }
    }

    this.server = server
    this.active = true
    this.port = boundPort
    this.primaryUrl = lan.primaryUrl
    this.allUrls = lan.allUrls
    this.qrSvgDataUrl = qrSvgDataUrl
    this.sessionId = crypto.randomUUID()
    this.sessionStartedAt = Date.now()
    this.sessionUniqueGuestIds.clear()
    this.sessionDownloadedCount = 0
    this.downloadsOccurredThisSession = false
    this.lastRecap = null
    this.requests = []
    this.trackVoters.clear()
    for (const key of Object.keys(this.requesterByTrackId)) {
      delete this.requesterByTrackId[Number(key)]
    }
    this.downloadedFilesCount = await this.downloader.getDownloadedFilesCount()

    if (!this.tools) {
      this.tools = await detectPartyTools(this.settings)
    }

    this.heartbeatTimer = setInterval(() => {
      this.sendSseHeartbeats()
    }, SSE_HEARTBEAT_INTERVAL_MS)
    this.heartbeatTimer.unref?.()

    this.emitStateChanged()
    return this.getState()
  }

  async stop(): Promise<PartySessionState> {
    const wasActive = this.active

    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = null
    }

    for (const client of this.sseClients) {
      try {
        client.res.end()
      } catch {
        // Ignore already-closed stream.
      }
    }
    this.sseClients.clear()

    for (const socket of this.sockets) {
      try {
        socket.destroy()
      } catch {
        // Ignore socket destroy errors.
      }
    }
    this.sockets.clear()

    const srv = this.server
    this.server = null
    if (srv) {
      await new Promise<void>((resolve) => {
        srv.close(() => resolve())
      })
    }

    this.downloader.abortAll()

    if (wasActive) {
      this.lastRecap = this.buildSessionRecap()
    }

    this.guestsByToken.clear()
    this.sessionUniqueGuestIds.clear()
    this.sessionDownloadedCount = 0
    this.sessionId = null
    this.sessionStartedAt = null
    this.requests = []
    this.trackVoters.clear()
    for (const key of Object.keys(this.requesterByTrackId)) {
      delete this.requesterByTrackId[Number(key)]
    }
    this.rateLimiter.clear()
    this.pinBlockedUntil.clear()

    this.active = false
    this.port = null
    this.primaryUrl = null
    this.allUrls = []
    this.qrSvgDataUrl = null

    const currentSettings = this.getPartySettings()
    if (
      currentSettings.autoCleanDownloads &&
      (this.downloadsOccurredThisSession || (await this.downloader.getDownloadedFilesCount()) > 0)
    ) {
      await this.cleanDownloads()
      return this.getState()
    }

    this.downloadedFilesCount = await this.downloader.getDownloadedFilesCount()
    this.emitStateChanged()
    return this.getState()
  }

  async shutdown(): Promise<void> {
    await this.stop()
  }

  updateSettings(patch: Partial<PartySettings>): PartySessionState {
    const current = this.getPartySettings()
    const next = sanitizePartySettingsPatch(current, patch)
    this.repos.settings.set('party', next)
    this.settings = next
    this.emitStateChanged()
    this.broadcastSseState()
    return this.getState()
  }

  regeneratePin(): PartySessionState {
    const pin = generateFreshPin(this.settings.pin)
    return this.updateSettings({ pin })
  }

  async checkTools(): Promise<PartyToolStatus> {
    const current = this.getPartySettings()
    this.tools = await detectPartyTools(current)
    this.emitStateChanged()
    this.broadcastSseState()
    return { ...this.tools }
  }

  moderateRequest(requestId: string, action: PartyModerationAction): PartySessionState {
    const req = this.requests.find((item) => item.id === requestId)
    if (!req) {
      return this.getState()
    }

    const now = Date.now()
    const settings = this.getPartySettings()

    if (action === 'approve') {
      req.errorMessage = null
      req.statusNote = null
      req.updatedAt = now

      if (req.source === 'local') {
        req.status = 'approved'
        this.bindTrackAttribution(req)
      } else {
        const canDownload =
          settings.allowMissingDownloads && isToolReadyForSource(req.source, this.tools)
        if (canDownload) {
          this.startDownloadForRequest(req)
        } else if (settings.allowMissingBookmarks) {
          req.status = 'bookmarked'
          req.statusNote = 'Saved as DJ bookmark (no downloader available)'
        } else {
          req.status = 'failed'
          req.errorMessage = 'Downloads are disabled or no compatible downloader is installed.'
        }
      }
    } else if (action === 'dismiss') {
      if (req.status === 'downloading') {
        this.downloader.abortRequest(req.id)
      }
      req.status = 'dismissed'
      req.updatedAt = now
    } else if (action === 'retry') {
      req.errorMessage = null
      req.statusNote = null
      req.updatedAt = now
      if (req.source === 'local') {
        req.status = 'approved'
        this.bindTrackAttribution(req)
      } else if (settings.allowMissingDownloads && isToolReadyForSource(req.source, this.tools)) {
        this.startDownloadForRequest(req)
      } else {
        req.status = 'failed'
        req.errorMessage = 'Downloads are disabled or required CLI tool is unavailable.'
      }
    } else if (action === 'mark-enqueued') {
      req.enqueuedInRenderer = true
      req.status = req.status === 'playing' ? 'playing' : 'queued'
      req.updatedAt = now
      this.bindTrackAttribution(req)
    }

    this.emitStateChanged()
    this.broadcastSseState()
    return this.getState()
  }

  clearRequests(scope: PartyClearScope): PartySessionState {
    if (scope === 'all') {
      this.downloader.abortAll()
      this.requests = []
      for (const key of Object.keys(this.requesterByTrackId)) {
        delete this.requesterByTrackId[Number(key)]
      }
    } else if (scope === 'bookmarks') {
      this.requests = this.requests.filter((r) => r.status !== 'bookmarked')
    } else if (scope === 'resolved') {
      const resolved = new Set(['played', 'dismissed', 'failed'])
      this.requests = this.requests.filter((r) => !resolved.has(r.status))
    }

    this.emitStateChanged()
    this.broadcastSseState()
    return this.getState()
  }

  async cleanDownloads(): Promise<PartySessionState> {
    await this.downloader.cleanDownloads()
    this.downloadedFilesCount = await this.downloader.getDownloadedFilesCount()
    this.downloadsOccurredThisSession = this.downloadedFilesCount > 0
    this.emitStateChanged()
    this.broadcastSseState()
    return this.getState()
  }

  syncPlayback(snapshot: PartyPlaybackSnapshot): void {
    this.playbackSnapshot = {
      nowPlaying: snapshot.nowPlaying ? { ...snapshot.nowPlaying } : null,
      upNext: Array.isArray(snapshot.upNext) ? snapshot.upNext.map((t) => ({ ...t })) : []
    }

    const playingId = this.playbackSnapshot.nowPlaying?.trackId ?? null
    const upNextIds = new Set(this.playbackSnapshot.upNext.map((t) => t.trackId))
    let requestsChanged = false
    const now = Date.now()

    for (const req of this.requests) {
      if (req.trackId === null) continue
      if (req.status === 'dismissed' || req.status === 'failed' || req.status === 'bookmarked') {
        continue
      }

      if (playingId !== null && req.trackId === playingId) {
        if (req.status !== 'playing') {
          req.status = 'playing'
          req.enqueuedInRenderer = true
          req.updatedAt = now
          requestsChanged = true
        }
      } else if (upNextIds.has(req.trackId)) {
        if (req.status === 'approved' || req.status === 'playing') {
          req.status = 'queued'
          req.enqueuedInRenderer = true
          req.updatedAt = now
          requestsChanged = true
        }
      } else if (req.status === 'playing') {
        req.status = 'played'
        req.updatedAt = now
        requestsChanged = true
      }
    }

    if (requestsChanged) {
      this.emitStateChanged()
    }
    this.broadcastSseState()
  }

  private getPartySettings(): PartySettings {
    this.settings = this.repos.settings.getAll().party
    return this.settings
  }

  private countConnectedGuests(): number {
    const uniqueIds = new Set<string>()
    let anonymousCount = 0
    for (const client of this.sseClients) {
      if (client.guestId) {
        uniqueIds.add(client.guestId)
      } else {
        anonymousCount++
      }
    }
    return uniqueIds.size + anonymousCount
  }

  private buildSessionRecap(): PartySessionRecap {
    const endedAt = Date.now()
    const startedAt = this.sessionStartedAt ?? endedAt
    const durationSec = Math.max(0, Math.round((endedAt - startedAt) / 1000))
    const sessionId = this.sessionId ?? crypto.randomUUID()
    const totalGuests = Math.max(this.sessionUniqueGuestIds.size, this.guestsByToken.size)

    const totalRequests = this.requests.length
    const acceptedRequests = this.requests.filter((r) =>
      ACCEPTED_RECAP_STATUSES.has(r.status)
    ).length
    const downloadedRequests = this.sessionDownloadedCount

    let totalVotesCast = 0
    for (const voters of this.trackVoters.values()) {
      totalVotesCast += voters.size
    }

    const untrackedTrackVoters = new Map<number, Set<string>>()
    for (const req of this.requests) {
      if (req.trackId !== null) {
        if (this.trackVoters.has(req.trackId)) {
          continue
        }
        let voterSet = untrackedTrackVoters.get(req.trackId)
        if (!voterSet) {
          voterSet = new Set<string>()
          untrackedTrackVoters.set(req.trackId, voterSet)
        }
        for (const guestId of req.voteGuestIds) {
          voterSet.add(guestId)
        }
      } else {
        const uniqueReqVotes = new Set(req.voteGuestIds).size
        totalVotesCast += Math.max(uniqueReqVotes, req.voteCount)
      }
    }
    for (const voters of untrackedTrackVoters.values()) {
      totalVotesCast += voters.size
    }

    const artistCounts = new Map<string, PartyRecapTopArtist>()
    for (const req of [...this.requests].reverse()) {
      const trimmedArtist = req.artist.trim()
      if (!trimmedArtist) continue
      const key = trimmedArtist.toLowerCase()
      const existing = artistCounts.get(key)
      if (existing) {
        existing.requestCount += 1
      } else {
        artistCounts.set(key, { artist: trimmedArtist, requestCount: 1 })
      }
    }

    const realArtistEntries: PartyRecapTopArtist[] = []
    const fallbackArtistEntries: PartyRecapTopArtist[] = []
    for (const [key, entry] of artistCounts.entries()) {
      if (IGNORED_RECAP_ARTISTS.has(key)) {
        fallbackArtistEntries.push(entry)
      } else {
        realArtistEntries.push(entry)
      }
    }
    const artistPool = realArtistEntries.length > 0 ? realArtistEntries : fallbackArtistEntries
    let topArtist: PartyRecapTopArtist | null = null
    for (const candidate of artistPool) {
      if (!topArtist || candidate.requestCount > topArtist.requestCount) {
        topArtist = { ...candidate }
      }
    }

    const resolveTrackCandidate = (trackId: number, votes: number): PartyRecapTopTrack => {
      const matchedReq = this.requests.find((r) => r.trackId === trackId)
      const matchedPlayback =
        this.playbackSnapshot.nowPlaying?.trackId === trackId
          ? this.playbackSnapshot.nowPlaying
          : this.playbackSnapshot.upNext.find((t) => t.trackId === trackId)
      const dbTrack = this.repos.tracks.getById(trackId)

      return {
        trackId,
        title: matchedReq?.title || matchedPlayback?.title || dbTrack?.title || 'Unknown Track',
        artist: matchedReq?.artist || matchedPlayback?.artist || dbTrack?.artist || 'Unknown Artist',
        votes,
        requestedBy: this.requesterByTrackId[trackId] ?? matchedReq?.guestName ?? null
      }
    }

    const trackCandidates: PartyRecapTopTrack[] = []
    for (const [trackId, voters] of this.trackVoters.entries()) {
      if (voters.size > 0) {
        trackCandidates.push(resolveTrackCandidate(trackId, voters.size))
      }
    }
    for (const [trackId, voters] of untrackedTrackVoters.entries()) {
      if (voters.size > 0) {
        trackCandidates.push(resolveTrackCandidate(trackId, voters.size))
      }
    }
    for (const req of this.requests) {
      if (req.trackId !== null) continue
      const votes = Math.max(new Set(req.voteGuestIds).size, req.voteCount)
      if (votes > 0) {
        trackCandidates.push({
          trackId: null,
          title: req.title || 'Unknown Track',
          artist: req.artist || 'Unknown Artist',
          votes,
          requestedBy: req.guestName || null
        })
      }
    }

    let mostUpvotedTrack: PartyRecapTopTrack | null = null
    for (const candidate of trackCandidates) {
      if (!mostUpvotedTrack || candidate.votes > mostUpvotedTrack.votes) {
        mostUpvotedTrack = candidate
      }
    }

    return {
      sessionId,
      startedAt,
      endedAt,
      durationSec,
      totalGuests,
      totalRequests,
      acceptedRequests,
      downloadedRequests,
      totalVotesCast,
      topArtist,
      mostUpvotedTrack
    }
  }

  private emitStateChanged(): void {
    this.onStateChangedCallback(this.getState())
  }

  private bindTrackAttribution(req: PartyGuestRequest): void {
    if (req.trackId === null) return
    this.requesterByTrackId[req.trackId] = req.guestName
    const voters = this.getOrCreateVoterSet(req.trackId)
    for (const guestId of req.voteGuestIds) {
      voters.add(guestId)
    }
    req.voteGuestIds = [...voters]
    req.voteCount = voters.size
  }

  private getOrCreateVoterSet(trackId: number): Set<string> {
    let voters = this.trackVoters.get(trackId)
    if (!voters) {
      voters = new Set<string>()
      this.trackVoters.set(trackId, voters)
    }
    return voters
  }

  private addVoteForTrack(trackId: number, guestId: string): { voted: boolean; voteCount: number } {
    const voters = this.getOrCreateVoterSet(trackId)
    voters.add(guestId)
    const count = voters.size

    for (const req of this.requests) {
      if (req.trackId === trackId) {
        req.voteGuestIds = [...voters]
        req.voteCount = count
      }
    }

    return { voted: true, voteCount: count }
  }

  private startDownloadForRequest(req: PartyGuestRequest): void {
    req.status = 'downloading'
    req.statusNote = 'Downloading audio...'
    req.errorMessage = null
    req.updatedAt = Date.now()

    void this.downloader
      .enqueue({ ...req, voteGuestIds: [...req.voteGuestIds] })
      .then(async ({ track, toolUsed }) => {
        const target = this.requests.find((r) => r.id === req.id)
        if (!this.active || !target || target.status === 'dismissed') return

        target.trackId = track.id
        target.title = track.title || target.title
        target.artist = track.artist || target.artist
        target.album = track.album || target.album
        target.durationSec = track.duration > 0 ? Math.round(track.duration) : target.durationSec
        target.status = 'approved'
        target.statusNote = `Downloaded via ${toolUsed}`
        target.errorMessage = null
        target.enqueuedInRenderer = false
        target.updatedAt = Date.now()

        this.downloadsOccurredThisSession = true
        this.sessionDownloadedCount += 1
        this.downloadedFilesCount = await this.downloader.getDownloadedFilesCount()
        this.bindTrackAttribution(target)
        this.emitStateChanged()
        this.broadcastSseState()
      })
      .catch((err) => {
        const target = this.requests.find((r) => r.id === req.id)
        if (!target || target.status === 'dismissed') return

        target.status = 'failed'
        target.statusNote = null
        target.errorMessage = err instanceof Error ? err.message : 'Download failed.'
        target.updatedAt = Date.now()
        this.emitStateChanged()
        this.broadcastSseState()
      })
  }

  private extractToken(req: IncomingMessage, url: URL): string | null {
    const auth = req.headers.authorization
    if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
      const candidate = auth.slice(7).trim()
      if (candidate) return candidate
    }
    const headerToken = req.headers['x-party-token']
    if (typeof headerToken === 'string' && headerToken.trim()) {
      return headerToken.trim()
    }
    const queryToken = url.searchParams.get('token')?.trim()
    return queryToken || null
  }

  private authenticateGuest(req: IncomingMessage, url: URL): GuestSession | null {
    const token = this.extractToken(req, url)
    if (!token) return null
    return this.guestsByToken.get(token) ?? null
  }

  private buildGuestViewState(guest: GuestSession | null): Record<string, unknown> {
    const settings = this.getPartySettings()
    const isAuthed = Boolean(guest)
    const canViewContent = !settings.requirePin || isAuthed

    const upNext = canViewContent
      ? this.playbackSnapshot.upNext.map((item) => {
          const voters = this.trackVoters.get(item.trackId)
          return {
            trackId: item.trackId,
            title: item.title,
            artist: item.artist,
            album: item.album,
            duration: item.duration,
            bpm: item.bpm,
            camelotKey: item.camelotKey,
            locked: item.locked,
            voteCount: voters ? voters.size : 0,
            votedByMe: guest ? Boolean(voters?.has(guest.guestId)) : false,
            requestedBy: this.requesterByTrackId[item.trackId] ?? null
          }
        })
      : []

    const myRequests =
      canViewContent && guest
        ? this.requests
            .filter((r) => r.guestId === guest.guestId)
            .map((r) => ({
              id: r.id,
              source: r.source,
              status: r.status,
              statusNote: r.statusNote ?? null,
              errorMessage: r.errorMessage ?? null,
              createdAt: r.createdAt,
              updatedAt: r.updatedAt,
              trackId: r.trackId,
              title: r.title,
              artist: r.artist,
              album: r.album,
              durationSec: r.durationSec,
              artworkUrl: r.artworkUrl,
              voteCount: r.voteCount
            }))
        : []

    return {
      active: this.active,
      requirePin: settings.requirePin,
      authenticated: isAuthed,
      myGuestId: guest?.guestId ?? null,
      myNickname: guest?.nickname ?? null,
      connectedGuests: this.countConnectedGuests(),
      allowMissingDownloads: settings.allowMissingDownloads,
      allowMissingBookmarks: settings.allowMissingBookmarks,
      toolsAvailable: Boolean(this.tools?.spotdl.available || this.tools?.ytDlp.available),
      nowPlaying: canViewContent ? this.playbackSnapshot.nowPlaying : null,
      upNext,
      requests: myRequests,
      serverTimeMs: Date.now()
    }
  }

  private broadcastSseState(): void {
    for (const client of this.sseClients) {
      const guest = client.guestId
        ? [...this.guestsByToken.values()].find((g) => g.guestId === client.guestId) ?? null
        : null
      const payload = JSON.stringify(this.buildGuestViewState(guest))
      try {
        client.res.write(`event: state\ndata: ${payload}\n\n`)
      } catch {
        this.sseClients.delete(client)
      }
    }
  }

  private sendSseHeartbeats(): void {
    for (const client of this.sseClients) {
      try {
        client.res.write(': keepalive\n\n')
      } catch {
        this.sseClients.delete(client)
      }
    }
  }

  private async handleHttpRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = (req.method ?? 'GET').toUpperCase()
    let parsedUrl: URL
    try {
      parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1')
    } catch {
      this.sendJson(res, 400, { error: 'Malformed request URL.' })
      return
    }

    const pathname = parsedUrl.pathname

    try {
      if (method === 'GET' && pathname === '/') {
        this.sendHtml(res, renderGuestWebAppHtml())
        return
      }

      if (method === 'GET' && pathname === '/api/health') {
        this.sendJson(res, 200, { ok: true, active: this.active })
        return
      }

      if (method === 'GET' && pathname === '/api/state') {
        const guest = this.authenticateGuest(req, parsedUrl)
        this.sendJson(res, 200, this.buildGuestViewState(guest))
        return
      }

      if (method === 'GET' && pathname === '/api/events') {
        await this.handleSseConnection(req, res, parsedUrl)
        return
      }

      if (method === 'GET' && pathname.startsWith('/api/artwork/')) {
        await this.handleArtworkRequest(res, pathname.slice('/api/artwork/'.length))
        return
      }

      if (method === 'POST' && pathname === '/api/join') {
        await this.handleJoin(req, res)
        return
      }

      if (method === 'GET' && pathname === '/api/search') {
        await this.handleSearch(req, res, parsedUrl)
        return
      }

      if (method === 'POST' && pathname === '/api/request') {
        await this.handleSubmitRequest(req, res, parsedUrl)
        return
      }

      if (method === 'POST' && pathname === '/api/vote') {
        await this.handleVote(req, res, parsedUrl)
        return
      }

      this.sendJson(res, 404, { error: 'Not found.' })
    } catch (err) {
      if (!res.headersSent) {
        const message = err instanceof Error ? err.message : 'Internal server error.'
        this.sendJson(res, 500, { error: message })
      }
    }
  }

  private async handleSseConnection(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL
  ): Promise<void> {
    const settings = this.getPartySettings()
    const guest = this.authenticateGuest(req, url)
    if (settings.requirePin && !guest) {
      this.sendJson(res, 401, { error: 'PIN verification required.' })
      return
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff'
    })

    const client: SseClient = {
      res,
      guestId: guest?.guestId ?? null
    }
    if (guest?.guestId) {
      this.sessionUniqueGuestIds.add(guest.guestId)
    }
    this.sseClients.add(client)
    this.emitStateChanged()

    const initialPayload = JSON.stringify(this.buildGuestViewState(guest))
    res.write(`event: state\ndata: ${initialPayload}\n\n`)

    req.on('close', () => {
      if (this.sseClients.delete(client)) {
        this.emitStateChanged()
      }
    })
  }

  private async handleArtworkRequest(res: ServerResponse, rawId: string): Promise<void> {
    if (!/^\d+$/.test(rawId)) {
      this.sendJson(res, 404, { error: 'Artwork not found.' })
      return
    }
    const trackId = Number(rawId)
    if (!Number.isSafeInteger(trackId) || trackId <= 0) {
      this.sendJson(res, 404, { error: 'Artwork not found.' })
      return
    }

    const track = this.repos.tracks.getById(trackId)
    if (!track?.artworkPath) {
      this.sendJson(res, 404, { error: 'Artwork not found.' })
      return
    }

    const safePath = this.artworkCache.resolveSafePath(track.artworkPath)
    if (!safePath) {
      this.sendJson(res, 404, { error: 'Artwork not found.' })
      return
    }

    try {
      const bytes = await fs.promises.readFile(safePath)
      res.writeHead(200, {
        'Content-Type': getArtworkMimeType(safePath),
        'Content-Length': String(bytes.byteLength),
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff'
      })
      res.end(bytes)
    } catch {
      this.sendJson(res, 404, { error: 'Artwork not found.' })
    }
  }

  private async handleJoin(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await this.readJsonBody(req, res)
    if (!body) return

    const settings = this.getPartySettings()
    const clientIp = req.socket.remoteAddress ?? 'unknown'
    const nickname = sanitizePlainText(body.nickname, 24) || 'Guest'
    const existingToken = typeof body.guestToken === 'string' ? body.guestToken.trim() : ''
    const existingSession = existingToken ? this.guestsByToken.get(existingToken) : undefined

    if (settings.requirePin && !existingSession) {
      const blockedUntil = this.pinBlockedUntil.get(clientIp) ?? 0
      if (Date.now() < blockedUntil) {
        const retryAfterSec = Math.max(1, Math.ceil((blockedUntil - Date.now()) / 1000))
        res.setHeader('Retry-After', String(retryAfterSec))
        this.sendJson(res, 429, { error: `Too many wrong PIN attempts. Try again in ${retryAfterSec}s.` })
        return
      }

      const candidatePin = typeof body.pin === 'string' ? body.pin.replace(/\D+/g, '') : ''
      if (!constantTimePinMatch(settings.pin, candidatePin)) {
        const check = this.rateLimiter.checkAndRecord(
          `pin-fail:${clientIp}`,
          PIN_MAX_FAILURES_PER_MIN,
          RATE_LIMIT_WINDOW_MS
        )
        if (!check.allowed) {
          this.pinBlockedUntil.set(clientIp, Date.now() + check.retryAfterSec * 1000)
          res.setHeader('Retry-After', String(check.retryAfterSec))
          this.sendJson(res, 429, {
            error: `Too many wrong PIN attempts. Try again in ${check.retryAfterSec}s.`
          })
          return
        }
        this.sendJson(res, 401, { error: 'Incorrect Party PIN.' })
        return
      }
    }

    if (existingSession) {
      this.sessionUniqueGuestIds.add(existingSession.guestId)
      existingSession.nickname = nickname
      for (const r of this.requests) {
        if (r.guestId === existingSession.guestId) {
          r.guestName = nickname
          if (r.trackId !== null && this.requesterByTrackId[r.trackId]) {
            this.requesterByTrackId[r.trackId] = nickname
          }
        }
      }
      this.emitStateChanged()
      this.broadcastSseState()
      this.sendJson(res, 200, {
        token: existingSession.token,
        guestId: existingSession.guestId,
        nickname: existingSession.nickname,
        requirePin: settings.requirePin
      })
      return
    }

    const session: GuestSession = {
      guestId: crypto.randomUUID(),
      token: crypto.randomBytes(24).toString('hex'),
      nickname,
      createdAt: Date.now()
    }
    this.guestsByToken.set(session.token, session)
    this.sessionUniqueGuestIds.add(session.guestId)

    this.sendJson(res, 200, {
      token: session.token,
      guestId: session.guestId,
      nickname: session.nickname,
      requirePin: settings.requirePin
    })
  }

  private async handleSearch(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL
  ): Promise<void> {
    const settings = this.getPartySettings()
    const guest = this.authenticateGuest(req, url)
    if (settings.requirePin && !guest) {
      this.sendJson(res, 401, { error: 'Authentication required.' })
      return
    }

    const clientKey = guest?.guestId ?? req.socket.remoteAddress ?? 'anon'
    const limit = this.rateLimiter.checkAndRecord(
      `search:${clientKey}`,
      SEARCH_MAX_PER_MIN,
      RATE_LIMIT_WINDOW_MS
    )
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec))
      this.sendJson(res, 429, { error: `Search rate limit reached. Try again in ${limit.retryAfterSec}s.` })
      return
    }

    const q = sanitizePlainText(url.searchParams.get('q') ?? '', 256)
    const includeExternal = url.searchParams.get('external') === '1'
    if (!q) {
      this.sendJson(res, 200, { query: '', parsedUrl: null, localMatches: [], externalResults: [] })
      return
    }

    const upNextIds = new Set(this.playbackSnapshot.upNext.map((item) => item.trackId))
    const mapLocalTrack = (track: TrackRecord) => ({
      id: track.id,
      title: track.title,
      artist: track.artist,
      album: track.album,
      duration: track.duration,
      bpm: track.bpm,
      camelotKey: track.camelotKey,
      inQueue: upNextIds.has(track.id),
      voteCount: this.trackVoters.get(track.id)?.size ?? 0
    })

    const parsedLink = parsePartyExternalUrl(q)
    if (parsedLink) {
      const meta = await resolveExternalLinkMetadata(parsedLink)
      const localMatch = this.findLocalTrackByTitleArtist(meta.title, meta.artist)
      this.sendJson(res, 200, {
        query: q,
        parsedUrl: {
          provider: parsedLink.provider,
          normalizedUrl: parsedLink.normalizedUrl,
          trackOrVideoId: parsedLink.trackOrVideoId,
          title: meta.title,
          artist: meta.artist,
          artworkUrl: meta.artworkUrl
        },
        localMatches: localMatch ? [mapLocalTrack(localMatch)] : [],
        externalResults: []
      })
      return
    }

    const localRows = this.repos.tracks
      .query({ search: q })
      .filter((t) => !t.isMissing)
      .slice(0, 25)

    const canExternal =
      includeExternal &&
      q.length >= 2 &&
      (settings.allowMissingDownloads || settings.allowMissingBookmarks)
    const externalResults = canExternal ? await searchExternalCatalog(q) : []

    this.sendJson(res, 200, {
      query: q,
      parsedUrl: null,
      localMatches: localRows.map(mapLocalTrack),
      externalResults
    })
  }

  private async handleSubmitRequest(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL
  ): Promise<void> {
    const guest = this.authenticateGuest(req, url)
    if (!guest) {
      this.sendJson(res, 401, { error: 'Please join the party room first.' })
      return
    }

    const settings = this.getPartySettings()
    const rate = this.rateLimiter.checkAndRecord(
      `req:${guest.guestId}`,
      settings.maxRequestsPerGuestPerMin,
      RATE_LIMIT_WINDOW_MS
    )
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec))
      this.sendJson(res, 429, {
        error: `Request limit reached. Try again in ${rate.retryAfterSec}s.`
      })
      return
    }

    const body = await this.readJsonBody(req, res)
    if (!body) return

    const source = body.source
    if (
      source !== 'local' &&
      source !== 'spotify-url' &&
      source !== 'youtube-url' &&
      source !== 'missing-search'
    ) {
      this.sendJson(res, 400, { error: 'Invalid request source.' })
      return
    }

    const cooldownMs = settings.duplicateCooldownMinutes * 60_000

    if (source === 'local') {
      const trackId = Number(body.trackId)
      if (!Number.isSafeInteger(trackId) || trackId <= 0) {
        this.sendJson(res, 400, { error: 'Valid trackId is required.' })
        return
      }

      const track = this.repos.tracks.getById(trackId)
      if (!track || track.isMissing) {
        this.sendJson(res, 404, { error: 'Track not found in host library.' })
        return
      }

      const dedupeKey = `local:${track.id}`

      const inUpNext = this.playbackSnapshot.upNext.some((item) => item.trackId === track.id)
      if (inUpNext) {
        const vote = this.addVoteForTrack(track.id, guest.guestId)
        this.emitStateChanged()
        this.broadcastSseState()
        this.sendJson(res, 200, { mode: 'upvoted', trackId: track.id, voteCount: vote.voteCount })
        return
      }

      const activeExisting = this.findActiveRequestByDedupe(dedupeKey, track.id)
      if (activeExisting) {
        this.upvoteExistingRequest(activeExisting, guest.guestId)
        this.emitStateChanged()
        this.broadcastSseState()
        this.sendJson(res, 200, {
          mode: 'upvoted',
          requestId: activeExisting.id,
          voteCount: activeExisting.voteCount
        })
        return
      }

      if (this.rateLimiter.checkDuplicate(dedupeKey, cooldownMs)) {
        this.sendJson(res, 409, { error: 'This track was recently requested or played.' })
        return
      }

      this.rateLimiter.recordTrackKey(dedupeKey)
      const now = Date.now()
      const guestRequest: PartyGuestRequest = {
        id: crypto.randomUUID(),
        guestId: guest.guestId,
        guestName: guest.nickname,
        source: 'local',
        status: settings.autoApprove ? 'approved' : 'pending',
        statusNote: null,
        errorMessage: null,
        createdAt: now,
        updatedAt: now,
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album,
        durationSec: track.duration > 0 ? Math.round(track.duration) : null,
        artworkUrl: null,
        externalUrl: null,
        voteGuestIds: [guest.guestId],
        voteCount: 1,
        enqueuedInRenderer: false
      }

      if (settings.autoApprove) {
        this.bindTrackAttribution(guestRequest)
      }
      this.requests.unshift(guestRequest)
      this.emitStateChanged()
      this.broadcastSseState()
      this.sendJson(res, 201, {
        mode: 'created',
        request: this.sanitizeRequestForGuest(guestRequest)
      })
      return
    }

    if (!settings.allowMissingDownloads && !settings.allowMissingBookmarks) {
      this.sendJson(res, 403, { error: 'External song requests are disabled by the host.' })
      return
    }

    let normalizedUrl: string | null = null
    let title = sanitizePlainText(body.title, 180)
    let artist = sanitizePlainText(body.artist, 140)
    let artworkUrl = sanitizeOptionalHttpsUrl(body.artworkUrl)

    if (source === 'spotify-url' || source === 'youtube-url') {
      const rawUrl = typeof body.externalUrl === 'string' ? body.externalUrl : ''
      const parsed = parsePartyExternalUrl(rawUrl)
      const expectedProvider = source === 'spotify-url' ? 'spotify' : 'youtube'
      if (!parsed || parsed.provider !== expectedProvider) {
        this.sendJson(res, 400, { error: `Invalid ${expectedProvider} URL.` })
        return
      }
      normalizedUrl = parsed.normalizedUrl
      if (!title || !artist) {
        const meta = await resolveExternalLinkMetadata(parsed)
        title = title || meta.title
        artist = artist || meta.artist
        artworkUrl = artworkUrl ?? meta.artworkUrl
      }
    } else {
      if (!title) {
        this.sendJson(res, 400, { error: 'Song title is required.' })
        return
      }
      artist = artist || 'External Search'
    }

    const existingLocal = this.findLocalTrackByTitleArtist(title, artist)
    if (existingLocal) {
      const localDedupeKey = `local:${existingLocal.id}`
      const inUpNext = this.playbackSnapshot.upNext.some((item) => item.trackId === existingLocal.id)
      if (inUpNext) {
        const vote = this.addVoteForTrack(existingLocal.id, guest.guestId)
        this.emitStateChanged()
        this.broadcastSseState()
        this.sendJson(res, 200, {
          mode: 'upvoted',
          trackId: existingLocal.id,
          voteCount: vote.voteCount
        })
        return
      }

      const activeLocalExisting = this.findActiveRequestByDedupe(localDedupeKey, existingLocal.id)
      if (activeLocalExisting) {
        this.upvoteExistingRequest(activeLocalExisting, guest.guestId)
        this.emitStateChanged()
        this.broadcastSseState()
        this.sendJson(res, 200, {
          mode: 'upvoted',
          requestId: activeLocalExisting.id,
          voteCount: activeLocalExisting.voteCount
        })
        return
      }

      if (this.rateLimiter.checkDuplicate(localDedupeKey, cooldownMs)) {
        this.sendJson(res, 409, { error: 'This track was recently requested or played.' })
        return
      }

      this.rateLimiter.recordTrackKey(localDedupeKey)
      const nowLocal = Date.now()
      const localRequest: PartyGuestRequest = {
        id: crypto.randomUUID(),
        guestId: guest.guestId,
        guestName: guest.nickname,
        source: 'local',
        status: settings.autoApprove ? 'approved' : 'pending',
        statusNote: 'Matched in host library',
        errorMessage: null,
        createdAt: nowLocal,
        updatedAt: nowLocal,
        trackId: existingLocal.id,
        title: existingLocal.title,
        artist: existingLocal.artist,
        album: existingLocal.album,
        durationSec: existingLocal.duration > 0 ? Math.round(existingLocal.duration) : null,
        artworkUrl: null,
        externalUrl: null,
        voteGuestIds: [guest.guestId],
        voteCount: 1,
        enqueuedInRenderer: false
      }

      if (settings.autoApprove) {
        this.bindTrackAttribution(localRequest)
      }
      this.requests.unshift(localRequest)
      this.emitStateChanged()
      this.broadcastSseState()
      this.sendJson(res, 201, {
        mode: 'created',
        request: this.sanitizeRequestForGuest(localRequest)
      })
      return
    }

    const dedupeKey = normalizedUrl
      ? `url:${normalizedUrl}`
      : `search:${normalizeMatchText(title)}::${normalizeMatchText(artist)}`

    const activeExisting = this.findActiveRequestByDedupe(dedupeKey, null)
    if (activeExisting) {
      this.upvoteExistingRequest(activeExisting, guest.guestId)
      this.emitStateChanged()
      this.broadcastSseState()
      this.sendJson(res, 200, {
        mode: 'upvoted',
        requestId: activeExisting.id,
        voteCount: activeExisting.voteCount
      })
      return
    }

    if (this.rateLimiter.checkDuplicate(dedupeKey, cooldownMs)) {
      this.sendJson(res, 409, { error: 'This song was recently requested.' })
      return
    }

    this.rateLimiter.recordTrackKey(dedupeKey)
    const now = Date.now()
    const album = sanitizePlainText(body.album, 160) || null
    const durationSec =
      typeof body.durationSec === 'number' && Number.isFinite(body.durationSec) && body.durationSec > 0
        ? Math.round(body.durationSec)
        : null

    const guestRequest: PartyGuestRequest = {
      id: crypto.randomUUID(),
      guestId: guest.guestId,
      guestName: guest.nickname,
      source,
      status: 'pending',
      statusNote: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
      trackId: null,
      title,
      artist,
      album,
      durationSec,
      artworkUrl,
      externalUrl: normalizedUrl,
      voteGuestIds: [guest.guestId],
      voteCount: 1,
      enqueuedInRenderer: false
    }

    const toolsReady = isToolReadyForSource(source, this.tools)
    if (settings.autoApprove) {
      if (settings.allowMissingDownloads && toolsReady) {
        this.requests.unshift(guestRequest)
        this.startDownloadForRequest(guestRequest)
      } else if (settings.allowMissingBookmarks) {
        guestRequest.status = 'bookmarked'
        guestRequest.statusNote = 'Saved as DJ bookmark'
        this.requests.unshift(guestRequest)
      } else {
        this.sendJson(res, 503, { error: 'No compatible download tool is available on the host.' })
        return
      }
    } else {
      this.requests.unshift(guestRequest)
    }

    this.emitStateChanged()
    this.broadcastSseState()
    this.sendJson(res, 201, {
      mode: 'created',
      request: this.sanitizeRequestForGuest(guestRequest)
    })
  }

  private async handleVote(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL
  ): Promise<void> {
    const guest = this.authenticateGuest(req, url)
    if (!guest) {
      this.sendJson(res, 401, { error: 'Please join the party room first.' })
      return
    }

    const body = await this.readJsonBody(req, res)
    if (!body) return

    const trackId = Number(body.trackId)
    if (!Number.isSafeInteger(trackId) || trackId <= 0) {
      this.sendJson(res, 400, { error: 'Valid trackId is required.' })
      return
    }

    const isQueued =
      this.playbackSnapshot.upNext.some((item) => item.trackId === trackId) ||
      this.requests.some(
        (r) => r.trackId === trackId && (r.status === 'approved' || r.status === 'queued')
      )

    if (!isQueued) {
      this.sendJson(res, 404, { error: 'Track is not currently in the Up Next queue.' })
      return
    }

    const voters = this.getOrCreateVoterSet(trackId)
    let voted: boolean
    if (voters.has(guest.guestId)) {
      voters.delete(guest.guestId)
      voted = false
    } else {
      voters.add(guest.guestId)
      voted = true
    }

    const voteCount = voters.size
    for (const item of this.requests) {
      if (item.trackId === trackId) {
        item.voteGuestIds = [...voters]
        item.voteCount = voteCount
      }
    }

    this.emitStateChanged()
    this.broadcastSseState()
    this.sendJson(res, 200, { trackId, voted, voteCount })
  }

  private findLocalTrackByTitleArtist(title: string, artist: string): TrackRecord | null {
    const normTitle = normalizeMatchText(title)
    if (!normTitle) return null
    const normArtist = normalizeMatchText(artist)

    const candidates = this.repos.tracks
      .query({ search: title })
      .filter((t) => !t.isMissing)

    for (const track of candidates) {
      if (normalizeMatchText(track.title) !== normTitle) continue
      if (!normArtist || normArtist === 'spotify' || normArtist === 'youtube') {
        return track
      }
      if (normalizeMatchText(track.artist) === normArtist) {
        return track
      }
    }
    return null
  }

  private findActiveRequestByDedupe(
    dedupeKey: string,
    trackId: number | null
  ): PartyGuestRequest | null {
    const activeStatuses = new Set(['pending', 'approved', 'downloading', 'queued', 'playing'])
    for (const r of this.requests) {
      if (!activeStatuses.has(r.status)) continue
      if (trackId !== null && r.trackId === trackId) return r
      const rKey =
        r.source === 'local' && r.trackId !== null
          ? `local:${r.trackId}`
          : r.externalUrl
            ? `url:${r.externalUrl}`
            : `search:${normalizeMatchText(r.title)}::${normalizeMatchText(r.artist)}`
      if (rKey === dedupeKey) return r
    }
    return null
  }

  private upvoteExistingRequest(req: PartyGuestRequest, guestId: string): void {
    if (!req.voteGuestIds.includes(guestId)) {
      req.voteGuestIds.push(guestId)
      req.voteCount = req.voteGuestIds.length
    }
    if (req.trackId !== null) {
      this.addVoteForTrack(req.trackId, guestId)
    }
  }

  private sanitizeRequestForGuest(req: PartyGuestRequest): Record<string, unknown> {
    return {
      id: req.id,
      source: req.source,
      status: req.status,
      statusNote: req.statusNote ?? null,
      errorMessage: req.errorMessage ?? null,
      createdAt: req.createdAt,
      updatedAt: req.updatedAt,
      trackId: req.trackId,
      title: req.title,
      artist: req.artist,
      album: req.album,
      durationSec: req.durationSec,
      artworkUrl: req.artworkUrl,
      voteCount: req.voteCount
    }
  }

  private async readJsonBody(
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<Record<string, unknown> | null> {
    return new Promise((resolve) => {
      let bytes = 0
      const chunks: Buffer[] = []
      let aborted = false

      req.on('data', (chunk: Buffer) => {
        if (aborted) return
        bytes += chunk.byteLength
        if (bytes > MAX_JSON_BODY_BYTES) {
          aborted = true
          this.sendJson(res, 413, { error: 'Request payload too large.' })
          req.destroy()
          resolve(null)
          return
        }
        chunks.push(chunk)
      })

      req.on('end', () => {
        if (aborted) return
        const raw = Buffer.concat(chunks).toString('utf8').trim()
        if (!raw) {
          resolve({})
          return
        }
        try {
          const parsed: unknown = JSON.parse(raw)
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            this.sendJson(res, 400, { error: 'JSON object body required.' })
            resolve(null)
            return
          }
          resolve(parsed as Record<string, unknown>)
        } catch {
          this.sendJson(res, 400, { error: 'Invalid JSON body.' })
          resolve(null)
        }
      })

      req.on('error', () => {
        if (!aborted) {
          aborted = true
          resolve(null)
        }
      })
    })
  }

  private sendHtml(res: ServerResponse, html: string): void {
    const body = Buffer.from(html, 'utf8')
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': String(body.byteLength),
      'Cache-Control': 'no-store',
      'Content-Security-Policy': GUEST_CSP,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer'
    })
    res.end(body)
  }

  private sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
    if (res.headersSent) return
    const body = Buffer.from(JSON.stringify(data), 'utf8')
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': String(body.byteLength),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    })
    res.end(body)
  }
}

function sanitizeOptionalHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 512) return null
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
