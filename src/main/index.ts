import fs from 'node:fs'
import path from 'node:path'
import {
  app,
  BrowserWindow,
  globalShortcut,
  Menu,
  type MenuItemConstructorOptions,
  type Rectangle,
  screen,
  shell
} from 'electron'
import { IPC_CHANNELS } from '../shared/ipc'
import type {
  MediaCommand,
  PartyPlaybackSnapshot,
  PartyTvCommand,
  ScanProgressEvent,
  UpdateState,
  WindowStateEvent
} from '../shared/types'
import { createDatabase } from './db/database'
import { createRepositories, type Repositories } from './db/repositories'
import { DesktopDownloadService } from './downloads/desktopDownloadService'
import {
  registerIpcHandlers,
  type PartyTvController,
  type WindowController
} from './ipcHandlers'
import { createLyricsService } from './lyrics/lyricsService'
import { PartyService } from './party/partyService'
import { registerMediaProtocol, registerMediaScheme } from './protocol'
import { createArtworkCache } from './scanner/artworkCache'
import { createFolderScanner, type FolderScanner } from './scanner/folderScanner'
import { createFolderWatcher, type FolderWatcher } from './scanner/folderWatcher'
import { PlaylistSyncService } from './sync/playlistSyncService'
import { createUpdateService } from './updater/updateService'
import {
  computeDefaultMiniPlayerBounds,
  computeMiniPlayerSnapBounds,
  interpolateWindowBounds
} from './window/miniPlayerSnap'

const DEFAULT_WIDTH = 1360
const DEFAULT_HEIGHT = 860
const MIN_WIDTH = 960
const MIN_HEIGHT = 620
const MINI_WIDTH = 392
const MINI_HEIGHT = 164
const WINDOW_BOUNDS_SETTINGS_KEY = 'windowBounds'

interface PersistedWindowBounds {
  x?: number
  y?: number
  width: number
  height: number
  isMaximized?: boolean
}

// Register media:// scheme privilege before app is ready.
registerMediaScheme()

if (process.platform === 'win32') {
  app.setAppUserModelId('com.pulsedeck.player')
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
}

let mainWindow: BrowserWindow | null = null
let partyTvWindow: BrowserWindow | null = null
let latestPartyPlayback: PartyPlaybackSnapshot = { nowPlaying: null, upNext: [] }
let isMiniPlayer = false
let restoreBounds: Rectangle | null = null
let lastMiniBounds: Rectangle | null = null
let wasMaximizedBeforeMini = false
let isProgrammaticMove = false
let miniAnimTimer: ReturnType<typeof setInterval> | null = null
let miniSnapTimer: ReturnType<typeof setTimeout> | null = null
let boundsSaveTimer: ReturnType<typeof setTimeout> | null = null
let tracksChangedTimer: ReturnType<typeof setTimeout> | null = null

function cancelMiniWindowTimers(): void {
  if (miniAnimTimer) {
    clearInterval(miniAnimTimer)
    miniAnimTimer = null
  }
  if (miniSnapTimer) {
    clearTimeout(miniSnapTimer)
    miniSnapTimer = null
  }
}

function animateWindowBounds(
  win: BrowserWindow,
  from: Rectangle,
  to: Rectangle,
  durationMs: number,
  onComplete?: () => void
): void {
  cancelMiniWindowTimers()
  if (win.isDestroyed()) return

  if (
    durationMs <= 0 ||
    (from.x === to.x && from.y === to.y && from.width === to.width && from.height === to.height)
  ) {
    isProgrammaticMove = true
    try {
      win.setBounds(to)
    } finally {
      isProgrammaticMove = false
    }
    onComplete?.()
    return
  }

  const startMs = Date.now()
  miniAnimTimer = setInterval(() => {
    if (win.isDestroyed()) {
      cancelMiniWindowTimers()
      return
    }
    const progress = Math.min(1, (Date.now() - startMs) / durationMs)
    const nextRect = interpolateWindowBounds(from, to, progress)
    isProgrammaticMove = true
    try {
      win.setBounds(nextRect)
    } finally {
      isProgrammaticMove = false
    }
    if (progress >= 1) {
      cancelMiniWindowTimers()
      onComplete?.()
    }
  }, 10)
}

