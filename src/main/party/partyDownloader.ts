import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type {
  FolderRecord,
  PartyGuestRequest,
  PartySettings,
  PartyToolStatus,
  TrackRecord
} from '../../shared/types'
import type { Repositories } from '../db/repositories'
import type { FolderScanner } from '../scanner/folderScanner'
import { SUPPORTED_AUDIO_EXTENSIONS } from '../scanner/metadata'
import { getAugmentedToolEnv } from './toolDetector'
import { parsePartyExternalUrl, sanitizePlainText } from './urlValidator'

export const PARTY_DOWNLOADS_FOLDER_NAME = 'Party Downloads'
const DOWNLOAD_TIMEOUT_MS = 180_000
const MAX_OUTPUT_BUFFER_BYTES = 64 * 1024

export type DownloaderToolName = 'spotdl' | 'yt-dlp'

export interface CommandRunnerResult {
  code: number | null
  stdout: string
  stderr: string
}

export type CommandRunner = (
  command: string,
  args: string[],
  options: {
    cwd: string
    env: NodeJS.ProcessEnv
    signal: AbortSignal
  }
) => Promise<CommandRunnerResult>

export interface PartyDownloaderDeps {
  userDataDir: string
  repos: Pick<Repositories, 'folders' | 'tracks'>
  scanner: Pick<FolderScanner, 'scanFolder'>
  emitTracksChanged: () => void
  getSettings: () => PartySettings
  getTools: () => PartyToolStatus | null
  runner?: CommandRunner
  downloadsDir?: string
  stagingRootDir?: string
  getDestination?: () => { dir: string; folderName: string }
  requirePartySettingEnabled?: boolean
  onFolderRegistered?: (folder: FolderRecord) => void
  onJobStart?: (requestId: string) => void
}

export interface PartyDownloadResult {
  track: TrackRecord
  toolUsed: DownloaderToolName
}

interface QueuedDownloadJob {
  request: PartyGuestRequest
  controller: AbortController
  resolve: (result: PartyDownloadResult) => void
  reject: (error: Error) => void
}

/**
 * Builds spotdl CLI arguments with `--` separating options from the target URL/query.
 */
export function buildSpotdlArgs(
  target: string,
  outputDir: string,
  ffmpegPath: string | null
): string[] {
  const args = ['download', '--output', outputDir, '--format', 'mp3']
  if (ffmpegPath && ffmpegPath.trim()) {
    args.push('--ffmpeg', ffmpegPath.trim())
  }
  args.push('--', target)
  return args
}

/**
 * Builds yt-dlp CLI arguments with `--` separating options from the target URL/query.
 */
export function buildYtdlpArgs(
  target: string,
  outputTemplate: string,
  hasFfmpeg: boolean
): string[] {
  const args = [
    '--no-playlist',
    '--no-warnings',
    '--newline',
    '--restrict-filenames',
    '-o',
    outputTemplate
  ]
  if (hasFfmpeg) {
    args.push('-x', '--audio-format', 'm4a', '--audio-quality', '0', '--embed-thumbnail', '--add-metadata')
  } else {
    args.push('-f', 'bestaudio[ext=m4a]/bestaudio')
  }
  args.push('--', target)
  return args
}

function defaultCommandRunner(
  command: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; signal: AbortSignal }
): Promise<CommandRunnerResult> {
  return new Promise((resolve, reject) => {
    if (options.signal.aborted) {
      reject(new Error('Download cancelled.'))
      return
    }

    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      shell: false,
      windowsHide: true
    })

    let stdout = ''
    let stderr = ''
    let settled = false
    let killTimer: ReturnType<typeof setTimeout> | null = null

    const appendCapped = (current: string, chunk: Buffer): string => {
      if (current.length >= MAX_OUTPUT_BUFFER_BYTES) return current
      const next = current + chunk.toString('utf8')
      return next.length > MAX_OUTPUT_BUFFER_BYTES
        ? next.slice(next.length - MAX_OUTPUT_BUFFER_BYTES)
        : next
    }

    const cleanup = (): void => {
      options.signal.removeEventListener('abort', onAbort)
      if (killTimer) {
        clearTimeout(killTimer)
        killTimer = null
      }
    }

    const onAbort = (): void => {
      if (settled) return
      try {
        child.kill('SIGTERM')
      } catch {
        // Ignore kill failures on already-exited processes.
      }
      killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL')
        } catch {
          // Ignore kill failures.
        }
      }, 2000)
    }

    options.signal.addEventListener('abort', onAbort, { once: true })

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout = appendCapped(stdout, chunk)
    })

    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = appendCapped(stderr, chunk)
    })

    child.on('error', (err) => {
      if (settled) return
      settled = true
      cleanup()
      reject(err)
    })

    child.on('close', (code) => {
      if (settled) return
      settled = true
      cleanup()
      if (options.signal.aborted) {
        reject(new Error('Download cancelled or timed out.'))
        return
      }
      resolve({ code, stdout, stderr })
    })
  })
}

