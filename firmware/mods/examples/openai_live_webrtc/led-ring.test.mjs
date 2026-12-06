import assert from 'node:assert/strict'
import test from 'node:test'
import { EXPRESSIONS } from './expression.js'
import { createLedRing, EXPRESSION_COLORS, ledFrame } from './led-ring.js'

test('every expression has a ring color, singing is a rainbow', () => {
  for (const name of Object.keys(EXPRESSIONS)) {
    if (name === 'singing') assert.equal(ledFrame({ expression: name }), 'rainbow')
    else assert.ok(EXPRESSION_COLORS[name], name)
  }
})

test('louder speech is brighter, and brightness stays capped', () => {
  const quiet = ledFrame({ expression: 'angry', referenceLevel: 0 })
  const mid = ledFrame({ expression: 'angry', referenceLevel: 900 })
  const loud = ledFrame({ expression: 'angry', referenceLevel: 5000 })
  assert.ok(quiet[0] > 0 && quiet[0] < mid[0] && mid[0] < loud[0])
  assert.ok(loud.every((c) => c <= 80))
})

test('no expression shows the connected green', () => {
  const [r, g, b] = ledFrame({})
  assert.ok(g > 0 && r === 0 && b === 0)
})

test('only changes are written', () => {
  const writes = []
  const ring = createLedRing({ on: (...rgb) => writes.push(rgb), rainbow: () => writes.push('rainbow') })
  ring.update({ referenceLevel: 0 })
  ring.update({ referenceLevel: 10 }) // same step
  ring.update({ expression: 'singing' })
  ring.update({ expression: 'singing', referenceLevel: 3000 })
  ring.update({ expression: 'happy' })
  assert.equal(writes.length, 3)
  ring.reset()
  ring.update({ expression: 'happy' })
  assert.equal(writes.length, 4)
})
