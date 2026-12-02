import fs from 'node:fs'
import path from 'node:path'
import type { AppUpdater, ProgressInfo, UpdateInfo } from 'electron-updater'
import type { UpdateState } from '../../shared/types'

export const GITHUB_REPO_OWNER = 'davide108'
export const GITHUB_REPO_NAME = 'pulsedeck'
export const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`
const GITHUB_LATEST_API_URL = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`
const FETCH_TIMEOUT_MS = 10_000

export type LinuxPackageType = 'appimage' | 'deb' | 'rpm' | 'pacman'

const LINUX_ELEVATION_TOOLS = ['gksudo', 'kdesudo', 'pkexec', 'beesu'] as const
const LINUX_DEB_PACKAGE_MANAGERS = ['dpkg', 'apt'] as const
const LINUX_RPM_PACKAGE_MANAGERS = ['zypper', 'dnf', 'yum', 'rpm'] as const

interface GitHubReleaseAsset {
  name?: string
  browser_download_url?: string
}

interface GitHubLatestReleasePayload {
  tag_name?: string
  name?: string
  published_at?: string
  body?: string
  html_url?: string
  assets?: GitHubReleaseAsset[]
}

/**
 * Strips leading "v" and parses a semver string into numeric parts + optional prerelease tag.
 */
function parseSemver(version: string): { major: number; minor: number; patch: number; pre: string } {
  const cleaned = version.trim().replace(/^v/i, '')
  const [core, ...preParts] = cleaned.split('-')
  const [maj = '0', min = '0', pat = '0'] = core.split('.')
  return {
    major: Number.parseInt(maj, 10) || 0,
    minor: Number.parseInt(min, 10) || 0,
    patch: Number.parseInt(pat, 10) || 0,
    pre: preParts.join('-').trim()
  }
}

/**
 * Compares two semver strings. Returns >0 if a > b, <0 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a)
  const pb = parseSemver(b)

  if (pa.major !== pb.major) return pa.major - pb.major
  if (pa.minor !== pb.minor) return pa.minor - pb.minor
  if (pa.patch !== pb.patch) return pa.patch - pb.patch

  if (!pa.pre && !pb.pre) return 0
  if (!pa.pre && pb.pre) return 1
  if (pa.pre && !pb.pre) return -1
  return pa.pre.localeCompare(pb.pre)
}

/**
 * Normalizes electron-updater release notes (string, ReleaseNoteInfo[], or null) into plain text.
 */
export function formatReleaseNotes(raw: unknown): string | null {
  if (!raw) return null
  if (typeof raw === 'string') {
    const stripped = raw
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n\n')
      .replace(/<[^>]+>/g, '')
      .trim()
    return stripped.length > 0 ? stripped : null
  }
  if (Array.isArray(raw)) {
    const joined = raw
      .map((entry) => {
        if (typeof entry === 'string') return entry
        if (entry && typeof entry === 'object' && 'note' in entry && typeof entry.note === 'string') {
          const ver = 'version' in entry && typeof entry.version === 'string' ? `v${entry.version}\n` : ''
          return `${ver}${entry.note}`
        }
        return ''
      })
      .filter(Boolean)
      .join('\n\n')
      .trim()
    return joined.length > 0 ? formatReleaseNotes(joined) : null
  }
  return null
}

/**
 * Checks whether an executable exists on an absolute PATH directory without spawning a shell.
 */
export function hasExecutableInPath(command: string, envPath = process.env.PATH ?? ''): boolean {
  if (!command || command.includes('/') || command.includes('\0')) return false
  for (const dir of envPath.split(path.delimiter)) {
    if (!dir || !path.isAbsolute(dir)) continue
    const candidate = path.join(dir, command)
    try {
      const stat = fs.statSync(candidate)
      if (!stat.isFile()) continue
      fs.accessSync(candidate, fs.constants.X_OK)
      return true
    } catch {
      // Continue searching PATH
    }
  }
  return false
}

/**
 * Detects the Linux packaging format matching electron-updater's own runtime detection:
 * APPIMAGE env var for AppImage builds, or `resources/package-type` written by electron-builder.
 */