function sanitizeFilenameBase(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\u0000-\u001F\u007F]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned.slice(0, 120) || 'party-track'
}

async function findAudioFilesRecursive(dir: string): Promise<Array<{ path: string; size: number }>> {
  const found: Array<{ path: string; size: number }> = []
  let entries: fs.Dirent[]
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true })
  } catch {
    return found
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      found.push(...(await findAudioFilesRecursive(fullPath)))
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase()
      if (!SUPPORTED_AUDIO_EXTENSIONS.has(ext)) continue
      try {
        const stat = await fs.promises.stat(fullPath)
        if (stat.isFile() && stat.size > 0) {
          found.push({ path: fullPath, size: stat.size })
        }
      } catch {
        // Ignore disappearing file.
      }
    }
  }
  return found
}

async function moveFileSafe(srcPath: string, destPath: string): Promise<void> {
  try {
    await fs.promises.rename(srcPath, destPath)
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code
    if (code !== 'EXDEV') {
      throw err
    }
    await fs.promises.copyFile(srcPath, destPath)
    await fs.promises.unlink(srcPath)
  }
}

async function resolveUniqueDestPath(downloadsDir: string, sourceFilePath: string): Promise<string> {
  const ext = path.extname(sourceFilePath).toLowerCase() || '.m4a'
  const base = sanitizeFilenameBase(path.basename(sourceFilePath, ext))
  let candidate = path.join(downloadsDir, `${base}${ext}`)
  let suffix = 2

  while (true) {
    try {
      await fs.promises.access(candidate, fs.constants.F_OK)
      candidate = path.join(downloadsDir, `${base}-${suffix}${ext}`)
      suffix++
    } catch {
      return candidate
    }
  }
}

function summarizeCliError(result: CommandRunnerResult): string {
  const text = (result.stderr || result.stdout || '').trim()
  if (!text) return `Exit code ${result.code ?? 'unknown'}`
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const tail = lines.slice(-2).join(' | ')
  return tail.slice(0, 240) || `Exit code ${result.code ?? 'unknown'}`
}

