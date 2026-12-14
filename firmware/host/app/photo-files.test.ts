import assert from 'node:assert/strict'
import test from 'node:test'
import { deletePhotos, listPhotos, PHOTO_FOLDER, savePhoto } from './photo-files.js'

// A card with one folder level, enough for the photo folder.
function fakeCard(initial: string[] = []) {
  const stored = new Map<string, number>(initial.map((name) => [`${PHOTO_FOLDER}/${name}`, 1]))
  let folder = initial.length > 0
  const card = {
    stored,
    createDirectory(path: string) {
      assert.equal(path, PHOTO_FOLDER)
      if (folder) throw new Error('exists')
      folder = true
    },
    openDirectory({ path }: { path: string }) {
      if (path !== PHOTO_FOLDER || !folder) throw new Error('missing')
      return {
        *scan() {
          for (const key of stored.keys()) yield key.slice(PHOTO_FOLDER.length + 1)
        },
        status: (name: string) => ({ isFile: () => stored.has(`${PHOTO_FOLDER}/${name}`) }),
        close() {},
      }
    },
    openFile({ path, mode }: { path: string; mode: string }) {
      assert.equal(mode, 'w')
      return {
        write(buffer: ArrayBuffer) {
          stored.set(path, buffer.byteLength)
        },
        close() {},
      }
    },
    delete(path: string) {
      stored.delete(path)
      return true
    },
  }
  return card as unknown as Parameters<typeof savePhoto>[0] & { stored: Map<string, number> }
}

test('a photo is saved in the folder, which is made once', () => {
  const card = fakeCard()
  assert.equal(savePhoto(card, 'photo-20261214-2340.jpg', new ArrayBuffer(5)), true)
  assert.equal(card.stored.get(`${PHOTO_FOLDER}/photo-20261214-2340.jpg`), 5)
  assert.equal(savePhoto(card, 'photo-20261214-2341.jpg', new ArrayBuffer(3)), true)
})

test('only plain .jpg names are accepted', () => {
  const card = fakeCard()
  assert.throws(() => savePhoto(card, '../chani.json', new ArrayBuffer(1)))
  assert.throws(() => savePhoto(card, 'a/b.jpg', new ArrayBuffer(1)))
  assert.throws(() => savePhoto(card, 'photo.png', new ArrayBuffer(1)))
})

test('the oldest photos go when the folder is full', () => {
  const names = Array.from({ length: 50 }, (_, i) => `photo-${String(i).padStart(3, '0')}.jpg`)
  const card = fakeCard(names)
  savePhoto(card, 'photo-999.jpg', new ArrayBuffer(1))
  const kept = listPhotos(card)
  assert.equal(kept.length, 50)
  assert.equal(kept[0], 'photo-001.jpg')
  assert.equal(kept.at(-1), 'photo-999.jpg')
})

test('listing a card without the folder is empty, deleting clears it', () => {
  assert.deepEqual(listPhotos(fakeCard()), [])
  const card = fakeCard(['photo-1.jpg', 'photo-2.jpg'])
  assert.equal(deletePhotos(card), 2)
  assert.deepEqual(listPhotos(card), [])
})
