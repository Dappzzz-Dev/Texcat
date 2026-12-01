import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Check,
  Clock3,
  ChevronDown,
  Copy,
  Download,
  Eye,
  FileText,
  Link2,
  ListChecks,
  LoaderCircle,
  LockKeyhole,
  Moon,
  PencilLine,
  Plus,
  ShieldCheck,
  Search,
  Share2,
  Star,
  Sun,
  Tag,
  Trash2,
  Undo2,
  Upload,
  UserRound,
  X,
} from 'lucide-react'
import {
  createNoteShare,
  getOwnedSharedNote,
  getPublicSharedNote,
  getShareClient,
  isShareId,
  loadShareRecords,
  revokeNoteShare,
  saveOwnedSharedNote,
  savePublicSharedNote,
  saveShareRecords,
  updateNoteShareAccess,
  type PublicSharedNote,
  type SharePermission,
  type SharedNoteRecord,
} from './lib/sharedNotes'
import {
  addNoteVersion,
  loadNoteHistory,
  makeNoteBackup,
  mergeNoteHistory,
  mergeNotes,
  parseNoteBackup,
  saveNoteHistory,
  taskLines,
  toggleTaskLine,
  type NoteData,
  type NoteVersion,
} from './lib/noteData'
import {
  getAccountClient,
  loadCloudNoteVersions,
  syncCloudNotes,
} from './lib/cloudNotes'
import './App.css'

type Filter = 'all' | 'favorites' | 'archived' | 'trash'
type Theme = 'light' | 'dark'
type DeleteConfirmation =
  | { type: 'note'; note: Note }
  | { type: 'empty-trash' }
  | { type: 'bulk'; action: 'trash' | 'delete'; noteIds: string[] }

type Note = NoteData

function TexcatMark() {
  return (
    <svg className="texcat-mark" viewBox="0 0 48 48" aria-hidden="true">
      <path
        d="M12 37V20.5L18 11l6 6 6-6 6 9.5V37a2 2 0 0 1-2 2H14a2 2 0 0 1-2-2Z"
        fill="var(--accent-strong)"
      />
      <circle cx="19.5" cy="24" r="1.25" fill="var(--accent-soft)" />
      <circle cx="28.5" cy="24" r="1.25" fill="var(--accent-soft)" />
      <path
        d="m22 27.5 2 1.5 2-1.5m-2 1.5v1.2m0-1.2c-1.3 1.5-2.5 1.8-4 1.8m4-1.8c1.3 1.5 2.5 1.8 4 1.8M18 35h12"
        fill="none"
        stroke="var(--accent-soft)"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.5"
      />
    </svg>
  )
}

const NOTES_KEY = 'texcat.notes.v1'
const THEME_KEY = 'texcat.theme.v1'
const DELETED_IDS_KEY = 'texcat.deleted-notes.v1'
const ACCOUNT_OWNER_KEY = 'texcat.account-owner.v1'

function makeId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`
}

function createSampleNotes(): Note[] {
  const now = Date.now()
  const makeSample = (
    title: string,
    body: string,
    tag: string,
    minutesAgo: number,
    favorite = false,
  ): Note => {
    const date = new Date(now - minutesAgo * 60_000).toISOString()
    return {
      id: makeId(),
      title,
      body,
      tag,
      createdAt: date,
      updatedAt: date,
      favorite,
      archived: false,
      deleted: false,
    }
  }

  return [
    makeSample(
      'Ide untuk halaman awal',
      'Buat ruang yang terasa ringan untuk menaruh pikiran.\n\nMulai dari judul yang jelas, lalu biarkan isi catatan jadi fokus utama.',
      'Ide',
      8,
      true,
    ),
    makeSample(
      'Hal yang perlu dibawa',
      '• Buku catatan\n• Charger\n• Botol minum\n• Jaket tipis',
      'Pribadi',
      48,
    ),
    makeSample(
      'Catatan rapat produk',
      'Fokus minggu ini:\n\n1. Rapikan alur membuat catatan\n2. Uji tampilan di layar kecil\n3. Pastikan catatan tersimpan otomatis',
      'Kerja',
      180,
    ),
    makeSample(
      'Pengingat kecil',
      'Tuliskan hal-hal yang ingin diingat di sini. Satu baris pun cukup.',
      'Ide',
      1_440,
    ),
  ]
}

function isNote(value: unknown): value is Note {
  if (typeof value !== 'object' || value === null) return false
  const note = value as Record<string, unknown>
  return (
    typeof note.id === 'string' &&
    typeof note.title === 'string' &&
    typeof note.body === 'string' &&
    typeof note.tag === 'string' &&
    typeof note.createdAt === 'string' &&
    Number.isFinite(Date.parse(note.createdAt)) &&
    typeof note.updatedAt === 'string' &&
    Number.isFinite(Date.parse(note.updatedAt)) &&
    typeof note.favorite === 'boolean' &&
    typeof note.archived === 'boolean' &&
    typeof note.deleted === 'boolean'
  )
}

function loadNotes(): Note[] {
  try {
    const stored = window.localStorage.getItem(NOTES_KEY)
    if (stored === null) return createSampleNotes()
    const parsed: unknown = JSON.parse(stored)
    return Array.isArray(parsed) ? parsed.filter(isNote) : createSampleNotes()
  } catch {
    return createSampleNotes()
  }
}

function loadDeletedIds(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(DELETED_IDS_KEY) ?? '{}')
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, string] =>
          typeof entry[0] === 'string' &&
          typeof entry[1] === 'string' &&
          Number.isFinite(Date.parse(entry[1])),
      ),
    )
  } catch {
    return {}
  }
}

function loadBoundAccountId() {
  try {
    return window.localStorage.getItem(ACCOUNT_OWNER_KEY)
  } catch {
    return null
  }
}

function loadTheme(): Theme {
  try {
    return window.localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

function relativeDate(value: string) {
  const elapsed = Math.max(0, Date.now() - Date.parse(value))
  const minutes = Math.floor(elapsed / 60_000)
  if (minutes < 1) return 'Baru saja'
  if (minutes < 60) return `${minutes} menit lalu`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} jam lalu`
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short' }).format(
    new Date(value),
  )
}

function fullDate(value: string) {
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}

function App() {
  const shareId = new URLSearchParams(window.location.search).get('share')
  if (shareId !== null) return <SharedNotePage shareId={shareId} />
  return <NotesWorkspace />
}

