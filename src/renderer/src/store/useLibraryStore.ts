import { create } from 'zustand'
import { usePlayerStore } from '@/store/usePlayerStore'
import {
  DEFAULT_TRACK_TABLE_COLUMNS,
  type AutoDjScope,
  type DjPanelTab,
  type FolderRecord,
  type LibraryFacets,
  type LibraryView,
  type ListenDrawerTab,
  type PlaylistRecord,
  type ScanProgressEvent,
  type SettingsTabId,
  type SmartViewId,
  type TrackMetadataUpdateInput,
  type TrackQueryFilter,
  type TrackRecord,
  type TrackTableColumnId,
  type TrackTableColumnsConfig,
  type TrackTechnicalInfo,
  type WorkspaceMode
} from '@shared/types'

const DEFAULT_FACETS: LibraryFacets = {
  genres: [],
  keys: [],
  minBpm: null,
  maxBpm: null,
  totalTracks: 0,
  analyzedTracks: 0,
  likedTracks: 0
}

const DEFAULT_FILTER: TrackQueryFilter = {
  search: '',
  genre: null,
  camelotKey: null,
  bpmMin: null,
  bpmMax: null,
  folderId: null,
  sortBy: undefined,
  sortDir: 'asc'
}

const TABLE_COLUMNS_STORAGE_KEY = 'pulsedeck.trackTableColumns.v1'

function loadStoredTableColumns(): TrackTableColumnsConfig {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...DEFAULT_TRACK_TABLE_COLUMNS }
    }
    const raw = window.localStorage.getItem(TABLE_COLUMNS_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_TRACK_TABLE_COLUMNS }
    const parsed = JSON.parse(raw) as Partial<Record<TrackTableColumnId, unknown>>
    return {
      album: typeof parsed.album === 'boolean' ? parsed.album : true,
      genre: typeof parsed.genre === 'boolean' ? parsed.genre : true,
      bpm: typeof parsed.bpm === 'boolean' ? parsed.bpm : true,
      key: typeof parsed.key === 'boolean' ? parsed.key : true,
      energy: typeof parsed.energy === 'boolean' ? parsed.energy : true,
      liked: typeof parsed.liked === 'boolean' ? parsed.liked : true,
      duration: typeof parsed.duration === 'boolean' ? parsed.duration : true
    }
  } catch {
    return { ...DEFAULT_TRACK_TABLE_COLUMNS }
  }
}

function saveStoredTableColumns(cols: TrackTableColumnsConfig): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(TABLE_COLUMNS_STORAGE_KEY, JSON.stringify(cols))
    }
  } catch {
    // Ignore storage write failures (e.g. restricted webview contexts)
  }
}

function isListenLibraryView(view: LibraryView): boolean {
  return (
    view === 'tracks' ||
    view === 'albums' ||
    view === 'artists' ||
    view === 'playlist' ||
    view === 'smart'
  )
}

export interface AlbumSelection {
  album: string
  artist: string
}

interface LibraryState {
  activeView: LibraryView
  workspaceMode: WorkspaceMode
  lastListenView: LibraryView
  djPanelTab: DjPanelTab
  listenDrawerOpen: boolean
  listenDrawerTab: ListenDrawerTab
  inspectedTrackId: number | null
  commandPaletteOpen: boolean
  activeSettingsTab: SettingsTabId
  visibleTableColumns: TrackTableColumnsConfig
  activeSmartView: SmartViewId
  selectedPlaylistId: number | null
  selectedAlbum: AlbumSelection | null
  selectedArtist: string | null
  filter: TrackQueryFilter
  folders: FolderRecord[]
  tracks: TrackRecord[]
  allTracks: TrackRecord[]
  crateTracks: TrackRecord[]
  facets: LibraryFacets
  playlists: PlaylistRecord[]
  scanProgress: Record<number, ScanProgressEvent>
  isLoadingTracks: boolean
  isInitialized: boolean
  focusSearchNonce: number
  errorMessage: string | null
  editingTrack: TrackRecord | null

  init: () => Promise<() => void>
  refreshAll: () => Promise<void>
  refreshTracks: () => Promise<void>
  loadCrateTracks: (playlistId: number | null) => Promise<void>
  getScopedCandidates: (scope: AutoDjScope) => Promise<TrackRecord[]>

