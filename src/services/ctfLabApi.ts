import { request, requestNoContent } from './apiClient'

/** What `POST /api/ctf/labs/{labId}/instances` answers. `path` is ignored: the page builds the address from the validated `id`. */
export type CtfLabInstance = { id: string; labId: string; expiresAt: number; path: string }

const base = '/api/ctf/labs'

export const startCtfLab = (labId: string): Promise<CtfLabInstance> =>
  request(`${base}/${encodeURIComponent(labId)}/instances`, { method: 'POST' })

export const stopCtfLab = (labId: string, instanceId: string): Promise<void> =>
  requestNoContent(`${base}/${encodeURIComponent(labId)}/instances/${encodeURIComponent(instanceId)}`, { method: 'DELETE' })

/** The same check nginx runs per lab request: resolves while the instance is usable (204), rejects with a 401/404 ApiError once it is not. */
export const probeCtfLab = (instanceId: string, signal?: AbortSignal): Promise<void> =>
  requestNoContent(`${base}/authz`, { headers: { 'X-Lab-Id': instanceId }, signal })

/** The member's own running lab, or null (204) when none: the answer to "is something already running" from any device. */
export const currentCtfLab = (signal?: AbortSignal): Promise<CtfLabInstance | null> => request(`${base}/instances/current`, { signal })
