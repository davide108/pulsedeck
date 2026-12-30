import type { ExternalCatalogResult } from './externalUrl'

export type AudioFormat = 'mp3' | 'flac' | 'wav' | 'ogg' | 'm4a' | 'aac' | 'opus'

export type AnalysisStatus = 'pending' | 'done' | 'failed'

export type SmartViewId = 'all' | 'liked' | 'recently_added' | 'most_played' | 'high_energy'

export type LibraryView =
  | 'tracks'
  | 'albums'
  | 'artists'
  | 'folders'
  | 'playlist'
  | 'smart'
  | 'autodj'
  | 'settings'

export type WorkspaceMode = 'listen' | 'crate' | 'dj' | 'party'

export type DjPanelTab = 'queue' | 'library' | 'party'

export type ListenDrawerTab = 'now-playing' | 'queue'

export type SettingsTabId =
  | 'appearance'
  | 'playback'
  | 'automix'
  | 'audio'
  | 'library'
  | 'party'
  | 'updates'
  | 'shortcuts'

export type TrackTableColumnId =
  | 'album'
  | 'genre'
  | 'bpm'
  | 'key'
  | 'energy'
  | 'liked'
  | 'duration'

export type TrackTableColumnsConfig = Record<TrackTableColumnId, boolean>

export const DEFAULT_TRACK_TABLE_COLUMNS: TrackTableColumnsConfig = {
  album: true,
  genre: true,
  bpm: true,
  key: true,
  energy: true,
  liked: true,
  duration: true
}

export type RepeatMode = 'off' | 'all' | 'one'

export type MixStyle = 'equal-power' | 'bass-swap' | 'quick-cut'

export type TransitionDurationMode = 'fixed' | 'bars'

export type AutoDjScope =
  | { type: 'library' }
  | { type: 'liked' }
  | { type: 'folder'; folderId: number }
  | { type: 'playlist'; playlistId: number }

export interface FolderRecord {
  id: number
  path: string
  name: string
  isActive: boolean
  lastScannedAt: number | null
  createdAt: number
  trackCount?: number
}

export type HotCueIndex = 0 | 1 | 2 | 3

export interface TrackHotCue {
  slot: HotCueIndex
  timeSec: number
  label?: string | null
  color?: string | null
}

export const DEFAULT_HOT_CUE_COLORS: Record<HotCueIndex, string> = {
  0: '#ef4444',
  1: '#f59e0b',
  2: '#10b981',
  3: '#38bdf8'
}

export interface TrackRecord {
  id: number
  folderId: number
  filePath: string
  fileSize: number
  fileMtime: number
  format: AudioFormat
  title: string
  artist: string
  album: string
  albumArtist: string | null
  genre: string | null
  year: number | null
  trackNumber: number | null
  duration: number
  artworkPath: string | null
  bpm: number | null
  bpmSource: 'tag' | 'analyzed' | 'manual' | null
  musicalKey: string | null
  camelotKey: string | null
  keySource: 'tag' | 'analyzed' | 'manual' | null
  replaygainDb: number | null
  energy: number | null
  waveformPeaks: number[] | null
  introCueSec: number | null
  outroCueSec: number | null
  hotCues: TrackHotCue[]
  beatgridOffsetSec: number | null
  analysisStatus: AnalysisStatus
  isMissing: boolean
  playCount: number
  lastPlayedAt: number | null
  addedAt: number
  playlistAddedAt?: number | null
  metadataEditedAt?: number | null
  isLiked?: boolean
  likedAt?: number | null
}

export interface TrackMetadataUpdateInput {
  title?: string
  artist?: string
  album?: string
  albumArtist?: string | null
  genre?: string | null
  year?: number | null
  trackNumber?: number | null
  bpm?: number | null
  musicalKey?: string | null
  camelotKey?: string | null
  artworkPath?: string | null
}

export interface TrackTechnicalInfo {
  trackId: number
  filePath: string
  fileExists: boolean
  fileSize: number
  container: string | null
  codec: string | null
  codecProfile: string | null
  bitrate: number | null
  sampleRate: number | null
  bitsPerSample: number | null
  numberOfChannels: number | null
  lossless: boolean | null
  duration: number
  hasEmbeddedLyrics: boolean
}

export type LyricsSource = 'lrclib' | 'embedded' | 'sidecar' | 'user'

export interface LyricsLine {
  timeSec: number
  text: string
}