function snapMiniPlayerToDisplayEdge(win: BrowserWindow): void {
  if (!isMiniPlayer || isProgrammaticMove || miniAnimTimer || win.isDestroyed()) return
  const currentBounds = win.getBounds()
  const displayWork = screen.getDisplayMatching(currentBounds).workArea
  const snapped = computeMiniPlayerSnapBounds(
    { ...currentBounds, width: MINI_WIDTH, height: MINI_HEIGHT },
    displayWork
  )
  lastMiniBounds = snapped
  if (snapped.x !== currentBounds.x || snapped.y !== currentBounds.y) {
    animateWindowBounds(win, currentBounds, snapped, 110)
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function rectanglesIntersectEnough(a: Rectangle, b: Rectangle): boolean {
  const overlapX = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
  const overlapY = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
  return overlapX >= 80 && overlapY >= 40
}

function validateWindowBounds(saved: PersistedWindowBounds | null): {
  bounds: Rectangle
  isMaximized: boolean
} {
  const primaryWorkArea = screen.getPrimaryDisplay().workArea
  const displays = screen.getAllDisplays()

  const rawWidth =
    typeof saved?.width === 'number' && Number.isFinite(saved.width)
      ? saved.width
      : DEFAULT_WIDTH
  const rawHeight =
    typeof saved?.height === 'number' && Number.isFinite(saved.height)
      ? saved.height
      : DEFAULT_HEIGHT

  if (
    saved &&
    typeof saved.x === 'number' &&
    Number.isFinite(saved.x) &&
    typeof saved.y === 'number' &&
    Number.isFinite(saved.y)
  ) {
    const candidate: Rectangle = {
      x: Math.round(saved.x),
      y: Math.round(saved.y),
      width: Math.round(rawWidth),
      height: Math.round(rawHeight)
    }

    const matchingDisplay = displays.find((d) =>
      rectanglesIntersectEnough(candidate, d.workArea)
    )

    if (matchingDisplay) {
      const work = matchingDisplay.workArea
      const width = clamp(candidate.width, Math.min(MIN_WIDTH, work.width), work.width)
      const height = clamp(candidate.height, Math.min(MIN_HEIGHT, work.height), work.height)
      const x = clamp(candidate.x, work.x, Math.max(work.x, work.x + work.width - width))
      const y = clamp(candidate.y, work.y, Math.max(work.y, work.y + work.height - height))
      return {
        bounds: { x, y, width, height },
        isMaximized: Boolean(saved.isMaximized)
      }
    }
  }

  const width = clamp(Math.round(rawWidth), Math.min(MIN_WIDTH, primaryWorkArea.width), primaryWorkArea.width)
  const height = clamp(
    Math.round(rawHeight),
    Math.min(MIN_HEIGHT, primaryWorkArea.height),
    primaryWorkArea.height
  )
  const x = Math.round(primaryWorkArea.x + (primaryWorkArea.width - width) / 2)
  const y = Math.round(primaryWorkArea.y + (primaryWorkArea.height - height) / 2)

  return {
    bounds: { x, y, width, height },
    isMaximized: Boolean(saved?.isMaximized)
  }
}

function sendToRenderer<T>(channel: string, payload?: T): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.webContents.isDestroyed()) return
  if (payload === undefined) {
    mainWindow.webContents.send(channel)
  } else {
    mainWindow.webContents.send(channel, payload)
  }
}

function sendToPartyTv<T>(channel: string, payload?: T): void {
  if (!partyTvWindow || partyTvWindow.isDestroyed()) return
  if (partyTvWindow.webContents.isDestroyed()) return
  if (payload === undefined) {
    partyTvWindow.webContents.send(channel)
  } else {
    partyTvWindow.webContents.send(channel, payload)
  }
}

function closePartyTvWindow(): void {
  if (!partyTvWindow || partyTvWindow.isDestroyed()) return
  partyTvWindow.close()
}

