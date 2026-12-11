import assert from 'node:assert/strict'
import test from 'node:test'
import { createProximity } from './proximity.js'

function fixture() {
  let clock = 0
  let reactions = 0
  const feed = createProximity({ now: () => clock, react: () => reactions++ })
  return {
    feed,
    count: () => reactions,
    advance(ms) {
      clock += ms
    },
  }
}

// Readings taken on the device.
const OPEN_AIR = [44, 45, 47, 48, 43, 46, 49, 51, 58]

test('open air never reacts', () => {
  const f = fixture()
  for (let i = 0; i < 20; i++) for (const value of OPEN_AIR) f.feed(value)
  assert.equal(f.count(), 0)
})

test('a hand in front reacts once per approach, whatever the resting level', () => {
  const f = fixture()
  for (const value of [45, 47, 105, 151, 185]) f.feed(value)
  assert.equal(f.count(), 1)
  // The resting level later drops (the laptop behind was moved): no reaction, and no getting stuck.
  for (const value of [46, 8, 8, 10, 9, 8]) f.feed(value)
  assert.equal(f.count(), 1)
  f.advance(9000)
  for (const value of [87, 164, 216]) f.feed(value)
  assert.equal(f.count(), 2)
})

test('the hand must leave before the next approach, and approaches are spaced out', () => {
  const f = fixture()
  f.feed(45)
  f.feed(150)
  f.feed(90) // still hovering
  f.feed(160)
  assert.equal(f.count(), 1)
  f.feed(45)
  f.feed(150) // back within the cooldown
  assert.equal(f.count(), 1)
  f.feed(45)
  f.advance(9000)
  f.feed(150)
  assert.equal(f.count(), 2)
})

test('the resting level follows a slow change of the room', () => {
  const f = fixture()
  for (let level = 45; level <= 120; level += 1) for (let i = 0; i < 20; i++) f.feed(level)
  assert.equal(f.count(), 0)
  f.feed(300)
  assert.equal(f.count(), 1)
})

test('unreadable values are ignored', () => {
  const f = fixture()
  for (const value of [undefined, Number.NaN, '900']) f.feed(value)
  assert.equal(f.count(), 0)
})
