import type {
  AppSettings,
  DesktopDownloadInput,
  DesktopDownloadJob,
  DesktopExternalSearchResult,
  FolderRecord,
  HotCueIndex,
  LibraryFacets,
  LyricsFetchOptions,
  MediaCommand,
  PartyClearScope,
  PartyModerationAction,
  PartyPlaybackSnapshot,
  PartySessionState,
  PartySettings,
  PartyToolStatus,
  PartyTvCommand,
  PlayHistoryInput,
  PlayHistoryRecord,
  PlaylistRecord,
  PlaylistSyncSessionState,
  PlaylistSyncSource,
  SaveLyricsInput,
  ScanProgressEvent,
  TrackAnalysisPayload,
  TrackHotCue,
  TrackLyricsRecord,
  TrackMetadataUpdateInput,
  TrackQueryFilter,
  TrackRecord,
  TrackTechnicalInfo,
  UpdateState,
  WindowStateEvent
} from './types'

export const IPC_CHANNELS = {
  FOLDERS_LIST: 'folders:list',
  FOLDERS_ADD: 'folders:add',
  FOLDERS_REMOVE: 'folders:remove',
  FOLDERS_TOGGLE_ACTIVE: 'folders:toggleActive',
  FOLDERS_RESCAN: 'folders:rescan',

  TRACKS_QUERY: 'tracks:query',
  TRACKS_GET_BY_ID: 'tracks:getById',
  TRACKS_GET_FACETS: 'tracks:getFacets',
  TRACKS_GET_PENDING_ANALYSIS: 'tracks:getPendingAnalysis',
  TRACKS_SAVE_ANALYSIS: 'tracks:saveAnalysis',
  TRACKS_MARK_MISSING: 'tracks:markMissing',
  TRACKS_REVEAL_IN_FOLDER: 'tracks:revealInFolder',
  TRACKS_UPDATE_METADATA: 'tracks:updateMetadata',
  TRACKS_RELOAD_METADATA: 'tracks:reloadMetadata',
  TRACKS_INSPECT_FILE: 'tracks:inspectFile',
  TRACKS_PICK_ARTWORK: 'tracks:pickArtwork',
  TRACKS_TOGGLE_LIKE: 'tracks:toggleLike',
  TRACKS_SET_HOT_CUE: 'tracks:setHotCue',
  TRACKS_CLEAR_HOT_CUE: 'tracks:clearHotCue',
  TRACKS_SET_BEATGRID_OFFSET: 'tracks:setBeatgridOffset',

  LYRICS_GET_FOR_TRACK: 'lyrics:getForTrack',
  LYRICS_SAVE: 'lyrics:save',
  LYRICS_IMPORT_FILE: 'lyrics:importFile',
  LYRICS_UPDATE_OFFSET: 'lyrics:updateOffset',
  LYRICS_DELETE: 'lyrics:delete',

  PLAYLISTS_LIST: 'playlists:list',
  PLAYLISTS_CREATE: 'playlists:create',
  PLAYLISTS_RENAME: 'playlists:rename',
  PLAYLISTS_DELETE: 'playlists:delete',
  PLAYLISTS_ADD_TRACK: 'playlists:addTrack',
  PLAYLISTS_REMOVE_TRACK: 'playlists:removeTrack',
  PLAYLISTS_REORDER_TRACKS: 'playlists:reorderTracks',

  HISTORY_RECORD_PLAY: 'history:recordPlay',
  HISTORY_GET_RECENT: 'history:getRecent',

  SETTINGS_GET_ALL: 'settings:getAll',
  SETTINGS_SET: 'settings:set',

  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE_TOGGLE: 'window:maximizeToggle',
  WINDOW_CLOSE: 'window:close',
  WINDOW_SET_MINI_PLAYER: 'window:setMiniPlayer',
  WINDOW_IS_MAXIMIZED: 'window:isMaximized',

  UPDATER_GET_STATE: 'updater:getState',
  UPDATER_CHECK: 'updater:check',
  UPDATER_DOWNLOAD: 'updater:download',
  UPDATER_INSTALL: 'updater:install',
  UPDATER_OPEN_RELEASE_PAGE: 'updater:openReleasePage',

  PARTY_GET_STATE: 'party:get-state',
  PARTY_START: 'party:start',
  PARTY_STOP: 'party:stop',
  PARTY_UPDATE_SETTINGS: 'party:update-settings',
  PARTY_REGENERATE_PIN: 'party:regenerate-pin',
  PARTY_CHECK_TOOLS: 'party:check-tools',
  PARTY_MODERATE_REQUEST: 'party:moderate-request',
  PARTY_CLEAR_REQUESTS: 'party:clear-requests',
  PARTY_CLEAN_DOWNLOADS: 'party:clean-downloads',
  PARTY_SYNC_PLAYBACK: 'party:sync-playback',
  PARTY_TV_OPEN: 'party:tv-open',
  PARTY_TV_CLOSE: 'party:tv-close',
  PARTY_TV_IS_OPEN: 'party:tv-is-open',
  PARTY_GET_PLAYBACK: 'party:get-playback',
  PARTY_TV_SPECTRUM: 'party:tv-spectrum',
  PARTY_TV_COMMAND: 'party:tv-command',

  SYNC_GET_STATE: 'sync:get-state',
  SYNC_START_PLAYLIST: 'sync:start-playlist',
  SYNC_STOP: 'sync:stop',

  DOWNLOADS_SEARCH_ONLINE: 'downloads:search-online',
  DOWNLOADS_START: 'downloads:start',
  DOWNLOADS_CANCEL: 'downloads:cancel',
  DOWNLOADS_CLEAR_FINISHED: 'downloads:clear-finished',
  DOWNLOADS_GET_JOBS: 'downloads:get-jobs',
  DOWNLOADS_PICK_FOLDER: 'downloads:pick-folder',
  DOWNLOADS_GET_DEFAULT_FOLDER: 'downloads:get-default-folder',

  EVENT_SCAN_PROGRESS: 'library:scanProgress',
  EVENT_TRACKS_CHANGED: 'library:tracksChanged',
  EVENT_MEDIA_COMMAND: 'media:command',
  EVENT_WINDOW_STATE_CHANGED: 'window:stateChanged',
  EVENT_UPDATE_STATE: 'updater:stateChanged',
  EVENT_PARTY_STATE: 'event:party-state',
  EVENT_PARTY_TV_STATE: 'event:party-tv-state',
  EVENT_PARTY_PLAYBACK: 'event:party-playback',
  EVENT_PARTY_SPECTRUM: 'event:party-spectrum',
  EVENT_PARTY_TV_COMMAND: 'event:party-tv-command',
  EVENT_SYNC_STATE: 'event:sync-state',
  EVENT_DOWNLOAD_JOBS: 'event:download-jobs'
} as const

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]

