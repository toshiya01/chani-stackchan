import assert from 'node:assert/strict'
import test from 'node:test'
import { EXPRESSIONS } from './expression.js'
import { createFaceTouch, regionAt } from './face-touch.js'

test('screen points map to face regions', () => {
  assert.equal(regionAt(92, 95), 'eye')
  assert.equal(regionAt(228, 90), 'eye')
  assert.equal(regionAt(160, 150), 'mouth')
  assert.equal(regionAt(80, 150), 'cheek')
  assert.equal(regionAt(250, 160), 'cheek')
  assert.equal(regionAt(160, 30), 'forehead')
  assert.equal(regionAt(160, 100), 'face')
})

test('each region shows an existing expression; three quick pokes make it angry', () => {
  let clock = 0
  const shown = []
  const touch = createFaceTouch({ show: (name) => shown.push(name), now: () => clock })
  touch(80, 150)
  clock += 1500
  touch(92, 95)
  assert.deepEqual(shown, ['shy', 'squint'])
  clock += 400
  assert.equal(touch(160, 150), 'angry')
  clock += 3000
  assert.equal(touch(160, 150), 'surprised')
  for (const name of shown) assert.ok(EXPRESSIONS[name], name)
})

test('a doubled report of one tap counts once, and anger resets the count', () => {
  let clock = 0
  const shown = []
  const touch = createFaceTouch({ show: (name) => shown.push(name), now: () => clock })
  touch(80, 150)
  assert.equal(touch(80, 150), undefined) // same moment
  clock += 500
  touch(80, 150)
  clock += 500
  assert.equal(touch(80, 150), 'angry')
  clock += 500
  assert.equal(touch(80, 150), 'shy')
  assert.deepEqual(shown, ['shy', 'shy', 'angry', 'shy'])
})
