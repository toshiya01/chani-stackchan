import type { Directory } from 'embedded:storage/files'

// Photos a MOD keeps on the SD card, in one folder, newest names sorting last.
export const PHOTO_FOLDER = 'chani-photos'
export const MAX_PHOTOS = 50
const PHOTO_NAME = /^[A-Za-z0-9_-]{1,60}\.jpg$/

export function listPhotos(files: Directory): string[] {
  let directory: ReturnType<Directory['openDirectory']>
  try {
    directory = files.openDirectory({ path: PHOTO_FOLDER })
  } catch {
    return []
  }
  try {
    const names: string[] = []
    for (const name of directory.scan()) {
      if (PHOTO_NAME.test(name) && directory.status(name).isFile()) names.push(name)
    }
    return names.sort()
  } finally {
    directory.close()
  }
}

export function savePhoto(files: Directory, name: string, jpeg: ArrayBuffer): boolean {
  if (!PHOTO_NAME.test(name)) throw new Error('invalid photo name')
  try {
    files.createDirectory(PHOTO_FOLDER)
  } catch {
    // Already there.
  }
  const file = files.openFile({ path: `${PHOTO_FOLDER}/${name}`, mode: 'w' })
  try {
    file.write(jpeg, 0)
  } finally {
    file.close()
  }
  const names = listPhotos(files)
  for (const old of names.slice(0, Math.max(0, names.length - MAX_PHOTOS))) files.delete(`${PHOTO_FOLDER}/${old}`)
  return true
}

export function deletePhotos(files: Directory): number {
  const names = listPhotos(files)
  for (const name of names) files.delete(`${PHOTO_FOLDER}/${name}`)
  return names.length
}
