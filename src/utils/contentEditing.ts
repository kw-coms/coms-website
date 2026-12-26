import { PERMISSIONS, type PermissionSet } from './roleAccess'

export function ownsArchive(user: { studentId?: string } | null, file: { uploadedBy?: string }) {
  return !!user?.studentId && user.studentId === file.uploadedBy
}

/** {@code readOnly}: a file of a study the reader is not in, opened to every full member. The server refuses any change to it. */
export function canEditArchive(user: { role?: string; studentId?: string } | null, file: { uploadedBy?: string; readOnly?: boolean }, permissions?: PermissionSet) {
  return !!user && !file.readOnly && (user.role === 'ADMIN' || ownsArchive(user, file) || !!permissions && [...permissions].includes(PERMISSIONS.archiveEditAny))
}

export function authorChangePayload(mode: string, name: string, studentId: string) {
  if (mode === 'member') {
    if (!studentId) throw new Error('회원을 선택해주세요.')
    return { studentId }
  }
  if (!name.trim()) throw new Error('이름을 입력해주세요.')
  return { name: name.trim() }
}
