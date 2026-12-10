import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC_CHANNELS, type IpcApi } from '../shared/ipc'
import type {
  AppSettings,
  DesktopDownloadInput,
  DesktopDownloadJob,
  HotCueIndex,
  LyricsFetchOptions,
  MediaCommand,
  PartyClearScope,
  PartyModerationAction,
  PartyPlaybackSnapshot,
  PartySessionState,
  PartySettings,
  PartyTvCommand,
  PlayHistoryInput,
  PlaylistSyncSessionState,
  PlaylistSyncSource,
  SaveLyricsInput,
  ScanProgressEvent,
  TrackAnalysisPayload,
  TrackHotCue,
  TrackMetadataUpdateInput,
  TrackQueryFilter,
  UpdateState,
  WindowStateEvent
} from '../shared/types'

const api: IpcApi = {
  platform: process.platform,
  folders: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.FOLDERS_LIST),
    add: () => ipcRenderer.invoke(IPC_CHANNELS.FOLDERS_ADD),
    remove: (folderId: number) => ipcRenderer.invoke(IPC_CHANNELS.FOLDERS_REMOVE, folderId),
    toggleActive: (folderId: number, isActive: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.FOLDERS_TOGGLE_ACTIVE, folderId, isActive),
    rescan: (folderId?: number) => ipcRenderer.invoke(IPC_CHANNELS.FOLDERS_RESCAN, folderId)
  },

  tracks: {
    query: (filter?: TrackQueryFilter) => ipcRenderer.invoke(IPC_CHANNELS.TRACKS_QUERY, filter),
    getById: (id: number) => ipcRenderer.invoke(IPC_CHANNELS.TRACKS_GET_BY_ID, id),
    getFacets: () => ipcRenderer.invoke(IPC_CHANNELS.TRACKS_GET_FACETS),
    getPendingAnalysis: (limit?: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.TRACKS_GET_PENDING_ANALYSIS, limit),
    saveAnalysis: (payload: TrackAnalysisPayload) =>
      ipcRenderer.invoke(IPC_CHANNELS.TRACKS_SAVE_ANALYSIS, payload),
    markMissing: (trackId: number, isMissing: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.TRACKS_MARK_MISSING, trackId, isMissing),
    revealInFolder: (trackId: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.TRACKS_REVEAL_IN_FOLDER, trackId),
    updateMetadata: (trackId: number, patch: TrackMetadataUpdateInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.TRACKS_UPDATE_METADATA, trackId, patch),
    reloadMetadata: (trackId: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.TRACKS_RELOAD_METADATA, trackId),
    inspectFile: (trackId: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.TRACKS_INSPECT_FILE, trackId),
    pickArtwork: (trackId: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.TRACKS_PICK_ARTWORK, trackId),
    toggleLike: (trackId: number, liked?: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.TRACKS_TOGGLE_LIKE, trackId, liked),
    setHotCue: (trackId: number, cue: TrackHotCue) =>
      ipcRenderer.invoke(IPC_CHANNELS.TRACKS_SET_HOT_CUE, trackId, cue),
    clearHotCue: (trackId: number, slot: HotCueIndex) =>
      ipcRenderer.invoke(IPC_CHANNELS.TRACKS_CLEAR_HOT_CUE, trackId, slot),
    setBeatgridOffset: (trackId: number, offsetSec: number | null) =>
      ipcRenderer.invoke(IPC_CHANNELS.TRACKS_SET_BEATGRID_OFFSET, trackId, offsetSec)
  },

  lyrics: {
    getForTrack: (trackId: number, options?: LyricsFetchOptions) =>
      ipcRenderer.invoke(IPC_CHANNELS.LYRICS_GET_FOR_TRACK, trackId, options),
    save: (input: SaveLyricsInput) => ipcRenderer.invoke(IPC_CHANNELS.LYRICS_SAVE, input),
    importFile: (trackId: number) => ipcRenderer.invoke(IPC_CHANNELS.LYRICS_IMPORT_FILE, trackId),
    updateOffset: (trackId: number, offsetMs: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.LYRICS_UPDATE_OFFSET, trackId, offsetMs),
    delete: (trackId: number) => ipcRenderer.invoke(IPC_CHANNELS.LYRICS_DELETE, trackId)
  },

  playlists: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.PLAYLISTS_LIST),
    create: (name: string, description?: string | null) =>
      ipcRenderer.invoke(IPC_CHANNELS.PLAYLISTS_CREATE, name, description),
    rename: (playlistId: number, name: string, description?: string | null) =>
      ipcRenderer.invoke(IPC_CHANNELS.PLAYLISTS_RENAME, playlistId, name, description),
    delete: (playlistId: number) => ipcRenderer.invoke(IPC_CHANNELS.PLAYLISTS_DELETE, playlistId),
    addTrack: (playlistId: number, trackId: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.PLAYLISTS_ADD_TRACK, playlistId, trackId),
    removeTrack: (playlistId: number, trackId: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.PLAYLISTS_REMOVE_TRACK, playlistId, trackId),
    reorderTracks: (playlistId: number, orderedTrackIds: number[]) =>
      ipcRenderer.invoke(IPC_CHANNELS.PLAYLISTS_REORDER_TRACKS, playlistId, orderedTrackIds)
  },

  history: {
    recordPlay: (entry: PlayHistoryInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.HISTORY_RECORD_PLAY, entry),
    getRecent: (limit?: number) => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_GET_RECENT, limit)
  },

  settings: {
    getAll: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET_ALL),
    set: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) =>
      ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_SET, key, value)
  },

  window: {
    minimize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MINIMIZE),
    maximizeToggle: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MAXIMIZE_TOGGLE),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CLOSE),
    setMiniPlayer: (enabled: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.WINDOW_SET_MINI_PLAYER, enabled),
    isMaximized: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_IS_MAXIMIZED)
  },

  updater: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATER_GET_STATE),
    checkForUpdates: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATER_CHECK),
    downloadUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATER_DOWNLOAD),
    quitAndInstall: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATER_INSTALL),
    openReleasePage: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATER_OPEN_RELEASE_PAGE)
  },

  party: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.PARTY_GET_STATE),
    start: () => ipcRenderer.invoke(IPC_CHANNELS.PARTY_START),
    stop: () => ipcRenderer.invoke(IPC_CHANNELS.PARTY_STOP),
    updateSettings: (patch: Partial<PartySettings>) =>
      ipcRenderer.invoke(IPC_CHANNELS.PARTY_UPDATE_SETTINGS, patch),
    regeneratePin: () => ipcRenderer.invoke(IPC_CHANNELS.PARTY_REGENERATE_PIN),
    checkTools: () => ipcRenderer.invoke(IPC_CHANNELS.PARTY_CHECK_TOOLS),
    moderateRequest: (requestId: string, action: PartyModerationAction) =>
      ipcRenderer.invoke(IPC_CHANNELS.PARTY_MODERATE_REQUEST, requestId, action),
    clearRequests: (scope: PartyClearScope) =>
      ipcRenderer.invoke(IPC_CHANNELS.PARTY_CLEAR_REQUESTS, scope),
    cleanDownloads: () => ipcRenderer.invoke(IPC_CHANNELS.PARTY_CLEAN_DOWNLOADS),
    syncPlayback: (snapshot: PartyPlaybackSnapshot) => {
      ipcRenderer.send(IPC_CHANNELS.PARTY_SYNC_PLAYBACK, snapshot)
    },
    openTvWindow: () => ipcRenderer.invoke(IPC_CHANNELS.PARTY_TV_OPEN),
    closeTvWindow: () => ipcRenderer.invoke(IPC_CHANNELS.PARTY_TV_CLOSE),
    isTvWindowOpen: () => ipcRenderer.invoke(IPC_CHANNELS.PARTY_TV_IS_OPEN),
    getPlaybackSnapshot: () => ipcRenderer.invoke(IPC_CHANNELS.PARTY_GET_PLAYBACK),
    sendTvSpectrum: (bins: number[]) => {
      ipcRenderer.send(IPC_CHANNELS.PARTY_TV_SPECTRUM, bins)
    },
    sendTvCommand: (command: PartyTvCommand) => {
      ipcRenderer.send(IPC_CHANNELS.PARTY_TV_COMMAND, command)
    }
  },

  sync: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.SYNC_GET_STATE),
    startPlaylist: (source: PlaylistSyncSource) =>
      ipcRenderer.invoke(IPC_CHANNELS.SYNC_START_PLAYLIST, source),
    stop: () => ipcRenderer.invoke(IPC_CHANNELS.SYNC_STOP)
  },

  downloads: {
    searchOnline: (query: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.DOWNLOADS_SEARCH_ONLINE, query),
    start: (input: DesktopDownloadInput) => ipcRenderer.invoke(IPC_CHANNELS.DOWNLOADS_START, input),
    cancel: (jobId: string) => ipcRenderer.invoke(IPC_CHANNELS.DOWNLOADS_CANCEL, jobId),
    clearFinished: () => ipcRenderer.invoke(IPC_CHANNELS.DOWNLOADS_CLEAR_FINISHED),
    getJobs: () => ipcRenderer.invoke(IPC_CHANNELS.DOWNLOADS_GET_JOBS),
    pickFolder: () => ipcRenderer.invoke(IPC_CHANNELS.DOWNLOADS_PICK_FOLDER),
    getDefaultFolder: () => ipcRenderer.invoke(IPC_CHANNELS.DOWNLOADS_GET_DEFAULT_FOLDER)
  },

  events: {
    onScanProgress: (callback: (event: ScanProgressEvent) => void) => {
      const listener = (_event: IpcRendererEvent, payload: ScanProgressEvent): void => {
        callback(payload)
      }
      ipcRenderer.on(IPC_CHANNELS.EVENT_SCAN_PROGRESS, listener)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.EVENT_SCAN_PROGRESS, listener)
      }
    },

    onTracksChanged: (callback: () => void) => {
      const listener = (): void => {
        callback()
      }
      ipcRenderer.on(IPC_CHANNELS.EVENT_TRACKS_CHANGED, listener)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.EVENT_TRACKS_CHANGED, listener)
      }
    },

    onMediaCommand: (callback: (command: MediaCommand) => void) => {
      const listener = (_event: IpcRendererEvent, command: MediaCommand): void => {
        callback(command)
      }
      ipcRenderer.on(IPC_CHANNELS.EVENT_MEDIA_COMMAND, listener)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.EVENT_MEDIA_COMMAND, listener)
      }
    },

    onWindowStateChanged: (callback: (state: WindowStateEvent) => void) => {
      const listener = (_event: IpcRendererEvent, state: WindowStateEvent): void => {
        callback(state)
      }
      ipcRenderer.on(IPC_CHANNELS.EVENT_WINDOW_STATE_CHANGED, listener)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.EVENT_WINDOW_STATE_CHANGED, listener)
      }
    },

    onUpdateState: (callback: (state: UpdateState) => void) => {
      const listener = (_event: IpcRendererEvent, state: UpdateState): void => {
        callback(state)
      }
      ipcRenderer.on(IPC_CHANNELS.EVENT_UPDATE_STATE, listener)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.EVENT_UPDATE_STATE, listener)
      }
    },

    onPartyState: (callback: (state: PartySessionState) => void) => {
      const listener = (_event: IpcRendererEvent, state: PartySessionState): void => {
        callback(state)
      }
      ipcRenderer.on(IPC_CHANNELS.EVENT_PARTY_STATE, listener)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.EVENT_PARTY_STATE, listener)
      }
    },

    onPartyTvState: (callback: (open: boolean) => void) => {
      const listener = (_event: IpcRendererEvent, open: boolean): void => {
        callback(open)
      }
      ipcRenderer.on(IPC_CHANNELS.EVENT_PARTY_TV_STATE, listener)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.EVENT_PARTY_TV_STATE, listener)
      }
    },

    onPartyPlayback: (callback: (snapshot: PartyPlaybackSnapshot) => void) => {
      const listener = (_event: IpcRendererEvent, snapshot: PartyPlaybackSnapshot): void => {
        callback(snapshot)
      }
      ipcRenderer.on(IPC_CHANNELS.EVENT_PARTY_PLAYBACK, listener)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.EVENT_PARTY_PLAYBACK, listener)
      }
    },

    onPartySpectrum: (callback: (bins: number[]) => void) => {
      const listener = (_event: IpcRendererEvent, bins: number[]): void => {
        callback(bins)
      }
      ipcRenderer.on(IPC_CHANNELS.EVENT_PARTY_SPECTRUM, listener)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.EVENT_PARTY_SPECTRUM, listener)
      }
    },

    onPartyTvCommand: (callback: (command: PartyTvCommand) => void) => {
      const listener = (_event: IpcRendererEvent, command: PartyTvCommand): void => {
        callback(command)
      }
      ipcRenderer.on(IPC_CHANNELS.EVENT_PARTY_TV_COMMAND, listener)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.EVENT_PARTY_TV_COMMAND, listener)
      }
    },

    onSyncState: (callback: (state: PlaylistSyncSessionState) => void) => {
      const listener = (_event: IpcRendererEvent, state: PlaylistSyncSessionState): void => {
        callback(state)
      }
      ipcRenderer.on(IPC_CHANNELS.EVENT_SYNC_STATE, listener)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.EVENT_SYNC_STATE, listener)
      }
    },

    onDownloadJobs: (callback: (jobs: DesktopDownloadJob[]) => void) => {
      const listener = (_event: IpcRendererEvent, jobs: DesktopDownloadJob[]): void => {
        callback(jobs)
      }
      ipcRenderer.on(IPC_CHANNELS.EVENT_DOWNLOAD_JOBS, listener)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.EVENT_DOWNLOAD_JOBS, listener)
      }
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
