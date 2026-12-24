const MAX_FILE_BYTES = 15 * 1024 * 1024

/** The photos an album takes (the server's own limits), and a line for each file it would refuse. */
export function sortPhotos(files: File[]): { sendable: File[]; skipped: string[] } {
  const skipped: string[] = []
  const sendable = files.filter((file) => {
    if (file.size > MAX_FILE_BYTES) { skipped.push(`${file.name}: 15MB를 넘어서 건너뛰었어요.`); return false }
    if (!/^image\/(jpeg|png)$/.test(file.type)) { skipped.push(`${file.name}: JPEG와 PNG만 올릴 수 있어요.`); return false }
    return true
  })
  return { sendable, skipped }
}