export interface TrackLyricsRecord {
  trackId: number
  syncedLyrics: string | null
  plainLyrics: string | null
  source: LyricsSource
  providerTrackName: string | null
  providerArtistName: string | null
  isInstrumental: boolean
  offsetMs: number
  updatedAt: number
}

export interface LyricsFetchOptions {
  forceRefresh?: boolean
  allowOnline?: boolean
  customTitle?: string
  customArtist?: string
}

export interface SaveLyricsInput {
  trackId: number
  syncedLyrics: string | null
  plainLyrics: string | null
  source?: LyricsSource
  isInstrumental?: boolean
  offsetMs?: number
}

export interface TrackQueryFilter {
  search?: string
  genre?: string | null
  camelotKey?: string | null
  bpmMin?: number | null
  bpmMax?: number | null
  folderId?: number | null
  playlistId?: number | null
  smartView?: SmartViewId | null
  includeMissing?: boolean
  includeWaveformPeaks?: boolean
  sortBy?:
    | 'title'
    | 'artist'
    | 'album'
    | 'bpm'
    | 'camelot_key'
    | 'energy'
    | 'duration'
    | 'added_at'
    | 'play_count'
  sortDir?: 'asc' | 'desc'
}

export interface LibraryFacets {
  genres: string[]
  keys: string[]
  minBpm: number | null
  maxBpm: number | null
  totalTracks: number
  analyzedTracks: number
  likedTracks: number
}

export interface PlaylistRecord {
  id: number
  name: string
  description: string | null
  trackCount: number
  createdAt: number
  updatedAt: number
}

export interface PlayHistoryInput {
  trackId: number
  durationPlayedSec: number
  wasSkippedEarly: boolean
  source: 'manual' | 'autodj'
}

export type PlayHistoryRecord = PlayHistoryInput & {
  id: number
  playedAt: number
}

export interface TrackAnalysisPayload {
  trackId: number
  bpm: number | null
  bpmSource: 'tag' | 'analyzed' | 'manual' | null
  musicalKey: string | null
  camelotKey: string | null
  keySource: 'tag' | 'analyzed' | 'manual' | null
  replaygainDb: number
  energy: number
  waveformPeaks: number[]
  introCueSec: number
  outroCueSec: number
  status: 'done' | 'failed'
}

export interface ScanProgressEvent {
  folderId: number
  folderName: string
  scanned: number
  total: number
  added: number
  updated: number
  missing: number
  phase: 'discovering' | 'indexing' | 'done' | 'error'
  message?: string
}

export type MediaCommand = 'play-pause' | 'next' | 'previous' | 'stop'

export type DeckId = 'A' | 'B'

export interface DeckEqState {
  low: number
  mid: number
  high: number
}

export interface DeckEqKillState {
  low: boolean
  mid: boolean
  high: boolean
}

export type LoopBeats = 4 | 8 | 16

export interface DeckTelemetry {
  deckId: DeckId
  track: TrackRecord | null
  status: 'idle' | 'loading' | 'playing' | 'paused' | 'fading-in' | 'fading-out'
  currentTime: number
  duration: number
  playbackRate: number
  crossfadeGain: number
  normalizationGain: number
  channelGain: number
  eq: DeckEqState
  eqKill: DeckEqKillState
  filterValue: number
  cuePointSec: number
  loopEnabled: boolean
  loopBeats: LoopBeats
  loopStartSec: number | null
  loopEndSec: number | null
  pflEnabled: boolean
}

export interface TransitionTelemetry {
  active: boolean
  style: MixStyle
  progress: number
  durationSec: number
  fromDeck: DeckId
  toDeck: DeckId
  bpmDeltaPct: number | null
  tempoMatched: boolean
  keyCompatibilityLabel: string | null
}

export interface AutoDjConfig {
  enabled: boolean
  mixStyle: MixStyle
  durationMode: TransitionDurationMode
  durationSec: number
  durationBars: 4 | 8 | 16
  tempoMatchEnabled: boolean
  tempoMatchMaxPct: number
  scope: AutoDjScope
}

export interface AutoDjQueueItem {
  track: TrackRecord
  locked: boolean
  score: number
  bpmScore: number
  harmonicScore: number
  flowScore: number
  matchReason: string
  tempoRelation: 'exact' | 'half' | 'double' | 'close' | 'free'
  harmonicRelation: string
}

export interface ThemePalette {
  accentRgb: string
  accentGlowRgb: string
  isDefault: boolean
}

