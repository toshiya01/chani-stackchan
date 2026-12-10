import assert from 'node:assert/strict'
import test from 'node:test'
import { playRps, THROWS } from './games.js'

test('the device throw decides win, lose and draw from its own side', () => {
  assert.deepEqual(
    playRps('보', () => 0),
    { mine: '가위', user: '보', result: 'win' },
  )
  assert.deepEqual(
    playRps('바위', () => 0),
    { mine: '가위', user: '바위', result: 'lose' },
  )
  assert.deepEqual(
    playRps('가위', () => 0),
    { mine: '가위', user: '가위', result: 'draw' },
  )
  assert.equal(playRps('보', () => 0.99).mine, '보')
  assert.equal(playRps('보', () => 1).mine, '보')
})

test('every throw comes up and an unknown throw is refused', () => {
  const seen = new Set([0, 0.4, 0.7].map((r) => playRps('바위', () => r).mine))
  assert.deepEqual([...seen], [...THROWS])
  assert.equal(playRps('주먹'), undefined)
})
