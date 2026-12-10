import { randomUUID } from 'node:crypto'
import path from 'node:path'
import {
  parsePartyExternalUrl,
  sanitizePlainText
} from '../../shared/externalUrl'
import type {
  DesktopDownloadInput,
  DesktopDownloadJob,
  DesktopDownloadPostAction,
  DesktopExternalSearchResult,
  PartyGuestRequest,
  PartySettings,
  PartyToolStatus
} from '../../shared/types'
import type { Repositories } from '../db/repositories'
import { PartyDownloader, type CommandRunner } from '../party/partyDownloader'
import { detectPartyTools } from '../party/toolDetector'
import {
  resolveExternalLinkMetadata,
  searchExternalCatalog
} from '../party/urlValidator'
import type { FolderScanner } from '../scanner/folderScanner'
import type { FolderWatcher } from '../scanner/folderWatcher'

export const DESKTOP_DOWNLOADS_FOLDER_NAME = 'PulseDeck Downloads'
const MAX_RECENT_JOBS = 30

export interface DesktopDownloadServiceDeps {
  userDataDir: string
  defaultMusicDir: string
  repos: Pick<Repositories, 'folders' | 'tracks' | 'settings'>
  scanner: Pick<FolderScanner, 'scanFolder'>
  watcher?: Pick<FolderWatcher, 'watchFolder'>
  onJobsChanged: (jobs: DesktopDownloadJob[]) => void
  onTracksChanged: () => void
  runner?: CommandRunner
  detectTools?: (settings: PartySettings) => Promise<PartyToolStatus>
  searchCatalog?: typeof searchExternalCatalog
  resolveLink?: typeof resolveExternalLinkMetadata
}

