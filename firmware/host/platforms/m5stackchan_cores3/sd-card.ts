import type { Directory } from 'embedded:storage/files'
import { listModFiles, readModFile } from 'mod-files'
import { deletePhotos, listPhotos, savePhoto } from 'photo-files'
import openSDRoot from 'stackchan-sdroot'

let files: Directory | undefined

const begin = native('xs_stackchan_sdcard_begin')
const end = native('xs_stackchan_sdcard_end')
const nativeXsVersionRange = native('xs_stackchan_sdcard_xs_version_range')

// Keep Files lazy: absent/unreadable cards must not prevent firmware startup.
// Cache only successful mounts: a failed module import would cache the error.
export function withSDCard<T>(operation: (files: Directory) => T): T {
  begin.call(undefined)
  try {
    files ??= openSDRoot()
    return operation(files)
  } finally {
    end.call(undefined)
  }
}

export default Object.freeze({
  list(): string[] {
    return withSDCard(listModFiles)
  },
  read(name: string, maximumBytes: number): ArrayBuffer {
    return withSDCard((files) => readModFile(files, name, maximumBytes))
  },
  // One small file at the card's top level; undefined when the card or the file is missing.
  readTopLevelFile(name: string, maximumBytes: number): ArrayBuffer | undefined {
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(name)) throw new Error('invalid filename')
    return withSDCard((files) => {
      let file: ReturnType<Directory['openFile']>
      try {
        file = files.openFile({ path: name, mode: 'r' })
      } catch {
        return undefined
      }
      try {
        const status = file.status()
        if (!status.isFile() || status.size <= 0 || status.size > maximumBytes) return undefined
        return file.read(status.size, 0)
      } finally {
        file.close()
      }
    })
  },
  // Photos in the card's chani-photos folder (see photo-files).
  savePhoto(name: string, jpeg: ArrayBuffer): boolean {
    return withSDCard((files) => savePhoto(files, name, jpeg))
  },
  listPhotos(): string[] {
    return withSDCard(listPhotos)
  },
  deletePhotos(): number {
    return withSDCard(deletePhotos)
  },
  xsVersionRange(): readonly [number, number, number, number] {
    const bytes = new Uint8Array(nativeXsVersionRange.call(undefined) as ArrayBuffer)
    return [bytes[0], bytes[1], bytes[2], bytes[3]]
  },
})
