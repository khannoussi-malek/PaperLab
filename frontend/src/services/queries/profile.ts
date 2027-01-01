import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/services/api'
import type { Profile, ProfileUpdate } from '@/entities'
import { keys } from './core'

export const useProfile = () => useQuery({ queryKey: keys.profile, queryFn: api.profile })

/** Saves the form or a card style; the answer replaces the cached profile at once. */
export function useUpdateProfile() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (patch: ProfileUpdate) => api.updateProfile(patch),
    onSuccess: (profile) => client.setQueryData(keys.profile, profile),
  })
}

/** The locked backup file for a passphrase. A plain call, like the restore: the passphrase is not kept by React Query. */
export const useDownloadBackup = () => (passphrase: string) => api.backup(passphrase)

/** Keyed by updated_at, so a new photo is fetched rather than the old one shown. */
export const useProfilePhoto = (profile: Profile | undefined) =>
  useQuery({
    queryKey: keys.profilePhoto(profile?.updated_at ?? ''),
    queryFn: api.photoDataUri,
    enabled: profile?.has_photo === true,
  })

export const useProfileQr = (personId: string | undefined) =>
  useQuery({ queryKey: keys.profileQr(personId ?? ''), queryFn: api.qrSvg, enabled: personId !== undefined })

/** Sets the photo (a file) or removes it (null). */
export function usePhotoChange() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (file: File | null) => (file ? api.setPhoto(file) : api.deletePhoto()),
    onSuccess: (profile) => client.setQueryData(keys.profile, profile),
  })
}

/** A plain call, not a mutation: the passphrase must not stay in React Query's mutation cache. Refreshes the profile and the history. */
export function useRestoreProfile() {
  const client = useQueryClient()
  return async (file: File, passphrase: string) => {
    const profile = await api.restore(file, passphrase)
    client.setQueryData(keys.profile, profile)
    // Every history query, whatever its key, names the person who made each entry, so all of them refetch.
    await Promise.all([
      client.invalidateQueries({ queryKey: keys.profile }),
      client.invalidateQueries({ predicate: (query) => query.queryKey.includes('history') }),
    ])
    return profile
  }
}