function openPartyTvWindow(): boolean {
  if (partyTvWindow && !partyTvWindow.isDestroyed()) {
    if (partyTvWindow.isMinimized()) partyTvWindow.restore()
    partyTvWindow.show()
    partyTvWindow.focus()
    return true
  }

  const displays = screen.getAllDisplays()
  const mainDisplay =
    mainWindow && !mainWindow.isDestroyed()
      ? screen.getDisplayMatching(mainWindow.getBounds())
      : screen.getPrimaryDisplay()
  const secondaryDisplay = displays.find((d) => d.id !== mainDisplay.id) ?? mainDisplay
  const targetArea = secondaryDisplay.workArea

  const tvWidth = Math.min(1280, targetArea.width)
  const tvHeight = Math.min(760, targetArea.height)
  const tvX = Math.round(targetArea.x + (targetArea.width - tvWidth) / 2)
  const tvY = Math.round(targetArea.y + (targetArea.height - tvHeight) / 2)

  const iconCandidate = path.join(__dirname, '../../resources/icon.png')
  const tvIcon = fs.existsSync(iconCandidate) ? iconCandidate : undefined

  const tvWin = new BrowserWindow({
    x: tvX,
    y: tvY,
    width: tvWidth,
    height: tvHeight,
    minWidth: 720,
    minHeight: 480,
    frame: true,
    autoHideMenuBar: true,
    ...(tvIcon ? { icon: tvIcon } : {}),
    backgroundColor: '#090A0F',
    show: false,
    title: 'PulseDeck — Party TV',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      sandbox: true
    }
  })

  tvWin.setMenuBarVisibility(false)
  tvWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  tvWin.webContents.on('will-navigate', (event, targetUrl) => {
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    if (devUrl && targetUrl.startsWith(devUrl)) return
    if (targetUrl.startsWith('file://')) return
    event.preventDefault()
  })

  tvWin.once('ready-to-show', () => {
    tvWin.show()
    sendToPartyTv(IPC_CHANNELS.EVENT_PARTY_PLAYBACK, latestPartyPlayback)
  })

  tvWin.on('closed', () => {
    if (partyTvWindow === tvWin) {
      partyTvWindow = null
    }
    sendToRenderer(IPC_CHANNELS.EVENT_PARTY_TV_STATE, false)
  })

  partyTvWindow = tvWin

  const rendererUrl = process.env['ELECTRON_RENDERER_URL']
  if (rendererUrl) {
    void tvWin.loadURL(`${rendererUrl}#party-tv`)
  } else {
    void tvWin.loadFile(path.join(__dirname, '../renderer/index.html'), {
      hash: 'party-tv'
    })
  }

  sendToRenderer(IPC_CHANNELS.EVENT_PARTY_TV_STATE, true)
  return true
}

function emitWindowState(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  const payload: WindowStateEvent = {
    isMaximized: isMiniPlayer ? false : mainWindow.isMaximized(),
    isMiniPlayer
  }
  sendToRenderer(IPC_CHANNELS.EVENT_WINDOW_STATE_CHANGED, payload)
}

function persistCurrentBounds(repos: Repositories): void {
  if (!mainWindow || mainWindow.isDestroyed() || isMiniPlayer) return
  const maximized = mainWindow.isMaximized()
  const rect = maximized ? mainWindow.getNormalBounds() : mainWindow.getBounds()
  repos.settings.setRaw(WINDOW_BOUNDS_SETTINGS_KEY, {
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    isMaximized: maximized
  } satisfies PersistedWindowBounds)
}

function setupApplicationMenu(): void {
  if (process.platform !== 'darwin') return

  const viewSubmenu: MenuItemConstructorOptions[] = [
    { role: 'togglefullscreen' }
  ]
  if (!app.isPackaged) {
    viewSubmenu.unshift(
      { role: 'reload' },
      { role: 'forceReload' },
      { role: 'toggleDevTools' },
      { type: 'separator' }
    )
  }

  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'View',
      submenu: viewSubmenu
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { role: 'front' },
        { role: 'close' }
      ]
    }
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function registerMediaShortcuts(): void {
  // On macOS, navigator.mediaSession handles hardware media keys natively without requiring Accessibility permission.
  if (process.platform === 'darwin') return

  const bindings: Array<[string, MediaCommand]> = [
    ['MediaPlayPause', 'play-pause'],
    ['MediaNextTrack', 'next'],
    ['MediaPreviousTrack', 'previous'],
    ['MediaStop', 'stop']
  ]

  for (const [accelerator, command] of bindings) {
    try {
      globalShortcut.register(accelerator, () => {
        sendToRenderer(IPC_CHANNELS.EVENT_MEDIA_COMMAND, command)
      })
    } catch (err) {
      console.warn(`[shortcuts] Failed to register ${accelerator}:`, err)
    }
  }
}

