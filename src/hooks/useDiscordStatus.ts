import { useQuery } from '@tanstack/react-query'
import { request } from '../services/apiClient'

export type DiscordStatus = {
  enabled?: boolean
  /** Absent from a server before the status said more than `enabled`. */
  linked?: boolean
  roles?: { generation: string; status: string; department?: string | null } | null
  blocker?: 'EMAIL' | 'ROSTER' | null
}

export const DISCORD_STATUS_KEY = ['discord', 'status']

/** The settings page lists the section and the section shows it: one request for both. */
export function useDiscordStatus() {
  return useQuery<DiscordStatus>({ queryKey: DISCORD_STATUS_KEY, queryFn: () => request('/api/discord/status'), retry: 1 })
}