export interface AudioSettings {
  replayGainEnabled: boolean
  limiterEnabled: boolean
  seekStepSec: number
  manualCrossfadeSec: number
  outputDeviceId: string
  cueOutputDeviceId: string
  cueVolume: number
}

export type DeckColorPresetId = 'amber-teal' | 'cobalt-coral' | 'copper-ice' | 'emerald-gold'

export interface DeckColorPreset {
  id: DeckColorPresetId
  name: string
  tag: string
  deckARgb: string
  deckAHex: string
  deckBRgb: string
  deckBHex: string
}

export const DECK_COLOR_PRESETS: DeckColorPreset[] = [
  {
    id: 'amber-teal',
    name: 'Warm Amber + Crisp Teal',
    tag: 'Studio Hardware',
    deckARgb: '245 158 11',
    deckAHex: '#F59E0B',
    deckBRgb: '20 184 166',
    deckBHex: '#14B8A6'
  },
  {
    id: 'cobalt-coral',
    name: 'Cobalt Blue + Coral Red',
    tag: 'Classic Pro DJ',
    deckARgb: '59 130 246',
    deckAHex: '#3B82F6',
    deckBRgb: '244 63 94',
    deckBHex: '#F43F5E'
  },
  {
    id: 'copper-ice',
    name: 'Copper Orange + Ice Steel',
    tag: 'Minimalist Hardware',
    deckARgb: '251 146 60',
    deckAHex: '#FB923C',
    deckBRgb: '56 189 248',
    deckBHex: '#38BDF8'
  },
  {
    id: 'emerald-gold',
    name: 'Emerald + Sunset Gold',
    tag: 'Analog Console',
    deckARgb: '16 185 129',
    deckAHex: '#10B981',
    deckBRgb: '251 191 36',
    deckBHex: '#FBBF24'
  }
]

export type FontSizePresetId = 'compact' | 'default' | 'comfortable' | 'large'

export interface FontSizePreset {
  id: FontSizePresetId
  label: string
  rootFontSizePx: number
  scaleLabel: string
}

export const FONT_SIZE_PRESETS: FontSizePreset[] = [
  { id: 'compact', label: 'Compact', rootFontSizePx: 15, scaleLabel: '94%' },
  { id: 'default', label: 'Default', rootFontSizePx: 16, scaleLabel: '100%' },
  { id: 'comfortable', label: 'Comfortable', rootFontSizePx: 17, scaleLabel: '106%' },
  { id: 'large', label: 'Large', rootFontSizePx: 18, scaleLabel: '112%' }
]

export interface AppearanceSettings {
  dynamicThemeEnabled: boolean
  customAccentRgb: string
  customAccentGlowRgb: string
  showWaveformCues: boolean
  reducedEffects: boolean
  deckColorPreset?: DeckColorPresetId
  fontSizePreset?: FontSizePresetId
}

export interface LibrarySettings {
  autoAnalyzeEnabled: boolean
  earlySkipThresholdSec: number
  autoFetchLyrics: boolean
  downloadFolderPath?: string
}

export type DesktopDownloadSource = 'spotify-url' | 'youtube-url' | 'catalog-search'

export type DesktopDownloadStatus = 'queued' | 'downloading' | 'completed' | 'failed' | 'cancelled'

export type DesktopDownloadPostAction = 'library' | 'queue-next' | 'deck-a' | 'deck-b'

export interface DesktopDownloadInput {
  source: DesktopDownloadSource
  title: string
  artist: string
  album?: string | null
  artworkUrl?: string | null
  externalUrl?: string | null
  postAction?: DesktopDownloadPostAction
}

export interface DesktopDownloadJob {
  id: string
  source: DesktopDownloadSource
  title: string
  artist: string
  album: string | null
  artworkUrl: string | null
  externalUrl: string | null
  postAction: DesktopDownloadPostAction
  status: DesktopDownloadStatus
  toolUsed: 'spotdl' | 'yt-dlp' | null
  trackId: number | null
  errorMessage: string | null
  createdAt: number
  updatedAt: number
}

export interface DesktopExternalSearchResult {
  mode: 'link' | 'search'
  query: string
  link: {
    provider: 'spotify' | 'youtube'
    normalizedUrl: string
    title: string
    artist: string
    artworkUrl: string | null
  } | null
  results: ExternalCatalogResult[]
  toolsAvailable: boolean
}

export interface AccentPreset {
  id: string
  name: string
  accentRgb: string
  accentGlowRgb: string
}

