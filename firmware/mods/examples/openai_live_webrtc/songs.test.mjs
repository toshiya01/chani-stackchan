import assert from 'node:assert/strict'
import test from 'node:test'
import { SONGS, score, singSong, singVolume } from './songs.js'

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