function createWindow(repos: Repositories): BrowserWindow {
  const saved = repos.settings.getRaw<PersistedWindowBounds>(WINDOW_BOUNDS_SETTINGS_KEY)
  const { bounds, isMaximized } = validateWindowBounds(saved)
  restoreBounds = { ...bounds }

  const isMac = process.platform === 'darwin'
  const linuxIconPath =
    process.platform === 'linux' ? path.join(__dirname, '../../resources/icon.png') : null
  const windowIcon = linuxIconPath && fs.existsSync(linuxIconPath) ? linuxIconPath : undefined

  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    ...(windowIcon ? { icon: windowIcon } : {}),
    ...(isMac
      ? {
          titleBarStyle: 'hiddenInset' as const,
          trafficLightPosition: { x: 14, y: 14 }
        }
      : { frame: false }),
    backgroundColor: '#090A0F',
    show: false,
    title: 'PulseDeck',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      sandbox: true
    }
  })

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  win.webContents.on('will-navigate', (event, targetUrl) => {
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    if (devUrl && targetUrl.startsWith(devUrl)) {
      return
    }
    if (targetUrl.startsWith('file://')) {
      return
    }
    event.preventDefault()
  })

  win.once('ready-to-show', () => {
    if (isMaximized) {
      win.maximize()
    }
    win.show()
    emitWindowState()
  })

  const scheduleBoundsSave = (): void => {
    if (isProgrammaticMove) return
    if (isMiniPlayer) {
      if (miniSnapTimer) clearTimeout(miniSnapTimer)
      miniSnapTimer = setTimeout(() => {
        miniSnapTimer = null
        snapMiniPlayerToDisplayEdge(win)
      }, 150)
      return
    }
    if (boundsSaveTimer) clearTimeout(boundsSaveTimer)
    boundsSaveTimer = setTimeout(() => {
      boundsSaveTimer = null
      persistCurrentBounds(repos)
    }, 300)
  }

  win.on('resize', scheduleBoundsSave)
  win.on('move', scheduleBoundsSave)
  win.on('moved', () => {
    if (!isMiniPlayer || isProgrammaticMove) return
    if (miniSnapTimer) {
      clearTimeout(miniSnapTimer)
      miniSnapTimer = null
    }
    snapMiniPlayerToDisplayEdge(win)
  })
  win.on('maximize', emitWindowState)
  win.on('unmaximize', emitWindowState)

  win.on('close', () => {
    cancelMiniWindowTimers()
    if (boundsSaveTimer) {
      clearTimeout(boundsSaveTimer)
      boundsSaveTimer = null
    }
    persistCurrentBounds(repos)
  })

  win.on('closed', () => {
    mainWindow = null
    closePartyTvWindow()
  })

  const rendererUrl = process.env['ELECTRON_RENDERER_URL']
  if (rendererUrl) {
    void win.loadURL(rendererUrl)
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  return win
}

app.on('second-instance', () => {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.focus()
})

