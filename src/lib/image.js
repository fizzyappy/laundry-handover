// Shrinks a camera photo to at most 1080px, roughly 100-250 KB JPEG, before upload,
// so it uploads fast on mobile data and the free 1 GB of storage lasts (thousands of photos).
export async function compressImage(file, maxSide = 1080, quality = 0.7) {
  const bitmap = await createImageBitmap(file).catch(() => null)
  if (!bitmap) return file
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const w = Math.round(bitmap.width * scale)
  const h = Math.round(bitmap.height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h)
  return await new Promise((resolve) => canvas.toBlob((b) => resolve(b ?? file), 'image/jpeg', quality))
}
