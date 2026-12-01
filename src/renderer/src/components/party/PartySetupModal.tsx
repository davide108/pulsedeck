import { useEffect, useState } from 'react'
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  RefreshCw,
  Terminal,
  Wrench,
  X
} from 'lucide-react'
import { usePartyStore } from '@/store/usePartyStore'
import { DEFAULT_PARTY_SETTINGS, type ToolBinaryInfo } from '@shared/types'

type OsTab = 'windows' | 'macos' | 'linux'

function getDefaultOsTab(): OsTab {
  if (typeof window === 'undefined') return 'windows'
  const platform = window.api?.platform
  if (platform === 'darwin') return 'macos'
  if (platform === 'linux') return 'linux'
  return 'windows'
}

const OS_COMMANDS: Record<OsTab, Array<{ label: string; command: string }>> = {
  windows: [
    {
      label: 'yt-dlp & ffmpeg (winget)',
      command: 'winget install yt-dlp.yt-dlp Gyan.FFmpeg'
    },
    {
      label: 'spotdl (pipx / pip)',
      command: 'pipx install spotdl'
    },
    {
      label: 'Alternative Python pip install',
      command: 'pip install -U spotdl yt-dlp'
    }
  ],
  macos: [
    {
      label: 'Install all via Homebrew',
      command: 'brew install yt-dlp ffmpeg spotdl'
    }
  ],
  linux: [
    {
      label: 'spotdl & yt-dlp (pipx)',
      command: 'pipx install spotdl yt-dlp'
    },
    {
      label: 'ffmpeg (apt)',
      command: 'sudo apt install ffmpeg'
    }
  ]
}

const TOOL_ROWS: Array<{
  key: 'spotdl' | 'ytDlp' | 'ffmpeg'
  name: string
  description: string
}> = [
  {
    key: 'spotdl',
    name: 'spotdl',
    description: 'Spotify links & text search fallback downloads'
  },
  {
    key: 'ytDlp',
    name: 'yt-dlp',
    description: 'YouTube links & audio extraction'
  },
  {
    key: 'ffmpeg',
    name: 'ffmpeg',
    description: 'High-quality .m4a transcoding & artwork embedding'
  }
]

