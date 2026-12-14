import assert from 'node:assert/strict'
import test from 'node:test'
import { SONGS, score, singSong, singVolume, songRequest, startSongs } from './songs.js'
import { createVoiceRequest } from './voice-request.js'

test('a score is koe notation, one note per syllable', () => {
  assert.equal(
    score(120, [
      ['C4', 1, 'ra'],
      ['R', 0.5],
    ]),
    '#C4,500ra#R,250',
  )
})

test('every song turns into valid notation', () => {
  for (const [name, song] of Object.entries(SONGS)) {
    const koe = score(song.bpm, song.notes)
    assert.match(koe, /^(#([A-G][+-]?\d|R),\d+[a-z]*)+$/, name)
  }
})

test('singing reports back what to say next', async () => {
  const sung = []
  const ok = await singSong({
    sing: async (koe) => {
      sung.push(koe)
      return { success: true }
    },
    name: 'star',
  })
  assert.equal(sung.length, 1)
  assert.match(ok, /불렀어/)
  const failed = await singSong({ sing: async () => ({ success: false }), name: 'star' })
  assert.match(failed, /못/)
  const unknown = await singSong({ sing: async () => ({ success: true }), name: 'nope' })
  assert.match(unknown, /불렀어/)
})

test('singing takes a small 0-1 share of the spoken 0.2-2 volume', () => {
  assert.ok(Math.abs(singVolume(1.2) - 0.18) < 1e-9)
  assert.equal(singVolume(2), 0.3)
  assert.equal(singVolume(0.1), 0.03)
})

test('a spoken request sings once, even if the model also calls the tool', async () => {
  let t = 0
  const jobs = []
  const songs = startSongs({
    robot: { audio: { sing: async () => ({ success: true }) } },
    sound: () => ({ volume: 1.2 }),
    reconnectSoon: (job) => jobs.push(job),
    now: () => t,
  })
  const hear = createVoiceRequest({ ...songs.requests[0], now: () => t })
  for (const delta of ['생일 축하 ', '노래 불러줘']) hear({ role: 'user', delta })
  assert.equal(jobs.length, 1)
  assert.equal(songs.request('star'), false) // the model's own call for the same request
  assert.match(await jobs[0](), /생일 축하/)
  t += 60000
  assert.equal(songs.request('star'), true)
  assert.equal(jobs.length, 2)
})

test('talk about songs is not a request, and no singing voice means no songs', () => {
  assert.equal(songRequest('어제 노래방 갔어'), undefined)
  assert.equal(songRequest('이 노래 누가 불렀어?'), undefined)
  assert.equal(songRequest('노래 불러줘'), 'star')
  assert.equal(songRequest('노래 한 곡 해 줘'), 'star')
  assert.equal(songRequest('생일 축하 노래 불러 줄래'), 'birthday')
  assert.equal(startSongs({ robot: { audio: {} }, sound: () => ({}), reconnectSoon: () => {} }), undefined)
})