export function detectLinuxPackageType(options?: {
  isAppImage?: boolean
  resourcesPath?: string | null
}): LinuxPackageType | null {
  if (options?.isAppImage === true) return 'appimage'
  if (options?.isAppImage === undefined && Boolean(process.env.APPIMAGE)) return 'appimage'

  const resourcesPath =
    options?.resourcesPath !== undefined ? options.resourcesPath : process.resourcesPath
  if (!resourcesPath) return null

  try {
    const packageTypePath = path.join(resourcesPath, 'package-type')
    if (!fs.existsSync(packageTypePath)) return null
    const raw = fs.readFileSync(packageTypePath, 'utf8').trim().toLowerCase()
    if (raw === 'deb' || raw === 'rpm' || raw === 'pacman') {
      return raw
    }
  } catch {
    // Ignore unreadable package-type marker
  }

  return null
}

/**
 * Returns whether electron-updater can perform an in-app install for the detected Linux package type.
 */
export function canAutoInstallLinuxPackage(
  packageType: LinuxPackageType | null,
  deps: {
    hasCommand?: (cmd: string) => boolean
    isRoot?: boolean
  } = {}
): boolean {
  if (packageType === 'appimage') return true
  if (packageType !== 'deb' && packageType !== 'rpm') return false

  const hasCommand = deps.hasCommand ?? ((cmd: string) => hasExecutableInPath(cmd))
  const isRoot = deps.isRoot ?? (typeof process.getuid === 'function' && process.getuid() === 0)

  const hasElevation = isRoot || LINUX_ELEVATION_TOOLS.some((tool) => hasCommand(tool))
  if (!hasElevation) return false

  if (packageType === 'deb') {
    return LINUX_DEB_PACKAGE_MANAGERS.some((pm) => hasCommand(pm))
  }
  return LINUX_RPM_PACKAGE_MANAGERS.some((pm) => hasCommand(pm))
}

function formatUpdateInstallError(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : ''
  if (/pkexec.*exited with code (126|127)/i.test(raw)) {
    return 'Administrator authentication was cancelled. Click Restart & Install to try again.'
  }
  return raw || 'Failed to install update.'
}

/**
 * Picks the best GitHub Release URL or matching platform asset URL for manual downloads.
 */
export function pickReleaseDownloadUrl(
  assets: GitHubReleaseAsset[] | undefined,
  platform: NodeJS.Platform,
  arch: string,
  fallbackUrl: string,
  preferredLinuxPackageType?: LinuxPackageType | null
): string {
  if (!Array.isArray(assets) || assets.length === 0) return fallbackUrl

  if (platform === 'darwin') {
    const archTag = arch === 'arm64' ? 'arm64' : 'x64'
    const dmg = assets.find(
      (a) => typeof a.name === 'string' && a.name.endsWith('.dmg') && a.name.includes(archTag)
    )
    if (dmg?.browser_download_url) return dmg.browser_download_url
  } else if (platform === 'win32') {
    const setup = assets.find(
      (a) =>
        typeof a.name === 'string' &&
        a.name.endsWith('.exe') &&
        a.name.toLowerCase().includes('setup')
    )
    if (setup?.browser_download_url) return setup.browser_download_url
  } else if (platform === 'linux') {
    const validAssets = assets.filter(
      (a): a is { name: string; browser_download_url: string } =>
        typeof a.name === 'string' &&
        typeof a.browser_download_url === 'string' &&
        a.browser_download_url.length > 0
    )

    const isArm64 = arch === 'arm64'
    const archTokens = isArm64 ? ['arm64', 'aarch64'] : ['x86_64', 'x64', 'amd64']
    const matchesArch = (name: string): boolean => {
      const lower = name.toLowerCase()
      return archTokens.some((token) => lower.includes(token))
    }

    const pickByExt = (ext: string): { name: string; browser_download_url: string } | undefined => {
      const candidates = validAssets.filter((a) => a.name.toLowerCase().endsWith(ext))
      return (
        candidates.find((a) => matchesArch(a.name)) ??
        (!isArm64 ? candidates.find((a) => !/arm64|aarch64/i.test(a.name)) : undefined)
      )
    }

    const extensionOrder =
      preferredLinuxPackageType === 'deb'
        ? ['.deb', '.appimage', '.rpm']
        : preferredLinuxPackageType === 'rpm'
          ? ['.rpm', '.appimage', '.deb']
          : ['.appimage', '.deb', '.rpm']

    for (const ext of extensionOrder) {
      const match = pickByExt(ext)
      if (match) return match.browser_download_url
    }
  }

  return fallbackUrl
}