export const ACCENT_PRESETS: AccentPreset[] = [
  {
    id: 'indigo',
    name: 'Electric Indigo',
    accentRgb: '99 102 241',
    accentGlowRgb: '56 189 248'
  },
  {
    id: 'cyan',
    name: 'Neon Cyan',
    accentRgb: '6 182 212',
    accentGlowRgb: '129 140 248'
  },
  {
    id: 'emerald',
    name: 'Emerald Pulse',
    accentRgb: '16 185 129',
    accentGlowRgb: '52 211 153'
  },
  {
    id: 'amber',
    name: 'Sunset Amber',
    accentRgb: '245 158 11',
    accentGlowRgb: '251 113 133'
  },
  {
    id: 'rose',
    name: 'Crimson Rose',
    accentRgb: '244 63 94',
    accentGlowRgb: '251 146 60'
  },
  {
    id: 'violet',
    name: 'Violet Glow',
    accentRgb: '168 85 247',
    accentGlowRgb: '236 72 153'
  }
]

export interface PartySettings {
  port: number
  requirePin: boolean
  pin: string
  autoApprove: boolean
  allowMissingDownloads: boolean
  allowMissingBookmarks: boolean
  autoCleanDownloads: boolean
  maxRequestsPerGuestPerMin: number
  duplicateCooldownMinutes: number
  hasSeenDependencyPrompt: boolean
  spotdlPath: string
  ytDlpPath: string
  ffmpegPath: string
}

export interface ToolBinaryInfo {
  available: boolean
  resolvedPath: string | null
  version: string | null
}

export interface PartyToolStatus {
  checkedAt: number
  platform: NodeJS.Platform
  spotdl: ToolBinaryInfo
  ytDlp: ToolBinaryInfo
  ffmpeg: ToolBinaryInfo
}

export type PartyRequestSource = 'local' | 'spotify-url' | 'youtube-url' | 'missing-search'

export type PartyRequestStatus =
  | 'pending'
  | 'approved'
  | 'downloading'
  | 'queued'
  | 'playing'
  | 'played'
  | 'dismissed'
  | 'bookmarked'
  | 'failed'

export interface PartyGuestRequest {
  id: string
  guestId: string
  guestName: string
  source: PartyRequestSource
  status: PartyRequestStatus
  statusNote?: string | null
  errorMessage?: string | null
  createdAt: number
  updatedAt: number
  trackId: number | null
  title: string
  artist: string
  album: string | null
  durationSec: number | null
  artworkUrl: string | null
  externalUrl: string | null
  voteGuestIds: string[]
  voteCount: number
  enqueuedInRenderer: boolean
}

export interface PartyQueueTrackSnapshot {
  trackId: number
  title: string
  artist: string
  album: string
  artworkPath?: string | null
  duration: number
  bpm: number | null
  camelotKey: string | null
  locked: boolean
}

export interface PartyNowPlayingSnapshot {
  trackId: number
  title: string
  artist: string
  album: string
  artworkPath?: string | null
  duration: number
  currentTime: number
  isPlaying: boolean
  bpm: number | null
  camelotKey: string | null
  updatedAtMs: number
}

export interface PartyPlaybackSnapshot {
  nowPlaying: PartyNowPlayingSnapshot | null
  upNext: PartyQueueTrackSnapshot[]
}

export type PartyTvCommand =
  | { type: 'toggle-play-pause' }
  | { type: 'mix-next' }
  | { type: 'seek'; timeSec: number }

export type PartyModerationAction = 'approve' | 'dismiss' | 'retry' | 'mark-enqueued'

export type PartyClearScope = 'resolved' | 'bookmarks' | 'all'

export interface PartyRecapTopTrack {
  trackId: number | null
  title: string
  artist: string
  votes: number
  requestedBy: string | null
}

export interface PartyRecapTopArtist {
  artist: string
  requestCount: number
}

export interface PartySessionRecap {
  sessionId: string
  startedAt: number
  endedAt: number
  durationSec: number
  totalGuests: number
  totalRequests: number
  acceptedRequests: number
  downloadedRequests: number
  totalVotesCast: number
  topArtist: PartyRecapTopArtist | null
  mostUpvotedTrack: PartyRecapTopTrack | null
}

export interface PartySessionState {
  active: boolean
  port: number | null
  primaryUrl: string | null
  allUrls: string[]
  qrSvgDataUrl: string | null
  pin: string
  connectedGuests: number
  settings: PartySettings
  tools: PartyToolStatus | null
  requests: PartyGuestRequest[]
  votesByTrackId: Record<number, number>
  requesterByTrackId: Record<number, string>
  downloadedFilesCount: number
  lastRecap: PartySessionRecap | null
}

