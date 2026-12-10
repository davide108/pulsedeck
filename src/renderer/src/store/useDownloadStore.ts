import { create } from 'zustand'
import { useLibraryStore } from '@/store/useLibraryStore'
import { usePlayerStore } from '@/store/usePlayerStore'
import type { DesktopDownloadInput, DesktopDownloadJob } from '@shared/types'

const handledCompletedIds = new Set<string>()

function mergeJob(jobs: DesktopDownloadJob[], incoming: DesktopDownloadJob): DesktopDownloadJob[] {
  const existingIdx = jobs.findIndex((j) => j.id === incoming.id)
  if (existingIdx >= 0) {
    const next = [...jobs]
    next[existingIdx] = incoming
    return next
  }
  return [incoming, ...jobs].slice(0, 30)
}

async function handleNewlyCompletedJob(job: DesktopDownloadJob): Promise<void> {
  if (job.status !== 'completed' || handledCompletedIds.has(job.id)) {
    return
  }
  handledCompletedIds.add(job.id)

  await useLibraryStore.getState().refreshAll()

  const track =
    job.trackId !== null && typeof window !== 'undefined' && window.api?.tracks?.getById
      ? await window.api.tracks.getById(job.trackId).catch(() => null)
      : null

  const player = usePlayerStore.getState()
  if (track && job.postAction === 'queue-next') {
    player.addTrackToAutoDjQueue(track)
    player.pushToast({
      type: 'info',
      title: 'Downloaded & Queued',
      message: `${track.artist} — ${track.title} added to Up Next.`
    })
    return
  }

  if (track && (job.postAction === 'deck-a' || job.postAction === 'deck-b')) {
    const deckId = job.postAction === 'deck-a' ? 'A' : 'B'
    await player.loadTrackToDeck(deckId, track, { autoplay: false })
    player.pushToast({
      type: 'info',
      title: `Downloaded to Deck ${deckId}`,
      message: `${track.artist} — ${track.title} loaded onto Deck ${deckId}.`
    })
    return
  }

  player.pushToast({
    type: 'info',
    title: 'Downloaded to Library',
    message: `${job.artist} — ${job.title} added and queued for DSP analysis.`
  })
}

interface DownloadState {
  jobs: DesktopDownloadJob[]
  defaultDownloadFolder: string
  isInitialized: boolean

  init: () => Promise<() => void>
  startDownload: (input: DesktopDownloadInput) => Promise<DesktopDownloadJob | null>
  cancelDownload: (jobId: string) => Promise<void>
  clearFinished: () => Promise<void>
  pickDownloadFolder: () => Promise<string | null>
}

export const useDownloadStore = create<DownloadState>((set) => ({
  jobs: [],
  defaultDownloadFolder: '',
  isInitialized: false,

  init: async () => {
    const downloadsApi = typeof window !== 'undefined' ? window.api?.downloads : undefined
    const onDownloadJobs = typeof window !== 'undefined' ? window.api?.events?.onDownloadJobs : undefined

    if (!downloadsApi) {
      set({ isInitialized: true })
      return () => {}
    }

    try {
      const [jobs, defaultFolder] = await Promise.all([
        downloadsApi.getJobs(),
        downloadsApi.getDefaultFolder()
      ])
      for (const job of jobs) {
        if (job.status === 'completed') {
          handledCompletedIds.add(job.id)
        }
      }
      set({
        jobs,
        defaultDownloadFolder: defaultFolder,
        isInitialized: true
      })
    } catch {
      set({ isInitialized: true })
    }

    if (!onDownloadJobs) {
      return () => {}
    }

    const unsub = onDownloadJobs((jobs) => {
      set({ jobs })
      for (const job of jobs) {
        if (job.status === 'completed' && !handledCompletedIds.has(job.id)) {
          void handleNewlyCompletedJob(job)
        }
      }
    })

    return () => {
      unsub()
    }
  },

  startDownload: async (input) => {
    const downloadsApi = typeof window !== 'undefined' ? window.api?.downloads : undefined
    if (!downloadsApi) return null

    const job = await downloadsApi.start(input)
    set((state) => ({ jobs: mergeJob(state.jobs, job) }))

    if (job.status === 'failed' && job.errorMessage) {
      usePlayerStore.getState().pushToast({
        type: 'error',
        title: 'Download Unavailable',
        message: job.errorMessage
      })
    } else if (job.status === 'completed' && !handledCompletedIds.has(job.id)) {
      void handleNewlyCompletedJob(job)
    }

    return job
  },

  cancelDownload: async (jobId) => {
    const downloadsApi = typeof window !== 'undefined' ? window.api?.downloads : undefined
    if (!downloadsApi) return
    const jobs = await downloadsApi.cancel(jobId)
    set({ jobs })
  },

  clearFinished: async () => {
    const downloadsApi = typeof window !== 'undefined' ? window.api?.downloads : undefined
    if (!downloadsApi) return
    const jobs = await downloadsApi.clearFinished()
    set({ jobs })
  },

  pickDownloadFolder: async () => {
    const downloadsApi = typeof window !== 'undefined' ? window.api?.downloads : undefined
    if (!downloadsApi) return null
    try {
      const chosen = await downloadsApi.pickFolder()
      if (chosen) {
        usePlayerStore.getState().updateLibrarySettings({ downloadFolderPath: chosen })
        usePlayerStore.getState().pushToast({
          type: 'info',
          title: 'Download Folder Updated',
          message: `New downloads will be saved in ${chosen}.`
        })
      }
      return chosen
    } catch (err) {
      usePlayerStore.getState().pushToast({
        type: 'error',
        title: 'Invalid Download Folder',
        message: err instanceof Error ? err.message : 'Unable to select folder.'
      })
      return null
    }
  }
}))

export function resetDownloadStoreHandledIds(): void {
  handledCompletedIds.clear()
}