/**
 * Extracts `autoUpdater` from either direct ESM named exports or CJS-interop `default` exports.
 */
export function resolveAutoUpdaterFromModule(mod: unknown): AppUpdater {
  if (mod && typeof mod === 'object') {
    const record = mod as {
      autoUpdater?: AppUpdater
      default?: { autoUpdater?: AppUpdater }
    }
    const candidate = record.autoUpdater ?? record.default?.autoUpdater
    if (candidate) {
      return candidate
    }
  }
  throw new Error('Failed to load electron-updater autoUpdater instance.')
}

export interface UpdateServiceOptions {
  currentVersion: string
  isPackaged: boolean
  platform?: NodeJS.Platform
  arch?: string
  isPortable?: boolean
  isAppImage?: boolean
  linuxPackageType?: LinuxPackageType | null
  resourcesPath?: string | null
  hasCommand?: (cmd: string) => boolean
  isRoot?: boolean
  beforeQuitAndInstall?: () => void
  onQuitAndInstallFailed?: () => void
  onStateChange?: (state: UpdateState) => void
  openExternal?: (url: string) => Promise<void> | void
  fetchFn?: typeof fetch
  loadAutoUpdater?: () => Promise<AppUpdater>
}

export interface UpdateService {
  getState: () => UpdateState
  checkForUpdates: () => Promise<UpdateState>
  downloadUpdate: () => Promise<UpdateState>
  quitAndInstall: () => Promise<void>
  openReleasePage: () => Promise<void>
}

