import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'

type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

type Database = {
  public: {
    Tables: Record<string, never>
    Views: Record<string, never>
    Functions: {
      create_shared_note: {
        Args: {
          p_title: string
          p_body: string
          p_permission: string
          p_expires_at: string | null
          p_password: string | null
        }
        Returns: Json
      }
      get_shared_note: {
        Args: { p_share_id: string; p_password: string | null }
        Returns: Json
      }
      edit_shared_note: {
        Args: { p_share_id: string; p_title: string; p_body: string; p_password: string | null }
        Returns: boolean
      }
      edit_owned_shared_note: {
        Args: { p_share_id: string; p_owner_token: string; p_title: string; p_body: string }
        Returns: boolean
      }
      revoke_shared_note: {
        Args: { p_share_id: string; p_owner_token: string }
        Returns: boolean
      }
      get_owned_shared_note: {
        Args: { p_share_id: string; p_owner_token: string }
        Returns: Json
      }
      set_shared_note_access: {
        Args: {
          p_share_id: string
          p_owner_token: string
          p_permission: string
          p_expires_at: string | null
          p_password: string | null
          p_change_password: boolean
        }
        Returns: Json
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

export type SharePermission = 'view' | 'edit'

export type SharedNoteRecord = {
  shareId: string
  ownerToken: string
  permission: SharePermission
  expiresAt?: string | null
  hasPassword?: boolean
}

export type PublicSharedNote = {
  title: string
  body: string
  permission: SharePermission
  updatedAt: string
  expiresAt?: string | null
  hasPassword?: boolean
}

type SharePayload = {
  share_id: string
  owner_token: string
  expires_at?: string | null
  has_password?: boolean
}

type SharedNotePayload = {
  title: string
  body: string
  permission: string
  updated_at: string
  requires_password?: boolean
  expires_at?: string | null
  has_password?: boolean
}

const SHARE_RECORDS_KEY = 'texcat.shares.v1'
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

let client: SupabaseClient<Database> | null = null

export function getShareClient() {
  const { VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY } = import.meta.env
  if (!VITE_SUPABASE_URL || !VITE_SUPABASE_ANON_KEY) return null

  client ??= createClient<Database>(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  return client
}

export function loadShareRecords(): Record<string, SharedNoteRecord> {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(SHARE_RECORDS_KEY) ?? '{}')
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
    return Object.fromEntries(
      Object.entries(value).filter((entry): entry is [string, SharedNoteRecord] => {
        const record: unknown = entry[1]
        if (typeof record !== 'object' || record === null) return false
        const share = record as Record<string, unknown>
        return (
          typeof share.shareId === 'string' &&
          uuidPattern.test(share.shareId) &&
          typeof share.ownerToken === 'string' &&
          uuidPattern.test(share.ownerToken) &&
          (share.permission === 'view' || share.permission === 'edit') &&
          (share.expiresAt === undefined ||
            share.expiresAt === null ||
            (typeof share.expiresAt === 'string' && Number.isFinite(Date.parse(share.expiresAt)))) &&
          (share.hasPassword === undefined || typeof share.hasPassword === 'boolean')
        )
      }),
    )
  } catch {
    return {}
  }
}

export function saveShareRecords(records: Record<string, SharedNoteRecord>) {
  window.localStorage.setItem(SHARE_RECORDS_KEY, JSON.stringify(records))
}

function getSharePayload(value: unknown): SharePayload {
  if (typeof value !== 'object' || value === null) throw new Error('Respons server tidak valid.')
  const payload = value as Record<string, unknown>
  if (
    typeof payload.share_id !== 'string' ||
    !uuidPattern.test(payload.share_id) ||
    typeof payload.owner_token !== 'string' ||
    !uuidPattern.test(payload.owner_token)
  ) {
    throw new Error('Server tidak mengembalikan tautan yang valid.')
  }
  return { share_id: payload.share_id, owner_token: payload.owner_token }
}

function getSharedNotePayload(value: unknown): PublicSharedNote {
  if (typeof value !== 'object' || value === null) throw new Error('Catatan ini tidak ditemukan.')
  const payload = value as Partial<SharedNotePayload>
  if (
    typeof payload.title !== 'string' ||
    typeof payload.body !== 'string' ||
    (payload.permission !== 'view' && payload.permission !== 'edit') ||
    typeof payload.updated_at !== 'string'
  ) {
    throw new Error('Data catatan yang diterima tidak valid.')
  }
  return {
    title: payload.title,
    body: payload.body,
    permission: payload.permission,
    updatedAt: payload.updated_at,
    ...(payload.expires_at === null || typeof payload.expires_at === 'string'
      ? { expiresAt: payload.expires_at }
      : {}),
    ...(typeof payload.has_password === 'boolean'
      ? { hasPassword: payload.has_password }
      : {}),
  }
}

export function isShareId(value: string) {
  return uuidPattern.test(value)
}

export async function createNoteShare(
  title: string,
  body: string,
  permission: SharePermission,
  expiresAt: string | null,
  password: string | null,
): Promise<SharedNoteRecord> {
  const supabase = getShareClient()
  if (!supabase) throw new Error('Fitur berbagi belum disiapkan. Hubungkan Supabase dulu.')

  const { data, error } = await supabase.rpc('create_shared_note', {
    p_title: title,
    p_body: body,
    p_permission: permission,
    p_expires_at: expiresAt,
    p_password: password,
  })
  if (error) throw new Error(error.message)

  const payload = getSharePayload(data)
  return {
    shareId: payload.share_id,
    ownerToken: payload.owner_token,
    expiresAt: payload.expires_at ?? null,
    hasPassword: payload.has_password === true,
    permission,
  }
}

export async function getPublicSharedNote(
  shareId: string,
  password?: string,
): Promise<PublicSharedNote> {
  const supabase = getShareClient()
  if (!supabase) throw new Error('Tautan catatan belum bisa dibuka. Supabase belum disiapkan.')

  const { data, error } = await supabase.rpc('get_shared_note', {
    p_share_id: shareId,
    p_password: password ?? null,
  })
  if (error) throw new Error(error.message)
  if (
    typeof data === 'object' &&
    data !== null &&
    (data as Record<string, unknown>).requires_password === true
  ) {
    throw new Error('Catatan ini dilindungi password.')
  }
  return getSharedNotePayload(data)
}

export async function getOwnedSharedNote(record: SharedNoteRecord): Promise<PublicSharedNote> {
  const supabase = getShareClient()
  if (!supabase) throw new Error('Supabase belum disiapkan.')
  const { data, error } = await supabase.rpc('get_owned_shared_note', {
    p_share_id: record.shareId,
    p_owner_token: record.ownerToken,
  })
  if (error) throw new Error(error.message)
  return getSharedNotePayload(data)
}

export async function savePublicSharedNote(
  shareId: string,
  title: string,
  body: string,
  password?: string,
) {
  const supabase = getShareClient()
  if (!supabase) throw new Error('Supabase belum disiapkan.')

  const { data, error } = await supabase.rpc('edit_shared_note', {
    p_share_id: shareId,
    p_title: title,
    p_body: body,
    p_password: password ?? null,
  })
  if (error) throw new Error(error.message)
  if (data !== true) throw new Error('Izin edit sudah dicabut atau tautan sudah ditutup.')
}

export async function saveOwnedSharedNote(
  record: SharedNoteRecord,
  title: string,
  body: string,
) {
  const supabase = getShareClient()
  if (!supabase) throw new Error('Supabase belum disiapkan.')

  const { data, error } = await supabase.rpc('edit_owned_shared_note', {
    p_share_id: record.shareId,
    p_owner_token: record.ownerToken,
    p_title: title,
    p_body: body,
  })
  if (error) throw new Error(error.message)
  if (data !== true) throw new Error('Link ini sudah tidak aktif.')
}

export async function updateNoteShareAccess(
  record: SharedNoteRecord,
  permission: SharePermission,
  expiresAt: string | null,
  password: string | null,
  changePassword: boolean,
): Promise<Pick<SharedNoteRecord, 'expiresAt' | 'hasPassword'>> {
  const supabase = getShareClient()
  if (!supabase) throw new Error('Fitur berbagi belum disiapkan. Hubungkan Supabase dulu.')
  const { data, error } = await supabase.rpc('set_shared_note_access', {
    p_share_id: record.shareId,
    p_owner_token: record.ownerToken,
    p_permission: permission,
    p_expires_at: expiresAt,
    p_password: password,
    p_change_password: changePassword,
  })
  if (error) throw new Error(error.message)
  if (typeof data !== 'object' || data === null) {
    throw new Error('Tautan tidak ditemukan atau akses pemilik tidak cocok.')
  }
  const value = data as Record<string, unknown>
  if (
    !(value.expires_at === null || typeof value.expires_at === 'string') ||
    typeof value.has_password !== 'boolean'
  ) {
    throw new Error('Server mengembalikan pengaturan link yang tidak valid.')
  }
  return { expiresAt: value.expires_at, hasPassword: value.has_password }
}

export async function revokeNoteShare(record: SharedNoteRecord) {
  const supabase = getShareClient()
  if (!supabase) throw new Error('Fitur berbagi belum disiapkan. Hubungkan Supabase dulu.')

  const { data, error } = await supabase.rpc('revoke_shared_note', {
    p_share_id: record.shareId,
    p_owner_token: record.ownerToken,
  })
  if (error) throw new Error(error.message)
  if (data !== true) throw new Error('Tautan tidak ditemukan atau akses pemilik tidak cocok.')
}