  setView: (
    view: LibraryView,
    options?: { smartView?: SmartViewId; playlistId?: number | null }
  ) => void
  setWorkspaceMode: (mode: WorkspaceMode) => void
  setDjPanelTab: (tab: DjPanelTab) => void
  setListenDrawerOpen: (open: boolean) => void
  toggleListenDrawer: () => void
  setListenDrawerTab: (tab: ListenDrawerTab) => void
  setInspectedTrackId: (trackId: number | null) => void
  setCommandPaletteOpen: (open: boolean) => void
  toggleCommandPalette: () => void
  setActiveSettingsTab: (tab: SettingsTabId) => void
  openSettingsTab: (tab: SettingsTabId) => void
  toggleTableColumn: (column: TrackTableColumnId) => void
  resetTableColumns: () => void
  setFilter: (partial: Partial<TrackQueryFilter>) => void
  resetFilter: () => void
  toggleSort: (column: NonNullable<TrackQueryFilter['sortBy']>) => void
  setSelectedAlbum: (album: AlbumSelection | null) => void
  setSelectedArtist: (artist: string | null) => void
  triggerFocusSearch: () => void
  clearError: () => void

  addFolder: () => Promise<FolderRecord | null>
  removeFolder: (folderId: number) => Promise<void>
  toggleFolderActive: (folderId: number, isActive: boolean) => Promise<void>
  rescanFolder: (folderId?: number) => Promise<void>

  createPlaylist: (name: string, description?: string | null) => Promise<PlaylistRecord | null>
  renamePlaylist: (
    playlistId: number,
    name: string,
    description?: string | null
  ) => Promise<void>
  deletePlaylist: (playlistId: number) => Promise<void>
  addTrackToPlaylist: (playlistId: number, trackId: number) => Promise<void>
  removeTrackFromPlaylist: (playlistId: number, trackId: number) => Promise<void>
  reorderPlaylistTracks: (playlistId: number, orderedTrackIds: number[]) => Promise<void>
  revealTrackInFolder: (trackId: number) => Promise<void>

  openTrackInfo: (track: TrackRecord) => void
  closeTrackInfo: () => void
  updateTrackMetadata: (
    trackId: number,
    patch: TrackMetadataUpdateInput
  ) => Promise<TrackRecord | null>
  reloadTrackMetadataFromFile: (trackId: number) => Promise<TrackRecord | null>
  pickTrackArtwork: (trackId: number) => Promise<TrackRecord | null>
  inspectTrackFile: (trackId: number) => Promise<TrackTechnicalInfo | null>
  toggleTrackLike: (trackId: number, liked?: boolean) => Promise<TrackRecord | null>
}

let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null
let tracksChangedDebounceTimer: ReturnType<typeof setTimeout> | null = null
let queryRequestToken = 0
let crateQueryRequestToken = 0

function buildEffectiveFilter(state: {
  activeView: LibraryView
  activeSmartView: SmartViewId
  selectedPlaylistId: number | null
  filter: TrackQueryFilter
}): TrackQueryFilter {
  const base: TrackQueryFilter = {
    search: state.filter.search?.trim() || undefined,
    genre: state.filter.genre || null,
    camelotKey: state.filter.camelotKey || null,
    bpmMin: state.filter.bpmMin ?? null,
    bpmMax: state.filter.bpmMax ?? null,
    folderId: state.filter.folderId ?? null,
    sortBy: state.filter.sortBy,
    sortDir: state.filter.sortDir ?? 'asc',
    includeMissing: false
  }

  if (state.activeView === 'playlist' && state.selectedPlaylistId !== null) {
    base.playlistId = state.selectedPlaylistId
    base.folderId = null
    base.smartView = null
  } else if (state.activeView === 'smart') {
    base.smartView = state.activeSmartView
    base.playlistId = null
  } else {
    base.playlistId = null
    base.smartView = null
  }

  return base
}

