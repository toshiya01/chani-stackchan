import assert from 'node:assert/strict'
import test from 'node:test'
import { createTiltAnswer } from './tilt-answer.js'

const G = 9.8
const upright = { accelerometer: { x: 0, y: G, z: 0 } }
const forward = { accelerometer: { x: 0, y: G * 0.85, z: -G * 0.5 } }
const side = { accelerometer: { x: G * 0.5, y: G * 0.85, z: 0 } }

const run = (samples, stepMs = 100) => {
  let t = 0
  const answers = []
  const feel = createTiltAnswer({ now: () => t, onAnswer: (a) => answers.push(a) })
  for (const s of samples) {
    feel(s)
    t += stepMs
  }
  return answers
}

test('two tilts forward and back read as yes', () => {
  assert.deepEqual(run([upright, upright, forward, forward, upright, forward, upright]), ['yes'])
})

test('two tilts to the side read as no', () => {
  assert.deepEqual(run([upright, side, upright, side, upright]), ['no'])
})

test('one tilt is not an answer', () => {
  assert.deepEqual(run([upright, forward, upright, upright, upright]), [])
})

test('tilts too far apart are not an answer', () => {
  assert.deepEqual(run([upright, forward, upright, ...Array(40).fill(upright), forward, upright]), [])
})

test('a held tilt does not repeat, and answers cool down', () => {
  const answers = run([upright, forward, upright, forward, upright, forward, upright, forward, upright])
  assert.deepEqual(answers, ['yes'])
})

test('mixed directions are not an answer', () => {
  assert.deepEqual(run([upright, forward, upright, side, upright]), [])
})

test('broken samples are ignored', () => {
  assert.deepEqual(run([undefined, {}, { accelerometer: { x: 0, y: 0, z: 0 } }, upright]), [])
})
