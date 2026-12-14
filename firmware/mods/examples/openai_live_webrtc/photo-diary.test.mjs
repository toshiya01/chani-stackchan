import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createPhotoDiary,
  diaryNote,
  MAX_ENTRIES,
  photoName,
  photoRequest,
  startPhotoDiary,
  takePhoto,
} from './photo-diary.js'
import { createVoiceRequest } from './voice-request.js'

const store = () => {
  let text = ''
  return { read: () => text, write: (t) => (text = t) }
}

test('entries are kept newest last, up to the limit', () => {
  const diary = createPhotoDiary(store())
  for (let i = 0; i < MAX_ENTRIES + 3; i++) diary.add({ at: `12-14 10:${i}`, text: `사진 ${i}` })
  const list = diary.list()
  assert.equal(list.length, MAX_ENTRIES)
  assert.equal(list.at(-1).text, `사진 ${MAX_ENTRIES + 2}`)
  diary.clear()
  assert.deepEqual(diary.list(), [])
})

test('a broken store reads as empty', () => {
  assert.deepEqual(createPhotoDiary({ read: () => '{oops', write: () => {} }).list(), [])
})

test('the note lists the latest few, or nothing', () => {
  assert.equal(diaryNote([]), '')
  const note = diaryNote([{ at: '12-14 10:00', text: '머그컵' }])
  assert.match(note, /12-14 10:00 머그컵/)
})

test('photo names sort by time', () => {
  assert.equal(photoName(new Date(2026, 11, 4, 9, 5, 7)), 'photo-20261204-090507.jpg')
})

test('taking a photo saves it, describes it and writes the diary', async () => {
  const diary = createPhotoDiary(store())
  const saved = []
  const note = await takePhoto({
    look: async (_question, keep) => {
      keep(new ArrayBuffer(4))
      return '책상 위의 빨간 머그컵'
    },
    save: (name, jpeg) => saved.push([name, jpeg.byteLength]),
    diary,
    now: () => new Date(2026, 11, 14, 23, 40, 0),
  })
  assert.deepEqual(saved, [['photo-20261214-234000.jpg', 4]])
  assert.deepEqual(diary.list(), [{ at: '12-14 23:40', text: '책상 위의 빨간 머그컵' }])
  assert.match(note, /머그컵/)
})

test('without a card the diary still gets the line; a failed look says so', async () => {
  const diary = createPhotoDiary(store())
  const ok = await takePhoto({
    look: async (_q, keep) => {
      keep(new ArrayBuffer(1))
      return '고양이'
    },
    save: () => {
      throw new Error('no card')
    },
    diary,
    now: () => new Date(),
  })
  assert.match(ok, /SD 카드/)
  assert.equal(diary.list().length, 1)
  const bad = await takePhoto({ look: async () => '', save: () => {}, diary, now: () => new Date() })
  assert.match(bad, /못 찍었어/)
})

test('a spoken request takes the photo once, even if the model also calls the tool', () => {
  let t = 0
  const jobs = []
  const { photos } = startPhotoDiary({
    look: async () => '컵',
    sdCard: undefined,
    read: () => '',
    write: () => {},
    reconnectSoon: (job) => jobs.push(job),
    now: () => t,
  })
  const hear = createVoiceRequest({ ...photos.requests[0], now: () => t })
  hear({ role: 'user', delta: '이거 찍어 ' })
  assert.equal(jobs.length, 0)
  hear({ role: 'user', delta: '둬' })
  assert.equal(jobs.length, 1)
  assert.equal(photos.request(), false)
  t += 60000
  assert.equal(photos.request(), true)
})

test('only asking to take a photo counts', () => {
  for (const yes of ['이거 찍어 둬', '사진 찍어 줘', '이것 좀 찍어놔', '사진 한 장 찍어 봐'])
    assert.equal(photoRequest(yes), true, yes)
  for (const no of ['오늘 뭐 찍었어?', '어제 사진 찍었는데', '도장 찍어야 해', '사진 다 지워'])
    assert.equal(photoRequest(no), false, no)
})