export interface IpcApi {
  platform: NodeJS.Platform
  folders: {
    list: () => Promise<FolderRecord[]>
    add: () => Promise<FolderRecord | null>
    remove: (folderId: number) => Promise<void>
    toggleActive: (folderId: number, isActive: boolean) => Promise<FolderRecord | null>
    rescan: (folderId?: number) => Promise<void>
  }
  tracks: {
    query: (filter?: TrackQueryFilter) => Promise<TrackRecord[]>
    getById: (id: number) => Promise<TrackRecord | null>
    getFacets: () => Promise<LibraryFacets>
    getPendingAnalysis: (limit?: number) => Promise<TrackRecord[]>
    saveAnalysis: (payload: TrackAnalysisPayload) => Promise<void>
    markMissing: (trackId: number, isMissing: boolean) => Promise<void>
    revealInFolder: (trackId: number) => Promise<void>
    updateMetadata: (trackId: number, patch: TrackMetadataUpdateInput) => Promise<TrackRecord | null>
    reloadMetadata: (trackId: number) => Promise<TrackRecord | null>
    inspectFile: (trackId: number) => Promise<TrackTechnicalInfo | null>
    pickArtwork: (trackId: number) => Promise<TrackRecord | null>
    toggleLike: (trackId: number, liked?: boolean) => Promise<TrackRecord | null>
    setHotCue: (trackId: number, cue: TrackHotCue) => Promise<TrackRecord | null>
    clearHotCue: (trackId: number, slot: HotCueIndex) => Promise<TrackRecord | null>
    setBeatgridOffset: (trackId: number, offsetSec: number | null) => Promise<TrackRecord | null>
  }
  lyrics: {
    getForTrack: (trackId: number, options?: LyricsFetchOptions) => Promise<TrackLyricsRecord | null>
    save: (input: SaveLyricsInput) => Promise<TrackLyricsRecord>
    importFile: (trackId: number) => Promise<TrackLyricsRecord | null>
    updateOffset: (trackId: number, offsetMs: number) => Promise<TrackLyricsRecord | null>
    delete: (trackId: number) => Promise<void>
  }
  playlists: {
    list: () => Promise<PlaylistRecord[]>
    create: (name: string, description?: string | null) => Promise<PlaylistRecord>
    rename: (
      playlistId: number,
      name: string,
      description?: string | null
    ) => Promise<PlaylistRecord | null>
    delete: (playlistId: number) => Promise<void>
    addTrack: (playlistId: number, trackId: number) => Promise<void>
    removeTrack: (playlistId: number, trackId: number) => Promise<void>
    reorderTracks: (playlistId: number, orderedTrackIds: number[]) => Promise<void>
  }
  history: {
    recordPlay: (entry: PlayHistoryInput) => Promise<PlayHistoryRecord>
    getRecent: (limit?: number) => Promise<PlayHistoryRecord[]>
  }
  settings: {
    getAll: () => Promise<AppSettings>
    set: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => Promise<AppSettings>
  }
  window: {
    minimize: () => Promise<void>
    maximizeToggle: () => Promise<boolean>
    close: () => Promise<void>
    setMiniPlayer: (enabled: boolean) => Promise<void>
    isMaximized: () => Promise<boolean>
  }
  updater: {
    getState: () => Promise<UpdateState>
    checkForUpdates: () => Promise<UpdateState>
    downloadUpdate: () => Promise<UpdateState>
    quitAndInstall: () => Promise<void>
    openReleasePage: () => Promise<void>
  }
  party: {
    getState: () => Promise<PartySessionState>
    start: () => Promise<PartySessionState>
    stop: () => Promise<PartySessionState>
    updateSettings: (patch: Partial<PartySettings>) => Promise<PartySessionState>
    regeneratePin: () => Promise<PartySessionState>
    checkTools: () => Promise<PartyToolStatus>
    moderateRequest: (requestId: string, action: PartyModerationAction) => Promise<PartySessionState>
    clearRequests: (scope: PartyClearScope) => Promise<PartySessionState>
    cleanDownloads: () => Promise<PartySessionState>
    syncPlayback: (snapshot: PartyPlaybackSnapshot) => void
    openTvWindow: () => Promise<boolean>
    closeTvWindow: () => Promise<void>
    isTvWindowOpen: () => Promise<boolean>
    getPlaybackSnapshot: () => Promise<PartyPlaybackSnapshot>
    sendTvSpectrum: (bins: number[]) => void
    sendTvCommand: (command: PartyTvCommand) => void
  }
  sync: {
    getState: () => Promise<PlaylistSyncSessionState>
    startPlaylist: (source: PlaylistSyncSource) => Promise<PlaylistSyncSessionState>
    stop: () => Promise<PlaylistSyncSessionState>
  }
  downloads: {
    searchOnline: (query: string) => Promise<DesktopExternalSearchResult>
    start: (input: DesktopDownloadInput) => Promise<DesktopDownloadJob>
    cancel: (jobId: string) => Promise<DesktopDownloadJob[]>
    clearFinished: () => Promise<DesktopDownloadJob[]>
    getJobs: () => Promise<DesktopDownloadJob[]>
    pickFolder: () => Promise<string | null>
    getDefaultFolder: () => Promise<string>
  }
  events: {
    onScanProgress: (callback: (event: ScanProgressEvent) => void) => () => void
    onTracksChanged: (callback: () => void) => () => void
    onMediaCommand: (callback: (command: MediaCommand) => void) => () => void
    onWindowStateChanged: (callback: (state: WindowStateEvent) => void) => () => void
    onUpdateState: (callback: (state: UpdateState) => void) => () => void
    onPartyState: (callback: (state: PartySessionState) => void) => () => void
    onPartyTvState: (callback: (open: boolean) => void) => () => void
    onPartyPlayback: (callback: (snapshot: PartyPlaybackSnapshot) => void) => () => void
    onPartySpectrum: (callback: (bins: number[]) => void) => () => void
    onPartyTvCommand: (callback: (command: PartyTvCommand) => void) => () => void
    onSyncState: (callback: (state: PlaylistSyncSessionState) => void) => () => void
    onDownloadJobs: (callback: (jobs: DesktopDownloadJob[]) => void) => () => void
  }
}