export function createUpdateService(options: UpdateServiceOptions): UpdateService {
  const platform = options.platform ?? process.platform
  const arch = options.arch ?? process.arch
  const isPortable = options.isPortable ?? Boolean(process.env.PORTABLE_EXECUTABLE_FILE)
  const resourcesPath =
    options.resourcesPath !== undefined ? options.resourcesPath : process.resourcesPath
  const linuxPackageType: LinuxPackageType | null =
    platform !== 'linux'
      ? null
      : options.linuxPackageType !== undefined
        ? options.linuxPackageType
        : options.isAppImage === false
          ? null
          : detectLinuxPackageType({
              isAppImage: options.isAppImage,
              resourcesPath
            })
  const hasLinuxUpdateConfig =
    options.linuxPackageType !== undefined ||
    linuxPackageType === 'appimage' ||
    Boolean(resourcesPath && fs.existsSync(path.join(resourcesPath, 'app-update.yml')))
  const fetchFn = options.fetchFn ?? globalThis.fetch
  const openExternal = options.openExternal ?? (() => undefined)

  // In-app install is supported on packaged Windows NSIS installs and Linux AppImage/.deb/.rpm builds
  // (when the matching package manager + elevation tool are available). Unsigned macOS apps cannot pass
  // Squirrel.Mac signature verification, and portable/unpacked/dev builds fall back to GitHub Releases.
  const canAutoInstall =
    options.isPackaged &&
    ((platform === 'win32' && !isPortable) ||
      (platform === 'linux' &&
        hasLinuxUpdateConfig &&
        canAutoInstallLinuxPackage(linuxPackageType, {
          hasCommand: options.hasCommand,
          isRoot: options.isRoot
        })))

  let state: UpdateState = {
    status: 'idle',
    currentVersion: options.currentVersion,
    latestVersion: null,
    releaseName: null,
    releaseDate: null,
    releaseNotes: null,
    releaseUrl: GITHUB_RELEASES_URL,
    downloadPercent: 0,
    bytesPerSecond: 0,
    transferredBytes: 0,
    totalBytes: 0,
    canAutoInstall,
    checkedAt: null,
    error: null
  }

  let updaterInstance: AppUpdater | null = null
  let updaterInitialized = false
  let isInstallingUpdate = false
  let installAttemptFailed = false

  function updateState(patch: Partial<UpdateState>): UpdateState {
    state = { ...state, ...patch }
    options.onStateChange?.(state)
    return state
  }

  async function ensureAutoUpdater(): Promise<AppUpdater> {
    if (updaterInstance && updaterInitialized) {
      return updaterInstance
    }

    const loader =
      options.loadAutoUpdater ??
      (async () => {
        const mod = await import('electron-updater')
        return resolveAutoUpdaterFromModule(mod)
      })

    const updater = await loader()
    const requiresElevatedInstall =
      platform === 'linux' && (linuxPackageType === 'deb' || linuxPackageType === 'rpm')
    updater.autoDownload = false
    updater.autoRunAppAfterInstall = true
    updater.autoInstallOnAppQuit = !requiresElevatedInstall
    updater.allowPrerelease = false

    if (!updaterInitialized) {
      updaterInitialized = true

      updater.on('checking-for-update', () => {
        updateState({
          status: 'checking',
          error: null
        })
      })

      updater.on('update-available', (info: UpdateInfo) => {
        const version = info.version.replace(/^v/i, '')
        updateState({
          status: 'available',
          latestVersion: version,
          releaseName: info.releaseName || `PulseDeck v${version}`,
          releaseDate: info.releaseDate || null,
          releaseNotes: formatReleaseNotes(info.releaseNotes),
          releaseUrl: `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/tag/v${version}`,
          downloadPercent: 0,
          bytesPerSecond: 0,
          transferredBytes: 0,
          totalBytes: 0,
          checkedAt: Date.now(),
          error: null
        })
      })

      updater.on('update-not-available', (info: UpdateInfo) => {
        const version = info?.version ? info.version.replace(/^v/i, '') : options.currentVersion
        updateState({
          status: 'not-available',
          latestVersion: version,
          releaseName: info?.releaseName || null,
          releaseDate: info?.releaseDate || null,
          releaseNotes: null,
          downloadPercent: 0,
          bytesPerSecond: 0,
          transferredBytes: 0,
          totalBytes: 0,
          checkedAt: Date.now(),
          error: null
        })
      })

      updater.on('download-progress', (progress: ProgressInfo) => {
        updateState({
          status: 'downloading',
          downloadPercent: Math.max(0, Math.min(100, progress.percent)),
          bytesPerSecond: progress.bytesPerSecond || 0,
          transferredBytes: progress.transferred || 0,
          totalBytes: progress.total || 0,
          error: null
        })
      })

      updater.on('update-downloaded', (info: UpdateInfo) => {
        const version = info.version.replace(/^v/i, '')
        updateState({
          status: 'downloaded',
          latestVersion: version,
          releaseName: info.releaseName || state.releaseName || `PulseDeck v${version}`,
          releaseDate: info.releaseDate || state.releaseDate,
          releaseNotes: formatReleaseNotes(info.releaseNotes) ?? state.releaseNotes,
          downloadPercent: 100,
          bytesPerSecond: 0,
          error: null
        })
      })

      updater.on('error', (err: Error) => {
        if (isInstallingUpdate) {
          installAttemptFailed = true
          updateState({
            status: 'downloaded',
            bytesPerSecond: 0,
            error: formatUpdateInstallError(err)
          })
          return
        }
        updateState({
          status: 'error',
          bytesPerSecond: 0,
          checkedAt: Date.now(),
          error: err?.message || 'Failed to check for updates.'
        })
      })
    }

    updaterInstance = updater
    return updater
  }

  async function checkViaGitHubApi(): Promise<UpdateState> {
    updateState({
      status: 'checking',
      error: null
    })

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)

    try {
      const response = await fetchFn(GITHUB_LATEST_API_URL, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `PulseDeck/${options.currentVersion}`
        },
        signal: controller.signal
      })

      if (!response.ok) {
        throw new Error(`GitHub API responded with HTTP ${response.status}`)
      }

      const payload = (await response.json()) as GitHubLatestReleasePayload
      const rawTag = payload.tag_name?.trim()
      if (!rawTag) {
        throw new Error('Latest GitHub release is missing a version tag.')
      }

      const latestVersion = rawTag.replace(/^v/i, '')
      const releasePageUrl = payload.html_url || GITHUB_RELEASES_URL
      const downloadUrl = pickReleaseDownloadUrl(
        payload.assets,
        platform,
        arch,
        releasePageUrl,
        linuxPackageType
      )
      const isNewer = compareSemver(latestVersion, options.currentVersion) > 0

      if (isNewer) {
        return updateState({
          status: 'available',
          latestVersion,
          releaseName: payload.name?.trim() || `PulseDeck v${latestVersion}`,
          releaseDate: payload.published_at || null,
          releaseNotes: formatReleaseNotes(payload.body),
          releaseUrl: downloadUrl,
          downloadPercent: 0,
          bytesPerSecond: 0,
          transferredBytes: 0,
          totalBytes: 0,
          checkedAt: Date.now(),
          error: null
        })
      }

      return updateState({
        status: 'not-available',
        latestVersion,
        releaseName: payload.name?.trim() || null,
        releaseDate: payload.published_at || null,
        releaseNotes: null,
        releaseUrl: releasePageUrl,
        downloadPercent: 0,
        bytesPerSecond: 0,
        transferredBytes: 0,
        totalBytes: 0,
        checkedAt: Date.now(),
        error: null
      })
    } catch (err) {
      const message =
        err instanceof Error && err.name === 'AbortError'
          ? 'Update check timed out. Please check your internet connection.'
          : err instanceof Error
            ? err.message
            : 'Unable to reach GitHub Releases.'

      return updateState({
        status: 'error',
        checkedAt: Date.now(),
        error: message
      })
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    getState(): UpdateState {
      return state
    },

    async checkForUpdates(): Promise<UpdateState> {
      if (state.status === 'checking' || state.status === 'downloading') {
        return state
      }

      if (!canAutoInstall) {
        return checkViaGitHubApi()
      }

      updateState({
        status: 'checking',
        error: null
      })

      try {
        const updater = await ensureAutoUpdater()
        await updater.checkForUpdates()
        return state
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to check for updates.'
        return updateState({
          status: 'error',
          checkedAt: Date.now(),
          error: message
        })
      }
    },

    async downloadUpdate(): Promise<UpdateState> {
      if (state.status === 'downloading' || state.status === 'downloaded') {
        return state
      }

      if (!canAutoInstall) {
        await openExternal(state.releaseUrl || GITHUB_RELEASES_URL)
        return state
      }

      updateState({
        status: 'downloading',
        downloadPercent: 0,
        bytesPerSecond: 0,
        transferredBytes: 0,
        totalBytes: 0,
        error: null
      })

      try {
        const updater = await ensureAutoUpdater()
        await updater.downloadUpdate()
        return state
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to download update.'
        return updateState({
          status: 'error',
          bytesPerSecond: 0,
          error: message
        })
      }
    },

    async quitAndInstall(): Promise<void> {
      if (!canAutoInstall) {
        await openExternal(state.releaseUrl || GITHUB_RELEASES_URL)
        return
      }
      const updater = await ensureAutoUpdater()
      if (state.error) {
        updateState({ error: null })
      }
      isInstallingUpdate = true
      installAttemptFailed = false
      options.beforeQuitAndInstall?.()
      try {
        updater.quitAndInstall(false, true)
      } catch (err) {
        installAttemptFailed = true
        updateState({
          status: 'downloaded',
          bytesPerSecond: 0,
          error: formatUpdateInstallError(err)
        })
      } finally {
        isInstallingUpdate = false
        if (installAttemptFailed) {
          options.onQuitAndInstallFailed?.()
        }
      }
    },

    async openReleasePage(): Promise<void> {
      await openExternal(state.releaseUrl || GITHUB_RELEASES_URL)
    }
  }
}
