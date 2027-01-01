import { ApiError, errorDetail, request, sendJson } from '../http'
import type { Profile, ProfileUpdate } from '@/entities'

/** A failed response as the other endpoints report it: the server's code, and its own message. */
async function failure(response: Response): Promise<ApiError> {
  const body: unknown = await response.clone().json().catch(() => null)
  const fields = body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  return new ApiError(await errorDetail(response), response.status, fields)
}

function formWith(fields: Record<string, string | Blob>): FormData {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) form.append(name, value)
  return form
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

const BACKUP_NAME = 'paperlab-id.paperlab-id'
const backupName = (disposition: string | null) => disposition?.match(/filename="([^"]+)"/)?.[1] ?? BACKUP_NAME

export const profileApi = {
  profile: () => request<Profile>('/api/profile'),
  updateProfile: (patch: ProfileUpdate) => request<Profile>('/api/profile', sendJson('PATCH', patch)),
  /** The photo as a data: URI (the card draws it inside its SVG), or null when there is none. */
  photoDataUri: async (): Promise<string | null> => {
    const response = await fetch('/api/profile/photo')
    if (response.status === 404) return null
    if (!response.ok) throw await failure(response)
    return readAsDataUrl(await response.blob())
  },
  setPhoto: (file: File) => request<Profile>('/api/profile/photo', { method: 'PUT', body: formWith({ file }) }),
  deletePhoto: () => request<Profile>('/api/profile/photo', { method: 'DELETE' }),
  /** The QR code as SVG text, from this server. */
  qrSvg: async (): Promise<string> => {
    const response = await fetch('/api/profile/qr.svg')
    if (!response.ok) throw await failure(response)
    return response.text()
  },
  /** The passphrase travels in the JSON body only. The answer is the locked file and the name the server gave it. */
  backup: async (passphrase: string): Promise<{ blob: Blob; name: string }> => {
    const response = await fetch('/api/profile/backup', sendJson('POST', { passphrase }))
    if (!response.ok) throw await failure(response)
    return { blob: await response.blob(), name: backupName(response.headers.get('Content-Disposition')) }
  },
  /** The passphrase travels in the form only. */
  restore: (file: File, passphrase: string) =>
    request<Profile>('/api/profile/restore', { method: 'POST', body: formWith({ file, passphrase }) }),
}
