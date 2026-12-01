export type NoteData = {
  id: string
  title: string
  body: string
  tag: string
  createdAt: string
  updatedAt: string
  favorite: boolean
  archived: boolean
  deleted: boolean
}

export type NoteBackup = {
  format: 'texcat-backup'
  version: 1
  exportedAt: string
  notes: NoteData[]
}

const MAX_BACKUP_BYTES = 10 * 1024 * 1024
const MAX_NOTES = 10_000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isNoteData(value: unknown): value is NoteData {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    value.id.length <= 200 &&
    typeof value.title === 'string' &&
    value.title.length <= 500 &&
    typeof value.body === 'string' &&
    value.body.length <= 200_000 &&
    typeof value.tag === 'string' &&
    value.tag.length <= 200 &&
    typeof value.createdAt === 'string' &&
    Number.isFinite(Date.parse(value.createdAt)) &&
    typeof value.updatedAt === 'string' &&
    Number.isFinite(Date.parse(value.updatedAt)) &&
    typeof value.favorite === 'boolean' &&
    typeof value.archived === 'boolean' &&
    typeof value.deleted === 'boolean'
  )
}

export function makeNoteBackup(notes: NoteData[]): NoteBackup {
  return {
    format: 'texcat-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    notes,
  }
}

export function parseNoteBackup(json: string): NoteData[] {
  if (new Blob([json]).size > MAX_BACKUP_BYTES) {
    throw new Error('Ukuran file cadangan terlalu besar (maksimal 10 MB).')
  }

  let value: unknown
  try {
    value = JSON.parse(json)
  } catch {
    throw new Error('File ini bukan JSON yang valid.')
  }

  if (
    !isRecord(value) ||
    value.format !== 'texcat-backup' ||
    value.version !== 1 ||
    !Array.isArray(value.notes) ||
    value.notes.length > MAX_NOTES
  ) {
    throw new Error('Format file cadangan Texcat tidak dikenali.')
  }

  if (!value.notes.every(isNoteData)) {
    throw new Error('Sebagian catatan di file tidak valid. Tidak ada catatan yang diimpor.')
  }
  if (new Set(value.notes.map((note) => note.id)).size !== value.notes.length) {
    throw new Error('File berisi ID catatan yang berulang. Tidak ada catatan yang diimpor.')
  }
  return value.notes
}

export function mergeNotes(localNotes: NoteData[], importedNotes: NoteData[]) {
  const merged = new Map(localNotes.map((note) => [note.id, note]))
  for (const imported of importedNotes) {
    const local = merged.get(imported.id)
    if (!local || Date.parse(imported.updatedAt) > Date.parse(local.updatedAt)) {
      merged.set(imported.id, imported)
    }
  }
  return [...merged.values()].sort(
    (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
  )
}

export type NoteVersion = {
  id: string
  noteId: string
  title: string
  body: string
  savedAt: string
}

const NOTE_HISTORY_KEY = 'texcat.history.v1'
const HISTORY_LIMIT = 50
const HISTORY_INTERVAL_MS = 60_000

export function loadNoteHistory(): Record<string, NoteVersion[]> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(NOTE_HISTORY_KEY) ?? '{}')
    if (!isRecord(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed).map(([noteId, values]) => [
        noteId,
        Array.isArray(values)
          ? values.filter(
              (value): value is NoteVersion =>
                isRecord(value) &&
                typeof value.id === 'string' &&
                typeof value.noteId === 'string' &&
                typeof value.title === 'string' &&
                typeof value.body === 'string' &&
                typeof value.savedAt === 'string' &&
                Number.isFinite(Date.parse(value.savedAt)),
            ).slice(0, HISTORY_LIMIT)
          : [],
      ]),
    )
  } catch {
    return {}
  }
}

export function saveNoteHistory(history: Record<string, NoteVersion[]>) {
  window.localStorage.setItem(NOTE_HISTORY_KEY, JSON.stringify(history))
}

export function addNoteVersion(
  history: Record<string, NoteVersion[]>,
  note: NoteData,
  force = false,
): Record<string, NoteVersion[]> {
  const previous = history[note.id] ?? []
  const mostRecent = previous[0]
  if (!force && mostRecent && Date.now() - Date.parse(mostRecent.savedAt) < HISTORY_INTERVAL_MS) {
    return history
  }
  const nextVersion: NoteVersion = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    noteId: note.id,
    title: note.title,
    body: note.body,
    savedAt: new Date().toISOString(),
  }
  return { ...history, [note.id]: [nextVersion, ...previous].slice(0, HISTORY_LIMIT) }
}

export function mergeNoteHistory(
  local: Record<string, NoteVersion[]>,
  remote: NoteVersion[],
) {
  const merged = new Map<string, NoteVersion>()
  for (const versions of Object.values(local)) {
    for (const version of versions) merged.set(version.id, version)
  }
  for (const version of remote) merged.set(version.id, version)
  const byNote: Record<string, NoteVersion[]> = {}
  for (const version of merged.values()) {
    byNote[version.noteId] ??= []
    byNote[version.noteId].push(version)
  }
  for (const versions of Object.values(byNote)) {
    versions.sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt))
    versions.splice(HISTORY_LIMIT)
  }
  return byNote
}

export function taskLines(body: string) {
  return body.split('\n').flatMap((line, index) => {
    const match = /^(\s*[-*]\s+\[([ xX])\]\s+)(.*)$/.exec(line)
    return match
      ? [{ index, checked: match[2].toLowerCase() === 'x', prefix: match[1], text: match[3] }]
      : []
  })
}

export function toggleTaskLine(body: string, lineIndex: number) {
  const lines = body.split('\n')
  const line = lines[lineIndex]
  if (line === undefined) return body
  lines[lineIndex] = line.replace(
    /^(\s*[-*]\s+\[)([ xX])(\]\s+)/,
    (_match, prefix: string, checked: string, suffix: string) =>
      `${prefix}${checked.toLowerCase() === 'x' ? ' ' : 'x'}${suffix}`,
  )
  return lines.join('\n')
}