function isUnfilteredDefaultQuery(filter: TrackQueryFilter): boolean {
  return (
    !filter.search &&
    filter.genre == null &&
    filter.camelotKey == null &&
    filter.bpmMin == null &&
    filter.bpmMax == null &&
    filter.folderId == null &&
    filter.playlistId == null &&
    filter.smartView == null &&
    !filter.sortBy &&
    !filter.includeMissing
  )
}

export const useLibraryStore = create<LibraryState>((set, get) => {
  const likeMutationSeq = new Map<number, number>()

  const runTrackMutation = async (
    mutate: () => Promise<TrackRecord | null>,
    fallbackError: string
  ): Promise<TrackRecord | null> => {
    try {
      const updated = await mutate()
      if (!updated) return null
      set((state) => ({
        editingTrack: state.editingTrack?.id === updated.id ? updated : state.editingTrack,
        tracks: state.tracks.map((t) => (t.id === updated.id ? updated : t)),
        allTracks: state.allTracks.map((t) => (t.id === updated.id ? updated : t)),
        crateTracks: state.crateTracks.map((t) => (t.id === updated.id ? updated : t))
      }))
      usePlayerStore.getState().refreshActiveTrack(updated)
      await get().refreshAll()
      return updated
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : fallbackError })
      return null
    }
  }

  return {
  activeView: 'tracks',
  workspaceMode: 'listen',
  lastListenView: 'tracks',
  djPanelTab: 'queue',
  listenDrawerOpen: true,
  listenDrawerTab: 'now-playing',
  inspectedTrackId: null,
  commandPaletteOpen: false,
  activeSettingsTab: 'appearance',
  visibleTableColumns: loadStoredTableColumns(),
  activeSmartView: 'all',
  selectedPlaylistId: null,
  selectedAlbum: null,
  selectedArtist: null,
  filter: { ...DEFAULT_FILTER },
  folders: [],
  tracks: [],
  allTracks: [],
  crateTracks: [],
  facets: { ...DEFAULT_FACETS },
  playlists: [],
  scanProgress: {},
  isLoadingTracks: false,
  isInitialized: false,
  focusSearchNonce: 0,
  errorMessage: null,
  editingTrack: null,

  init: async () => {
    await get().refreshAll()
    set({ isInitialized: true })

    const unsubTracks = window.api.events.onTracksChanged(() => {
      if (tracksChangedDebounceTimer) {
        clearTimeout(tracksChangedDebounceTimer)
      }
      tracksChangedDebounceTimer = setTimeout(() => {
        tracksChangedDebounceTimer = null
        void get().refreshAll()
      }, 150)
    })

    const unsubScan = window.api.events.onScanProgress((event) => {
      set((state) => ({
        scanProgress: {
          ...state.scanProgress,
          [event.folderId]: event
        }
      }))

      if (event.phase === 'done') {
        void get().refreshAll()
        setTimeout(() => {
          set((state) => {
            const current = state.scanProgress[event.folderId]
            if (!current || current.phase !== 'done') return state
            const next = { ...state.scanProgress }
            delete next[event.folderId]
            return { scanProgress: next }
          })
        }, 3500)
      }
    })

    return () => {
      unsubTracks()
      unsubScan()
      if (searchDebounceTimer) {
        clearTimeout(searchDebounceTimer)
        searchDebounceTimer = null
      }
      if (tracksChangedDebounceTimer) {
        clearTimeout(tracksChangedDebounceTimer)
        tracksChangedDebounceTimer = null
      }
    }
  },

  refreshAll: async () => {
    try {
      const effectiveFilter = buildEffectiveFilter(get())
      if (isUnfilteredDefaultQuery(effectiveFilter)) {
        const [folders, playlists, facets, tracks] = await Promise.all([
          window.api.folders.list(),
          window.api.playlists.list(),
          window.api.tracks.getFacets(),
          window.api.tracks.query({ includeMissing: false })
        ])
        set({ folders, playlists, facets, tracks, allTracks: tracks })
      } else {
        const [folders, playlists, facets, tracks, allTracks] = await Promise.all([
          window.api.folders.list(),
          window.api.playlists.list(),
          window.api.tracks.getFacets(),
          window.api.tracks.query(effectiveFilter),
          window.api.tracks.query({ includeMissing: false })
        ])
        set({ folders, playlists, facets, tracks, allTracks })
      }

      const { workspaceMode, selectedPlaylistId } = get()
      if (workspaceMode === 'crate' && selectedPlaylistId !== null) {
        await get().loadCrateTracks(selectedPlaylistId)
      }
    } catch (err) {
      set({
        errorMessage: err instanceof Error ? err.message : 'Failed to load music library'
      })
    }
  },

  refreshTracks: async () => {
    const token = ++queryRequestToken
    set({ isLoadingTracks: true })
    try {
      const effectiveFilter = buildEffectiveFilter(get())
      const tracks = await window.api.tracks.query(effectiveFilter)
      if (token === queryRequestToken) {
        set({ tracks, isLoadingTracks: false })
      }
    } catch (err) {
      if (token === queryRequestToken) {
        set({
          isLoadingTracks: false,
          errorMessage: err instanceof Error ? err.message : 'Failed to query tracks'
        })
      }
    }
  },

  loadCrateTracks: async (playlistId) => {
    const token = ++crateQueryRequestToken
    if (playlistId === null) {
      set({ crateTracks: [] })
      return
    }
    try {
      const tracks = await window.api.tracks.query({ playlistId, includeMissing: false })
      if (token === crateQueryRequestToken) {
        set({ crateTracks: tracks })
      }
    } catch (err) {
      if (token === crateQueryRequestToken) {
        set({
          errorMessage: err instanceof Error ? err.message : 'Failed to load crate tracks'
        })
      }
    }
  },

  getScopedCandidates: async (scope) => {
    if (scope.type === 'folder') {
      return window.api.tracks.query({ folderId: scope.folderId, includeMissing: false })
    }
    if (scope.type === 'playlist') {
      return window.api.tracks.query({ playlistId: scope.playlistId, includeMissing: false })
    }
    if (scope.type === 'liked') {
      return window.api.tracks.query({ smartView: 'liked', includeMissing: false })
    }
    const cached = get().allTracks
    if (cached.length > 0) return cached
    return window.api.tracks.query({ includeMissing: false })
  },

  setView: (view, options) => {
    set((state) => {
      const nextSmart = options?.smartView ?? state.activeSmartView
      const nextPlaylist =
        options?.playlistId !== undefined ? options.playlistId : state.selectedPlaylistId

      // Clear explicit sort when entering playlist or smart view so natural ordering takes effect
      const shouldResetSort =
        (view === 'playlist' || view === 'smart') && state.activeView !== view

      let nextMode = state.workspaceMode
      if (isListenLibraryView(view)) {
        nextMode = 'listen'
      } else if (view === 'folders') {
        nextMode = 'crate'
      } else if (view === 'autodj') {
        nextMode = state.workspaceMode === 'party' ? 'party' : 'dj'
      }

      return {
        activeView: view,
        workspaceMode: nextMode,
        lastListenView: isListenLibraryView(view) ? view : state.lastListenView,
        activeSmartView: nextSmart,
        selectedPlaylistId: nextPlaylist,
        selectedAlbum: view === 'albums' ? state.selectedAlbum : null,
        selectedArtist: view === 'artists' ? state.selectedArtist : null,
        filter: shouldResetSort ? { ...state.filter, sortBy: undefined } : state.filter
      }
    })
    if (view !== 'folders' && view !== 'autodj' && view !== 'settings') {
      void get().refreshTracks()
    }
  },

  setWorkspaceMode: (mode) => {
    usePlayerStore.getState().setNowPlayingOpen(false)
    if (mode === 'listen') {
      set((state) => {
        const target = isListenLibraryView(state.lastListenView) ? state.lastListenView : 'tracks'
        const shouldResetSort =
          (target === 'playlist' || target === 'smart') && state.activeView !== target
        return {
          workspaceMode: 'listen',
          activeView: target,
          lastListenView: target,
          selectedAlbum: target === 'albums' ? state.selectedAlbum : null,
          selectedArtist: target === 'artists' ? state.selectedArtist : null,
          filter: shouldResetSort ? { ...state.filter, sortBy: undefined } : state.filter
        }
      })
      void get().refreshTracks()
      return
    }
    if (mode === 'crate') {
      set({
        workspaceMode: 'crate',
        activeView: 'folders',
        selectedAlbum: null,
        selectedArtist: null
      })
      return
    }
    if (mode === 'dj') {
      set((state) => ({
        workspaceMode: 'dj',
        activeView: 'autodj',
        djPanelTab: state.djPanelTab === 'party' ? 'queue' : state.djPanelTab,
        selectedAlbum: null,
        selectedArtist: null
      }))
      return
    }
    set({
      workspaceMode: 'party',
      activeView: 'autodj',
      djPanelTab: 'party',
      selectedAlbum: null,
      selectedArtist: null
    })
  },

  setDjPanelTab: (tab) => set({ djPanelTab: tab }),
  setListenDrawerOpen: (open) => set({ listenDrawerOpen: open }),
  toggleListenDrawer: () => set((state) => ({ listenDrawerOpen: !state.listenDrawerOpen })),
  setListenDrawerTab: (tab) => set({ listenDrawerTab: tab }),
  setInspectedTrackId: (trackId) => set({ inspectedTrackId: trackId }),

  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  toggleCommandPalette: () => set((state) => ({ commandPaletteOpen: !state.commandPaletteOpen })),
  setActiveSettingsTab: (tab) => set({ activeSettingsTab: tab }),
  openSettingsTab: (tab) => {
    usePlayerStore.getState().setNowPlayingOpen(false)
    set({ activeSettingsTab: tab })
    get().setView('settings')
  },
  toggleTableColumn: (column) => {
    set((state) => {
      const next: TrackTableColumnsConfig = {
        ...state.visibleTableColumns,
        [column]: !state.visibleTableColumns[column]
      }
      saveStoredTableColumns(next)
      return { visibleTableColumns: next }
    })
  },
  resetTableColumns: () => {
    const next = { ...DEFAULT_TRACK_TABLE_COLUMNS }
    saveStoredTableColumns(next)
    set({ visibleTableColumns: next })
  },

  setFilter: (partial) => {
    const isSearchOnly =
      'search' in partial &&
      Object.keys(partial).every((k) => k === 'search')

    set((state) => ({
      filter: { ...state.filter, ...partial },
      selectedAlbum: null
    }))

    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer)
      searchDebounceTimer = null
    }

    if (isSearchOnly) {
      searchDebounceTimer = setTimeout(() => {
        searchDebounceTimer = null
        void get().refreshTracks()
      }, 170)
    } else {
      void get().refreshTracks()
    }
  },

  resetFilter: () => {
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer)
      searchDebounceTimer = null
    }
    set({
      filter: { ...DEFAULT_FILTER },
      selectedAlbum: null
    })
    void get().refreshTracks()
  },

  toggleSort: (column) => {
    set((state) => {
      const currentBy = state.filter.sortBy
      const currentDir = state.filter.sortDir ?? 'asc'
      let nextDir: 'asc' | 'desc' = 'asc'
      if (currentBy === column) {
        nextDir = currentDir === 'asc' ? 'desc' : 'asc'
      } else if (column === 'added_at' || column === 'play_count' || column === 'energy') {
        nextDir = 'desc'
      }
      return {
        filter: {
          ...state.filter,
          sortBy: column,
          sortDir: nextDir
        }
      }
    })
    void get().refreshTracks()
  },

  setSelectedAlbum: (album) => set({ selectedAlbum: album }),
  setSelectedArtist: (artist) => set({ selectedArtist: artist }),
  triggerFocusSearch: () => set((state) => ({ focusSearchNonce: state.focusSearchNonce + 1 })),
  clearError: () => set({ errorMessage: null }),

  addFolder: async () => {
    try {
      const folder = await window.api.folders.add()
      if (folder) {
        await get().refreshAll()
      }
      return folder
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : 'Failed to add folder' })
      return null
    }
  },

  removeFolder: async (folderId) => {
    try {
      await window.api.folders.remove(folderId)
      set((state) => ({
        filter:
          state.filter.folderId === folderId
            ? { ...state.filter, folderId: null }
            : state.filter
      }))
      await get().refreshAll()
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : 'Failed to remove folder' })
    }
  },

  toggleFolderActive: async (folderId, isActive) => {
    try {
      await window.api.folders.toggleActive(folderId, isActive)
      await get().refreshAll()
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : 'Failed to update folder' })
    }
  },

  rescanFolder: async (folderId) => {
    try {
      await window.api.folders.rescan(folderId)
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : 'Failed to rescan folder' })
    }
  },

  createPlaylist: async (name, description) => {
    const trimmed = name.trim()
    if (!trimmed) return null
    try {
      const created = await window.api.playlists.create(trimmed, description ?? null)
      const playlists = await window.api.playlists.list()
      set({ playlists })
      return created
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : 'Failed to create playlist' })
      return null
    }
  },

  renamePlaylist: async (playlistId, name, description) => {
    const trimmed = name.trim()
    if (!trimmed) return
    try {
      await window.api.playlists.rename(playlistId, trimmed, description)
      const playlists = await window.api.playlists.list()
      set({ playlists })
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : 'Failed to rename playlist' })
    }
  },

  deletePlaylist: async (playlistId) => {
    try {
      await window.api.playlists.delete(playlistId)
      const state = get()
      const wasSelected = state.selectedPlaylistId === playlistId
      const playlists = await window.api.playlists.list()
      if (wasSelected) {
        crateQueryRequestToken++
      }
      set({
        playlists,
        selectedPlaylistId: wasSelected ? null : state.selectedPlaylistId,
        crateTracks: wasSelected ? [] : state.crateTracks,
        activeView: wasSelected && state.activeView === 'playlist' ? 'tracks' : state.activeView
      })
      if (wasSelected) {
        await get().refreshTracks()
      }
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : 'Failed to delete playlist' })
    }
  },

  addTrackToPlaylist: async (playlistId, trackId) => {
    try {
      await window.api.playlists.addTrack(playlistId, trackId)
      const playlists = await window.api.playlists.list()
      set({ playlists })
      if (get().activeView === 'playlist' && get().selectedPlaylistId === playlistId) {
        await get().refreshTracks()
      }
      if (get().selectedPlaylistId === playlistId) {
        await get().loadCrateTracks(playlistId)
      }
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : 'Failed to add track to playlist' })
    }
  },

  removeTrackFromPlaylist: async (playlistId, trackId) => {
    try {
      await window.api.playlists.removeTrack(playlistId, trackId)
      const playlists = await window.api.playlists.list()
      set({ playlists })
      if (get().activeView === 'playlist' && get().selectedPlaylistId === playlistId) {
        await get().refreshTracks()
      }
      if (get().selectedPlaylistId === playlistId) {
        await get().loadCrateTracks(playlistId)
      }
    } catch (err) {
      set({
        errorMessage: err instanceof Error ? err.message : 'Failed to remove track from playlist'
      })
    }
  },

  reorderPlaylistTracks: async (playlistId, orderedTrackIds) => {
    try {
      await window.api.playlists.reorderTracks(playlistId, orderedTrackIds)
      if (get().activeView === 'playlist' && get().selectedPlaylistId === playlistId) {
        await get().refreshTracks()
      }
      if (get().selectedPlaylistId === playlistId) {
        await get().loadCrateTracks(playlistId)
      }
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : 'Failed to reorder playlist' })
    }
  },

  revealTrackInFolder: async (trackId) => {
    try {
      await window.api.tracks.revealInFolder(trackId)
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : 'Failed to reveal track' })
    }
  },

  openTrackInfo: (track) => set({ editingTrack: track }),

  closeTrackInfo: () => set({ editingTrack: null }),

  updateTrackMetadata: (trackId, patch) =>
    runTrackMutation(
      () => window.api.tracks.updateMetadata(trackId, patch),
      'Failed to update track metadata'
    ),

  reloadTrackMetadataFromFile: (trackId) =>
    runTrackMutation(
      () => window.api.tracks.reloadMetadata(trackId),
      'Failed to reload track metadata from file'
    ),

  pickTrackArtwork: (trackId) =>
    runTrackMutation(
      () => window.api.tracks.pickArtwork(trackId),
      'Failed to update track artwork'
    ),

  inspectTrackFile: async (trackId) => {
    try {
      return await window.api.tracks.inspectFile(trackId)
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : 'Failed to inspect track file' })
      return null
    }
  },

  toggleTrackLike: async (trackId, liked) => {
    const prevState = get()
    const prevTracks = prevState.tracks
    const prevAllTracks = prevState.allTracks
    const prevCrateTracks = prevState.crateTracks
    const prevEditingTrack = prevState.editingTrack
    const prevFacets = prevState.facets
    const playerActiveTrack = usePlayerStore.getState().activeTrack
    const existing =
      prevTracks.find((t) => t.id === trackId) ??
      prevAllTracks.find((t) => t.id === trackId) ??
      prevCrateTracks.find((t) => t.id === trackId) ??
      (prevEditingTrack?.id === trackId ? prevEditingTrack : undefined) ??
      (playerActiveTrack?.id === trackId ? playerActiveTrack : undefined)

    const prevLiked = Boolean(existing?.isLiked)
    const nextLiked = liked !== undefined ? liked : !prevLiked
    const nextLikedAt = nextLiked ? (existing?.likedAt ?? Date.now()) : null
    const likedDelta = existing ? (nextLiked === prevLiked ? 0 : nextLiked ? 1 : -1) : 0

    const seq = (likeMutationSeq.get(trackId) ?? 0) + 1
    likeMutationSeq.set(trackId, seq)

    const applyLikePatch = (track: TrackRecord): TrackRecord =>
      track.id === trackId ? { ...track, isLiked: nextLiked, likedAt: nextLikedAt } : track

    set((state) => {
      const inLikedSmartView = state.activeView === 'smart' && state.activeSmartView === 'liked'
      const nextTracks =
        inLikedSmartView && !nextLiked
          ? state.tracks.filter((t) => t.id !== trackId)
          : state.tracks.map(applyLikePatch)
      return {
        tracks: nextTracks,
        allTracks: state.allTracks.map(applyLikePatch),
        crateTracks: state.crateTracks.map(applyLikePatch),
        editingTrack:
          state.editingTrack?.id === trackId
            ? applyLikePatch(state.editingTrack)
            : state.editingTrack,
        facets: {
          ...state.facets,
          likedTracks: Math.max(0, state.facets.likedTracks + likedDelta)
        }
      }
    })

    if (existing) {
      usePlayerStore.getState().refreshActiveTrack(applyLikePatch(existing))
    }

    try {
      const updated = await window.api.tracks.toggleLike(trackId, nextLiked)
      if (likeMutationSeq.get(trackId) !== seq) {
        return updated
      }

      if (updated) {
        const listUpdated =
          updated.waveformPeaks !== null ? { ...updated, waveformPeaks: null } : updated
        set((state) => {
          const inLikedSmartView = state.activeView === 'smart' && state.activeSmartView === 'liked'
          const nextTracks =
            inLikedSmartView && !updated.isLiked
              ? state.tracks.filter((t) => t.id !== updated.id)
              : state.tracks.map((t) => (t.id === updated.id ? listUpdated : t))
          return {
            tracks: nextTracks,
            allTracks: state.allTracks.map((t) => (t.id === updated.id ? listUpdated : t)),
            crateTracks: state.crateTracks.map((t) => (t.id === updated.id ? listUpdated : t)),
            editingTrack: state.editingTrack?.id === updated.id ? updated : state.editingTrack
          }
        })
        usePlayerStore.getState().refreshActiveTrack(updated)

        if (
          get().activeView === 'smart' &&
          get().activeSmartView === 'liked' &&
          updated.isLiked &&
          !get().tracks.some((t) => t.id === updated.id)
        ) {
          void get().refreshTracks()
        }
      }
      return updated
    } catch (err) {
      if (likeMutationSeq.get(trackId) === seq) {
        set({
          tracks: prevTracks,
          allTracks: prevAllTracks,
          crateTracks: prevCrateTracks,
          editingTrack: prevEditingTrack,
          facets: prevFacets,
          errorMessage: err instanceof Error ? err.message : 'Failed to toggle liked status'
        })
        if (existing) {
          usePlayerStore.getState().refreshActiveTrack(existing)
        }
      }
      return null
    }
  }
}})