function ToolStatusCard({
  name,
  description,
  info
}: {
  name: string
  description: string
  info?: ToolBinaryInfo
}) {
  const available = Boolean(info?.available)
  return (
    <div
      className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${
        available
          ? 'border-emerald-400/25 bg-emerald-500/10'
          : 'border-amber-400/25 bg-amber-500/10'
      }`}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs font-bold text-white">{name}</span>
          {info?.resolvedPath && available && (
            <span
              className="truncate text-[11px] font-mono text-slate-400"
              title={info.resolvedPath}
            >
              {info.resolvedPath}
            </span>
          )}
        </div>
        <p className="mt-0.5 text-[11px] text-slate-400">{description}</p>
      </div>

      {available ? (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-200">
          <CheckCircle2 className="h-3 w-3" />
          Detected{info?.version ? ` · ${info.version}` : ''}
        </span>
      ) : (
        <span className="inline-flex shrink-0 items-center rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200">
          Optional / Missing
        </span>
      )}
    </div>
  )
}

export function PartySetupModal() {
  const setupModalOpen = usePartyStore((s) => s.setupModalOpen)
  const pendingStartAfterSetup = usePartyStore((s) => s.pendingStartAfterSetup)
  const isStarting = usePartyStore((s) => s.isStarting)
  const session = usePartyStore((s) => s.session)
  const checkTools = usePartyStore((s) => s.checkTools)
  const updatePartySettings = usePartyStore((s) => s.updatePartySettings)
  const chooseLocalOnlyAndMaybeStart = usePartyStore(
    (s) => s.chooseLocalOnlyAndMaybeStart
  )
  const dismissSetupAndContinueStart = usePartyStore(
    (s) => s.dismissSetupAndContinueStart
  )
  const closeSetupModal = usePartyStore((s) => s.closeSetupModal)

  const [osTab, setOsTab] = useState<OsTab>(getDefaultOsTab)
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null)
  const [customPathsOpen, setCustomPathsOpen] = useState(false)
  const [isRechecking, setIsRechecking] = useState(false)

  const settings = session?.settings ?? DEFAULT_PARTY_SETTINGS
  const [spotdlPath, setSpotdlPath] = useState(settings.spotdlPath)
  const [ytDlpPath, setYtDlpPath] = useState(settings.ytDlpPath)
  const [ffmpegPath, setFfmpegPath] = useState(settings.ffmpegPath)

  useEffect(() => {
    if (!setupModalOpen) return
    setSpotdlPath(settings.spotdlPath)
    setYtDlpPath(settings.ytDlpPath)
    setFfmpegPath(settings.ffmpegPath)
  }, [setupModalOpen, settings.spotdlPath, settings.ytDlpPath, settings.ffmpegPath])

  useEffect(() => {
    if (!setupModalOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeSetupModal()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [setupModalOpen, closeSetupModal])

  if (!setupModalOpen) return null

  const tools = session?.tools ?? null

  const handleCopyCommand = async (command: string) => {
    try {
      await navigator.clipboard.writeText(command)
      setCopiedCmd(command)
      setTimeout(() => {
        setCopiedCmd((curr) => (curr === command ? null : curr))
      }, 1600)
    } catch {
      // Ignore clipboard failures
    }
  }

  const handleRecheck = async () => {
    setIsRechecking(true)
    try {
      const nextSpotdl = spotdlPath.trim()
      const nextYtDlp = ytDlpPath.trim()
      const nextFfmpeg = ffmpegPath.trim()
      if (
        nextSpotdl !== settings.spotdlPath ||
        nextYtDlp !== settings.ytDlpPath ||
        nextFfmpeg !== settings.ffmpegPath
      ) {
        await updatePartySettings({
          spotdlPath: nextSpotdl,
          ytDlpPath: nextYtDlp,
          ffmpegPath: nextFfmpeg
        })
      }
      await checkTools()
    } finally {
      setIsRechecking(false)
    }
  }

  const handleSaveCustomPaths = async () => {
    setIsRechecking(true)
    try {
      await updatePartySettings({
        spotdlPath: spotdlPath.trim(),
        ytDlpPath: ytDlpPath.trim(),
        ffmpegPath: ffmpegPath.trim()
      })
      await checkTools()
    } finally {
      setIsRechecking(false)
    }
  }

  const anyBusy = isRechecking || isStarting

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="party-setup-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          closeSetupModal()
        }
      }}
    >
      <div className="glass-panel flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0e1220] text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/10 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-accent/35 bg-accent/15 text-accentGlow">
              <Wrench className="h-4 w-4" />
            </div>
            <div>
              <h2 id="party-setup-title" className="text-sm font-bold text-white">
                Optional Request Downloads Setup
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Party Mode works out of the box with your local library. Install these optional CLI
                tools to fulfill missing song, Spotify, or YouTube requests.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeSetupModal}
            aria-label="Close setup modal"
            className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Detected Tool Cards */}
          <div className="space-y-2">
            {TOOL_ROWS.map((row) => (
              <ToolStatusCard
                key={row.key}
                name={row.name}
                description={row.description}
                info={tools?.[row.key]}
              />
            ))}
          </div>

          {/* OS Install Commands */}
          <div className="rounded-xl border border-white/10 bg-black/25 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                <Terminal className="h-3.5 w-3.5 text-accentGlow" />
                Install Commands
              </div>
              <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-black/35 p-0.5">
                {(
                  [
                    { id: 'windows', label: 'Windows' },
                    { id: 'macos', label: 'macOS' },
                    { id: 'linux', label: 'Linux' }
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setOsTab(tab.id)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                      osTab === tab.id
                        ? 'bg-accent text-white shadow-glow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              {OS_COMMANDS[osTab].map((item) => {
                const isCopied = copiedCmd === item.command
                return (
                  <div key={item.command} className="space-y-1">
                    <div className="text-[11px] text-slate-400">{item.label}</div>
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#080b14] px-3 py-2">
                      <code className="truncate font-mono text-xs text-sky-200">
                        {item.command}
                      </code>
                      <button
                        type="button"
                        onClick={() => void handleCopyCommand(item.command)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-white/15"
                      >
                        {isCopied ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-300" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            Copy
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Expandable Custom Binary Paths */}
          <div className="rounded-xl border border-white/10 bg-white/[0.02]">
            <button
              type="button"
              onClick={() => setCustomPathsOpen((prev) => !prev)}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-slate-300 transition hover:text-white"
            >
              <span className="flex items-center gap-1.5">
                {customPathsOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                )}
                Custom Binary Paths (Optional)
              </span>
              <span className="text-[11px] font-normal text-slate-500">
                Override system PATH
              </span>
            </button>

            {customPathsOpen && (
              <div className="space-y-2.5 border-t border-white/10 px-3.5 py-3">
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-400">
                    spotdl Executable Path
                  </label>
                  <input
                    type="text"
                    value={spotdlPath}
                    onChange={(e) => setSpotdlPath(e.target.value)}
                    placeholder="Leave blank to auto-detect on PATH"
                    className="h-8 w-full rounded-lg border border-white/10 bg-black/40 px-2.5 font-mono text-xs text-white placeholder:text-slate-600 focus:border-accent/60 focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-400">
                    yt-dlp Executable Path
                  </label>
                  <input
                    type="text"
                    value={ytDlpPath}
                    onChange={(e) => setYtDlpPath(e.target.value)}
                    placeholder="Leave blank to auto-detect on PATH"
                    className="h-8 w-full rounded-lg border border-white/10 bg-black/40 px-2.5 font-mono text-xs text-white placeholder:text-slate-600 focus:border-accent/60 focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-400">
                    ffmpeg Executable Path
                  </label>
                  <input
                    type="text"
                    value={ffmpegPath}
                    onChange={(e) => setFfmpegPath(e.target.value)}
                    placeholder="Leave blank to auto-detect on PATH"
                    className="h-8 w-full rounded-lg border border-white/10 bg-black/40 px-2.5 font-mono text-xs text-white placeholder:text-slate-600 focus:border-accent/60 focus:outline-none"
                  />
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    disabled={anyBusy}
                    onClick={() => void handleSaveCustomPaths()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/20 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-accent/30 disabled:opacity-50"
                  >
                    {isRechecking ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    Save Paths & Re-check
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-black/25 px-5 py-3.5">
          <button
            type="button"
            disabled={anyBusy}
            onClick={() => void chooseLocalOnlyAndMaybeStart()}
            className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/10 disabled:opacity-50"
            title="Disable external downloads and only allow requests from your local library"
          >
            Local Library Only
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={anyBusy}
              onClick={() => void handleRecheck()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/10 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRechecking ? 'animate-spin' : ''}`} />
              Re-check Installed Tools
            </button>

            {pendingStartAfterSetup ? (
              <button
                type="button"
                disabled={anyBusy}
                onClick={() => void dismissSetupAndContinueStart()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-white shadow-glow transition hover:brightness-110 disabled:opacity-50"
              >
                {isStarting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Continue Without Downloads / Save to Inbox
              </button>
            ) : (
              <button
                type="button"
                onClick={closeSetupModal}
                className="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white shadow-glow transition hover:brightness-110"
              >
                Done
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