export type PlaylistSyncSource =
  | { type: 'playlist'; playlistId: number }
  | { type: 'liked' }
  | { type: 'tracks'; trackIds: number[]; name?: string }

export interface PlaylistSyncTrackItem {
  index: number
  trackId: number
  filename: string
  format: string
  mimeType: string
  fileSize: number
  title: string
  artist: string
  album: string
  albumArtist: string | null
  genre: string | null
  year: number | null
  trackNumber: number | null
  duration: number
  hasArtwork: boolean
  downloadPath: string
  artworkPath: string | null
}

export interface PlaylistSyncManifest {
  protocolVersion: 1
  sessionId: string
  hostName: string
  sourceType: 'playlist' | 'liked' | 'tracks'
  playlistName: string
  description: string | null
  totalTracks: number
  totalBytes: number
  tracks: PlaylistSyncTrackItem[]
}

export interface PlaylistSyncCompletionReport {
  matchedCount: number
  downloadedCount: number
  skippedCount: number
  deviceName: string | null
  completedAt: number
}

export interface PlaylistSyncSessionState {
  active: boolean
  sessionId: string | null
  source: PlaylistSyncSource | null
  playlistName: string | null
  totalTracks: number
  totalBytes: number
  port: number | null
  primaryUrl: string | null
  syncUrl: string | null
  allUrls: string[]
  qrSvgDataUrl: string | null
  pin: string
  token: string
  manifestFetchedCount: number
  transferredTrackIds: number[]
  bytesSent: number
  currentTransferTrackTitle: string | null
  lastClientActivityAt: number | null
  completion: PlaylistSyncCompletionReport | null
}

export interface AppSettings {
  volume: number
  muted: boolean
  shuffle: boolean
  repeatMode: RepeatMode
  autoDj: AutoDjConfig
  audio: AudioSettings
  appearance: AppearanceSettings
  library: LibrarySettings
  party: PartySettings
  sidebarCollapsed: boolean
  autoCheckUpdates: boolean
}

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error'

export interface UpdateState {
  status: UpdateStatus
  currentVersion: string
  latestVersion: string | null
  releaseName: string | null
  releaseDate: string | null
  releaseNotes: string | null
  releaseUrl: string | null
  downloadPercent: number
  bytesPerSecond: number
  transferredBytes: number
  totalBytes: number
  canAutoInstall: boolean
  checkedAt: number | null
  error: string | null
}

export interface WindowStateEvent {
  isMaximized: boolean
  isMiniPlayer: boolean
}

export const DEFAULT_AUTO_DJ_CONFIG: AutoDjConfig = {
  enabled: false,
  mixStyle: 'equal-power',
  durationMode: 'fixed',
  durationSec: 8,
  durationBars: 8,
  tempoMatchEnabled: true,
  tempoMatchMaxPct: 6,
  scope: { type: 'library' }
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  replayGainEnabled: true,
  limiterEnabled: true,
  seekStepSec: 5,
  manualCrossfadeSec: 1.75,
  outputDeviceId: '',
  cueOutputDeviceId: '',
  cueVolume: 0.85
}

export const DEFAULT_APPEARANCE_SETTINGS: AppearanceSettings = {
  dynamicThemeEnabled: true,
  customAccentRgb: '99 102 241',
  customAccentGlowRgb: '56 189 248',
  showWaveformCues: true,
  reducedEffects: false,
  deckColorPreset: 'amber-teal',
  fontSizePreset: 'default'
}

export const DEFAULT_LIBRARY_SETTINGS: LibrarySettings = {
  autoAnalyzeEnabled: true,
  earlySkipThresholdSec: 20,
  autoFetchLyrics: true
}

export const DEFAULT_PARTY_SETTINGS: PartySettings = {
  port: 4545,
  requirePin: true,
  pin: '4829',
  autoApprove: false,
  allowMissingDownloads: true,
  allowMissingBookmarks: true,
  autoCleanDownloads: true,
  maxRequestsPerGuestPerMin: 5,
  duplicateCooldownMinutes: 20,
  hasSeenDependencyPrompt: false,
  spotdlPath: '',
  ytDlpPath: '',
  ffmpegPath: ''
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  volume: 0.85,
  muted: false,
  shuffle: false,
  repeatMode: 'off',
  autoDj: DEFAULT_AUTO_DJ_CONFIG,
  audio: DEFAULT_AUDIO_SETTINGS,
  appearance: DEFAULT_APPEARANCE_SETTINGS,
  library: DEFAULT_LIBRARY_SETTINGS,
  party: DEFAULT_PARTY_SETTINGS,
  sidebarCollapsed: false,
  autoCheckUpdates: true
}