function normalizePathForCompare(target: string): string {
  const resolved = path.resolve(target)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

/**
 * Serialized downloader for Party Mode guest requests.
 * Stages downloads outside the scanned library folder and promotes completed audio files.
 */
export class PartyDownloader {
  readonly downloadsDir: string
  readonly stagingRootDir: string

  private readonly repos: Pick<Repositories, 'folders' | 'tracks'>
  private readonly scanner: Pick<FolderScanner, 'scanFolder'>
  private readonly emitTracksChanged: () => void
  private readonly getSettings: () => PartySettings
  private readonly getTools: () => PartyToolStatus | null
  private readonly runner: CommandRunner
  private readonly getDestination: () => { dir: string; folderName: string }
  private readonly requirePartySettingEnabled: boolean
  private readonly onFolderRegistered?: (folder: FolderRecord) => void
  private readonly onJobStart?: (requestId: string) => void

  private readonly queue: QueuedDownloadJob[] = []
  private activeJob: QueuedDownloadJob | null = null
  private processing = false

  constructor(deps: PartyDownloaderDeps) {
    this.downloadsDir = deps.downloadsDir ?? path.join(deps.userDataDir, 'party-downloads')
    this.stagingRootDir = deps.stagingRootDir ?? path.join(deps.userDataDir, 'party-staging')
    this.repos = deps.repos
    this.scanner = deps.scanner
    this.emitTracksChanged = deps.emitTracksChanged
    this.getSettings = deps.getSettings
    this.getTools = deps.getTools
    this.runner = deps.runner ?? defaultCommandRunner
    this.getDestination =
      deps.getDestination ?? (() => ({ dir: this.downloadsDir, folderName: PARTY_DOWNLOADS_FOLDER_NAME }))
    this.requirePartySettingEnabled = deps.requirePartySettingEnabled ?? true
    this.onFolderRegistered = deps.onFolderRegistered
    this.onJobStart = deps.onJobStart
  }

  enqueue(request: PartyGuestRequest): Promise<PartyDownloadResult> {
    return new Promise((resolve, reject) => {
      const job: QueuedDownloadJob = {
        request,
        controller: new AbortController(),
        resolve,
        reject
      }
      this.queue.push(job)
      void this.drainQueue()
    })
  }

  abortRequest(requestId: string): void {
    if (this.activeJob && this.activeJob.request.id === requestId) {
      this.activeJob.controller.abort()
    }

    for (let i = this.queue.length - 1; i >= 0; i--) {
      const queued = this.queue[i]
      if (queued.request.id === requestId) {
        this.queue.splice(i, 1)
        queued.controller.abort()
        queued.reject(new Error('Download cancelled.'))
      }
    }
  }

  abortAll(): void {
    if (this.activeJob) {
      this.activeJob.controller.abort()
    }
    while (this.queue.length > 0) {
      const job = this.queue.shift()!
      job.controller.abort()
      job.reject(new Error('Download cancelled.'))
    }
  }

  async getDownloadedFilesCount(): Promise<number> {
    const files = await findAudioFilesRecursive(this.downloadsDir)
    return files.length
  }

  async cleanDownloads(): Promise<void> {
    this.abortAll()

    await fs.promises
      .rm(this.stagingRootDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 })
      .catch(() => {})
    await fs.promises
      .rm(this.downloadsDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      .catch(() => {})

    const remaining = await this.getDownloadedFilesCount()
    if (remaining === 0) {
      const targetNorm = normalizePathForCompare(this.downloadsDir)
      const folders = this.repos.folders.list()
      for (const folder of folders) {
        if (normalizePathForCompare(folder.path) === targetNorm) {
          this.repos.folders.remove(folder.id)
        }
      }
    }

    this.emitTracksChanged()
  }

  private async drainQueue(): Promise<void> {
    if (this.processing) return
    this.processing = true

    try {
      while (this.queue.length > 0) {
        const job = this.queue.shift()!
        this.activeJob = job

        try {
          const result = await this.runWithTimeout(job)
          job.resolve(result)
        } catch (err) {
          job.reject(err instanceof Error ? err : new Error(String(err)))
        } finally {
          this.activeJob = null
        }
      }
    } finally {
      this.processing = false
    }
  }

  private async runWithTimeout(job: QueuedDownloadJob): Promise<PartyDownloadResult> {
    const timeoutController = new AbortController()
    const timer = setTimeout(() => {
      timeoutController.abort()
      job.controller.abort()
    }, DOWNLOAD_TIMEOUT_MS)

    const onExternalAbort = (): void => {
      timeoutController.abort()
    }
    job.controller.signal.addEventListener('abort', onExternalAbort, { once: true })

    try {
      return await this.executeJob(job.request, timeoutController.signal)
    } finally {
      clearTimeout(timer)
      job.controller.signal.removeEventListener('abort', onExternalAbort)
    }
  }

  private async executeJob(
    request: PartyGuestRequest,
    signal: AbortSignal
  ): Promise<PartyDownloadResult> {
    const settings = this.getSettings()
    if (this.requirePartySettingEnabled && !settings.allowMissingDownloads) {
      throw new Error('Downloading missing tracks is disabled in Party settings.')
    }

    this.onJobStart?.(request.id)

    const tools = this.getTools()
    const destination = this.getDestination()
    const targetDir = destination.dir || this.downloadsDir
    const targetFolderName = destination.folderName || PARTY_DOWNLOADS_FOLDER_NAME
    const safeReqId = request.id.replace(/[^A-Za-z0-9_-]/g, '_') || String(Date.now())
    const stagingDir = path.join(this.stagingRootDir, safeReqId)

    await fs.promises.rm(stagingDir, { recursive: true, force: true }).catch(() => {})
    await fs.promises.mkdir(stagingDir, { recursive: true })
    await fs.promises.mkdir(targetDir, { recursive: true })

    try {
      const env = getAugmentedToolEnv(tools)
      let toolUsed: DownloaderToolName

      if (request.source === 'youtube-url') {
        toolUsed = await this.downloadWithYtdlpOnly(request, stagingDir, env, tools, signal)
      } else if (request.source === 'spotify-url') {
        toolUsed = await this.downloadSpotifyWithFallback(request, stagingDir, env, tools, signal)
      } else if (request.source === 'missing-search') {
        toolUsed = await this.downloadSearchWithFallback(request, stagingDir, env, tools, signal)
      } else {
        throw new Error(`Unsupported download source: ${request.source}`)
      }

      if (signal.aborted) {
        throw new Error('Download cancelled.')
      }

      const candidates = await findAudioFilesRecursive(stagingDir)
      if (candidates.length === 0) {
        throw new Error('Downloader completed without producing a supported audio file.')
      }

      candidates.sort((a, b) => b.size - a.size)
      const bestFile = candidates[0]
      const destPath = await resolveUniqueDestPath(targetDir, bestFile.path)
      await moveFileSafe(bestFile.path, destPath)

      const folder = this.ensureDownloadsFolderRegistered(targetDir, targetFolderName)
      this.onFolderRegistered?.(folder)
      await this.scanner.scanFolder(folder)

      const track = this.findIndexedTrack(folder, destPath)
      if (!track) {
        throw new Error('Downloaded track could not be indexed in the library.')
      }

      this.emitTracksChanged()
      return { track, toolUsed }
    } finally {
      await fs.promises.rm(stagingDir, { recursive: true, force: true }).catch(() => {})
    }
  }

  private ensureDownloadsFolderRegistered(targetDir: string, folderName: string): FolderRecord {
    const targetNorm = normalizePathForCompare(targetDir)
    const existing = this.repos.folders
      .list()
      .find((folder) => normalizePathForCompare(folder.path) === targetNorm)
    if (existing) {
      if (!existing.isActive) {
        return this.repos.folders.add(existing.path, folderName)
      }
      return existing
    }
    return this.repos.folders.add(targetDir, folderName)
  }

  private findIndexedTrack(folder: FolderRecord, destPath: string): TrackRecord | null {
    const direct = this.repos.tracks.getByFilePath(destPath)
    if (direct && !direct.isMissing) {
      return direct
    }
    const targetNorm = normalizePathForCompare(destPath)
    const folderTracks = this.repos.tracks.query({ folderId: folder.id })
    return folderTracks.find((t) => normalizePathForCompare(t.filePath) === targetNorm) ?? direct
  }

  private async runYtdlp(
    target: string,
    stagingDir: string,
    env: NodeJS.ProcessEnv,
    tools: PartyToolStatus | null,
    signal: AbortSignal
  ): Promise<void> {
    if (!tools?.ytDlp.available || !tools.ytDlp.resolvedPath) {
      throw new Error('yt-dlp is not available on this system.')
    }
    const outputTemplate = path.join(stagingDir, '%(title).120B.%(ext)s')
    const args = buildYtdlpArgs(target, outputTemplate, Boolean(tools.ffmpeg.available))
    const result = await this.runner(tools.ytDlp.resolvedPath, args, {
      cwd: stagingDir,
      env,
      signal
    })
    if (result.code !== 0) {
      throw new Error(`yt-dlp failed: ${summarizeCliError(result)}`)
    }
  }

  private async runSpotdl(
    target: string,
    stagingDir: string,
    env: NodeJS.ProcessEnv,
    tools: PartyToolStatus | null,
    signal: AbortSignal
  ): Promise<void> {
    if (!tools?.spotdl.available || !tools.spotdl.resolvedPath) {
      throw new Error('spotdl is not available on this system.')
    }
    const args = buildSpotdlArgs(target, stagingDir, tools.ffmpeg.resolvedPath)
    const result = await this.runner(tools.spotdl.resolvedPath, args, {
      cwd: stagingDir,
      env,
      signal
    })
    if (result.code !== 0) {
      throw new Error(`spotdl failed: ${summarizeCliError(result)}`)
    }
  }

  private async downloadWithYtdlpOnly(
    request: PartyGuestRequest,
    stagingDir: string,
    env: NodeJS.ProcessEnv,
    tools: PartyToolStatus | null,
    signal: AbortSignal
  ): Promise<DownloaderToolName> {
    const parsed = request.externalUrl ? parsePartyExternalUrl(request.externalUrl) : null
    if (!parsed || parsed.provider !== 'youtube') {
      throw new Error('Invalid YouTube URL for download.')
    }
    await this.runYtdlp(parsed.normalizedUrl, stagingDir, env, tools, signal)
    return 'yt-dlp'
  }

  private async downloadSpotifyWithFallback(
    request: PartyGuestRequest,
    stagingDir: string,
    env: NodeJS.ProcessEnv,
    tools: PartyToolStatus | null,
    signal: AbortSignal
  ): Promise<DownloaderToolName> {
    const parsed = request.externalUrl ? parsePartyExternalUrl(request.externalUrl) : null
    if (!parsed || parsed.provider !== 'spotify') {
      throw new Error('Invalid Spotify URL for download.')
    }

    let spotdlError: Error | null = null
    if (tools?.spotdl.available && tools.spotdl.resolvedPath) {
      try {
        await this.runSpotdl(parsed.normalizedUrl, stagingDir, env, tools, signal)
        const files = await findAudioFilesRecursive(stagingDir)
        if (files.length > 0) {
          return 'spotdl'
        }
        spotdlError = new Error('spotdl exited without producing an audio file.')
      } catch (err) {
        if (signal.aborted) throw err
        spotdlError = err instanceof Error ? err : new Error(String(err))
      }
    }

    const fallbackQuery = buildFallbackSearchQuery(request.title, request.artist)
    if (!tools?.ytDlp.available || !tools.ytDlp.resolvedPath || !fallbackQuery) {
      throw spotdlError ?? new Error('Neither spotdl nor yt-dlp could download this Spotify track.')
    }

    try {
      await this.runYtdlp(`ytsearch1:${fallbackQuery}`, stagingDir, env, tools, signal)
      return 'yt-dlp'
    } catch (ytErr) {
      const ytMsg = ytErr instanceof Error ? ytErr.message : String(ytErr)
      throw new Error(
        spotdlError ? `${spotdlError.message}; fallback ${ytMsg}` : ytMsg
      )
    }
  }

  private async downloadSearchWithFallback(
    request: PartyGuestRequest,
    stagingDir: string,
    env: NodeJS.ProcessEnv,
    tools: PartyToolStatus | null,
    signal: AbortSignal
  ): Promise<DownloaderToolName> {
    const searchQuery = buildFallbackSearchQuery(request.title, request.artist)
    if (!searchQuery) {
      throw new Error('Empty song search query.')
    }

    let spotdlError: Error | null = null
    if (tools?.spotdl.available && tools.spotdl.resolvedPath) {
      try {
        await this.runSpotdl(searchQuery, stagingDir, env, tools, signal)
        const files = await findAudioFilesRecursive(stagingDir)
        if (files.length > 0) {
          return 'spotdl'
        }
        spotdlError = new Error('spotdl exited without producing an audio file.')
      } catch (err) {
        if (signal.aborted) throw err
        spotdlError = err instanceof Error ? err : new Error(String(err))
      }
    }

    if (!tools?.ytDlp.available || !tools.ytDlp.resolvedPath) {
      throw spotdlError ?? new Error('No downloader (spotdl or yt-dlp) is available on this system.')
    }

    try {
      await this.runYtdlp(`ytsearch1:${searchQuery}`, stagingDir, env, tools, signal)
      return 'yt-dlp'
    } catch (ytErr) {
      const ytMsg = ytErr instanceof Error ? ytErr.message : String(ytErr)
      throw new Error(
        spotdlError ? `${spotdlError.message}; fallback ${ytMsg}` : ytMsg
      )
    }
  }
}

function buildFallbackSearchQuery(titleRaw: string, artistRaw: string): string {
  const title = sanitizePlainText(titleRaw, 160)
  const artist = sanitizePlainText(artistRaw, 120)
  const ignoreArtist =
    !artist ||
    artist === 'Spotify' ||
    artist === 'YouTube' ||
    artist === 'External Search' ||
    artist === 'Unknown Artist'

  if (!title) return ignoreArtist ? '' : artist
  return ignoreArtist ? title : `${artist} - ${title}`
}
