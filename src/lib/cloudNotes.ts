import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  isNoteData,
  type NoteData,
  type NoteVersion,
} from './noteData'

type CloudNoteRow = {
  note_id: string
  note_data: unknown
  updated_at: string
}

type TombstoneRow = {
  note_id: string
  deleted_at: string
}

type VersionRow = {
  version_id: string
  note_id: string
  note_data: unknown
  saved_at: string
}

type CloudNoteInsert = {
  owner_id: string
  note_id: string
  note_data: NoteData
  updated_at: string
}

type CloudTombstoneInsert = { owner_id: string; note_id: string; deleted_at: string }

type CloudVersionInsert = {
  version_id?: string
  owner_id: string
  note_id: string
  note_data: NoteData
  saved_at: string
}

type CloudDatabase = {
  public: {
    Tables: {
      cloud_notes: {
        Row: {
          owner_id: string
          note_id: string
          note_data: NoteData
          updated_at: string
        }
        Insert: CloudNoteInsert
        Update: Partial<CloudNoteInsert>
        Relationships: []
      }
      cloud_note_tombstones: {
        Row: { owner_id: string; note_id: string; deleted_at: string }
        Insert: CloudTombstoneInsert
        Update: Partial<CloudTombstoneInsert>
        Relationships: []
      }
      cloud_note_versions: {
        Row: {
          version_id: string
          owner_id: string
          note_id: string
          note_data: NoteData
          saved_at: string
        }
        Insert: CloudVersionInsert
        Update: Partial<CloudVersionInsert>
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

let client: SupabaseClient<CloudDatabase> | null = null

export function getAccountClient() {
  const { VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY } = import.meta.env
  if (!VITE_SUPABASE_URL || !VITE_SUPABASE_ANON_KEY) return null
  client ??= createClient<CloudDatabase>(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)
  return client
}

export function isCloudNote(value: unknown): value is NoteData {
  return isNoteData(value)
}

export async function syncCloudNotes(
  localNotes: NoteData[],
  deletedIds: Record<string, string>,
  localHistory: Record<string, NoteVersion[]>,
) {
  const supabase = getAccountClient()
  if (!supabase) throw new Error('Sinkronisasi belum disiapkan. Hubungkan Supabase dulu.')

  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError) throw new Error(userError.message)
  if (!userData.user) throw new Error('Masuk ke akun Texcat terlebih dahulu.')
  const ownerId = userData.user.id

  const [notesResult, tombstonesResult] = await Promise.all([
    supabase.from('cloud_notes').select('note_id,note_data,updated_at').eq('owner_id', ownerId),
    supabase.from('cloud_note_tombstones').select('note_id,deleted_at').eq('owner_id', ownerId),
  ])
  if (notesResult.error) throw new Error(notesResult.error.message)
  if (tombstonesResult.error) throw new Error(tombstonesResult.error.message)

  const remoteNotes = (notesResult.data ?? []) as unknown as CloudNoteRow[]
  const remoteTombstones = (tombstonesResult.data ?? []) as unknown as TombstoneRow[]
  const tombstones = new Map<string, string>()
  for (const row of remoteTombstones) tombstones.set(row.note_id, row.deleted_at)
  for (const [noteId, deletedAt] of Object.entries(deletedIds)) {
    const current = tombstones.get(noteId)
    if (!current || Date.parse(deletedAt) > Date.parse(current)) tombstones.set(noteId, deletedAt)
  }

  const allNotes = new Map<string, NoteData>()
  for (const row of remoteNotes) {
    if (!isCloudNote(row.note_data) || row.note_data.id !== row.note_id) continue
    allNotes.set(row.note_id, row.note_data)
  }
  const conflictVersions: NoteData[] = []
  const versionsToSync = new Map<string, NoteVersion>()
  for (const versions of Object.values(localHistory)) {
    for (const version of versions) versionsToSync.set(version.id, version)
  }
  for (const note of localNotes) {
    const tombstone = tombstones.get(note.id)
    if (tombstone && Date.parse(note.updatedAt) > Date.parse(tombstone)) tombstones.delete(note.id)
  }
  for (const [noteId, note] of allNotes) {
    const tombstone = tombstones.get(noteId)
    if (tombstone && Date.parse(note.updatedAt) > Date.parse(tombstone)) tombstones.delete(noteId)
  }
  for (const note of localNotes) {
    const tombstone = tombstones.get(note.id)
    if (tombstone && Date.parse(tombstone) >= Date.parse(note.updatedAt)) continue
    const remote = allNotes.get(note.id)
    if (remote && (remote.title !== note.title || remote.body !== note.body)) {
      conflictVersions.push(
        Date.parse(remote.updatedAt) > Date.parse(note.updatedAt) ? note : remote,
      )
    }
    if (!remote || Date.parse(note.updatedAt) > Date.parse(remote.updatedAt)) {
      allNotes.set(note.id, note)
    }
  }
  for (const [noteId, note] of allNotes) {
    const tombstone = tombstones.get(noteId)
    if (tombstone && Date.parse(tombstone) >= Date.parse(note.updatedAt)) {
      allNotes.delete(noteId)
    }
  }

  const rows = [...allNotes.values()].map((note) => ({
    owner_id: ownerId,
    note_id: note.id,
    note_data: note,
    updated_at: note.updatedAt,
  }))
  const removedNoteIds = [...tombstones.keys()].filter((noteId) => !allNotes.has(noteId))
  if (removedNoteIds.length > 0) {
    const { error } = await supabase
      .from('cloud_notes')
      .delete()
      .eq('owner_id', ownerId)
      .in('note_id', removedNoteIds)
    if (error) throw new Error(error.message)
  }
  if (rows.length > 0) {
    const { error } = await supabase.from('cloud_notes').upsert(rows, {
      onConflict: 'owner_id,note_id',
    })
    if (error) throw new Error(error.message)
  }

  for (const note of conflictVersions) {
    const versionId = `sync-${note.id}-${note.updatedAt}`
    versionsToSync.set(versionId, {
      id: versionId,
      noteId: note.id,
      title: note.title,
      body: note.body,
      savedAt: note.updatedAt,
    })
  }
  const versionRows = [...versionsToSync.values()]
    .filter((version) => allNotes.has(version.noteId))
    .map((version) => {
      const note = allNotes.get(version.noteId)
      return {
        version_id: version.id,
        owner_id: ownerId,
        note_id: version.noteId,
        note_data: {
          ...(note as NoteData),
          title: version.title,
          body: version.body,
          updatedAt: version.savedAt,
        },
        saved_at: version.savedAt,
      }
    })
  for (let index = 0; index < versionRows.length; index += 250) {
    const { error } = await supabase
      .from('cloud_note_versions')
      .upsert(versionRows.slice(index, index + 250), { onConflict: 'version_id' })
    if (error) throw new Error(error.message)
  }

  const tombstoneRows = [...tombstones].map(([note_id, deleted_at]) => ({
    owner_id: ownerId,
    note_id,
    deleted_at,
  }))
  if (tombstoneRows.length > 0) {
    const { error } = await supabase.from('cloud_note_tombstones').upsert(tombstoneRows, {
      onConflict: 'owner_id,note_id',
    })
    if (error) throw new Error(error.message)
  }

  return {
    notes: [...allNotes.values()].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    deletedIds: Object.fromEntries(tombstones),
  }
}

export async function loadCloudNoteVersions(noteId: string): Promise<NoteVersion[]> {
  const supabase = getAccountClient()
  if (!supabase) throw new Error('Riwayat cloud belum disiapkan. Hubungkan Supabase dulu.')
  const { data, error } = await supabase
    .from('cloud_note_versions')
    .select('version_id,note_id,note_data,saved_at')
    .eq('note_id', noteId)
    .order('saved_at', { ascending: false })
    .limit(50)
  if (error) throw new Error(error.message)
  return ((data ?? []) as unknown as VersionRow[])
    .filter((row) => isCloudNote(row.note_data))
    .map((row) => {
      const note = row.note_data as NoteData
      return {
        id: row.version_id,
        noteId: row.note_id,
        title: note.title,
        body: note.body,
        savedAt: row.saved_at,
      }
    })
}
