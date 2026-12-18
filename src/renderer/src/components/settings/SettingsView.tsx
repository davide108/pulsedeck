import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderCog,
  FolderPlus,
  Headphones,
  Keyboard,
  Loader2,
  Palette,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Repeat,
  Repeat1,
  RotateCcw,
  Search,
  Shuffle,
  Sliders,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import { FolderManager } from '@/components/library/FolderManager'
import { useDownloadStore } from '@/store/useDownloadStore'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePartyStore } from '@/store/usePartyStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import { getModKeyLabel } from '@/utils/format'
import {
  ACCENT_PRESETS,
  DECK_COLOR_PRESETS,
  DEFAULT_PARTY_SETTINGS,
  FONT_SIZE_PRESETS,
  type AutoDjScope,
  type MixStyle,
  type RepeatMode,
  type SettingsTabId
} from '@shared/types'

const SEEK_STEPS = [3, 5, 10, 15] as const
const EARLY_SKIP_OPTIONS = [10, 15, 20, 30] as const
const BAR_OPTIONS: Array<4 | 8 | 16> = [4, 8, 16]
const MIX_STYLES: Array<{ id: MixStyle; label: string; hint: string }> = [
  { id: 'equal-power', label: 'Equal-Power', hint: 'Smooth cosine/sine crossfade' },
  { id: 'bass-swap', label: 'Bass-Swap', hint: 'EQ low-end swap at 40–60%' },
  { id: 'quick-cut', label: 'Quick Cut', hint: 'Crisp 0.5s DJ transition' }
]

interface SettingsTabMeta {
  id: SettingsTabId
  label: string
  heading: string
}

const SETTINGS_TABS: SettingsTabMeta[] = [
  { id: 'appearance', label: 'Appearance & Theme', heading: 'Appearance & Theme' },
  { id: 'playback', label: 'Playback & Transport', heading: 'Playback & Transport' },
  { id: 'automix', label: 'Auto-Mix & DJ Engine', heading: 'Auto-Mix & DJ Engine' },
  { id: 'audio', label: 'Audio Output & PFL', heading: 'Audio Output & PFL Routing' },
  { id: 'library', label: 'Library & DSP Analyzer', heading: 'Library & DSP Analyzer' },
  { id: 'party', label: 'Party Mode (LAN)', heading: 'Party Mode (LAN)' },
  { id: 'updates', label: 'Software Updates', heading: 'Software Updates' },
  { id: 'shortcuts', label: 'Keyboard Shortcuts', heading: 'Keyboard Shortcuts' }
]

interface SearchableRowItem {
  id: string
  tabId: SettingsTabId
  searchText: string
  render: () => ReactNode
}

function getShortcutsList(): Array<{ keys: string; desc: string }> {
  const mod = getModKeyLabel()
  return [
    { keys: 'Space', desc: 'Play / Pause' },
    { keys: 'S', desc: 'Toggle Shuffle (Random)' },
    { keys: 'R', desc: 'Cycle Repeat (Off / All / One)' },
    { keys: 'D', desc: 'Toggle Auto-Mix' },
    { keys: '1 – 4', desc: 'Jump / Set Hot Cue 1–4 (Shift+1–4 clears)' },
    { keys: 'H', desc: 'Like / Unlike active track' },
    { keys: 'L', desc: 'Toggle Lyrics view' },
    { keys: 'I', desc: 'Track Info & Edit Metadata' },
    { keys: 'M', desc: 'Mute / Unmute audio' },
    { keys: '← / →', desc: 'Seek backward / forward (Shift = 3x)' },
    { keys: '↑ / ↓', desc: 'Volume up / down (±5%)' },
    { keys: `${mod} + K`, desc: 'Open Global Command Palette' },
    { keys: `F / ${mod}+F`, desc: 'Focus library search' },
    { keys: `${mod} + ,`, desc: 'Open Settings' },
    { keys: 'Esc', desc: 'Close Now Playing overlay' },
    { keys: 'Media Keys', desc: 'OS Play/Pause, Next, Previous, Stop' }
  ]
}

function ToggleSwitch({
  checked,
  onChange,
  label
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
        checked
          ? 'border-accent/60 bg-accent'
          : 'border-white/15 bg-surfaceInset'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  )
}

function SettingsSection({
  title,
  subtitle,
  children
}: {
  title: string
  subtitle?: string
  children: ReactNode
}) {
  return (
    <section className="rounded-xl border border-white/[0.08] bg-surface1 p-5 space-y-4">
      <header className="border-b border-white/[0.07] pb-3">
        <h2 className="text-sm font-semibold tracking-tight text-white">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>}
      </header>
      <div className="space-y-4">{children}</div>
    </section>
  )
}

function SettingRow({
  title,
  description,
  control
}: {
  title: string
  description?: string
  control: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-slate-100">{title}</p>
        {description && <p className="mt-0.5 text-[11px] text-slate-400">{description}</p>}
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  )
}

