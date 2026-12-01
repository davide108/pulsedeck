import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import type { PartySettings, PartyToolStatus, ToolBinaryInfo } from '../../shared/types'

const execFileAsync = promisify(execFile)
const TOOL_CHECK_TIMEOUT_MS = 5000

async function collectWindowsPythonScriptDirs(): Promise<string[]> {
  const dirs: string[] = []
  const roots = [
    process.env.APPDATA ? path.join(process.env.APPDATA, 'Python') : null,
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Python') : null
  ].filter((p): p is string => Boolean(p))

  for (const root of roots) {
    try {
      const entries = await fs.promises.readdir(root, { withFileTypes: true })
      for (const entry of entries) {
        if (entry.isDirectory() && /^Python3\d*$/i.test(entry.name)) {
          dirs.push(path.join(root, entry.name, 'Scripts'))
        }
      }
    } catch {
      // Directory does not exist.
    }
  }
  return dirs
}

async function collectSearchDirs(): Promise<string[]> {
  const rawDirs: string[] = []
  const pathEnv = process.env.PATH ?? process.env.Path ?? ''
  for (const segment of pathEnv.split(path.delimiter)) {
    const trimmed = segment.trim()
    if (trimmed) rawDirs.push(trimmed)
  }

  if (process.platform === 'win32') {
    if (process.env.LOCALAPPDATA) {
      rawDirs.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'))
    }
    if (process.env.USERPROFILE) {
      rawDirs.push(path.join(process.env.USERPROFILE, '.local', 'bin'))
      rawDirs.push(path.join(process.env.USERPROFILE, 'scoop', 'shims'))
    }
    const pythonScripts = await collectWindowsPythonScriptDirs()
    rawDirs.push(...pythonScripts)
  } else {
    rawDirs.push('/opt/homebrew/bin', '/usr/local/bin', '/usr/bin')
    const home = os.homedir()
    if (home) {
      rawDirs.push(path.join(home, '.local', 'bin'))
    }
  }

  const seen = new Set<string>()
  const unique: string[] = []
  for (const dir of rawDirs) {
    const key = process.platform === 'win32' ? dir.toLowerCase() : dir
    if (!seen.has(key)) {
      seen.add(key)
      unique.push(dir)
    }
  }
  return unique
}

async function isRegularFile(filePath: string): Promise<boolean> {
  try {
    const stat = await fs.promises.stat(filePath)
    return stat.isFile()
  } catch {
    return false
  }
}

function extractFirstLineVersion(stdout: string, stderr: string): string | null {
  const combined = `${stdout}\n${stderr}`
  for (const rawLine of combined.split(/\r?\n/)) {
    const clean = rawLine.trim()
    if (clean) {
      return clean.slice(0, 120)
    }
  }
  return null
}

async function probeBinaryCandidate(
  candidate: string,
  versionFlag: string
): Promise<ToolBinaryInfo | null> {
  try {
    const { stdout, stderr } = await execFileAsync(candidate, [versionFlag], {
      shell: false,
      windowsHide: true,
      timeout: TOOL_CHECK_TIMEOUT_MS
    })
    return {
      available: true,
      resolvedPath: candidate,
      version: extractFirstLineVersion(stdout ?? '', stderr ?? '')
    }
  } catch {
    return null
  }
}

async function detectSingleTool(
  customOverride: string,
  baseNames: string[],
  versionFlag: string,
  searchDirs: string[]
): Promise<ToolBinaryInfo> {
  const candidates: string[] = []
  const seen = new Set<string>()

  const pushCandidate = (candidate: string): void => {
    const key = process.platform === 'win32' ? candidate.toLowerCase() : candidate
    if (!seen.has(key)) {
      seen.add(key)
      candidates.push(candidate)
    }
  }

  const trimmedOverride = customOverride.trim()
  if (trimmedOverride) {
    pushCandidate(trimmedOverride)
  }

  for (const dir of searchDirs) {
    for (const exe of baseNames) {
      pushCandidate(path.join(dir, exe))
    }
  }

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i]
    const isCustomBareName =
      i === 0 &&
      trimmedOverride !== '' &&
      !trimmedOverride.includes('/') &&
      !trimmedOverride.includes('\\')

    if (!isCustomBareName && !(await isRegularFile(candidate))) {
      continue
    }

    const result = await probeBinaryCandidate(candidate, versionFlag)
    if (result) {
      return result
    }
  }

  return {
    available: false,
    resolvedPath: null,
    version: null
  }
}

/**
 * Probes for spotdl, yt-dlp, and ffmpeg across custom override paths, PATH,
 * and common user/package-manager binary directories.
 */
export async function detectPartyTools(
  settings: Pick<PartySettings, 'spotdlPath' | 'ytDlpPath' | 'ffmpegPath'>
): Promise<PartyToolStatus> {
  const isWin = process.platform === 'win32'
  const searchDirs = await collectSearchDirs()

  const spotdlNames = isWin ? ['spotdl.exe', 'spotdl'] : ['spotdl']
  const ytDlpNames = isWin ? ['yt-dlp.exe', 'yt-dlp'] : ['yt-dlp']
  const ffmpegNames = isWin ? ['ffmpeg.exe', 'ffmpeg'] : ['ffmpeg']

  const [spotdl, ytDlp, ffmpeg] = await Promise.all([
    detectSingleTool(settings.spotdlPath ?? '', spotdlNames, '--version', searchDirs),
    detectSingleTool(settings.ytDlpPath ?? '', ytDlpNames, '--version', searchDirs),
    detectSingleTool(settings.ffmpegPath ?? '', ffmpegNames, '-version', searchDirs)
  ])

  return {
    checkedAt: Date.now(),
    platform: process.platform,
    spotdl,
    ytDlp,
    ffmpeg
  }
}

/**
 * Returns an environment object whose PATH includes directories of detected Party tools
 * and common platform package-manager directories so subprocesses find ffmpeg reliably.
 */
export function getAugmentedToolEnv(tools?: PartyToolStatus | null): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  const currentPathKey =
    Object.keys(env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH'
  const existingEntries = (env[currentPathKey] ?? '')
    .split(path.delimiter)
    .map((s) => s.trim())
    .filter(Boolean)

  const extraDirs: string[] = []
  if (tools?.ffmpeg.resolvedPath) extraDirs.push(path.dirname(tools.ffmpeg.resolvedPath))
  if (tools?.ytDlp.resolvedPath) extraDirs.push(path.dirname(tools.ytDlp.resolvedPath))
  if (tools?.spotdl.resolvedPath) extraDirs.push(path.dirname(tools.spotdl.resolvedPath))

  if (process.platform === 'win32') {
    if (env.LOCALAPPDATA) {
      extraDirs.push(path.join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'))
    }
    if (env.USERPROFILE) {
      extraDirs.push(path.join(env.USERPROFILE, '.local', 'bin'))
      extraDirs.push(path.join(env.USERPROFILE, 'scoop', 'shims'))
    }
  } else {
    extraDirs.push('/opt/homebrew/bin', '/usr/local/bin')
    const home = os.homedir()
    if (home) {
      extraDirs.push(path.join(home, '.local', 'bin'))
    }
  }

  const seen = new Set<string>()
  const merged: string[] = []
  for (const dir of [...extraDirs, ...existingEntries]) {
    if (!dir) continue
    const key = process.platform === 'win32' ? dir.toLowerCase() : dir
    if (!seen.has(key)) {
      seen.add(key)
      merged.push(dir)
    }
  }

  const joined = merged.join(path.delimiter)
  if (currentPathKey !== 'PATH') {
    delete env[currentPathKey]
  }
  env.PATH = joined
  return env
}