if (gotSingleInstanceLock) {
  app.whenReady().then(async () => {
    const userDataDir = app.getPath('userData')
    const dbPath = path.join(userDataDir, 'library.db')
    const db = createDatabase(dbPath)
    const repos = createRepositories(db)
    const artworkCache = createArtworkCache(userDataDir)
    const lyricsService = createLyricsService({ repos })
    const updateService = createUpdateService({
      currentVersion: app.getVersion(),
      isPackaged: app.isPackaged,
      beforeQuitAndInstall: () => {
        app.releaseSingleInstanceLock()
      },
      onQuitAndInstallFailed: () => {
        app.requestSingleInstanceLock()
      },
      onStateChange: (state: UpdateState) => {
        sendToRenderer(IPC_CHANNELS.EVENT_UPDATE_STATE, state)
      },
      openExternal: (url: string) => shell.openExternal(url)
    })

    registerMediaProtocol(repos, artworkCache)

    const emitTracksChanged = (): void => {
      sendToRenderer(IPC_CHANNELS.EVENT_TRACKS_CHANGED)
    }

    const scheduleTracksChanged = (): void => {
      if (tracksChangedTimer) clearTimeout(tracksChangedTimer)
      tracksChangedTimer = setTimeout(() => {
        tracksChangedTimer = null
        emitTracksChanged()
      }, 450)
    }

    const scanner: FolderScanner = createFolderScanner({
      repos,
      artworkCache,
      onProgress: (event: ScanProgressEvent) => {
        sendToRenderer(IPC_CHANNELS.EVENT_SCAN_PROGRESS, event)
      },
      onTracksChanged: emitTracksChanged
    })

    const watcher: FolderWatcher = createFolderWatcher({
      repos,
      artworkCache,
      onTracksChanged: emitTracksChanged
    })

    const partyService = new PartyService({
      userDataDir,
      repos,
      scanner,
      artworkCache,
      onStateChanged: (partyState) => {
        sendToRenderer(IPC_CHANNELS.EVENT_PARTY_STATE, partyState)
        sendToPartyTv(IPC_CHANNELS.EVENT_PARTY_STATE, partyState)
        if (!partyState.active) {
          closePartyTvWindow()
        }
      },
      onTracksChanged: emitTracksChanged
    })

    const playlistSyncService = new PlaylistSyncService({
      repos,
      artworkCache,
      onStateChanged: (syncState) => {
        sendToRenderer(IPC_CHANNELS.EVENT_SYNC_STATE, syncState)
      }
    })

    const desktopDownloadService = new DesktopDownloadService({
      userDataDir,
      defaultMusicDir: app.getPath('music'),
      repos,
      scanner,
      watcher,
      onJobsChanged: (jobs) => {
        sendToRenderer(IPC_CHANNELS.EVENT_DOWNLOAD_JOBS, jobs)
      },
      onTracksChanged: emitTracksChanged
    })

    const partyTvController: PartyTvController = {
      openTvWindow: () => openPartyTvWindow(),
      closeTvWindow: () => closePartyTvWindow(),
      isTvWindowOpen: () => Boolean(partyTvWindow && !partyTvWindow.isDestroyed()),
      forwardPlayback: (snapshot: PartyPlaybackSnapshot) => {
        latestPartyPlayback = snapshot
        sendToPartyTv(IPC_CHANNELS.EVENT_PARTY_PLAYBACK, snapshot)
      },
      getLatestPlayback: () => latestPartyPlayback,
      forwardSpectrum: (bins: number[]) => {
        sendToPartyTv(IPC_CHANNELS.EVENT_PARTY_SPECTRUM, bins)
      },
      forwardCommandToMain: (command: PartyTvCommand) => {
        sendToRenderer(IPC_CHANNELS.EVENT_PARTY_TV_COMMAND, command)
      }
    }

    const windowController: WindowController = {
      minimize: () => {
        mainWindow?.minimize()
      },
      maximizeToggle: () => {
        if (!mainWindow || mainWindow.isDestroyed() || isMiniPlayer) return false
        if (mainWindow.isMaximized()) {
          mainWindow.unmaximize()
          return false
        }
        mainWindow.maximize()
        return true
      },
      close: () => {
        mainWindow?.close()
      },
      isMaximized: () => {
        if (!mainWindow || mainWindow.isDestroyed() || isMiniPlayer) return false
        return mainWindow.isMaximized()
      },
      setMiniPlayer: (enabled: boolean) => {
        if (!mainWindow || mainWindow.isDestroyed() || enabled === isMiniPlayer) return
        const win = mainWindow
        const reducedEffects = repos.settings.getAll().appearance.reducedEffects
        const animDuration = reducedEffects ? 0 : 210

        if (enabled) {
          cancelMiniWindowTimers()
          wasMaximizedBeforeMini = win.isMaximized()
          const startBounds = win.getBounds()
          restoreBounds = wasMaximizedBeforeMini ? win.getNormalBounds() : startBounds

          if (wasMaximizedBeforeMini) {
            isProgrammaticMove = true
            try {
              win.unmaximize()
              win.setBounds(startBounds)
            } finally {
              isProgrammaticMove = false
            }
          }

          isMiniPlayer = true
          if (process.platform === 'darwin') {
            win.setWindowButtonVisibility(false)
          }
          win.setMinimumSize(MINI_WIDTH, MINI_HEIGHT)
          win.setMaximizable(false)
          win.setAlwaysOnTop(true)

          const displays = screen.getAllDisplays()
          const reuseLast =
            lastMiniBounds &&
            displays.some((d) => rectanglesIntersectEnough(lastMiniBounds!, d.workArea))
          const targetDisplay = reuseLast
            ? screen.getDisplayMatching(lastMiniBounds!)
            : screen.getDisplayMatching(restoreBounds)
          const targetBounds = computeDefaultMiniPlayerBounds(
            targetDisplay.workArea,
            MINI_WIDTH,
            MINI_HEIGHT,
            reuseLast ? lastMiniBounds : null
          )
          lastMiniBounds = targetBounds

          emitWindowState()
          animateWindowBounds(win, startBounds, targetBounds, animDuration, () => {
            if (!win.isDestroyed() && isMiniPlayer) {
              win.setResizable(false)
            }
          })
          return
        }

        cancelMiniWindowTimers()
        const startMiniBounds = win.getBounds()
        lastMiniBounds = startMiniBounds
        isMiniPlayer = false
        if (process.platform === 'darwin') {
          win.setWindowButtonVisibility(true)
        }
        win.setAlwaysOnTop(false)
        win.setMaximizable(true)
        win.setResizable(true)

        const validated = validateWindowBounds(
          restoreBounds
            ? {
                x: restoreBounds.x,
                y: restoreBounds.y,
                width: restoreBounds.width,
                height: restoreBounds.height,
                isMaximized: wasMaximizedBeforeMini
              }
            : null
        )
        const targetDisplayWork = screen.getDisplayMatching(validated.bounds).workArea
        const targetBounds = wasMaximizedBeforeMini ? targetDisplayWork : validated.bounds

        emitWindowState()
        animateWindowBounds(win, startMiniBounds, targetBounds, animDuration, () => {
          if (win.isDestroyed() || isMiniPlayer) return
          win.setMinimumSize(MIN_WIDTH, MIN_HEIGHT)
          if (wasMaximizedBeforeMini) {
            win.maximize()
          } else {
            win.setBounds(validated.bounds)
          }
        })
      }
    }

    registerIpcHandlers({
      repos,
      scanner,
      watcher,
      artworkCache,
      lyricsService,
      updateService,
      partyService,
      playlistSyncService,
      desktopDownloadService,
      getMainWindow: () => mainWindow,
      windowController,
      partyTvController,
      emitTracksChanged,
      scheduleTracksChanged
    })

    setupApplicationMenu()
    mainWindow = createWindow(repos)
    registerMediaShortcuts()

    await watcher.syncFolders(repos.folders.list())
    void scanner.scanAllActive()

    let startupUpdateTimer: ReturnType<typeof setTimeout> | null = null
    if (app.isPackaged && repos.settings.getAll().autoCheckUpdates) {
      startupUpdateTimer = setTimeout(() => {
        startupUpdateTimer = null
        void updateService.checkForUpdates()
      }, 5000)
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createWindow(repos)
      }
    })

    let cleanedUp = false
    const cleanup = async (): Promise<void> => {
      if (cleanedUp) return
      cleanedUp = true
      globalShortcut.unregisterAll()
      if (startupUpdateTimer) {
        clearTimeout(startupUpdateTimer)
        startupUpdateTimer = null
      }
      if (boundsSaveTimer) {
        clearTimeout(boundsSaveTimer)
        boundsSaveTimer = null
      }
      if (tracksChangedTimer) {
        clearTimeout(tracksChangedTimer)
        tracksChangedTimer = null
      }
      closePartyTvWindow()
      desktopDownloadService.dispose()
      await playlistSyncService.shutdown()
      await partyService.shutdown()
      await watcher.closeAll()
      try {
        db.close()
      } catch {
        // Ignore DB close errors during shutdown.
      }
    }

    app.on('before-quit', () => {
      void cleanup()
    })

    app.on('will-quit', () => {
      globalShortcut.unregisterAll()
    })
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