export const DEFAULT_THEME_PALETTE: ThemePalette = {
  accentRgb: '99 102 241',
  accentGlowRgb: '56 189 248',
  isDefault: true
}

function clampNumeric(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function computeSyncRate(
  sourceBpm: number | null,
  targetBpm: number | null,
  maxShiftPct = 12
): number {
  if (
    sourceBpm === null ||
    targetBpm === null ||
    !Number.isFinite(sourceBpm) ||
    !Number.isFinite(targetBpm) ||
    sourceBpm <= 0 ||
    targetBpm <= 0
  ) {
    return 1
  }

  const multiples = [1, 0.5, 2]
  let bestRate = 1
  let bestWeightedDiff = Infinity

  for (const mult of multiples) {
    const candidateRate = (targetBpm * mult) / sourceBpm
    // Slight tie-breaker preference for direct 1x match
    const weightedDiff = Math.abs(candidateRate - 1) + (mult === 1 ? 0 : 1e-6)
    if (weightedDiff < bestWeightedDiff) {
      bestWeightedDiff = weightedDiff
      bestRate = candidateRate
    }
  }

  const safeMaxShift = Number.isFinite(maxShiftPct) ? Math.max(0, maxShiftPct) / 100 : 0.12
  const minRate = Math.max(0.05, 1 - safeMaxShift)
  const maxRate = 1 + safeMaxShift
  return Number(clampNumeric(bestRate, minRate, maxRate).toFixed(4))
}

export function computeLoopWindow(
  anchorSec: number,
  bpm: number | null,
  beats: number,
  duration: number
): { startSec: number; endSec: number } {
  if (!Number.isFinite(duration) || duration <= 0) {
    return { startSec: 0, endSec: 0 }
  }

  const safeBeats = Number.isFinite(beats) && beats > 0 ? beats : 8
  const beatSec =
    bpm !== null && Number.isFinite(bpm) && bpm > 0 ? 60 / bpm : 0.5
  const rawLoopLen = beatSec * safeBeats
  const loopLen = Math.min(rawLoopLen, duration)

  const rawAnchor = Number.isFinite(anchorSec) ? anchorSec : 0
  const maxStart = Math.max(0, duration - loopLen)
  const startSec = clampNumeric(rawAnchor, 0, maxStart)
  const endSec = clampNumeric(startSec + loopLen, startSec, duration)

  return {
    startSec: Number(startSec.toFixed(4)),
    endSec: Number(endSec.toFixed(4))
  }
}

export function mapFilterValueToBiquad(value: number): {
  type: 'lowpass' | 'highpass' | 'allpass'
  frequency: number
  q: number
} {
  const v = clampNumeric(Number.isFinite(value) ? value : 0, -1, 1)
  if (Math.abs(v) < 0.02) {
    return { type: 'allpass', frequency: 1000, q: 0.707 }
  }

  const q = Number((0.707 + Math.abs(v) * 2.3).toFixed(3))
  if (v < 0) {
    // -1 -> 120 Hz, 0 -> 18000 Hz (smooth log-scale sweep)
    const t = 1 + v
    const frequency = 120 * Math.pow(18000 / 120, t)
    return {
      type: 'lowpass',
      frequency: Number(frequency.toFixed(1)),
      q
    }
  }

  // 0 -> 60 Hz, +1 -> 8000 Hz (smooth log-scale sweep)
  const frequency = 60 * Math.pow(8000 / 60, v)
  return {
    type: 'highpass',
    frequency: Number(frequency.toFixed(1)),
    q
  }
}

export function computeEqualPowerCrossfadeGains(position: number): {
  gainA: number
  gainB: number
} {
  const pos = clampNumeric(Number.isFinite(position) ? position : 0.5, 0, 1)
  const rawA = Math.cos(pos * Math.PI * 0.5)
  const rawB = Math.sin(pos * Math.PI * 0.5)
  const gainA = rawA < 1e-6 ? 0 : Number(rawA.toFixed(6))
  const gainB = rawB < 1e-6 ? 0 : Number(rawB.toFixed(6))
  return { gainA, gainB }
}
