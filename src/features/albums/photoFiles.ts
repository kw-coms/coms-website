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

/** Stills made from a GIF, so the form can say that the movement is gone. */
export const fromGif = new WeakSet<File>()

/** Formats the server refuses but a browser may be able to draw. */
export const needsJpeg = (file: File) => /^image\/(webp|gif|hei[cf])$/.test(file.type) || /\.hei[cf]$/i.test(file.name)

/** The long side the album keeps (AlbumImageProcessor.DISPLAY_SIDE). */
const SIDE = 2048

async function toJpeg(file: File, side = SIDE): Promise<File> {
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('no canvas')
    // JPEG has no transparency: without this it comes out black.
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
    if (!blob) throw new Error('no JPEG')
    const jpeg = new File([blob], `${file.name.replace(/\.[^.]+$/, '')}.jpg`, { type: 'image/jpeg', lastModified: file.lastModified })
    if (file.type === 'image/gif') fromGif.add(jpeg)
    return jpeg
  } finally {
    bitmap.close()
  }
}

/** A lighter copy of a large picture for pages that show many at once. The file itself when it is small or cannot be drawn. */
export async function lighterPhoto(file: File, side: number): Promise<File> {
  if (file.size <= 400_000) return file
  try {
    const light = await toJpeg(file, side)
    return light.size < file.size ? light : file
  } catch {
    return file
  }
}

/** `sortPhotos` for picks that may hold other formats: those are made into JPEG first, one at a time. */
export async function preparePhotos(files: File[]) {
  const unreadable: string[] = []
  const ready: File[] = []
  for (const file of files) {
    if (!needsJpeg(file)) ready.push(file)
    else {
      try {
        ready.push(await toJpeg(file))
      } catch {
        unreadable.push(`${file.name}: 이 브라우저에서 열 수 없는 사진이에요. JPEG나 PNG로 바꿔 골라 주세요.`)
      }
    }
  }
  const { sendable, skipped } = sortPhotos(ready)
  return { sendable, skipped: [...unreadable, ...skipped] }
}
