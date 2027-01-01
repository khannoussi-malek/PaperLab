import { ApiError } from '@/services/api'

/** The server's codes as plain words. A code not listed here shows the server's own sentence. */
const MESSAGES: Record<string, string> = {
  bad_orcid: "That isn't a valid ORCID iD. It looks like 0000-0002-1825-0097.",
  not_a_photo: 'Use a JPEG or PNG picture.',
  photo_too_large: 'That picture is too large. Use one under 5 MB.',
  backup_not_opened: "That passphrase doesn't open this file. Your current ID is unchanged.",
  backup_not_valid: "This file isn't a PaperLab ID backup. Your current ID is unchanged.",
}

export function profileErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError && MESSAGES[error.code]) return MESSAGES[error.code]
  return error instanceof Error && error.message ? error.message : fallback
}

/** Saves a file the browser made (a PNG, a backup) under `name`. */
export function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