export function SettingsView() {
  const folders = useLibraryStore((s) => s.folders)
  const playlists = useLibraryStore((s) => s.playlists)
  const facets = useLibraryStore((s) => s.facets)
  const activeSettingsTab = useLibraryStore((s) => s.activeSettingsTab)
  const setActiveSettingsTab = useLibraryStore((s) => s.setActiveSettingsTab)
  const addFolder = useLibraryStore((s) => s.addFolder)
  const rescanFolder = useLibraryStore((s) => s.rescanFolder)

  const shuffle = usePlayerStore((s) => s.shuffle)
  const repeatMode = usePlayerStore((s) => s.repeatMode)
  const volume = usePlayerStore((s) => s.volume)
  const muted = usePlayerStore((s) => s.muted)
  const sidebarCollapsed = usePlayerStore((s) => s.sidebarCollapsed)
  const autoCheckUpdates = usePlayerStore((s) => s.autoCheckUpdates)
  const updateState = usePlayerStore((s) => s.updateState)
  const autoDjConfig = usePlayerStore((s) => s.autoDjConfig)
  const audioSettings = usePlayerStore((s) => s.audioSettings)
  const availableAudioOutputs = usePlayerStore((s) => s.availableAudioOutputs)
  const isSinkIdSupported = usePlayerStore((s) => s.isSinkIdSupported)
  const appearanceSettings = usePlayerStore((s) => s.appearanceSettings)
  const librarySettings = usePlayerStore((s) => s.librarySettings)
  const analysisProgress = usePlayerStore((s) => s.analysisProgress)

  const setShuffle = usePlayerStore((s) => s.setShuffle)
  const setRepeatMode = usePlayerStore((s) => s.setRepeatMode)
  const setVolume = usePlayerStore((s) => s.setVolume)
  const toggleMute = usePlayerStore((s) => s.toggleMute)
  const setSidebarCollapsed = usePlayerStore((s) => s.setSidebarCollapsed)
  const setAutoCheckUpdates = usePlayerStore((s) => s.setAutoCheckUpdates)
  const checkForUpdates = usePlayerStore((s) => s.checkForUpdates)
  const downloadUpdate = usePlayerStore((s) => s.downloadUpdate)
  const installUpdate = usePlayerStore((s) => s.installUpdate)
  const openUpdateReleasePage = usePlayerStore((s) => s.openUpdateReleasePage)
  const updateAutoDjConfig = usePlayerStore((s) => s.updateAutoDjConfig)
  const updateAudioSettings = usePlayerStore((s) => s.updateAudioSettings)
  const setOutputDevice = usePlayerStore((s) => s.setOutputDevice)
  const setCueOutputDevice = usePlayerStore((s) => s.setCueOutputDevice)
  const setCueVolume = usePlayerStore((s) => s.setCueVolume)
  const refreshAudioOutputs = usePlayerStore((s) => s.refreshAudioOutputs)
  const updateAppearanceSettings = usePlayerStore((s) => s.updateAppearanceSettings)
  const updateLibrarySettings = usePlayerStore((s) => s.updateLibrarySettings)
  const pauseAnalysis = usePlayerStore((s) => s.pauseAnalysis)
  const resumeAnalysis = usePlayerStore((s) => s.resumeAnalysis)
  const resetAllDeckEq = usePlayerStore((s) => s.resetAllDeckEq)
  const resetAllSettings = usePlayerStore((s) => s.resetAllSettings)
  const pushToast = usePlayerStore((s) => s.pushToast)

  const partySession = usePartyStore((s) => s.session)
  const requestStartParty = usePartyStore((s) => s.requestStartParty)
  const stopParty = usePartyStore((s) => s.stopParty)
  const updatePartySettings = usePartyStore((s) => s.updatePartySettings)
  const regeneratePartyPin = usePartyStore((s) => s.regeneratePin)
  const openPartySetupModal = usePartyStore((s) => s.openSetupModal)
  const cleanPartyDownloads = usePartyStore((s) => s.cleanDownloads)

  const partySettings = partySession?.settings ?? DEFAULT_PARTY_SETTINGS

  const [searchQuery, setSearchQuery] = useState('')
  const [portDraft, setPortDraft] = useState(() => String(partySettings.port))
  const lastCommittedPortRef = useRef(partySettings.port)
  const skipNextBlurCommitRef = useRef(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [refreshingOutputs, setRefreshingOutputs] = useState(false)
  const activeFolders = folders.filter((f) => f.isActive)
  const defaultDownloadFolder = useDownloadStore((s) => s.defaultDownloadFolder)
  const pickDownloadFolder = useDownloadStore((s) => s.pickDownloadFolder)
  const activeDeckColorPreset = appearanceSettings.deckColorPreset ?? 'amber-teal'
  const activeFontSizePreset = appearanceSettings.fontSizePreset ?? 'default'

  useEffect(() => {
    skipNextBlurCommitRef.current = false
    setPortDraft(String(partySettings.port))
    lastCommittedPortRef.current = partySettings.port
  }, [partySettings.port])

  const commitPortDraft = () => {
    const trimmed = portDraft.trim()
    if (!/^\d+$/.test(trimmed)) {
      setPortDraft(String(partySettings.port))
      lastCommittedPortRef.current = partySettings.port
      return
    }
    const parsed = Number(trimmed)
    if (!Number.isInteger(parsed) || parsed < 1024 || parsed > 65535) {
      setPortDraft(String(partySettings.port))
      lastCommittedPortRef.current = partySettings.port
      return
    }
    const normalized = String(parsed)
    setPortDraft(normalized)
    if (parsed !== partySettings.port && parsed !== lastCommittedPortRef.current) {
      lastCommittedPortRef.current = parsed
      void updatePartySettings({ port: parsed })
    }
  }

  useEffect(() => {
    void refreshAudioOutputs()
  }, [refreshAudioOutputs])

  const handleRefreshAudioOutputs = async () => {
    if (refreshingOutputs) return
    setRefreshingOutputs(true)
    try {
      await refreshAudioOutputs()
    } finally {
      setRefreshingOutputs(false)
    }
  }

  const handleScopeTypeChange = (nextType: AutoDjScope['type']) => {
    if (nextType === 'library') {
      updateAutoDjConfig({ scope: { type: 'library' } })
      return
    }
    if (nextType === 'liked') {
      if (facets.likedTracks > 0) {
        updateAutoDjConfig({ scope: { type: 'liked' } })
      }
      return
    }
    if (nextType === 'folder') {
      const targetId =
        autoDjConfig.scope.type === 'folder'
          ? autoDjConfig.scope.folderId
          : activeFolders[0]?.id
      if (targetId != null) {
        updateAutoDjConfig({ scope: { type: 'folder', folderId: targetId } })
      }
      return
    }
    if (nextType === 'playlist') {
      const targetId =
        autoDjConfig.scope.type === 'playlist'
          ? autoDjConfig.scope.playlistId
          : playlists[0]?.id
      if (targetId != null) {
        updateAutoDjConfig({ scope: { type: 'playlist', playlistId: targetId } })
      }
    }
  }

  const handleResetDefaults = async () => {
    await resetAllSettings()
    setConfirmReset(false)
    pushToast({
      type: 'info',
      title: 'Settings Reset',
      message: 'All playback, Auto-Mix, audio, and appearance settings restored to defaults.'
    })
  }

  const repeatOptions: Array<{ id: RepeatMode; label: string; icon: ReactNode }> = [
    { id: 'off', label: 'Off', icon: <Repeat className="h-3.5 w-3.5 opacity-60" /> },
    { id: 'all', label: 'Repeat All', icon: <Repeat className="h-3.5 w-3.5" /> },
    { id: 'one', label: 'Repeat One', icon: <Repeat1 className="h-3.5 w-3.5" /> }
  ]

  const formatBytes = (bytes: number): string => {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`
    return `${Math.round(bytes)} B`
  }

  const updateStatus = updateState?.status ?? 'idle'
  const isCheckingUpdate = updateStatus === 'checking'
  const isDownloadingUpdate = updateStatus === 'downloading'
  const currentVersion = updateState?.currentVersion ?? '2.0.3'

  const renderTabIcon = (id: SettingsTabId) => {
    switch (id) {
      case 'appearance':
        return <Palette className="h-4 w-4 shrink-0" />
      case 'playback':
        return <Play className="h-4 w-4 shrink-0" />
      case 'automix':
        return <Sliders className="h-4 w-4 shrink-0" />
      case 'audio':
        return <Headphones className="h-4 w-4 shrink-0" />
      case 'library':
        return <Activity className="h-4 w-4 shrink-0" />
      case 'party':
        return <Users className="h-4 w-4 shrink-0" />
      case 'updates':
        return <Download className="h-4 w-4 shrink-0" />
      case 'shortcuts':
        return <Keyboard className="h-4 w-4 shrink-0" />
    }
  }

  const allItems: SearchableRowItem[] = [
    // Appearance
    {
      id: 'app-dynamic-theme',
      tabId: 'appearance',
      searchText: 'appearance theme dynamic album-art accent colors cover art glow',
      render: () => (
        <SettingRow
          key="app-dynamic-theme"
          title="Dynamic Album-Art Accent Colors"
          description="Match accent and glow to active cover art."
          control={
            <ToggleSwitch
              checked={appearanceSettings.dynamicThemeEnabled}
              onChange={(dynamicThemeEnabled) =>
                updateAppearanceSettings({ dynamicThemeEnabled })
              }
              label="Toggle dynamic album-art theme"
            />
          }
        />
      )
    },
    {
      id: 'app-accent-preset',
      tabId: 'appearance',
      searchText: 'appearance accent color preset indigo cyan emerald amber rose violet',
      render: () => (
        <SettingRow
          key="app-accent-preset"
          title="Accent Color Preset"
          description="Fallback when dynamic theme is off."
          control={
            <div
              role="radiogroup"
              aria-label="Accent color preset"
              className="flex flex-wrap items-center gap-2"
            >
              {ACCENT_PRESETS.map((preset) => {
                const selected =
                  appearanceSettings.customAccentRgb === preset.accentRgb &&
                  appearanceSettings.customAccentGlowRgb === preset.accentGlowRgb
                return (
                  <button
                    key={preset.id}
                    type="button"
                    title={preset.name}
                    aria-label={preset.name}
                    aria-pressed={selected}
                    onClick={() =>
                      updateAppearanceSettings({
                        customAccentRgb: preset.accentRgb,
                        customAccentGlowRgb: preset.accentGlowRgb
                      })
                    }
                    className={`relative flex h-8 w-8 items-center justify-center rounded-lg border transition-all ${
                      selected
                        ? 'scale-105 border-white'
                        : 'border-white/15 opacity-80 hover:opacity-100'
                    }`}
                    style={{
                      backgroundColor: `rgb(${preset.accentRgb})`
                    }}
                  >
                    {selected && <Check className="h-4 w-4 text-white drop-shadow" />}
                  </button>
                )
              })}
            </div>
          }
        />
      )
    },
    {
      id: 'app-font-size',
      tabId: 'appearance',
      searchText: 'appearance font size text scale zoom compact default comfortable large readability',
      render: () => (
        <SettingRow
          key="app-font-size"
          title="Font Size"
          description="Safe UI text scale presets."
          control={
            <div
              role="radiogroup"
              aria-label="Font size preset"
              className="inline-flex rounded-lg border border-white/10 bg-surfaceInset p-1"
            >
              {FONT_SIZE_PRESETS.map((preset) => {
                const selected = activeFontSizePreset === preset.id
                return (
                  <button
                    key={preset.id}
                    type="button"
                    title={`${preset.label} (${preset.scaleLabel})`}
                    aria-pressed={selected}
                    onClick={() => updateAppearanceSettings({ fontSizePreset: preset.id })}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                      selected
                        ? 'bg-accent text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                )
              })}
            </div>
          }
        />
      )
    },
    {
      id: 'app-deck-pairing',
      tabId: 'appearance',
      searchText: 'appearance deck color pairing dj booth amber teal cobalt coral copper emerald hardware',
      render: () => (
        <div key="app-deck-pairing" className="space-y-2.5 pt-1">
          <div>
            <p className="text-xs font-semibold text-slate-100">DJ Booth Deck Color Pairing</p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Deck A &amp; B colors in waveforms and mixer controls.
            </p>
          </div>
          <div
            role="radiogroup"
            aria-label="DJ Booth deck color pairing"
            className="grid grid-cols-1 gap-2 sm:grid-cols-2"
          >
            {DECK_COLOR_PRESETS.map((preset) => {
              const selected = activeDeckColorPreset === preset.id
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => updateAppearanceSettings({ deckColorPreset: preset.id })}
                  className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                    selected
                      ? 'border-accent/65 bg-accent/10 text-white'
                      : 'border-white/10 bg-surfaceInset text-slate-200 hover:border-white/20 hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-white/10 bg-surfaceInset px-2 py-1">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: preset.deckAHex }}
                        title={`Deck A: ${preset.deckAHex}`}
                      />
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: preset.deckBHex }}
                        title={`Deck B: ${preset.deckBHex}`}
                      />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-semibold text-slate-100">
                        {preset.name}
                      </span>
                      <span className="block truncate text-[11px] text-slate-400">
                        {preset.tag}
                      </span>
                    </span>
                  </div>
                  {selected && <Check className="h-4 w-4 shrink-0 text-accent" />}
                </button>
              )
            })}
          </div>
        </div>
      )
    },
    {
      id: 'app-waveform-cues',
      tabId: 'appearance',
      searchText: 'appearance intro outro cue markers waveforms silence',
      render: () => (
        <SettingRow
          key="app-waveform-cues"
          title="Waveform Cue Markers"
          description="Show intro and outro markers on waveforms."
          control={
            <ToggleSwitch
              checked={appearanceSettings.showWaveformCues}
              onChange={(showWaveformCues) =>
                updateAppearanceSettings({ showWaveformCues })
              }
              label="Toggle waveform cue markers"
            />
          }
        />
      )
    },
    {
      id: 'app-compact-sidebar',
      tabId: 'appearance',
      searchText: 'appearance compact sidebar collapse icon-only navigation',
      render: () => (
        <SettingRow
          key="app-compact-sidebar"
          title="Compact Sidebar"
          description="Collapse sidebar to icon-only mode."
          control={
            <ToggleSwitch
              checked={sidebarCollapsed}
              onChange={setSidebarCollapsed}
              label="Toggle compact sidebar"
            />
          }
        />
      )
    },
    {
      id: 'app-reduced-effects',
      tabId: 'appearance',
      searchText: 'appearance performance reduced effects blur glow fps visualizer low-end',
      render: () => (
        <SettingRow
          key="app-reduced-effects"
          title="Reduced Effects Mode"
          description="Disable glows and cap visualizer FPS."
          control={
            <ToggleSwitch
              checked={appearanceSettings.reducedEffects}
              onChange={(reducedEffects) =>
                updateAppearanceSettings({ reducedEffects })
              }
              label="Toggle performance reduced effects mode"
            />
          }
        />
      )
    },
    // Playback
    {
      id: 'pb-shuffle',
      tabId: 'playback',
      searchText: 'playback transport shuffle random order sequential',
      render: () => (
        <SettingRow
          key="pb-shuffle"
          title="Shuffle"
          description="Random track order when Auto-Mix is off."
          control={
            <div className="flex items-center gap-2.5">
              <Shuffle
                className={`h-4 w-4 ${shuffle ? 'text-accent' : 'text-slate-400'}`}
              />
              <ToggleSwitch checked={shuffle} onChange={setShuffle} label="Toggle shuffle" />
            </div>
          }
        />
      )
    },
    {
      id: 'pb-repeat',
      tabId: 'playback',
      searchText: 'playback transport repeat mode off all one loop',
      render: () => (
        <SettingRow
          key="pb-repeat"
          title="Repeat Mode"
          control={
            <div
              role="radiogroup"
              aria-label="Repeat mode"
              className="inline-flex rounded-lg border border-white/10 bg-surfaceInset p-1"
            >
              {repeatOptions.map((opt) => {
                const active = repeatMode === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setRepeatMode(opt.id)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-accent text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {opt.icon}
                    <span>{opt.label}</span>
                  </button>
                )
              })}
            </div>
          }
        />
      )
    },
    {
      id: 'pb-seek-step',
      tabId: 'playback',
      searchText: 'playback keyboard seek step arrow seconds jump',
      render: () => (
        <SettingRow
          key="pb-seek-step"
          title="Keyboard Seek Step"
          description="Left/Right jump (Shift = 3x)."
          control={
            <div
              role="radiogroup"
              aria-label="Keyboard seek step"
              className="inline-flex rounded-lg border border-white/10 bg-surfaceInset p-1"
            >
              {SEEK_STEPS.map((sec) => {
                const active = audioSettings.seekStepSec === sec
                return (
                  <button
                    key={sec}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateAudioSettings({ seekStepSec: sec })}
                    className={`rounded-md px-3 py-1 font-mono text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-accent text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {sec}s
                  </button>
                )
              })}
            </div>
          }
        />
      )
    },
    // Auto-Mix
    {
      id: 'am-enable',
      tabId: 'automix',
      searchText: 'automix auto-mix dj engine enable outro cue camelot bpm',
      render: () => (
        <SettingRow
          key="am-enable"
          title="Enable Auto-Mix (D)"
          description="Harmonic outro crossfading by BPM and key."
          control={
            <ToggleSwitch
              checked={autoDjConfig.enabled}
              onChange={(enabled) => updateAutoDjConfig({ enabled })}
              label="Enable Auto-Mix"
            />
          }
        />
      )
    },
    {
      id: 'am-style',
      tabId: 'automix',
      searchText: 'automix transition style equal power bass swap quick cut crossfade curve',
      render: () => (
        <SettingRow
          key="am-style"
          title="Transition Style"
          control={
            <div
              role="radiogroup"
              aria-label="Transition style"
              className="inline-flex rounded-lg border border-white/10 bg-surfaceInset p-1"
            >
              {MIX_STYLES.map((style) => {
                const active = autoDjConfig.mixStyle === style.id
                return (
                  <button
                    key={style.id}
                    type="button"
                    title={style.hint}
                    aria-pressed={active}
                    onClick={() => updateAutoDjConfig({ mixStyle: style.id })}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-accent text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {style.label}
                  </button>
                )
              })}
            </div>
          }
        />
      )
    },
    {
      id: 'am-length',
      tabId: 'automix',
      searchText: 'automix mix length crossfade duration seconds bars bpm',
      render: () => (
        <SettingRow
          key="am-length"
          title="Mix Length"
          description="Overlap in seconds or beat bars."
          control={
            <div className="flex flex-wrap items-center gap-3">
              <div
                role="radiogroup"
                aria-label="Mix length unit"
                className="inline-flex rounded-lg border border-white/10 bg-surfaceInset p-0.5 text-[11px]"
              >
                <button
                  type="button"
                  aria-pressed={autoDjConfig.durationMode === 'fixed'}
                  onClick={() => updateAutoDjConfig({ durationMode: 'fixed' })}
                  className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                    autoDjConfig.durationMode === 'fixed'
                      ? 'bg-white/15 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Seconds
                </button>
                <button
                  type="button"
                  aria-pressed={autoDjConfig.durationMode === 'bars'}
                  onClick={() => updateAutoDjConfig({ durationMode: 'bars' })}
                  className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                    autoDjConfig.durationMode === 'bars'
                      ? 'bg-white/15 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Bars (BPM)
                </button>
              </div>

              {autoDjConfig.durationMode === 'fixed' ? (
                <div className="flex items-center gap-2.5">
                  <input
                    type="range"
                    min={4}
                    max={16}
                    step={1}
                    disabled={autoDjConfig.mixStyle === 'quick-cut'}
                    value={autoDjConfig.durationSec}
                    onChange={(e) =>
                      updateAutoDjConfig({ durationSec: Number(e.target.value) })
                    }
                    aria-label="Auto-Mix duration in seconds"
                    className="studio-range h-1.5 w-28"
                  />
                  <span className="w-9 font-mono text-xs tabular-nums text-white">
                    {autoDjConfig.mixStyle === 'quick-cut'
                      ? '0.5s'
                      : `${autoDjConfig.durationSec}s`}
                  </span>
                </div>
              ) : (
                <div
                  role="radiogroup"
                  aria-label="Mix length in bars"
                  className="inline-flex rounded-lg border border-white/10 bg-surfaceInset p-1"
                >
                  {BAR_OPTIONS.map((bars) => {
                    const active = autoDjConfig.durationBars === bars
                    return (
                      <button
                        key={bars}
                        type="button"
                        aria-pressed={active}
                        disabled={autoDjConfig.mixStyle === 'quick-cut'}
                        onClick={() => updateAutoDjConfig({ durationBars: bars })}
                        className={`rounded-md px-2.5 py-1 font-mono text-xs font-semibold transition-colors disabled:opacity-40 ${
                          active
                            ? 'bg-accent text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {bars} Bars
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          }
        />
      )
    },
    {
      id: 'am-tempo-match',
      tabId: 'automix',
      searchText: 'automix tempo matching bpm delta rate overlap percent',
      render: () => (
        <SettingRow
          key="am-tempo-match"
          title="Tempo Matching"
          description="Pitch-sync BPM within threshold on overlap."
          control={
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={2}
                  max={8}
                  step={1}
                  disabled={!autoDjConfig.tempoMatchEnabled}
                  value={autoDjConfig.tempoMatchMaxPct}
                  onChange={(e) =>
                    updateAutoDjConfig({ tempoMatchMaxPct: Number(e.target.value) })
                  }
                  aria-label="Max tempo match percent"
                  className="studio-range h-1.5 w-24"
                />
                <span className="w-10 font-mono text-xs tabular-nums text-slate-200">
                  ±{autoDjConfig.tempoMatchMaxPct}%
                </span>
              </div>
              <ToggleSwitch
                checked={autoDjConfig.tempoMatchEnabled}
                onChange={(tempoMatchEnabled) => updateAutoDjConfig({ tempoMatchEnabled })}
                label="Enable tempo matching"
              />
            </div>
          }
        />
      )
    },
    {
      id: 'am-scope',
      tabId: 'automix',
      searchText: 'automix source scope library liked songs folder playlist',
      render: () => (
        <SettingRow
          key="am-scope"
          title="Source Scope"
          control={
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="radiogroup"
                aria-label="Auto-Mix source scope"
                className="inline-flex rounded-lg border border-white/10 bg-surfaceInset p-1"
              >
                {(['library', 'liked', 'folder', 'playlist'] as const).map((scopeType) => {
                  const disabled =
                    (scopeType === 'liked' && facets.likedTracks === 0) ||
                    (scopeType === 'folder' && activeFolders.length === 0) ||
                    (scopeType === 'playlist' && playlists.length === 0)
                  const active = autoDjConfig.scope.type === scopeType
                  return (
                    <button
                      key={scopeType}
                      type="button"
                      disabled={disabled}
                      aria-pressed={active}
                      onClick={() => handleScopeTypeChange(scopeType)}
                      className={`rounded-md px-2.5 py-1 text-xs font-semibold capitalize transition-colors ${
                        active
                          ? 'bg-accent text-white'
                          : 'text-slate-400 hover:text-white disabled:opacity-35'
                      }`}
                    >
                      {scopeType === 'liked' ? 'Liked Songs' : scopeType}
                    </button>
                  )
                })}
              </div>

              {autoDjConfig.scope.type === 'folder' && activeFolders.length > 0 && (
                <select
                  value={autoDjConfig.scope.folderId}
                  onChange={(e) =>
                    updateAutoDjConfig({
                      scope: { type: 'folder', folderId: Number(e.target.value) }
                    })
                  }
                  aria-label="Auto-Mix folder scope"
                  className="h-8 max-w-[180px] rounded-lg border border-white/10 bg-surfaceInset px-2.5 text-xs text-slate-200 focus-visible:border-accent/70"
                >
                  {activeFolders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              )}

              {autoDjConfig.scope.type === 'playlist' && playlists.length > 0 && (
                <select
                  value={autoDjConfig.scope.playlistId}
                  onChange={(e) =>
                    updateAutoDjConfig({
                      scope: { type: 'playlist', playlistId: Number(e.target.value) }
                    })
                  }
                  aria-label="Auto-Mix playlist scope"
                  className="h-8 max-w-[180px] rounded-lg border border-white/10 bg-surfaceInset px-2.5 text-xs text-slate-200 focus-visible:border-accent/70"
                >
                  {playlists.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          }
        />
      )
    },
    {
      id: 'am-manual-crossfade',
      tabId: 'automix',
      searchText: 'automix manual override crossfade speed duration seconds',
      render: () => (
        <SettingRow
          key="am-manual-crossfade"
          title="Manual Crossfade Speed"
          description="Fade duration for manual overrides."
          control={
            <div className="flex items-center gap-2.5">
              <input
                type="range"
                min={0.5}
                max={4}
                step={0.25}
                value={audioSettings.manualCrossfadeSec}
                onChange={(e) =>
                  updateAudioSettings({ manualCrossfadeSec: Number(e.target.value) })
                }
                aria-label="Manual override crossfade duration"
                className="studio-range h-1.5 w-28"
              />
              <span className="w-11 font-mono text-xs tabular-nums text-white">
                {audioSettings.manualCrossfadeSec.toFixed(2)}s
              </span>
            </div>
          }
        />
      )
    },
    {
      id: 'am-early-skip',
      tabId: 'automix',
      searchText: 'automix early skip learning threshold session affinity',
      render: () => (
        <SettingRow
          key="am-early-skip"
          title="Early Skip Threshold"
          description="Skips before this lower session affinity."
          control={
            <div
              role="radiogroup"
              aria-label="Early skip learning threshold"
              className="inline-flex rounded-lg border border-white/10 bg-surfaceInset p-1"
            >
              {EARLY_SKIP_OPTIONS.map((sec) => {
                const active = librarySettings.earlySkipThresholdSec === sec
                return (
                  <button
                    key={sec}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateLibrarySettings({ earlySkipThresholdSec: sec })}
                    className={`rounded-md px-2.5 py-1 font-mono text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-accent text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {sec}s
                  </button>
                )
              })}
            </div>
          }
        />
      )
    },
    // Audio Output & PFL
    {
      id: 'aud-main-device',
      tabId: 'audio',
      searchText: 'audio output device speakers interface setsinkid refresh',
      render: () => (
        <SettingRow
          key="aud-main-device"
          title="Main Audio Output Device"
          description={isSinkIdSupported ? undefined : 'Device switching (setSinkId) unavailable here.'}
          control={
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={audioSettings.outputDeviceId}
                disabled={!isSinkIdSupported}
                onChange={(e) => void setOutputDevice(e.target.value)}
                aria-label="Main audio output device"
                className="h-8 w-56 max-w-full rounded-lg border border-white/10 bg-surfaceInset px-2.5 text-xs text-slate-200 focus-visible:border-accent/70 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <option value="">System Default</option>
                {audioSettings.outputDeviceId &&
                  !availableAudioOutputs.some(
                    (d) => d.deviceId === audioSettings.outputDeviceId
                  ) && (
                    <option value={audioSettings.outputDeviceId}>
                      Saved Device (Unavailable)
                    </option>
                  )}
                {availableAudioOutputs.map((device) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={refreshingOutputs}
                onClick={() => void handleRefreshAudioOutputs()}
                title="Refresh detected audio output devices"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-surfaceInset px-2.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${refreshingOutputs ? 'animate-spin text-accent' : ''}`}
                />
                <span>Refresh</span>
              </button>
            </div>
          }
        />
      )
    },
    {
      id: 'aud-cue-device',
      tabId: 'audio',
      searchText: 'audio headphone cue pfl pre-fade listen usb device dj booth',
      render: () => (
        <SettingRow
          key="aud-cue-device"
          title="Headphone Cue (PFL) Device"
          description={
            isSinkIdSupported
              ? 'Secondary output for DJ Booth PFL cueing.'
              : 'Requires setSinkId support.'
          }
          control={
            <select
              value={audioSettings.cueOutputDeviceId}
              disabled={!isSinkIdSupported}
              onChange={(e) => void setCueOutputDevice(e.target.value)}
              aria-label="Headphone cue output device"
              className="h-8 w-56 max-w-full rounded-lg border border-white/10 bg-surfaceInset px-2.5 text-xs text-slate-200 focus-visible:border-accent/70 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <option value="">Disabled / None</option>
              {audioSettings.cueOutputDeviceId &&
                !availableAudioOutputs.some(
                  (d) => d.deviceId === audioSettings.cueOutputDeviceId
                ) && (
                  <option value={audioSettings.cueOutputDeviceId}>
                    Saved Cue Device (Unavailable)
                  </option>
                )}
              {availableAudioOutputs.map((device) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {device.label}
                </option>
              ))}
            </select>
          }
        />
      )
    },
    {
      id: 'aud-cue-volume',
      tabId: 'audio',
      searchText: 'audio headphone cue volume pfl level slider',
      render: () => (
        <SettingRow
          key="aud-cue-volume"
          title="Headphone Cue Volume"
          control={
            <div className="flex items-center gap-3">
              <Headphones className="h-4 w-4 text-slate-400" />
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={audioSettings.cueVolume}
                onChange={(e) => setCueVolume(Number(e.target.value))}
                aria-label="Headphone cue volume"
                className="studio-range h-1.5 w-32"
              />
              <span className="w-10 text-right font-mono text-xs tabular-nums text-white">
                {Math.round(audioSettings.cueVolume * 100)}%
              </span>
            </div>
          }
        />
      )
    },
    {
      id: 'aud-replaygain',
      tabId: 'audio',
      searchText: 'audio dsp replaygain loudness normalization rms gain',
      render: () => (
        <SettingRow
          key="aud-replaygain"
          title="ReplayGain Normalization"
          description="Balance track loudness via RMS gain."
          control={
            <ToggleSwitch
              checked={audioSettings.replayGainEnabled}
              onChange={(replayGainEnabled) => updateAudioSettings({ replayGainEnabled })}
              label="Toggle ReplayGain normalization"
            />
          }
        />
      )
    },
    {
      id: 'aud-limiter',
      tabId: 'audio',
      searchText: 'audio dsp master safety limiter compressor clipping peak',
      render: () => (
        <SettingRow
          key="aud-limiter"
          title="Master Safety Limiter"
          description="-1 dB ceiling to prevent transition clipping."
          control={
            <ToggleSwitch
              checked={audioSettings.limiterEnabled}
              onChange={(limiterEnabled) => updateAudioSettings({ limiterEnabled })}
              label="Toggle master limiter"
            />
          }
        />
      )
    },
    {
      id: 'aud-master-volume',
      tabId: 'audio',
      searchText: 'audio master volume mute playback gain',
      render: () => (
        <SettingRow
          key="aud-master-volume"
          title="Master Volume"
          control={
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleMute}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-surfaceInset text-slate-300 transition-colors hover:text-white"
                title={muted ? 'Unmute' : 'Mute'}
                aria-label={muted ? 'Unmute master volume' : 'Mute master volume'}
              >
                {muted || volume === 0 ? (
                  <VolumeX className="h-4 w-4" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={muted ? 0 : volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                aria-label="Master volume"
                className="studio-range h-1.5 w-32"
              />
              <span className="w-10 text-right font-mono text-xs tabular-nums text-white">
                {muted ? 'Mute' : `${Math.round(volume * 100)}%`}
              </span>
            </div>
          }
        />
      )
    },
    {
      id: 'aud-reset-eq',
      tabId: 'audio',
      searchText: 'audio deck 3-band equalizer eq flat reset low mid high',
      render: () => (
        <SettingRow
          key="aud-reset-eq"
          title="Deck 3-Band EQ"
          description="Reset Low / Mid / High bands to 0 dB."
          control={
            <button
              type="button"
              onClick={resetAllDeckEq}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-surfaceInset px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Deck A &amp; B EQ</span>
            </button>
          }
        />
      )
    },
    // Library & DSP Analyzer
    {
      id: 'lib-watched-folders',
      tabId: 'library',
      searchText: 'watched folders add remove rescan toggle music library path manage folders',
      render: () => (
        <div key="lib-watched-folders" className="space-y-3 py-3.5 first:pt-0 last:pb-0">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-100">Watched Folders</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                {activeFolders.length} of {folders.length} active · Add, pause, rescan, or remove local music folders.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void addFolder()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-white transition-all hover:brightness-110"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>Add Folder</span>
              </button>
              {folders.length > 0 && (
                <button
                  type="button"
                  onClick={() => void rescanFolder()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-surfaceInset px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Rescan All</span>
                </button>
              )}
            </div>
          </div>
          <FolderManager compact />
        </div>
      )
    },
    {
      id: 'lib-auto-analyze',
      tabId: 'library',
      searchText: 'library dsp analyzer automatic analyze bpm camelot waveform worker',
      render: () => (
        <SettingRow
          key="lib-auto-analyze"
          title="Auto-Analyze New Tracks"
          description="Extract BPM, key, and peaks on import."
          control={
            <ToggleSwitch
              checked={librarySettings.autoAnalyzeEnabled}
              onChange={(autoAnalyzeEnabled) =>
                updateLibrarySettings({ autoAnalyzeEnabled })
              }
              label="Toggle automatic track analysis"
            />
          }
        />
      )
    },
    {
      id: 'lib-auto-lyrics',
      tabId: 'library',
      searchText: 'library auto-fetch lyrics online lrclib synced karaoke',
      render: () => (
        <SettingRow
          key="lib-auto-lyrics"
          title="Auto-Fetch Lyrics (LRCLIB)"
          description="Search online when local lyrics are missing."
          control={
            <ToggleSwitch
              checked={librarySettings.autoFetchLyrics}
              onChange={(autoFetchLyrics) =>
                updateLibrarySettings({ autoFetchLyrics })
              }
              label="Toggle automatic online lyrics fetching"
            />
          }
        />
      )
    },
    {
      id: 'lib-download-folder',
      tabId: 'library',
      searchText: 'library download folder permanent spotdl yt-dlp destination path music',
      render: () => {
        const customPath = librarySettings.downloadFolderPath?.trim()
        const displayPath = customPath || defaultDownloadFolder || 'PulseDeck Downloads (Music folder)'
        return (
          <SettingRow
            key="lib-download-folder"
            title="Download Folder"
            description={displayPath}
            control={
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void pickDownloadFolder()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-surfaceInset px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <FolderCog className="h-3.5 w-3.5" />
                  <span>Choose Folder</span>
                </button>
                {customPath && (
                  <button
                    type="button"
                    onClick={() => updateLibrarySettings({ downloadFolderPath: '' })}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-surfaceInset px-2.5 text-xs text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
                  >
                    <span>Reset</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openPartySetupModal(false)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-surfaceInset px-2.5 text-xs text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
                >
                  <span>Tools Setup</span>
                </button>
              </div>
            }
          />
        )
      }
    },
    {
      id: 'lib-actions',
      tabId: 'library',
      searchText: 'library analyzer pause resume run pending rescan folders manage',
      render: () => (
        <SettingRow
          key="lib-actions"
          title="Analyzer & Folders"
          description={`${facets.analyzedTracks} / ${facets.totalTracks} analyzed${
            analysisProgress.running && analysisProgress.currentTitle
              ? ` · ${analysisProgress.currentTitle}`
              : ''
          }`}
          control={
            <div className="flex flex-wrap items-center gap-2">
              {analysisProgress.running ? (
                <button
                  type="button"
                  onClick={pauseAnalysis}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/15 px-3 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25"
                >
                  <Pause className="h-3.5 w-3.5" />
                  <span>Pause DSP</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={resumeAnalysis}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/15 px-3 text-xs font-semibold text-white transition-colors hover:bg-accent/25"
                >
                  <Activity className="h-3.5 w-3.5 text-accent" />
                  <span>Run Pending Analysis</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void rescanFolder()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-surfaceInset px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Rescan Folders</span>
              </button>
            </div>
          }
        />
      )
    },
    // Party Mode
    {
      id: 'party-server',
      tabId: 'party',
      searchText: 'party mode lan server start stop qr mobile guests',
      render: () => (
        <SettingRow
          key="party-server"
          title={partySession?.active ? 'Party Server Live' : 'Party Server'}
          description={
            partySession?.active && partySession.primaryUrl
              ? `${partySession.primaryUrl} · ${partySession.connectedGuests} connected`
              : 'LAN guest web app over local Wi-Fi.'
          }
          control={
            <div className="flex items-center gap-2">
              {partySession?.active ? (
                <button
                  type="button"
                  onClick={() => void stopParty()}
                  className="h-8 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-500/25"
                >
                  Stop Party
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void requestStartParty()}
                  className="h-8 rounded-lg bg-accent px-3 text-xs font-semibold text-white transition-all hover:brightness-110"
                >
                  Start Party Mode
                </button>
              )}
            </div>
          }
        />
      )
    },
    {
      id: 'party-port',
      tabId: 'party',
      searchText: 'party server port http local lan 4545 network',
      render: () => (
        <SettingRow
          key="party-port"
          title="Server Port"
          description="Applied on next party start."
          control={
            <input
              type="text"
              inputMode="numeric"
              value={portDraft}
              onFocus={() => {
                skipNextBlurCommitRef.current = false
              }}
              onChange={(e) => {
                skipNextBlurCommitRef.current = false
                lastCommittedPortRef.current = partySettings.port
                setPortDraft(e.target.value)
              }}
              onBlur={() => {
                if (skipNextBlurCommitRef.current) {
                  skipNextBlurCommitRef.current = false
                  return
                }
                commitPortDraft()
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  skipNextBlurCommitRef.current = false
                  commitPortDraft()
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  skipNextBlurCommitRef.current = true
                  setPortDraft(String(partySettings.port))
                  lastCommittedPortRef.current = partySettings.port
                  e.currentTarget.blur()
                }
              }}
              aria-label="Party server port"
              className="h-8 w-24 rounded-lg border border-white/10 bg-surfaceInset px-2.5 font-mono text-xs text-white focus-visible:border-accent/70"
            />
          }
        />
      )
    },
    {
      id: 'party-pin',
      tabId: 'party',
      searchText: 'party require 4-digit pin security passcode rotate',
      render: () => (
        <SettingRow
          key="party-pin"
          title="Require 4-Digit PIN"
          description={
            partySettings.requirePin
              ? `PIN: ${partySession?.pin ?? partySettings.pin}`
              : 'Open room (no PIN required).'
          }
          control={
            <div className="flex items-center gap-2">
              {partySettings.requirePin && (
                <button
                  type="button"
                  onClick={() => void regeneratePartyPin()}
                  className="h-7 rounded-md border border-white/10 bg-surfaceInset px-2 font-mono text-[11px] font-semibold text-slate-200 hover:bg-white/10"
                  title="Generate a new 4-digit PIN"
                >
                  PIN: {partySession?.pin ?? partySettings.pin} ↻
                </button>
              )}
              <ToggleSwitch
                checked={partySettings.requirePin}
                onChange={(requirePin) => void updatePartySettings({ requirePin })}
                label="Require 4-digit party PIN"
              />
            </div>
          }
        />
      )
    },
    {
      id: 'party-auto-approve',
      tabId: 'party',
      searchText: 'party auto-approve guest requests queue lock',
      render: () => (
        <SettingRow
          key="party-auto-approve"
          title="Auto-Approve Requests"
          description="Queue incoming guest picks automatically."
          control={
            <ToggleSwitch
              checked={partySettings.autoApprove}
              onChange={(autoApprove) => void updatePartySettings({ autoApprove })}
              label="Auto-approve guest requests"
            />
          }
        />
      )
    },
    {
      id: 'party-missing-downloads',
      tabId: 'party',
      searchText: 'party missing-song downloads spotdl yt-dlp ffmpeg tools setup',
      render: () => (
        <SettingRow
          key="party-missing-downloads"
          title="Missing-Song Downloads"
          description="Download unowned tracks via spotdl / yt-dlp."
          control={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openPartySetupModal(false)}
                className="h-7 rounded-md border border-white/10 bg-surfaceInset px-2.5 text-[11px] font-medium text-slate-200 hover:bg-white/10"
              >
                Tools Setup
              </button>
              <ToggleSwitch
                checked={partySettings.allowMissingDownloads}
                onChange={(allowMissingDownloads) =>
                  void updatePartySettings({ allowMissingDownloads })
                }
                label="Allow missing-song downloads"
              />
            </div>
          }
        />
      )
    },
    {
      id: 'party-auto-clean',
      tabId: 'party',
      searchText: 'party auto-clean downloads stop temporary clean now',
      render: () => (
        <SettingRow
          key="party-auto-clean"
          title="Auto-Clean Downloads"
          description={
            partySession?.downloadedFilesCount
              ? `${partySession.downloadedFilesCount} temp file(s) stored.`
              : 'Delete temporary party files on stop.'
          }
          control={
            <div className="flex items-center gap-2">
              {(partySession?.downloadedFilesCount ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={() => void cleanPartyDownloads()}
                  className="h-7 rounded-md border border-rose-500/35 bg-rose-500/10 px-2.5 text-[11px] font-medium text-rose-200 hover:bg-rose-500/20"
                >
                  Clean Now
                </button>
              )}
              <ToggleSwitch
                checked={partySettings.autoCleanDownloads}
                onChange={(autoCleanDownloads) =>
                  void updatePartySettings({ autoCleanDownloads })
                }
                label="Auto-clean party downloads"
              />
            </div>
          }
        />
      )
    },
    // Software Updates
    {
      id: 'upd-checker',
      tabId: 'updates',
      searchText: 'software updates github release check download install version',
      render: () => (
        <div key="upd-checker" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] pb-3.5">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-white">
                  PulseDeck v{currentVersion}
                </span>

                {updateStatus === 'not-available' && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    Up to date
                  </span>
                )}
                {updateStatus === 'available' && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-accent/45 bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-slate-100">
                    <Sparkles className="h-3 w-3 text-accent" />
                    v{updateState?.latestVersion} available
                  </span>
                )}
                {updateStatus === 'downloaded' && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/45 bg-emerald-500/20 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    Ready to install
                  </span>
                )}
                {updateStatus === 'error' && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-300">
                    <AlertCircle className="h-3 w-3" />
                    Update failed
                  </span>
                )}
              </div>

              <p className="text-[11px] text-slate-400">
                {updateStatus === 'checking' && 'Checking GitHub Releases…'}
                {updateStatus === 'idle' && 'GitHub Releases (davide108/pulsedeck).'}
                {updateStatus === 'not-available' &&
                  `Up to date${updateState?.checkedAt ? ` · ${new Date(updateState.checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}.`}
                {updateStatus === 'available' &&
                  `${updateState?.releaseName || `v${updateState?.latestVersion ?? ''}`} available.`}
                {updateStatus === 'downloading' &&
                  `Downloading v${updateState?.latestVersion ?? ''}… ${Math.round(updateState?.downloadPercent ?? 0)}% (${formatBytes(updateState?.transferredBytes ?? 0)} / ${formatBytes(updateState?.totalBytes ?? 0)}${updateState?.bytesPerSecond ? ` · ${formatBytes(updateState.bytesPerSecond)}/s` : ''})`}
                {updateStatus === 'downloaded' &&
                  `v${updateState?.latestVersion ?? ''} ready. Restart to install.`}
                {updateStatus === 'error' && (updateState?.error || 'Could not reach GitHub Releases.')}
              </p>
              {updateStatus === 'downloaded' && updateState?.error && (
                <p className="text-[11px] text-rose-300">{updateState.error}</p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {updateStatus === 'downloaded' ? (
                <button
                  type="button"
                  onClick={() => void installUpdate()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-semibold text-white transition hover:brightness-110"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Restart &amp; Install</span>
                </button>
              ) : updateStatus === 'available' ? (
                <button
                  type="button"
                  onClick={() => void downloadUpdate()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-semibold text-white transition hover:brightness-110"
                >
                  {updateState?.canAutoInstall ? (
                    <>
                      <Download className="h-3.5 w-3.5" />
                      <span>Download &amp; Install</span>
                    </>
                  ) : (
                    <>
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Download Update</span>
                    </>
                  )}
                </button>
              ) : null}

              <button
                type="button"
                disabled={isCheckingUpdate || isDownloadingUpdate}
                onClick={() => void checkForUpdates()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-surfaceInset px-3 text-xs font-semibold text-slate-100 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isCheckingUpdate ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 text-slate-300" />
                )}
                <span>{isCheckingUpdate ? 'Checking…' : 'Check for Updates'}</span>
              </button>

              <button
                type="button"
                onClick={() => void openUpdateReleasePage()}
                title="Open GitHub Releases page"
                aria-label="Open GitHub Releases page"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-surfaceInset px-2.5 text-xs text-slate-300 transition hover:bg-white/10 hover:text-white"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {isDownloadingUpdate && (
            <div className="space-y-1.5">
              <div className="h-2 w-full overflow-hidden rounded-full bg-surfaceInset">
                <div
                  className="h-full rounded-full bg-accent transition-all duration-200"
                  style={{ width: `${Math.max(2, Math.min(100, updateState?.downloadPercent ?? 0))}%` }}
                />
              </div>
            </div>
          )}

          {updateState?.releaseNotes && (updateStatus === 'available' || updateStatus === 'downloaded') && (
            <div className="max-h-28 overflow-y-auto border-l-2 border-white/15 pl-3 text-xs leading-relaxed text-slate-300 whitespace-pre-wrap">
              {updateState.releaseNotes}
            </div>
          )}
        </div>
      )
    },
    {
      id: 'upd-auto-check',
      tabId: 'updates',
      searchText: 'updates check automatically startup github background',
      render: () => (
        <SettingRow
          key="upd-auto-check"
          title="Auto-Check on Startup"
          description="Check for updates when PulseDeck launches."
          control={
            <ToggleSwitch
              checked={autoCheckUpdates}
              onChange={setAutoCheckUpdates}
              label="Toggle automatic startup update checks"
            />
          }
        />
      )
    },
    // Shortcuts
    {
      id: 'key-shortcuts',
      tabId: 'shortcuts',
      searchText: 'keyboard shortcuts hotkeys media keys space shuffle repeat seek volume lyrics command palette',
      render: () => (
        <div key="key-shortcuts" className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
          {getShortcutsList().map((item) => (
            <div
              key={item.keys}
              className="flex items-center justify-between border-b border-white/[0.05] py-2 text-xs"
            >
              <span className="text-slate-300">{item.desc}</span>
              <kbd className="rounded border border-white/15 bg-surfaceInset px-2 py-0.5 font-mono text-[11px] font-medium text-slate-200">
                {item.keys}
              </kbd>
            </div>
          ))}
        </div>
      )
    }
  ]

  const trimmedQuery = searchQuery.trim().toLowerCase()
  const queryTokens = useMemo(
    () => trimmedQuery.split(/\s+/).filter(Boolean),
    [trimmedQuery]
  )
  const isSearching = queryTokens.length > 0

  const matchingByTab = useMemo(() => {
    const grouped = new Map<SettingsTabId, SearchableRowItem[]>()
    for (const tab of SETTINGS_TABS) {
      grouped.set(tab.id, [])
    }
    for (const item of allItems) {
      const tabMeta = SETTINGS_TABS.find((t) => t.id === item.tabId)!
      const combined = `${tabMeta.label} ${tabMeta.heading} ${item.searchText}`.toLowerCase()
      if (!isSearching || queryTokens.every((tok) => combined.includes(tok))) {
        grouped.get(item.tabId)?.push(item)
      }
    }
    return grouped
  }, [allItems, isSearching, queryTokens])

  const activeTabMeta =
    SETTINGS_TABS.find((t) => t.id === activeSettingsTab) ?? SETTINGS_TABS[0]

  const totalMatches = useMemo(() => {
    let count = 0
    for (const list of matchingByTab.values()) {
      count += list.length
    }
    return count
  }, [matchingByTab])

  return (
    <div className="flex h-full overflow-hidden bg-surface0">
      {/* Sticky Left Settings Sidebar */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-white/[0.08] bg-surface1">
        <div className="border-b border-white/[0.07] p-3">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter settings..."
              aria-label="Filter settings"
              className="h-8 w-full rounded-lg border border-white/10 bg-surfaceInset pl-8 pr-7 text-xs text-slate-100 placeholder:text-slate-400 focus-visible:border-accent/70 focus-visible:outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear settings filter"
                className="absolute right-2 text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <nav
          role="tablist"
          aria-orientation="vertical"
          aria-label="Settings categories"
          className="flex-1 space-y-0.5 overflow-y-auto p-2.5"
        >
          {SETTINGS_TABS.map((tab) => {
            const isSelected = !isSearching && activeSettingsTab === tab.id
            const tabMatches = matchingByTab.get(tab.id)?.length ?? 0
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => {
                  setSearchQuery('')
                  setActiveSettingsTab(tab.id)
                }}
                className={`group relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-r-full before:transition-opacity ${
                  isSelected
                    ? 'border border-accent/25 bg-accent/[0.11] text-white before:bg-accent before:opacity-100'
                    : 'border border-transparent text-slate-400 before:opacity-0 hover:bg-white/[0.04] hover:text-slate-100'
                }`}
              >
                {renderTabIcon(tab.id)}
                <span className="flex-1 truncate">{tab.label}</span>
                {isSearching ? (
                  tabMatches > 0 && (
                    <span className="rounded bg-accent/20 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-accent">
                      {tabMatches}
                    </span>
                  )
                ) : tab.id === 'updates' ? (
                  <span className="max-w-[72px] truncate rounded border border-white/10 bg-surfaceInset px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-slate-300">
                    v{currentVersion}
                  </span>
                ) : tab.id === 'party' && partySession?.active ? (
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                ) : null}
              </button>
            )
          })}
        </nav>

        <div className="border-t border-white/[0.07] p-3">
          {confirmReset ? (
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-slate-300">Restore all defaults?</p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleResetDefaults()}
                  className="h-7 flex-1 rounded-lg bg-rose-500 px-2 text-xs font-semibold text-white hover:bg-rose-400"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="h-7 flex-1 rounded-lg border border-white/10 bg-surfaceInset px-2 text-xs text-slate-300 hover:text-white"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-surfaceInset px-3 text-xs font-medium text-slate-300 hover:border-rose-500/35 hover:bg-rose-500/10 hover:text-rose-200 transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset All Settings</span>
            </button>
          )}
        </div>
      </aside>

      {/* Main Scrollable Settings Content Pane */}
      <div className="flex-1 overflow-y-auto px-6 py-6 lg:px-8">
        <div className="mx-auto max-w-3xl space-y-5 pb-8">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07] pb-3.5">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white">
                {isSearching ? 'Filtered Settings' : activeTabMeta.heading}
              </h1>
              {isSearching && (
                <p className="mt-0.5 text-xs text-slate-400">
                  {totalMatches} matching {totalMatches === 1 ? 'setting' : 'settings'} for &ldquo;
                  {searchQuery.trim()}&rdquo;
                </p>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold ${
                  autoDjConfig.enabled
                    ? 'border-accent/45 bg-accent/15 text-slate-100'
                    : 'border-white/10 bg-surfaceInset text-slate-300'
                }`}
              >
                <Radio
                  className={`h-3.5 w-3.5 ${
                    autoDjConfig.enabled ? 'text-accent animate-pulse' : 'text-slate-400'
                  }`}
                />
                <span>{autoDjConfig.enabled ? 'Auto-Mix Enabled' : 'Sequential Mode'}</span>
              </span>
            </div>
          </div>

          {isSearching ? (
            totalMatches === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-white/[0.08] bg-surface1 p-10 text-center">
                <Search className="mb-3 h-8 w-8 text-slate-400" />
                <p className="text-sm font-semibold text-white">No settings match your filter</p>
                <p className="mt-1 text-xs text-slate-400">
                  Try searching for BPM, font size, cue, theme, port, or shortcut.
                </p>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="mt-4 rounded-lg border border-white/10 bg-surfaceInset px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
                >
                  Clear filter
                </button>
              </div>
            ) : (
              SETTINGS_TABS.map((tab) => {
                const items = matchingByTab.get(tab.id) ?? []
                if (items.length === 0) return null
                return (
                  <SettingsSection key={tab.id} title={tab.heading}>
                    {items.map((item) => item.render())}
                  </SettingsSection>
                )
              })
            )
          ) : (
            <section className="space-y-4 rounded-xl border border-white/[0.08] bg-surface1 p-5">
              {(matchingByTab.get(activeTabMeta.id) ?? []).map((item) => item.render())}
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