function NotesWorkspace() {
  const [notes, setNotes] = useState<Note[]>(loadNotes)
  const [deletedIds, setDeletedIds] = useState<Record<string, string>>(loadDeletedIds)
  const [noteHistory, setNoteHistory] = useState<Record<string, NoteVersion[]>>(loadNoteHistory)
  const [theme, setTheme] = useState<Theme>(loadTheme)
  const [filter, setFilter] = useState<Filter>('all')
  const [selectedTag, setSelectedTag] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedNoteIds, setSelectedNoteIds] = useState<Set<string>>(() => new Set())
  const [mobileEditorOpen, setMobileEditorOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [saveState, setSaveState] = useState<'saved' | 'saving'>('saved')
  const [storageError, setStorageError] = useState('')
  const [deleteConfirmation, setDeleteConfirmation] = useState<DeleteConfirmation | null>(null)
  const [shareRecords, setShareRecords] = useState<Record<string, SharedNoteRecord>>(loadShareRecords)
  const [shareTarget, setShareTarget] = useState<Note | null>(null)
  const [sharePermission, setSharePermission] = useState<SharePermission>('view')
  const [shareBusy, setShareBusy] = useState(false)
  const [shareError, setShareError] = useState('')
  const [shareCopied, setShareCopied] = useState(false)
  const [hydratedShareIds, setHydratedShareIds] = useState<Set<string>>(() => new Set())
  const [accountEmail, setAccountEmail] = useState<string | null>(null)
  const [accountUserId, setAccountUserId] = useState<string | null>(null)
  const [boundAccountId, setBoundAccountId] = useState<string | null>(loadBoundAccountId)
  const [accountMode, setAccountMode] = useState<'signin' | 'signup'>('signin')
  const [accountEmailInput, setAccountEmailInput] = useState('')
  const [accountPasswordInput, setAccountPasswordInput] = useState('')
  const [accountBusy, setAccountBusy] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [cloudSyncStatus, setCloudSyncStatus] = useState<
    'idle' | 'syncing' | 'synced' | 'conflict' | 'error'
  >('idle')
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyNoteId, setHistoryNoteId] = useState<string | null>(null)
  const [historyVersions, setHistoryVersions] = useState<NoteVersion[]>([])
  const [historyBusy, setHistoryBusy] = useState(false)
  const [shareExpiresAt, setShareExpiresAt] = useState('')
  const [sharePassword, setSharePassword] = useState('')
  const [changeSharePassword, setChangeSharePassword] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const importFileRef = useRef<HTMLInputElement>(null)
  const deleteCancelRef = useRef<HTMLButtonElement>(null)
  const deleteTriggerRef = useRef<HTMLElement | null>(null)
  const shareCloseRef = useRef<HTMLButtonElement>(null)
  const shareTriggerRef = useRef<HTMLElement | null>(null)
  const startedShareHydrationRef = useRef(new Set<string>())
  const localEditsDuringHydrationRef = useRef(new Map<string, string>())
  const lastSyncedShareContentRef = useRef(new Map<string, string>())
  const queuedShareContentRef = useRef(new Map<string, string>())
  const shareWriteQueuesRef = useRef(new Map<string, Promise<void>>())
  const notesRef = useRef(notes)
  const deletedIdsRef = useRef(deletedIds)
  const noteHistoryRef = useRef(noteHistory)
  const cloudSyncInFlightRef = useRef(false)
  const historyRequestIdRef = useRef(0)
  notesRef.current = notes
  deletedIdsRef.current = deletedIds
  noteHistoryRef.current = noteHistory

  const visibleNotes = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase('id')
    return notes
      .filter((note) => {
        if (filter === 'trash') return note.deleted
        if (note.deleted) return false
        if (filter === 'favorites') return note.favorite && !note.archived
        if (filter === 'archived') return note.archived
        return !note.archived
      })
      .filter((note) => !selectedTag || note.tag === selectedTag)
      .filter(
        (note) =>
          !normalizedQuery ||
          `${note.title}\n${note.body}\n${note.tag}`
            .toLocaleLowerCase('id')
            .includes(normalizedQuery),
      )
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
  }, [filter, notes, query, selectedTag])

  const selectedNote =
    visibleNotes.find((note) => note.id === selectedId) ?? visibleNotes[0] ?? null
  const showHistory = historyOpen && historyNoteId === selectedNote?.id
  const tags = useMemo(
    () => [...new Set(notes.filter((note) => !note.deleted && !note.archived && note.tag).map((note) => note.tag))],
    [notes],
  )
  const activeNoteCount = notes.filter((note) => !note.deleted && !note.archived).length
  const trashCount = notes.filter((note) => note.deleted).length
  const allVisibleNotesSelected =
    visibleNotes.length > 0 && visibleNotes.every((note) => selectedNoteIds.has(note.id))
  const selectedVisibleCount = visibleNotes.filter((note) => selectedNoteIds.has(note.id)).length

  function persistDeletedIds(next: Record<string, string>) {
    try {
      window.localStorage.setItem(DELETED_IDS_KEY, JSON.stringify(next))
      return true
    } catch {
      setStorageError('Riwayat hapus tidak bisa disimpan di browser ini.')
      return false
    }
  }

  function persistNoteHistory(next: Record<string, NoteVersion[]>) {
    try {
      saveNoteHistory(next)
      return true
    } catch {
      setStorageError('Riwayat catatan tidak bisa disimpan. Penyimpanan browser mungkin penuh.')
      return false
    }
  }

  const runCloudSync = useCallback(async () => {
    if (cloudSyncInFlightRef.current || !accountUserId) return
    if (boundAccountId && boundAccountId !== accountUserId) {
      setCloudSyncStatus('idle')
      return
    }
    cloudSyncInFlightRef.current = true
    setCloudSyncStatus('syncing')
    try {
      if (!boundAccountId) {
        window.localStorage.setItem(ACCOUNT_OWNER_KEY, accountUserId)
        setBoundAccountId(accountUserId)
      }
      const result = await syncCloudNotes(
        notesRef.current,
        deletedIdsRef.current,
        noteHistoryRef.current,
      )
      const nextDeletedIds = { ...deletedIdsRef.current, ...result.deletedIds }
      setDeletedIds(nextDeletedIds)
      let nextHistory = noteHistoryRef.current
      let hasConflict = false
      for (const localNote of notesRef.current) {
        const cloudNote = result.notes.find((note) => note.id === localNote.id)
        if (
          cloudNote &&
          Date.parse(cloudNote.updatedAt) > Date.parse(localNote.updatedAt) &&
          (cloudNote.title !== localNote.title || cloudNote.body !== localNote.body)
        ) {
          nextHistory = addNoteVersion(nextHistory, localNote, true)
          hasConflict = true
        }
      }
      if (nextHistory !== noteHistoryRef.current) setNoteHistory(nextHistory)
      const nextNotes = mergeNotes(notesRef.current, result.notes).filter((note) => {
        const deletedAt = nextDeletedIds[note.id]
        return !deletedAt || Date.parse(note.updatedAt) > Date.parse(deletedAt)
      })
      if (JSON.stringify(nextNotes) !== JSON.stringify(notesRef.current)) {
        setNotes(nextNotes)
      }
      persistDeletedIds(nextDeletedIds)
      if (nextHistory !== noteHistoryRef.current) persistNoteHistory(nextHistory)
      setCloudSyncStatus(hasConflict ? 'conflict' : 'synced')
    } catch (error) {
      setCloudSyncStatus('error')
      setStorageError(
        error instanceof Error ? `Sinkronisasi gagal: ${error.message}` : 'Sinkronisasi gagal.',
      )
    } finally {
      cloudSyncInFlightRef.current = false
    }
  }, [accountUserId, boundAccountId])

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      try {
        window.localStorage.setItem(NOTES_KEY, JSON.stringify(notes))
        setStorageError((current) =>
          current === 'Catatan belum tersimpan. Penyimpanan browser mungkin penuh.'
            ? ''
            : current,
        )
        setSaveState('saved')
      } catch {
        setStorageError('Catatan belum tersimpan. Penyimpanan browser mungkin penuh.')
        setSaveState('saved')
      }
    }, 250)
    return () => window.clearTimeout(timeout)
  }, [notes])

  useEffect(() => {
    const supabase = getAccountClient()
    if (!supabase) return

    let active = true
    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return
      if (error) {
        setStorageError(`Status akun tidak bisa dimuat: ${error.message}`)
        return
      }
      setAccountEmail(data.session?.user.email ?? null)
      setAccountUserId(data.session?.user.id ?? null)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      window.setTimeout(() => {
        if (!active) return
        setAccountEmail(session?.user.email ?? null)
        setAccountUserId(session?.user.id ?? null)
      }, 0)
    })
    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!accountUserId || (boundAccountId && boundAccountId !== accountUserId)) {
      return
    }
    const initialSync = window.setTimeout(() => void runCloudSync(), 0)
    const interval = window.setInterval(() => void runCloudSync(), 30_000)
    return () => {
      window.clearTimeout(initialSync)
      window.clearInterval(interval)
    }
  }, [accountUserId, boundAccountId, runCloudSync])

  useEffect(() => {
    if (!accountUserId || (boundAccountId && boundAccountId !== accountUserId)) return
    const timeout = window.setTimeout(() => void runCloudSync(), 1200)
    return () => window.clearTimeout(timeout)
  }, [accountUserId, boundAccountId, notes, runCloudSync])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    for (const [noteId, record] of Object.entries(shareRecords)) {
      if (startedShareHydrationRef.current.has(noteId)) continue
      startedShareHydrationRef.current.add(noteId)
      void getOwnedSharedNote(record)
        .then((remoteNote) => {
          if (remoteNote.expiresAt !== undefined || remoteNote.hasPassword !== undefined) {
            const current = shareRecords[noteId]
            if (current) {
              const updatedRecord = {
                ...current,
                permission: remoteNote.permission,
                expiresAt: remoteNote.expiresAt ?? null,
                hasPassword: remoteNote.hasPassword ?? false,
              }
              if (JSON.stringify(updatedRecord) !== JSON.stringify(current)) {
                const nextRecords = { ...shareRecords, [noteId]: updatedRecord }
                try {
                  saveShareRecords(nextRecords)
                  setShareRecords(nextRecords)
                } catch {
                  setStorageError('Pengaturan link tidak bisa disimpan di browser ini.')
                }
              }
            }
          }
          const remoteContent = JSON.stringify([remoteNote.title, remoteNote.body])
          const localEdit = localEditsDuringHydrationRef.current.get(noteId)
          lastSyncedShareContentRef.current.set(noteId, localEdit ?? remoteContent)
          if (!localEdit) {
            setNotes((current) =>
              current.map((note) =>
                note.id === noteId &&
                (note.title !== remoteNote.title || note.body !== remoteNote.body)
                  ? {
                      ...note,
                      title: remoteNote.title,
                      body: remoteNote.body,
                      updatedAt: remoteNote.updatedAt,
                    }
                  : note,
              ),
            )
          }
          setHydratedShareIds((current) => new Set(current).add(noteId))
        })
        .catch((error: unknown) => {
          setHydratedShareIds((current) => new Set(current).add(noteId))
          setStorageError(
            error instanceof Error
              ? `Catatan bersama tidak bisa dimuat: ${error.message}`
              : 'Catatan bersama tidak bisa dimuat.',
          )
        })
    }
  }, [shareRecords])

  useEffect(() => {
    for (const note of notes) {
      const record = shareRecords[note.id]
      if (!record || !hydratedShareIds.has(note.id)) continue

      const content = JSON.stringify([note.title, note.body])
      if (
        lastSyncedShareContentRef.current.get(note.id) === content ||
        queuedShareContentRef.current.get(note.id) === content
      ) {
        continue
      }
      queuedShareContentRef.current.set(note.id, content)

      const previousWrite = shareWriteQueuesRef.current.get(note.id) ?? Promise.resolve()
      const nextWrite = previousWrite
        .catch(() => undefined)
        .then(() => saveOwnedSharedNote(record, note.title, note.body))
        .then(() => {
          lastSyncedShareContentRef.current.set(note.id, content)
          if (localEditsDuringHydrationRef.current.get(note.id) === content) {
            localEditsDuringHydrationRef.current.delete(note.id)
          }
          if (queuedShareContentRef.current.get(note.id) === content) {
            queuedShareContentRef.current.delete(note.id)
          }
        })
        .catch((error: unknown) => {
          if (queuedShareContentRef.current.get(note.id) === content) {
            queuedShareContentRef.current.delete(note.id)
          }
          setStorageError(
            error instanceof Error
              ? `Perubahan catatan bersama tidak bisa disimpan: ${error.message}`
              : 'Perubahan catatan bersama tidak bisa disimpan.',
          )
        })
      shareWriteQueuesRef.current.set(note.id, nextWrite)
    }
  }, [hydratedShareIds, notes, shareRecords])

  useEffect(() => {
    if (hydratedShareIds.size === 0) return

    const interval = window.setInterval(() => {
      for (const [noteId, record] of Object.entries(shareRecords)) {
        if (!hydratedShareIds.has(noteId)) continue
        const localNote = notes.find((note) => note.id === noteId)
        if (!localNote) continue

        void getOwnedSharedNote(record)
          .then((remoteNote) => {
            const knownContent = lastSyncedShareContentRef.current.get(noteId)
            const localContent = JSON.stringify([localNote.title, localNote.body])
            const remoteContent = JSON.stringify([remoteNote.title, remoteNote.body])
            if (localContent !== knownContent) return

            if (remoteContent !== knownContent) {
              lastSyncedShareContentRef.current.set(noteId, remoteContent)
              setNotes((current) =>
                current.map((note) =>
                  note.id === noteId
                    ? {
                        ...note,
                        title: remoteNote.title,
                        body: remoteNote.body,
                        updatedAt: remoteNote.updatedAt,
                      }
                    : note,
                ),
              )
            }

            if (record.permission !== remoteNote.permission) {
              const nextRecords = {
                ...shareRecords,
                [noteId]: { ...record, permission: remoteNote.permission },
              }
              try {
                saveShareRecords(nextRecords)
                setShareRecords(nextRecords)
              } catch {
                setStorageError('Izin link berubah, tapi tidak bisa disimpan di browser ini.')
              }
            }
            if (
              remoteNote.expiresAt !== undefined &&
              (record.expiresAt ?? null) !== (remoteNote.expiresAt ?? null) ||
              remoteNote.hasPassword !== undefined &&
              (record.hasPassword ?? false) !== remoteNote.hasPassword
            ) {
              const nextRecords = {
                ...shareRecords,
                [noteId]: {
                  ...record,
                  permission: remoteNote.permission,
                  expiresAt: remoteNote.expiresAt ?? null,
                  hasPassword: remoteNote.hasPassword ?? false,
                },
              }
              try {
                saveShareRecords(nextRecords)
                setShareRecords(nextRecords)
              } catch {
                setStorageError('Pengaturan link berubah, tapi tidak bisa disimpan di browser ini.')
              }
            }
          })
          .catch((error: unknown) => {
            setStorageError(
              error instanceof Error
                ? `Catatan bersama tidak bisa diperbarui: ${error.message}`
                : 'Catatan bersama tidak bisa diperbarui.',
            )
          })
      }
    }, 4000)

    return () => window.clearInterval(interval)
  }, [hydratedShareIds, notes, shareRecords])

  useEffect(() => {
    if (!deleteConfirmation) return

    deleteCancelRef.current?.focus()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    function handleDialogKeys(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setDeleteConfirmation(null)
      }

      if (event.key !== 'Tab') return
      const buttons = document.querySelectorAll<HTMLButtonElement>(
        '.delete-dialog button:not(:disabled)',
      )
      const firstButton = buttons[0]
      const lastButton = buttons[buttons.length - 1]
      if (!firstButton || !lastButton) return
      if (event.shiftKey && document.activeElement === firstButton) {
        event.preventDefault()
        lastButton.focus()
      } else if (!event.shiftKey && document.activeElement === lastButton) {
        event.preventDefault()
        firstButton.focus()
      }
    }

    window.addEventListener('keydown', handleDialogKeys)
    return () => {
      window.removeEventListener('keydown', handleDialogKeys)
      document.body.style.overflow = previousOverflow
      if (deleteTriggerRef.current?.isConnected) deleteTriggerRef.current.focus()
    }
  }, [deleteConfirmation])

  useEffect(() => {
    if (!shareTarget) return

    shareCloseRef.current?.focus()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    function handleShareDialogKeys(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setShareTarget(null)
      }

      if (event.key !== 'Tab') return
      const controls = document.querySelectorAll<HTMLElement>(
        '.share-dialog button:not(:disabled), .share-dialog select:not(:disabled), .share-dialog input:not(:disabled)',
      )
      const firstControl = controls[0]
      const lastControl = controls[controls.length - 1]
      if (!firstControl || !lastControl) return
      if (event.shiftKey && document.activeElement === firstControl) {
        event.preventDefault()
        lastControl.focus()
      } else if (!event.shiftKey && document.activeElement === lastControl) {
        event.preventDefault()
        firstControl.focus()
      }
    }

    window.addEventListener('keydown', handleShareDialogKeys)
    return () => {
      window.removeEventListener('keydown', handleShareDialogKeys)
      document.body.style.overflow = previousOverflow
      if (shareTriggerRef.current?.isConnected) shareTriggerRef.current.focus()
    }
  }, [shareTarget])

  useEffect(() => {
    function handleShortcuts(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      if (event.key.toLowerCase() === 'c' && event.shiftKey) {
        const active = document.activeElement
        if (!(active instanceof HTMLTextAreaElement) || !active.classList.contains('note-body-input')) return
        event.preventDefault()
        const note = notesRef.current.find((item) => item.id === selectedId)
        if (note) addChecklistItem(note)
        return
      }
      if (event.shiftKey) return
      if (event.key.toLowerCase() === 'n') {
        event.preventDefault()
        createNote()
      }
      if (event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchRef.current?.focus()
      }
    }

    window.addEventListener('keydown', handleShortcuts)
    return () => window.removeEventListener('keydown', handleShortcuts)
  })

  function createNote() {
    const now = new Date().toISOString()
    const note: Note = {
      id: makeId(),
      title: '',
      body: '',
      tag: '',
      createdAt: now,
      updatedAt: now,
      favorite: false,
      archived: false,
      deleted: false,
    }
    setFilter('all')
    setSelectedTag(null)
    setQuery('')
    setSaveState('saving')
    setNotes((current) => [note, ...current])
    setSelectedId(note.id)
    setMobileEditorOpen(true)
  }

  function updateNote(id: string, patch: Partial<Note>) {
    const updatedAt = new Date().toISOString()
    if (shareRecords[id]) {
      const current = notes.find((note) => note.id === id)
      if (current) {
        const next = { ...current, ...patch }
        localEditsDuringHydrationRef.current.set(
          id,
          JSON.stringify([next.title, next.body]),
        )
      }
    }
    const before = notes.find((note) => note.id === id)
    if (
      before &&
      ((patch.title !== undefined && patch.title !== before.title) ||
        (patch.body !== undefined && patch.body !== before.body))
    ) {
      const nextHistory = addNoteVersion(noteHistory, before)
      if (nextHistory !== noteHistory) setNoteHistory(nextHistory)
      if (nextHistory !== noteHistory) persistNoteHistory(nextHistory)
    }
    setSaveState('saving')
    setNotes((current) =>
      current.map((note) => (note.id === id ? { ...note, ...patch, updatedAt } : note)),
    )
  }

  function chooseFilter(nextFilter: Filter) {
    setFilter(nextFilter)
    setSelectedTag(null)
    setSelectedId(null)
    setSelectionMode(false)
    setSelectedNoteIds(new Set())
    setMobileEditorOpen(false)
  }

  function chooseTag(tag: string) {
    setFilter('all')
    setSelectedTag(tag)
    setSelectedId(null)
    setSelectionMode(false)
    setSelectedNoteIds(new Set())
    setMobileEditorOpen(false)
  }

  function toggleSelectionMode() {
    setSelectionMode((current) => !current)
    setSelectedNoteIds(new Set())
  }

  function toggleNoteSelection(id: string) {
    setSelectedNoteIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleSelectAllVisible() {
    setSelectedNoteIds((current) => {
      const next = new Set(current)
      if (allVisibleNotesSelected) {
        visibleNotes.forEach((note) => next.delete(note.id))
      } else {
        visibleNotes.forEach((note) => next.add(note.id))
      }
      return next
    })
  }

  function toggleFavorite(note: Note) {
    updateNote(note.id, { favorite: !note.favorite })
  }

  function moveToTrash(note: Note) {
    updateNote(note.id, { deleted: true, archived: false })
    setSelectedId(null)
    setMobileEditorOpen(false)
  }

  function restoreNote(note: Note) {
    updateNote(note.id, { deleted: false })
    setMobileEditorOpen(false)
  }

  function requestPermanentDelete(note: Note) {
    const activeElement = document.activeElement
    deleteTriggerRef.current = activeElement instanceof HTMLElement ? activeElement : null
    setDeleteConfirmation({ type: 'note', note })
  }

  function requestEmptyTrash() {
    if (trashCount === 0) return
    const activeElement = document.activeElement
    deleteTriggerRef.current = activeElement instanceof HTMLElement ? activeElement : null
    setDeleteConfirmation({ type: 'empty-trash' })
  }

  function requestBulkAction() {
    const noteIds = [...selectedNoteIds].filter((id) =>
      visibleNotes.some((note) => note.id === id),
    )
    if (noteIds.length === 0) return
    const activeElement = document.activeElement
    deleteTriggerRef.current = activeElement instanceof HTMLElement ? activeElement : null
    setDeleteConfirmation({
      type: 'bulk',
      action: filter === 'trash' ? 'delete' : 'trash',
      noteIds,
    })
  }

  function confirmDeleteAction() {
    if (!deleteConfirmation) return
    setSaveState('saving')
    const deletedAt = new Date().toISOString()
    let permanentlyDeletedIds: string[] = []
    if (deleteConfirmation.type === 'note') {
      const noteId = deleteConfirmation.note.id
      permanentlyDeletedIds = [noteId]
      setNotes((current) => current.filter((note) => note.id !== noteId))
    } else if (deleteConfirmation.type === 'empty-trash') {
      permanentlyDeletedIds = notes.filter((note) => note.deleted).map((note) => note.id)
      setNotes((current) => current.filter((note) => !note.deleted))
    } else {
      const noteIds = new Set(deleteConfirmation.noteIds)
      if (deleteConfirmation.action === 'delete') {
        permanentlyDeletedIds = [...noteIds]
        setNotes((current) => current.filter((note) => !noteIds.has(note.id)))
      } else {
        setNotes((current) =>
          current.map((note) =>
            noteIds.has(note.id)
              ? { ...note, deleted: true, archived: false, updatedAt: deletedAt }
              : note,
          ),
        )
      }
    }
    if (permanentlyDeletedIds.length > 0) {
      const nextDeletedIds = { ...deletedIdsRef.current }
      for (const id of permanentlyDeletedIds) nextDeletedIds[id] = deletedAt
      setDeletedIds(nextDeletedIds)
      persistDeletedIds(nextDeletedIds)
    }
    setSelectedId(null)
    setSelectionMode(false)
    setSelectedNoteIds(new Set())
    setMobileEditorOpen(false)
    setDeleteConfirmation(null)
  }

  function toggleTheme() {
    const nextTheme = theme === 'light' ? 'dark' : 'light'
    setTheme(nextTheme)
    try {
      window.localStorage.setItem(THEME_KEY, nextTheme)
    } catch {
      setStorageError('Tema tidak bisa disimpan di browser ini.')
    }
  }

  function exportNotes() {
    try {
      const backup = makeNoteBackup(notes)
      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `texcat-cadangan-${new Date().toISOString().slice(0, 10)}.json`
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setStorageError('Cadangan catatan berhasil diunduh.')
    } catch {
      setStorageError('Cadangan catatan tidak bisa dibuat.')
    }
  }

  async function importNotes(file: File) {
    try {
      if (file.size > 10 * 1024 * 1024) {
        throw new Error('Ukuran file cadangan terlalu besar (maksimal 10 MB).')
      }
      const imported = parseNoteBackup(await file.text())
      const nextDeletedIds = { ...deletedIdsRef.current }
      for (const note of imported) {
        const deletedAt = nextDeletedIds[note.id]
        if (deletedAt && Date.parse(note.updatedAt) > Date.parse(deletedAt)) {
          delete nextDeletedIds[note.id]
        }
      }
      const nextNotes = mergeNotes(notesRef.current, imported).filter((note) => {
        const deletedAt = nextDeletedIds[note.id]
        return !deletedAt || Date.parse(note.updatedAt) > Date.parse(deletedAt)
      })
      setDeletedIds(nextDeletedIds)
      const tombstonesSaved = persistDeletedIds(nextDeletedIds)
      setNotes(nextNotes)
      setSelectedId(null)
      if (tombstonesSaved) {
        setStorageError(`${imported.length} catatan dari cadangan berhasil digabungkan.`)
      }
    } catch (error) {
      setStorageError(
        error instanceof Error ? `Impor gagal: ${error.message}` : 'File cadangan tidak bisa dibaca.',
      )
    }
  }

  async function submitAccount(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const supabase = getAccountClient()
    if (!supabase) {
      setStorageError('Akun belum bisa digunakan. Hubungkan Supabase terlebih dahulu.')
      return
    }
    setAccountBusy(true)
    try {
      const result = accountMode === 'signup'
        ? await supabase.auth.signUp({
            email: accountEmailInput.trim(),
            password: accountPasswordInput,
          })
        : await supabase.auth.signInWithPassword({
            email: accountEmailInput.trim(),
            password: accountPasswordInput,
          })
      if (result.error) throw new Error(result.error.message)
      if (accountMode === 'signup' && !result.data.session) {
        setStorageError('Akun dibuat. Cek email untuk mengonfirmasi, lalu masuk ke Texcat.')
        setAccountMode('signin')
      } else {
        setStorageError('Berhasil masuk. Catatan akan digabungkan dengan akunmu.')
      }
      setAccountPasswordInput('')
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : 'Akun tidak bisa diproses.')
    } finally {
      setAccountBusy(false)
    }
  }

  async function signOut() {
    const supabase = getAccountClient()
    if (!supabase) return
    setAccountBusy(true)
    try {
      const { error } = await supabase.auth.signOut()
      if (error) throw new Error(error.message)
      setCloudSyncStatus('idle')
      setStorageError('Berhasil keluar. Catatan tetap tersimpan di perangkat ini.')
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : 'Tidak bisa keluar dari akun.')
    } finally {
      setAccountBusy(false)
    }
  }

  function useCurrentAccountOnThisDevice() {
    if (!accountUserId) return
    try {
      window.localStorage.setItem(ACCOUNT_OWNER_KEY, accountUserId)
      setBoundAccountId(accountUserId)
      setStorageError('Catatan di perangkat ini akan digabungkan dengan akun yang dipilih.')
    } catch {
      setStorageError('Pilihan akun tidak bisa disimpan di perangkat ini.')
    }
  }

  async function openNoteHistory(note: Note) {
    const alreadyOpen = historyOpen && historyNoteId === note.id
    setHistoryOpen(!alreadyOpen)
    if (alreadyOpen) {
      historyRequestIdRef.current += 1
      setHistoryNoteId(null)
      return
    }
    const requestId = ++historyRequestIdRef.current
    setHistoryNoteId(note.id)
    setHistoryBusy(true)
    const localVersions = noteHistory[note.id] ?? []
    setHistoryVersions(localVersions)
    try {
      if (accountUserId && boundAccountId === accountUserId) {
        const cloudVersions = await loadCloudNoteVersions(note.id)
        if (requestId !== historyRequestIdRef.current) return
        const combined = mergeNoteHistory(noteHistory, cloudVersions)[note.id] ?? []
        const mergedHistory = mergeNoteHistory(noteHistoryRef.current, cloudVersions)
        setNoteHistory(mergedHistory)
        persistNoteHistory(mergedHistory)
        setHistoryVersions(combined)
      }
    } catch (error) {
      if (requestId !== historyRequestIdRef.current) return
      setStorageError(error instanceof Error ? `Riwayat cloud tidak bisa dimuat: ${error.message}` : 'Riwayat tidak bisa dimuat.')
    } finally {
      if (requestId === historyRequestIdRef.current) setHistoryBusy(false)
    }
  }

  function restoreNoteVersion(note: Note, version: NoteVersion) {
    updateNote(note.id, { title: version.title, body: version.body })
    setHistoryOpen(false)
    setHistoryNoteId(null)
    setStorageError('Versi catatan berhasil dipulihkan.')
  }

  function addChecklistItem(note: Note) {
    const body = note.body
    updateNote(note.id, { body: `${body}${body && !body.endsWith('\n') ? '\n' : ''}- [ ] ` })
  }

  function openShareDialog(note: Note) {
    const activeElement = document.activeElement
    shareTriggerRef.current = activeElement instanceof HTMLElement ? activeElement : null
    const existingShare = shareRecords[note.id]
    setSharePermission(existingShare?.permission ?? 'view')
    setShareExpiresAt(
      existingShare?.expiresAt
        ? new Date(Date.parse(existingShare.expiresAt) - new Date().getTimezoneOffset() * 60_000)
            .toISOString()
            .slice(0, 16)
        : '',
    )
    setSharePassword('')
    setChangeSharePassword(false)
    setShareError('')
    setShareCopied(false)
    setShareTarget(note)
  }

  function getShareUrl(record: SharedNoteRecord) {
    const url = new URL(window.location.href)
    url.search = ''
    url.hash = ''
    url.searchParams.set('share', record.shareId)
    return url.toString()
  }

  async function copyShareUrl(record: SharedNoteRecord) {
    try {
      await navigator.clipboard.writeText(getShareUrl(record))
      setShareCopied(true)
    } catch {
      setShareError('Tautan tidak bisa disalin. Salin tautan dari kotak di bawah.')
      setShareCopied(false)
    }
  }

  async function createShareLink() {
    if (!shareTarget) return
    setShareBusy(true)
    setShareError('')
    setShareCopied(false)
    let createdRecord: SharedNoteRecord | null = null
    try {
      createdRecord = await createNoteShare(
        shareTarget.title,
        shareTarget.body,
        sharePermission,
        shareExpiresAt ? new Date(shareExpiresAt).toISOString() : null,
        sharePassword.trim() || null,
      )
      const nextRecords = { ...shareRecords, [shareTarget.id]: createdRecord }
      try {
        saveShareRecords(nextRecords)
      } catch {
        await revokeNoteShare(createdRecord)
        throw new Error('Tautan dibuat tapi tidak bisa disimpan di perangkat ini. Coba lagi.')
      }
      startedShareHydrationRef.current.add(shareTarget.id)
      lastSyncedShareContentRef.current.set(
        shareTarget.id,
        JSON.stringify([shareTarget.title, shareTarget.body]),
      )
      setHydratedShareIds((current) => new Set(current).add(shareTarget.id))
      setShareRecords(nextRecords)
    } catch (error) {
      setShareError(error instanceof Error ? error.message : 'Tautan tidak bisa dibuat. Coba lagi.')
    } finally {
      setShareBusy(false)
    }
  }

  async function changeSharePermission(permission: SharePermission) {
    if (!shareTarget) return
    const record = shareRecords[shareTarget.id]
    setSharePermission(permission)
    if (!record || record.permission === permission) return

    setShareBusy(true)
    setShareError('')
    setShareCopied(false)
    try {
      const access = await updateNoteShareAccess(
        record,
        permission,
        record.expiresAt ?? null,
        null,
        false,
      )
      const nextRecords = {
        ...shareRecords,
        [shareTarget.id]: { ...record, ...access, permission },
      }
      setShareRecords(nextRecords)
      try {
        saveShareRecords(nextRecords)
      } catch {
        setShareError('Izin link sudah berubah, tapi tidak bisa disimpan di browser ini.')
      }
    } catch (error) {
      setSharePermission(record.permission)
      setShareError(error instanceof Error ? error.message : 'Izin tidak bisa diubah. Coba lagi.')
    } finally {
      setShareBusy(false)
    }
  }

  async function saveShareSecuritySettings() {
    if (!shareTarget) return
    const record = shareRecords[shareTarget.id]
    if (!record) return
    setShareBusy(true)
    setShareError('')
    try {
      const expiresAt = shareExpiresAt ? new Date(shareExpiresAt).toISOString() : null
      const changePassword = changeSharePassword
      const password = sharePassword.trim() || null
      if (changePassword && password === null && !record.hasPassword) {
        throw new Error('Masukkan password baru minimal 8 karakter.')
      }
      if (changePassword && password !== null && password.length < 8) {
        throw new Error('Password link minimal 8 karakter.')
      }
      const access = await updateNoteShareAccess(
        record,
        sharePermission,
        expiresAt,
        password,
        changePassword,
      )
      const nextRecords = {
        ...shareRecords,
        [shareTarget.id]: { ...record, ...access, permission: sharePermission },
      }
      setShareRecords(nextRecords)
      saveShareRecords(nextRecords)
      setSharePassword('')
      setChangeSharePassword(false)
      setShareError('')
    } catch (error) {
      setShareError(error instanceof Error ? error.message : 'Pengaturan link tidak bisa disimpan.')
    } finally {
      setShareBusy(false)
    }
  }

  async function revokeShareLink() {
    if (!shareTarget) return
    const record = shareRecords[shareTarget.id]
    if (!record) return

    setShareBusy(true)
    setShareError('')
    try {
      await revokeNoteShare(record)
      const nextRecords = { ...shareRecords }
      delete nextRecords[shareTarget.id]
      startedShareHydrationRef.current.delete(shareTarget.id)
      lastSyncedShareContentRef.current.delete(shareTarget.id)
      queuedShareContentRef.current.delete(shareTarget.id)
      setHydratedShareIds((current) => {
        const next = new Set(current)
        next.delete(shareTarget.id)
        return next
      })
      setShareRecords(nextRecords)
      try {
        saveShareRecords(nextRecords)
      } catch {
        setShareError('Link sudah dimatikan, tapi perubahan tidak bisa disimpan di browser ini.')
      }
      setSharePermission('view')
      setShareCopied(false)
    } catch (error) {
      setShareError(error instanceof Error ? error.message : 'Tautan tidak bisa dimatikan. Coba lagi.')
    } finally {
      setShareBusy(false)
    }
  }

  const filterTitle: Record<Filter, string> = {
    all: selectedTag ?? 'Semua catatan',
    favorites: 'Favorit',
    archived: 'Arsip',
    trash: 'Sampah',
  }
  const wordCount = selectedNote?.body.trim()
    ? selectedNote.body.trim().split(/\s+/).length
    : 0
  const characterCount = selectedNote?.body.length ?? 0

  return (
    <main className={`workspace ${mobileEditorOpen ? 'is-mobile-editing' : ''}`}>
      <aside className="sidebar">
        <a className="brand" href="/" aria-label="Texcat, beranda">
          <span className="brand-mark" aria-hidden="true">
            <TexcatMark />
          </span>
          <span>texcat</span>
        </a>

        <label className="search-box">
          <Search size={16} aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            placeholder="Cari catatan"
            aria-label="Cari catatan"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setSelectedNoteIds(new Set())
            }}
          />
          {query ? (
            <button
              className="clear-search icon-button"
              type="button"
              aria-label="Hapus pencarian"
              onClick={() => setQuery('')}
            >
              <X size={14} />
            </button>
          ) : (
            <kbd className="shortcut">Ctrl K</kbd>
          )}
        </label>
        <button
          className="mobile-theme-toggle icon-button"
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'light' ? 'Aktifkan tema gelap' : 'Aktifkan tema terang'}
          title={theme === 'light' ? 'Tema gelap' : 'Tema terang'}
        >
          {theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
        </button>

        <div className="sidebar-section">
          <span className="section-label">Ruang catatan</span>
          <nav className="filter-nav" aria-label="Filter catatan">
            <button
              className={`nav-item ${filter === 'all' && !selectedTag ? 'active' : ''}`}
              type="button"
              onClick={() => chooseFilter('all')}
            >
              <FileText size={17} />
              <span>Semua catatan</span>
              <span className="nav-count">{activeNoteCount}</span>
            </button>
            <button
              className={`nav-item ${filter === 'favorites' ? 'active' : ''}`}
              type="button"
              onClick={() => chooseFilter('favorites')}
            >
              <Star size={17} />
              <span>Favorit</span>
              <span className="nav-count">
                {notes.filter((note) => note.favorite && !note.archived && !note.deleted).length}
              </span>
            </button>
            <button
              className={`nav-item ${filter === 'archived' ? 'active' : ''}`}
              type="button"
              onClick={() => chooseFilter('archived')}
            >
              <Archive size={17} />
              <span>Arsip</span>
              <span className="nav-count">
                {notes.filter((note) => note.archived && !note.deleted).length}
              </span>
            </button>
            <button
              className={`nav-item ${filter === 'trash' ? 'active' : ''}`}
              type="button"
              onClick={() => chooseFilter('trash')}
            >
              <Trash2 size={17} />
              <span>Sampah</span>
              <span className="nav-count">
                {notes.filter((note) => note.deleted).length}
              </span>
            </button>
          </nav>
        </div>

        {tags.length > 0 && (
          <div className="sidebar-section tag-section">
            <span className="section-label">Kategori</span>
            <div className="tag-list">
              {tags.map((tag) => (
                <button
                  className={`tag-item ${selectedTag === tag ? 'active' : ''}`}
                  type="button"
                  key={tag}
                  onClick={() => chooseTag(tag)}
                >
                  <Tag size={15} />
                  <span>{tag}</span>
                  <span className="nav-count">
                    {notes.filter((note) => note.tag === tag && !note.deleted && !note.archived).length}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="sidebar-tools" aria-label="Catatan dan akun">
          <button className="sidebar-tool-button" type="button" onClick={exportNotes}>
            <Download size={14} />
            <span>Ekspor</span>
          </button>
          <button
            className="sidebar-tool-button"
            type="button"
            onClick={() => importFileRef.current?.click()}
          >
            <Upload size={14} />
            <span>Impor</span>
          </button>
          <button
            className="sidebar-tool-button"
            type="button"
            aria-expanded={accountOpen}
            onClick={() => setAccountOpen((open) => !open)}
          >
            <UserRound size={14} />
            <span>{accountEmail ? 'Akun' : 'Masuk'}</span>
          </button>
        </div>

        {accountOpen && (
          <section className="account-panel" aria-label="Akun dan sinkronisasi">
            {accountEmail ? (
              <>
                <div className="account-identity">
                  <strong>{accountEmail}</strong>
                  {boundAccountId && boundAccountId !== accountUserId ? (
                    <span className="cloud-sync-state error">Akun lain pernah dipakai di perangkat ini.</span>
                  ) : (
                    <span className={`cloud-sync-state ${cloudSyncStatus}`}>
                      {cloudSyncStatus === 'syncing'
                        ? 'Menyinkronkan…'
                        : cloudSyncStatus === 'error'
                        ? 'Sinkronisasi bermasalah'
                        : cloudSyncStatus === 'conflict'
                          ? 'Perubahan lain tersimpan di Riwayat'
                          : cloudSyncStatus === 'synced'
                            ? 'Tersinkron'
                            : 'Siap disinkronkan'}
                    </span>
                  )}
                </div>
                {boundAccountId && boundAccountId !== accountUserId && (
                  <div className="account-switch-warning">
                    <p>Catatan di perangkat ini tidak akan dikirim ke akun baru sebelum kamu memilihnya.</p>
                    <button
                      className="account-secondary-button"
                      type="button"
                      onClick={useCurrentAccountOnThisDevice}
                    >
                      Gunakan akun ini
                    </button>
                  </div>
                )}
                <button
                  className="account-secondary-button"
                  type="button"
                  disabled={accountBusy}
                  onClick={() => void signOut()}
                >
                  Keluar
                </button>
              </>
            ) : (
              <form className="account-form" onSubmit={(event) => void submitAccount(event)}>
                <strong>{accountMode === 'signin' ? 'Masuk ke Texcat' : 'Buat akun Texcat'}</strong>
                <p>Catatan tetap ada di perangkat, lalu digabung saat kamu masuk.</p>
                <label>
                  <span>Email</span>
                  <input
                    type="email"
                    autoComplete="email"
                    required
                    value={accountEmailInput}
                    onChange={(event) => setAccountEmailInput(event.target.value)}
                  />
                </label>
                <label>
                  <span>Password</span>
                  <input
                    type="password"
                    autoComplete={accountMode === 'signin' ? 'current-password' : 'new-password'}
                    minLength={8}
                    required
                    value={accountPasswordInput}
                    onChange={(event) => setAccountPasswordInput(event.target.value)}
                  />
                </label>
                <button className="account-submit-button" type="submit" disabled={accountBusy}>
                  {accountBusy ? 'Memproses…' : accountMode === 'signin' ? 'Masuk & sinkronkan' : 'Buat akun'}
                </button>
                <button
                  className="account-switch-button"
                  type="button"
                  onClick={() => setAccountMode((mode) => mode === 'signin' ? 'signup' : 'signin')}
                >
                  {accountMode === 'signin' ? 'Belum punya akun? Daftar' : 'Sudah punya akun? Masuk'}
                </button>
              </form>
            )}
          </section>
        )}

        <input
          ref={importFileRef}
          className="visually-hidden-file"
          type="file"
          accept="application/json,.json"
          aria-label="Pilih file cadangan Texcat"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void importNotes(file)
            event.target.value = ''
          }}
        />

        <div className="sidebar-footer">
          <div className="local-save">
            <span className={`save-indicator ${saveState}`} />
            <span>{saveState === 'saving' ? 'Menyimpan…' : 'Tersimpan di perangkat ini'}</span>
          </div>
          <button
            className="theme-toggle"
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'light' ? 'Aktifkan tema gelap' : 'Aktifkan tema terang'}
            title={theme === 'light' ? 'Tema gelap' : 'Tema terang'}
          >
            {theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
            <span>{theme === 'light' ? 'Tema terang' : 'Tema gelap'}</span>
          </button>
        </div>
      </aside>

      <section className="note-list" aria-label={filterTitle[filter]}>
        <div className="list-header">
          <div className="list-heading">
            <span className="eyebrow">Catatanmu</span>
            <h1>{filterTitle[filter]}</h1>
          </div>
          <div className="list-header-actions">
            {selectionMode ? (
              <>
                <button
                  className="select-visible-button"
                  type="button"
                  onClick={toggleSelectAllVisible}
                  disabled={visibleNotes.length === 0}
                  aria-pressed={allVisibleNotesSelected}
                >
                  <Check size={15} />
                  <span>{allVisibleNotesSelected ? 'Batal pilih semua' : 'Pilih semua'}</span>
                </button>
                <button
                  className="selection-cancel-button"
                  type="button"
                  onClick={toggleSelectionMode}
                >
                  Batal
                </button>
              </>
            ) : (
              <>
                <button
                  className="selection-mode-button"
                  type="button"
                  onClick={toggleSelectionMode}
                  aria-label="Pilih beberapa catatan"
                  title="Pilih beberapa catatan"
                >
                  <ListChecks size={16} />
                  <span>Pilih</span>
                </button>
                {filter === 'trash' ? (
                  trashCount > 0 && (
                    <button
                      className="empty-trash-button"
                      type="button"
                      onClick={requestEmptyTrash}
                      aria-label={`Kosongkan sampah, ${trashCount} catatan`}
                    >
                      <Trash2 size={15} />
                      <span>Kosongkan sampah</span>
                    </button>
                  )
                ) : (
                  <button
                    className="new-note-button"
                    type="button"
                    onClick={createNote}
                    aria-label="Buat catatan baru"
                    title="Buat catatan baru (Ctrl/⌘ + N)"
                  >
                    <Plus size={17} strokeWidth={2.2} />
                    <span>Catatan baru</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        <div className="notes-scroll">
          {visibleNotes.length === 0 ? (
            <div className="list-empty">
              <span className="empty-icon"><TexcatMark /></span>
              <strong>{query ? 'Catatan tidak ditemukan' : 'Belum ada catatan'}</strong>
              <p>
                {query
                  ? 'Coba kata lain.'
                  : filter === 'trash'
                    ? 'Catatan yang kamu hapus ada di sini.'
                    : 'Tulis sesuatu yang ingin kamu ingat.'}
              </p>
              {!query && filter !== 'trash' && (
                <button className="text-action" type="button" onClick={createNote}>
                  Buat catatan pertama
                </button>
              )}
            </div>
          ) : (
            visibleNotes.map((note) => (
              <div className="note-row" key={note.id}>
                {selectionMode && (
                  <label className="note-select-control">
                    <input
                      type="checkbox"
                      checked={selectedNoteIds.has(note.id)}
                      onChange={() => toggleNoteSelection(note.id)}
                      aria-label={`Pilih ${note.title.trim() || 'catatan tanpa judul'}`}
                    />
                  </label>
                )}
                <button
                  className={`note-preview ${selectedNote?.id === note.id ? 'selected' : ''} ${selectedNoteIds.has(note.id) ? 'selection-selected' : ''}`}
                  type="button"
                  onClick={() => {
                    setSelectedId(note.id)
                    setMobileEditorOpen(true)
                  }}
                >
                  <div className="preview-topline">
                    <span className="preview-tag">
                      {note.tag || 'Tanpa kategori'}
                    </span>
                    <span className="preview-date">{relativeDate(note.updatedAt)}</span>
                  </div>
                  <span className="preview-title">
                    {note.title.trim() || 'Catatan tanpa judul'}
                  </span>
                  <span className="preview-body">
                    {note.body.trim() || 'Belum ada isi'}
                  </span>
                  {note.favorite && <Star className="preview-star" size={14} fill="currentColor" />}
                </button>
              </div>
            ))
          )}
        </div>

        {selectionMode ? (
          <div className="selection-footer">
            <span>
              {selectedVisibleCount} catatan dipilih
            </span>
            <button
              className={`bulk-action-button ${filter === 'trash' ? 'bulk-delete-button' : ''}`}
              type="button"
              onClick={requestBulkAction}
              disabled={selectedVisibleCount === 0}
            >
              <Trash2 size={15} />
              <span>{filter === 'trash' ? 'Hapus pilihan' : 'Pindahkan ke sampah'}</span>
            </button>
          </div>
        ) : (
          <div className="list-footer">
            {visibleNotes.length} catatan
            <span>•</span>
            Tersimpan di perangkat ini
          </div>
        )}
      </section>

      <section className="editor-panel" aria-label="Editor catatan">
        {selectedNote ? (
          <>
            <header className="editor-toolbar">
              <button
                className="back-to-list icon-button"
                type="button"
                aria-label="Kembali ke daftar catatan"
                onClick={() => {
                  setSelectedId(null)
                  setMobileEditorOpen(false)
                }}
              >
                <ArrowLeft size={18} />
              </button>
              <div className="editor-location">
                <span>{filterTitle[filter]}</span>
                <ChevronDown size={14} />
              </div>
              <span className="toolbar-spacer" />
              {filter === 'trash' ? (
                <>
                  <button
                    className="icon-button toolbar-action"
                    type="button"
                    aria-label="Pulihkan catatan"
                    title="Pulihkan"
                    onClick={() => restoreNote(selectedNote)}
                  >
                    <Undo2 size={17} />
                  </button>
                  <button
                    className="icon-button toolbar-action danger-action"
                    type="button"
                    aria-label="Hapus selamanya"
                    title="Hapus selamanya"
                    onClick={() => requestPermanentDelete(selectedNote)}
                  >
                    <Trash2 size={17} />
                  </button>
                </>
              ) : (
                <>
                  <button
                    className={`icon-button toolbar-action ${selectedNote.favorite ? 'is-favorite' : ''}`}
                    type="button"
                    aria-label={selectedNote.favorite ? 'Hapus dari favorit' : 'Tambahkan ke favorit'}
                    title={selectedNote.favorite ? 'Hapus dari favorit' : 'Tambahkan ke favorit'}
                    onClick={() => toggleFavorite(selectedNote)}
                  >
                    <Star size={17} fill={selectedNote.favorite ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    className="icon-button toolbar-action"
                    type="button"
                    aria-label={selectedNote.archived ? 'Keluarkan dari arsip' : 'Arsipkan catatan'}
                    title={selectedNote.archived ? 'Keluarkan dari arsip' : 'Arsipkan'}
                    onClick={() => updateNote(selectedNote.id, { archived: !selectedNote.archived })}
                  >
                    <Archive size={17} />
                  </button>
                  <button
                    className="icon-button toolbar-action"
                    type="button"
                    aria-label="Bagikan catatan"
                    title="Bagikan"
                    onClick={() => openShareDialog(selectedNote)}
                  >
                    <Share2 size={17} />
                  </button>
                  <button
                    className={`icon-button toolbar-action ${showHistory ? 'is-favorite' : ''}`}
                    type="button"
                    aria-label="Riwayat catatan"
                    aria-expanded={showHistory}
                    title="Riwayat catatan"
                    onClick={() => void openNoteHistory(selectedNote)}
                  >
                    <Clock3 size={17} />
                  </button>
                  <button
                    className="icon-button toolbar-action danger-action"
                    type="button"
                    aria-label="Pindahkan ke sampah"
                    title="Pindahkan ke sampah"
                    onClick={() => moveToTrash(selectedNote)}
                  >
                    <Trash2 size={17} />
                  </button>
                </>
              )}
            </header>

            <div className="paper-scroll">
              <article className="editor-paper">
                <div className="paper-meta">
                  <span className="paper-date">{fullDate(selectedNote.updatedAt)}</span>
                  <span className="paper-state">
                    {saveState === 'saving' ? 'Menyimpan' : 'Tersimpan'}
                    {saveState === 'saved' && <Check size={13} />}
                  </span>
                </div>
                <input
                  className="note-title-input"
                  type="text"
                  maxLength={500}
                  placeholder="Judul catatan"
                  aria-label="Judul catatan"
                  value={selectedNote.title}
                  readOnly={selectedNote.deleted}
                  onChange={(event) => updateNote(selectedNote.id, { title: event.target.value })}
                />
                <div className="note-tools">
                  <label className="tag-select">
                    <Tag size={14} />
                    <select
                      aria-label="Pilih kategori catatan"
                      value={selectedNote.tag}
                      disabled={selectedNote.deleted}
                      onChange={(event) => updateNote(selectedNote.id, { tag: event.target.value })}
                    >
                      <option value="">Tanpa kategori</option>
                      {[...new Set([...tags, selectedNote.tag, 'Ide', 'Kerja', 'Pribadi'].filter(Boolean))]
                        .sort((a, b) => a.localeCompare(b, 'id'))
                        .map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                    </select>
                    <ChevronDown size={13} />
                  </label>
                  <div className="note-tools-actions">
                    <button
                      className="inline-tool-button"
                      type="button"
                      disabled={selectedNote.deleted}
                      onClick={() => addChecklistItem(selectedNote)}
                    >
                      <ListChecks size={14} />
                      Checklist
                    </button>
                    {selectedNote.deleted && <span className="trash-note-label">Catatan di sampah</span>}
                  </div>
                </div>
                {showHistory && (
                  <section className="history-panel" aria-label="Riwayat catatan">
                    <div className="history-panel-heading">
                      <strong>Versi sebelumnya</strong>
                      <button
                        className="icon-button"
                        type="button"
                        aria-label="Tutup riwayat"
                        onClick={() => {
                          historyRequestIdRef.current += 1
                          setHistoryOpen(false)
                          setHistoryNoteId(null)
                        }}
                      >
                        <X size={15} />
                      </button>
                    </div>
                    {historyBusy ? (
                      <p className="history-empty">Memuat riwayat…</p>
                    ) : historyVersions.length === 0 ? (
                      <p className="history-empty">Versi lama akan muncul setelah catatan diedit.</p>
                    ) : (
                      <ul>
                        {historyVersions.map((version) => (
                          <li key={version.id}>
                            <div>
                              <strong>{version.title.trim() || 'Catatan tanpa judul'}</strong>
                              <time dateTime={version.savedAt}>{fullDate(version.savedAt)}</time>
                              <span>{version.body.trim().slice(0, 90) || 'Isi kosong'}</span>
                            </div>
                            <button
                              className="history-restore-button"
                              type="button"
                              onClick={() => restoreNoteVersion(selectedNote, version)}
                            >
                              Pulihkan
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                )}
                {taskLines(selectedNote.body).length > 0 && !selectedNote.deleted && (
                  <section className="checklist-panel" aria-label="Checklist catatan">
                    <div className="checklist-panel-heading">
                      <ListChecks size={15} />
                      <strong>Checklist</strong>
                      <span>
                        {taskLines(selectedNote.body).filter((task) => task.checked).length}/
                        {taskLines(selectedNote.body).length} selesai
                      </span>
                    </div>
                    <ul>
                      {taskLines(selectedNote.body).map((task) => (
                        <li key={`${task.index}-${task.text}`}>
                          <label className={task.checked ? 'task-checked' : ''}>
                            <input
                              type="checkbox"
                              checked={task.checked}
                              aria-label={`${task.checked ? 'Batalkan' : 'Tandai'} ${task.text}`}
                              onChange={() =>
                                updateNote(selectedNote.id, {
                                  body: toggleTaskLine(selectedNote.body, task.index),
                                })
                              }
                            />
                            <span>{task.text || 'Item checklist'}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                <textarea
                  className="note-body-input"
                  placeholder="Mulai menulis…"
                  aria-label="Isi catatan"
                  value={selectedNote.body}
                  maxLength={200000}
                  readOnly={selectedNote.deleted}
                  onChange={(event) => updateNote(selectedNote.id, { body: event.target.value })}
                  spellCheck
                />
                <footer className="paper-footer">
                  <span>{wordCount} kata</span>
                  <span>{characterCount} karakter</span>
                  <kbd>Ctrl/⌘ + N catatan · Ctrl/⌘ + K cari · Ctrl/⌘ + ⇧ + C checklist</kbd>
                </footer>
              </article>
            </div>
          </>
        ) : (
          <div className="editor-empty">
            {mobileEditorOpen && (
              <button
                className="empty-back"
                type="button"
                onClick={() => setMobileEditorOpen(false)}
              >
                <ArrowLeft size={15} />
                Kembali ke daftar
              </button>
            )}
            <div className="empty-mark"><TexcatMark /></div>
            <h2>Catatanmu ada di sini</h2>
            <p>Pilih catatan untuk dibuka, atau buat yang baru.</p>
            <button className="new-note-button" type="button" onClick={createNote}>
              <Plus size={17} />
              <span>Buat catatan</span>
            </button>
          </div>
        )}
      </section>

      {storageError && (
        <div className="status-toast" role="status">
          <span>{storageError}</span>
          <button
            className="icon-button"
            type="button"
            aria-label="Tutup pesan"
            onClick={() => setStorageError('')}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {shareTarget && (
        <div
          className="dialog-backdrop share-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !shareBusy) setShareTarget(null)
          }}
        >
          <section
            className="share-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="share-dialog-title"
            aria-describedby="share-dialog-description"
          >
            <header className="share-dialog-header">
              <div className="share-dialog-heading">
                <div className="share-dialog-icon" aria-hidden="true">
                  <Link2 size={19} />
                </div>
                <div>
                  <h2 id="share-dialog-title">Bagikan catatan</h2>
                  <p id="share-dialog-description">
                    {shareTarget.title.trim() || 'Catatan tanpa judul'}
                  </p>
                </div>
              </div>
              <button
                ref={shareCloseRef}
                className="icon-button"
                type="button"
                aria-label="Tutup"
                disabled={shareBusy}
                onClick={() => setShareTarget(null)}
              >
                <X size={18} />
              </button>
            </header>

            <div className="share-dialog-content">
              <span className="share-field-label">Siapa yang punya akses?</span>
              <div className="permission-options" role="radiogroup" aria-label="Izin akses">
                <button
                  className={`permission-option ${sharePermission === 'view' ? 'active' : ''}`}
                  type="button"
                  role="radio"
                  aria-checked={sharePermission === 'view'}
                  disabled={shareBusy}
                  onClick={() => void changeSharePermission('view')}
                >
                  <Eye size={17} />
                  <span className="permission-copy">
                    <strong>Bisa melihat</strong>
                    <small>Catatan hanya bisa dibaca.</small>
                  </span>
                  <span className="permission-radio" aria-hidden="true" />
                </button>
                <button
                  className={`permission-option ${sharePermission === 'edit' ? 'active' : ''}`}
                  type="button"
                  role="radio"
                  aria-checked={sharePermission === 'edit'}
                  disabled={shareBusy}
                  onClick={() => void changeSharePermission('edit')}
                >
                  <PencilLine size={17} />
                  <span className="permission-copy">
                    <strong>Bisa mengedit</strong>
                    <small>Siapa pun yang punya link bisa mengubah catatan.</small>
                  </span>
                  <span className="permission-radio" aria-hidden="true" />
                </button>
              </div>

              <label className="share-security-field" htmlFor="share-expiry">
                <span>Masa berlaku link</span>
                <input
                  id="share-expiry"
                  type="datetime-local"
                  min={new Date(Date.now() - new Date().getTimezoneOffset() * 60_000 + 60_000)
                    .toISOString()
                    .slice(0, 16)}
                  value={shareExpiresAt}
                  disabled={shareBusy}
                  onChange={(event) => setShareExpiresAt(event.target.value)}
                />
                <small>Kosongkan agar link tidak kedaluwarsa.</small>
              </label>
              {!shareRecords[shareTarget.id] ? (
                <label className="share-security-field" htmlFor="share-create-password">
                  <span>Password link (opsional)</span>
                  <input
                    id="share-create-password"
                    type="password"
                    minLength={8}
                    maxLength={128}
                    autoComplete="new-password"
                    placeholder="Minimal 8 karakter"
                    value={sharePassword}
                    disabled={shareBusy}
                    onChange={(event) => setSharePassword(event.target.value)}
                  />
                </label>
              ) : (
                <div className="share-security-settings">
                  <p>
                    {shareRecords[shareTarget.id].hasPassword
                      ? 'Link ini dilindungi password.'
                      : 'Link ini terbuka bagi siapa pun yang memilikinya.'}
                  </p>
                  <label className="share-password-toggle">
                    <input
                      type="checkbox"
                      checked={changeSharePassword}
                      disabled={shareBusy}
                      onChange={(event) => {
                        setChangeSharePassword(event.target.checked)
                        setSharePassword('')
                      }}
                    />
                    <span>
                      {shareRecords[shareTarget.id].hasPassword
                        ? 'Ubah atau hapus password'
                        : 'Tambahkan password'}
                    </span>
                  </label>
                  {changeSharePassword && (
                    <label className="share-security-field" htmlFor="share-update-password">
                      <span>
                        {shareRecords[shareTarget.id].hasPassword
                          ? 'Password baru (kosongkan untuk menghapus)'
                          : 'Password baru'}
                      </span>
                      <input
                        id="share-update-password"
                        type="password"
                        minLength={sharePassword.trim() ? 8 : undefined}
                        maxLength={128}
                        autoComplete="new-password"
                        placeholder="Minimal 8 karakter"
                        value={sharePassword}
                        disabled={shareBusy}
                        onChange={(event) => setSharePassword(event.target.value)}
                      />
                    </label>
                  )}
                </div>
              )}

              {shareError && <p className="share-error" role="alert">{shareError}</p>}

              {!getShareClient() ? (
                <div className="share-setup-message">
                  <strong>Bagikan link perlu disiapkan dulu</strong>
                  <p>
                    Hubungkan Texcat ke Supabase untuk membuat link yang bisa dibuka dari
                    perangkat lain. Ikuti langkah di README.
                  </p>
                </div>
              ) : shareRecords[shareTarget.id] ? (
                <div className="share-link-section">
                  <label className="share-field-label" htmlFor="share-link">
                    Link untuk dibagikan
                  </label>
                  <div className="share-link-row">
                    <input
                      id="share-link"
                      className="share-link-input"
                      type="text"
                      readOnly
                      value={getShareUrl(shareRecords[shareTarget.id])}
                      onFocus={(event) => event.currentTarget.select()}
                    />
                    <button
                      className={`copy-link-button ${shareCopied ? 'copied' : ''}`}
                      type="button"
                      disabled={shareBusy}
                      onClick={() => void copyShareUrl(shareRecords[shareTarget.id])}
                    >
                      {shareCopied ? <Check size={15} /> : <Copy size={15} />}
                      <span>{shareCopied ? 'Tersalin' : 'Salin'}</span>
                    </button>
                  </div>
                  {shareRecords[shareTarget.id].expiresAt && (
                    <p className="share-expiry-note">
                      Link berakhir {fullDate(shareRecords[shareTarget.id].expiresAt!)}.
                    </p>
                  )}
                  <button
                    className="save-share-settings-button"
                    type="button"
                    disabled={shareBusy}
                    onClick={() => void saveShareSecuritySettings()}
                  >
                    <ShieldCheck size={15} />
                    Simpan pengaturan link
                  </button>
                  <button
                    className="revoke-share-button"
                    type="button"
                    disabled={shareBusy}
                    onClick={() => void revokeShareLink()}
                  >
                    <X size={14} />
                    Matikan link
                  </button>
                </div>
              ) : (
                <button
                  className="create-share-button"
                  type="button"
                  disabled={shareBusy || !getShareClient() || Boolean(sharePassword.trim() && sharePassword.trim().length < 8)}
                  onClick={() => void createShareLink()}
                >
                  {shareBusy ? (
                    <LoaderCircle className="loading-spinner" size={16} />
                  ) : (
                    <Link2 size={16} />
                  )}
                  {shareBusy ? 'Membuat link…' : 'Buat link'}
                </button>
              )}
            </div>
            <footer className="share-dialog-footer">
              <LockKeyhole size={14} />
              <span>
                {shareRecords[shareTarget.id]?.hasPassword
                  ? 'Link hanya bisa dibuka dengan password.'
                  : 'Siapa pun yang punya link bisa membuka catatan ini.'}
              </span>
            </footer>
          </section>
        </div>
      )}

      {deleteConfirmation && (
        <div
          className="dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDeleteConfirmation(null)
          }}
        >
          <section
            className="delete-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-dialog-title"
            aria-describedby="delete-dialog-description"
          >
            <div className="dialog-icon" aria-hidden="true">
              <AlertTriangle size={21} strokeWidth={1.8} />
            </div>
            {deleteConfirmation.type === 'note' ? (
              <>
                <h2 id="delete-dialog-title">Hapus catatan ini?</h2>
                <p id="delete-dialog-description">
                  <strong>
                    {deleteConfirmation.note.title.trim() || 'Catatan tanpa judul'}
                  </strong>{' '}
                  akan dihapus dan tidak bisa dikembalikan.
                </p>
              </>
            ) : deleteConfirmation.type === 'empty-trash' ? (
              <>
                <h2 id="delete-dialog-title">Kosongkan sampah?</h2>
                <p id="delete-dialog-description">
                  {trashCount} catatan akan dihapus selamanya. Catatan ini tidak bisa
                  dikembalikan.
                </p>
              </>
            ) : (
              <>
                <h2 id="delete-dialog-title">
                  {deleteConfirmation.action === 'delete'
                    ? `Hapus ${deleteConfirmation.noteIds.length} catatan?`
                    : `Pindahkan ${deleteConfirmation.noteIds.length} catatan?`}
                </h2>
                <p id="delete-dialog-description">
                  {deleteConfirmation.action === 'delete'
                    ? 'Catatan yang dipilih akan dihapus selamanya dan tidak bisa dikembalikan.'
                    : 'Catatan yang dipilih akan dipindahkan ke Sampah. Kamu masih bisa memulihkannya dari sana.'}
                </p>
              </>
            )}
            <div className="dialog-actions">
              <button
                ref={deleteCancelRef}
                className="dialog-button dialog-cancel"
                type="button"
                onClick={() => setDeleteConfirmation(null)}
              >
                Batal
              </button>
              <button
                className="dialog-button dialog-confirm"
                type="button"
                onClick={confirmDeleteAction}
              >
                <Trash2 size={15} />
                {deleteConfirmation.type === 'note'
                  ? 'Hapus selamanya'
                  : deleteConfirmation.type === 'empty-trash'
                    ? 'Kosongkan sampah'
                    : deleteConfirmation.action === 'delete'
                      ? 'Hapus selamanya'
                      : 'Pindahkan ke Sampah'}
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  )
}

function SharedNotePage({ shareId }: { shareId: string }) {
  const [sharedNote, setSharedNote] = useState<PublicSharedNote | null>(null)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [savedContent, setSavedContent] = useState('')
  const [status, setStatus] = useState<'loading' | 'saved' | 'saving' | 'error'>(
    () => isShareId(shareId) ? 'loading' : 'error',
  )
  const [errorMessage, setErrorMessage] = useState(
    () => isShareId(shareId) ? '' : 'Link ini tidak valid.',
  )
  const [accessPassword, setAccessPassword] = useState('')
  const [passwordInput, setPasswordInput] = useState('')
  const [requiresPassword, setRequiresPassword] = useState(false)
  const [passwordBusy, setPasswordBusy] = useState(false)
  const [theme, setTheme] = useState<Theme>(loadTheme)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    let active = true

    if (!isShareId(shareId)) {
      return () => {
        active = false
      }
    }

    void getPublicSharedNote(shareId)
      .then((note) => {
        if (!active) return
        setSharedNote(note)
        setTitle(note.title)
        setBody(note.body)
        setSavedContent(JSON.stringify([note.title, note.body]))
        setStatus('saved')
      })
      .catch((error: unknown) => {
        if (!active) return
        if (error instanceof Error && error.message === 'Catatan ini dilindungi password.') {
          setRequiresPassword(true)
          setErrorMessage('')
        } else {
          setErrorMessage(error instanceof Error ? error.message : 'Catatan tidak bisa dibuka.')
        }
        setStatus('error')
      })

    return () => {
      active = false
    }
  }, [shareId])

  async function unlockSharedNote(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPasswordBusy(true)
    try {
      const password = passwordInput.trim()
      const note = await getPublicSharedNote(shareId, password)
      setSharedNote(note)
      setTitle(note.title)
      setBody(note.body)
      setSavedContent(JSON.stringify([note.title, note.body]))
      setAccessPassword(password)
      setRequiresPassword(false)
      setPasswordInput('')
      setErrorMessage('')
      setStatus('saved')
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Password tidak cocok.')
    } finally {
      setPasswordBusy(false)
    }
  }

  useEffect(() => {
    if (!sharedNote) return

    const interval = window.setInterval(() => {
      void getPublicSharedNote(shareId, accessPassword || undefined)
        .then((remoteNote) => {
          const currentContent = JSON.stringify([title, body])
          if (currentContent === savedContent) {
            const remoteContent = JSON.stringify([remoteNote.title, remoteNote.body])
            if (remoteContent !== savedContent) {
              setTitle(remoteNote.title)
              setBody(remoteNote.body)
              setSavedContent(remoteContent)
              setSharedNote(remoteNote)
            }
          }
          if (remoteNote.permission !== sharedNote.permission) setSharedNote(remoteNote)
        })
        .catch((error: unknown) => {
          setSharedNote(null)
          setStatus('error')
          setErrorMessage(error instanceof Error ? error.message : 'Link ini sudah tidak aktif.')
        })
    }, 4000)

    return () => window.clearInterval(interval)
  }, [accessPassword, body, savedContent, shareId, sharedNote, title])

  useEffect(() => {
    if (!sharedNote || sharedNote.permission !== 'edit') return
    const content = JSON.stringify([title, body])
    if (content === savedContent) return

    let active = true
    const timeout = window.setTimeout(() => {
      setStatus('saving')
      void savePublicSharedNote(shareId, title, body, accessPassword || undefined)
        .then(() => {
          if (!active) return
          setSavedContent(content)
          setStatus('saved')
          setErrorMessage('')
          setSharedNote((current) =>
            current ? { ...current, title, body, updatedAt: new Date().toISOString() } : current,
          )
        })
        .catch((error: unknown) => {
          if (!active) return
          setErrorMessage(error instanceof Error ? error.message : 'Perubahan tidak bisa disimpan.')
          setStatus('error')
        })
    }, 500)

    return () => {
      active = false
      window.clearTimeout(timeout)
    }
  }, [accessPassword, body, savedContent, shareId, sharedNote, title])

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setErrorMessage('Link sudah disalin.')
      window.setTimeout(() => setErrorMessage(''), 2200)
    } catch {
      setErrorMessage('Link tidak bisa disalin. Salin link dari bilah alamat browser.')
    }
  }

  const canEdit = sharedNote?.permission === 'edit'
  const wordCount = body.trim() ? body.trim().split(/\s+/).length : 0

  return (
    <main className="shared-page">
      <header className="shared-page-header">
        <a className="brand" href="/" aria-label="Texcat">
          <span className="brand-mark" aria-hidden="true"><TexcatMark /></span>
          <span>texcat</span>
        </a>
        <div className="shared-page-status" role="status">
          {status === 'loading' ? (
            <><LoaderCircle className="loading-spinner" size={14} /> Membuka catatan…</>
          ) : status === 'saving' ? (
            <><LoaderCircle className="loading-spinner" size={14} /> Menyimpan…</>
          ) : status === 'error' ? (
            <><AlertTriangle size={14} /> Belum tersimpan</>
          ) : (
            <><Check size={14} /> {canEdit ? 'Tersimpan' : 'Hanya bisa dilihat'}</>
          )}
        </div>
        <div className="shared-page-actions">
          <button
            className="theme-toggle shared-theme-toggle"
            type="button"
            aria-label={theme === 'light' ? 'Pakai tema gelap' : 'Pakai tema terang'}
            onClick={() => setTheme((current) => current === 'light' ? 'dark' : 'light')}
          >
            {theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
          </button>
          <button className="copy-link-button" type="button" onClick={() => void copyLink()}>
            <Copy size={15} />
            <span>Salin link</span>
          </button>
        </div>
      </header>

      {status === 'loading' ? (
        <div className="shared-page-message">
          <LoaderCircle className="loading-spinner" size={22} />
          <p>Membuka catatan…</p>
        </div>
      ) : status === 'error' && !sharedNote && requiresPassword ? (
        <div className="shared-page-message">
          <div className="dialog-icon"><LockKeyhole size={21} /></div>
          <h1>Catatan dilindungi password</h1>
          <p>Minta password kepada orang yang membagikan catatan ini.</p>
          <form className="shared-password-form" onSubmit={(event) => void unlockSharedNote(event)}>
            <label htmlFor="shared-password">Password</label>
            <input
              id="shared-password"
              type="password"
              autoComplete="current-password"
              required
              value={passwordInput}
              onChange={(event) => setPasswordInput(event.target.value)}
            />
            {errorMessage && <span role="alert">{errorMessage}</span>}
            <button className="new-note-button" type="submit" disabled={passwordBusy}>
              {passwordBusy ? 'Memeriksa…' : 'Buka catatan'}
            </button>
          </form>
        </div>
      ) : status === 'error' && !sharedNote ? (
        <div className="shared-page-message">
          <div className="dialog-icon"><AlertTriangle size={21} /></div>
          <h1>Catatan tidak bisa dibuka</h1>
          <p>{errorMessage}</p>
          <a className="new-note-button" href="/">Kembali ke Texcat</a>
        </div>
      ) : sharedNote ? (
        <div className="shared-paper-wrap">
          <article className="editor-paper shared-paper">
            <div className="paper-meta">
              <span className="paper-date">
                Dibagikan lewat Texcat · {relativeDate(sharedNote.updatedAt)}
              </span>
              <span className="paper-state">
                {canEdit ? <PencilLine size={13} /> : <Eye size={13} />}
                {canEdit ? 'Bisa mengedit' : 'Hanya bisa melihat'}
              </span>
            </div>
            <input
              className="note-title-input"
              type="text"
              maxLength={500}
              aria-label="Judul catatan"
              placeholder="Catatan tanpa judul"
              value={title}
              readOnly={!canEdit}
              onChange={(event) => setTitle(event.target.value)}
            />
            <div className="note-tools shared-note-tools">
              <span>{canEdit ? 'Perubahan tersimpan otomatis' : 'Catatan ini hanya bisa dilihat'}</span>
            </div>
            {taskLines(body).length > 0 && (
              <section className="checklist-panel" aria-label="Checklist catatan bersama">
                <div className="checklist-panel-heading">
                  <ListChecks size={15} />
                  <strong>Checklist</strong>
                  <span>
                    {taskLines(body).filter((task) => task.checked).length}/{taskLines(body).length} selesai
                  </span>
                </div>
                <ul>
                  {taskLines(body).map((task) => (
                    <li key={`${task.index}-${task.text}`}>
                      <label className={task.checked ? 'task-checked' : ''}>
                        <input
                          type="checkbox"
                          checked={task.checked}
                          disabled={!canEdit}
                          aria-label={`${task.checked ? 'Batalkan' : 'Tandai'} ${task.text}`}
                          onChange={() => setBody((current) => toggleTaskLine(current, task.index))}
                        />
                        <span>{task.text || 'Item checklist'}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <textarea
              className="note-body-input"
              aria-label="Isi catatan"
              placeholder="Catatan ini masih kosong."
              value={body}
              maxLength={200000}
              readOnly={!canEdit}
              onChange={(event) => setBody(event.target.value)}
              spellCheck
            />
            <footer className="paper-footer">
              <span>{wordCount} kata</span>
              <span>{body.length} karakter</span>
            </footer>
          </article>
          {status === 'error' && <p className="shared-save-error" role="alert">{errorMessage}</p>}
          {status !== 'error' && errorMessage && (
            <p className="shared-copy-message" role="status">{errorMessage}</p>
          )}
        </div>
      ) : null}
    </main>
  )
}

export default App