function normalizePathForCompare(target: string): string {
  const resolved = path.resolve(target)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

export class DesktopDownloadService {
  private readonly userDataDir: string
  private readonly defaultMusicDir: string
  private readonly repos: Pick<Repositories, 'folders' | 'tracks' | 'settings'>
  private readonly watcher?: Pick<FolderWatcher, 'watchFolder'>
  private readonly onJobsChanged: (jobs: DesktopDownloadJob[]) => void
  private readonly detectTools: (settings: PartySettings) => Promise<PartyToolStatus>
  private readonly searchCatalog: typeof searchExternalCatalog
  private readonly resolveLink: typeof resolveExternalLinkMetadata
  private readonly downloader: PartyDownloader

  private jobs: DesktopDownloadJob[] = []
  private cachedTools: PartyToolStatus | null = null
  private cachedToolSignature = ''

  constructor(deps: DesktopDownloadServiceDeps) {
    this.userDataDir = deps.userDataDir
    this.defaultMusicDir = deps.defaultMusicDir
    this.repos = deps.repos
    this.watcher = deps.watcher
    this.onJobsChanged = deps.onJobsChanged
    this.detectTools = deps.detectTools ?? detectPartyTools
    this.searchCatalog = deps.searchCatalog ?? searchExternalCatalog
    this.resolveLink = deps.resolveLink ?? resolveExternalLinkMetadata

    this.downloader = new PartyDownloader({
      userDataDir: deps.userDataDir,
      downloadsDir: this.getDefaultDownloadDir(),
      stagingRootDir: path.join(deps.userDataDir, 'desktop-download-staging'),
      repos: deps.repos,
      scanner: deps.scanner,
      emitTracksChanged: deps.onTracksChanged,
      getSettings: () => this.repos.settings.getAll().party,
      getTools: () => this.cachedTools,
      runner: deps.runner,
      requirePartySettingEnabled: false,
      getDestination: () => this.resolveDownloadDestination(),
      onFolderRegistered: (folder) => this.watcher?.watchFolder(folder),
      onJobStart: (jobId) => {
        this.updateJob(jobId, (job) =>
          job.status === 'queued'
            ? { ...job, status: 'downloading', updatedAt: Date.now() }
            : job
        )
      }
    })
  }

  getDefaultDownloadDir(): string {
    return path.join(this.defaultMusicDir, DESKTOP_DOWNLOADS_FOLDER_NAME)
  }

  isPartyDownloadsPath(candidateDir: string): boolean {
    const partyDir = path.join(this.userDataDir, 'party-downloads')
    const normCandidate = normalizePathForCompare(candidateDir)
    const normParty = normalizePathForCompare(partyDir)
    return normCandidate === normParty || normCandidate.startsWith(`${normParty}${path.sep}`)
  }

  resolveDownloadDestination(): { dir: string; folderName: string } {
    const configured = this.repos.settings.getAll().library.downloadFolderPath?.trim()
    if (configured && path.isAbsolute(configured) && !this.isPartyDownloadsPath(configured)) {
      return {
        dir: path.resolve(configured),
        folderName: path.basename(configured) || DESKTOP_DOWNLOADS_FOLDER_NAME
      }
    }
    return {
      dir: this.getDefaultDownloadDir(),
      folderName: DESKTOP_DOWNLOADS_FOLDER_NAME
    }
  }

  async ensureTools(): Promise<PartyToolStatus> {
    const partySettings = this.repos.settings.getAll().party
    const signature = `${partySettings.spotdlPath}|${partySettings.ytDlpPath}|${partySettings.ffmpegPath}`
    if (
      this.cachedTools &&
      this.cachedToolSignature === signature &&
      (this.cachedTools.spotdl.available || this.cachedTools.ytDlp.available)
    ) {
      return this.cachedTools
    }
    const status = await this.detectTools(partySettings)
    this.cachedTools = status
    this.cachedToolSignature = signature
    return status
  }

  async searchOnline(rawQuery: string): Promise<DesktopExternalSearchResult> {
    const parsed = parsePartyExternalUrl(rawQuery)
    if (parsed) {
      const [meta, tools] = await Promise.all([this.resolveLink(parsed), this.ensureTools()])
      const toolsAvailable =
        parsed.provider === 'youtube'
          ? Boolean(tools.ytDlp.available)
          : Boolean(tools.spotdl.available || tools.ytDlp.available)

      return {
        mode: 'link',
        query: rawQuery.trim(),
        link: {
          provider: parsed.provider,
          normalizedUrl: parsed.normalizedUrl,
          title: meta.title,
          artist: meta.artist,
          artworkUrl: meta.artworkUrl
        },
        results: [],
        toolsAvailable
      }
    }

    const cleanQuery = sanitizePlainText(rawQuery, 120)
    if (cleanQuery.length < 2) {
      return {
        mode: 'search',
        query: cleanQuery,
        link: null,
        results: [],
        toolsAvailable: false
      }
    }

    const [results, tools] = await Promise.all([this.searchCatalog(cleanQuery), this.ensureTools()])
    return {
      mode: 'search',
      query: cleanQuery,
      link: null,
      results,
      toolsAvailable: Boolean(tools.spotdl.available || tools.ytDlp.available)
    }
  }

  async startDownload(input: DesktopDownloadInput): Promise<DesktopDownloadJob> {
    const tools = await this.ensureTools()
    const now = Date.now()
    const postAction: DesktopDownloadPostAction = input.postAction ?? 'library'
    const title = sanitizePlainText(input.title, 180) || 'Untitled Track'
    const artist = sanitizePlainText(input.artist, 140) || 'Unknown Artist'
    const album = input.album ? sanitizePlainText(input.album, 160) || null : null
    const artworkUrl = input.artworkUrl?.trim() || null

    let normalizedUrl: string | null = null
    if (input.source === 'youtube-url' || input.source === 'spotify-url') {
      const parsed = input.externalUrl ? parsePartyExternalUrl(input.externalUrl) : null
      const expectedProvider = input.source === 'spotify-url' ? 'spotify' : 'youtube'
      if (!parsed || parsed.provider !== expectedProvider) {
        return this.recordImmediateFailure({
          source: input.source,
          title,
          artist,
          album,
          artworkUrl,
          externalUrl: input.externalUrl ?? null,
          postAction,
          errorMessage: `Invalid ${expectedProvider === 'spotify' ? 'Spotify' : 'YouTube'} link.`,
          now
        })
      }
      normalizedUrl = parsed.normalizedUrl
    }

    const hasToolForSource =
      input.source === 'youtube-url'
        ? Boolean(tools.ytDlp.available)
        : Boolean(tools.spotdl.available || tools.ytDlp.available)

    if (!hasToolForSource) {
      return this.recordImmediateFailure({
        source: input.source,
        title,
        artist,
        album,
        artworkUrl,
        externalUrl: normalizedUrl,
        postAction,
        errorMessage: 'Install yt-dlp or spotdl in Tools Setup to download tracks.',
        now
      })
    }

    const job: DesktopDownloadJob = {
      id: randomUUID(),
      source: input.source,
      title,
      artist,
      album,
      artworkUrl,
      externalUrl: normalizedUrl,
      postAction,
      status: 'queued',
      toolUsed: null,
      trackId: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now
    }

    this.jobs = [job, ...this.jobs].slice(0, MAX_RECENT_JOBS)
    this.emitJobs()

    const syntheticRequest: PartyGuestRequest = {
      id: job.id,
      guestId: 'desktop',
      guestName: 'Desktop Library',
      source: input.source === 'catalog-search' ? 'missing-search' : input.source,
      status: 'approved',
      statusNote: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
      trackId: null,
      title,
      artist,
      album,
      durationSec: null,
      artworkUrl,
      externalUrl: normalizedUrl,
      voteGuestIds: [],
      voteCount: 0,
      enqueuedInRenderer: false
    }

    void this.downloader
      .enqueue(syntheticRequest)
      .then((result) => {
        this.updateJob(job.id, (current) => ({
          ...current,
          status: 'completed',
          trackId: result.track.id,
          toolUsed: result.toolUsed,
          errorMessage: null,
          updatedAt: Date.now()
        }))
      })
      .catch((err) => {
        const message = err instanceof Error ? err.message : String(err)
        const cancelled = message.toLowerCase().includes('cancelled')
        this.updateJob(job.id, (current) => ({
          ...current,
          status: cancelled ? 'cancelled' : 'failed',
          errorMessage: cancelled ? null : message,
          updatedAt: Date.now()
        }))
      })

    return job
  }

  cancelDownload(jobId: string): DesktopDownloadJob[] {
    this.downloader.abortRequest(jobId)
    this.updateJob(jobId, (job) =>
      job.status === 'queued' || job.status === 'downloading'
        ? { ...job, status: 'cancelled', updatedAt: Date.now() }
        : job
    )
    return this.getJobs()
  }

  clearFinished(): DesktopDownloadJob[] {
    this.jobs = this.jobs.filter((job) => job.status === 'queued' || job.status === 'downloading')
    this.emitJobs()
    return this.getJobs()
  }

  getJobs(): DesktopDownloadJob[] {
    return this.jobs.map((job) => ({ ...job }))
  }

  dispose(): void {
    this.downloader.abortAll()
  }

  private recordImmediateFailure(params: {
    source: DesktopDownloadJob['source']
    title: string
    artist: string
    album: string | null
    artworkUrl: string | null
    externalUrl: string | null
    postAction: DesktopDownloadPostAction
    errorMessage: string
    now: number
  }): DesktopDownloadJob {
    const failedJob: DesktopDownloadJob = {
      id: randomUUID(),
      source: params.source,
      title: params.title,
      artist: params.artist,
      album: params.album,
      artworkUrl: params.artworkUrl,
      externalUrl: params.externalUrl,
      postAction: params.postAction,
      status: 'failed',
      toolUsed: null,
      trackId: null,
      errorMessage: params.errorMessage,
      createdAt: params.now,
      updatedAt: params.now
    }
    this.jobs = [failedJob, ...this.jobs].slice(0, MAX_RECENT_JOBS)
    this.emitJobs()
    return failedJob
  }

  private updateJob(jobId: string, updater: (job: DesktopDownloadJob) => DesktopDownloadJob): void {
    let changed = false
    this.jobs = this.jobs.map((job) => {
      if (job.id !== jobId) return job
      changed = true
      return updater(job)
    })
    if (changed) {
      this.emitJobs()
    }
  }

  private emitJobs(): void {
    this.onJobsChanged(this.getJobs())
  }
}
