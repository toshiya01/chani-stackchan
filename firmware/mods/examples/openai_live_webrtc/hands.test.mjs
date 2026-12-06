import assert from 'node:assert/strict'
import test from 'node:test'
import { createExpressionCues } from './expression.js'
import { createHands, HAND_CUES } from './hands.js'

function fixture() {
  let clock = 0
  let timers = []
  const played = []
  const hands = createHands({
    play: (name) => played.push(name),
    later: (fn, ms) => {
      const timer = { fn, at: clock + ms }
      timers.push(timer)
      return timer
    },
    cancel: (timer) => {
      timers = timers.filter((t) => t !== timer)
    },
  })
  return {
    hands,
    played,
    advance(ms) {
      clock += ms
      const due = timers.filter((t) => t.at <= clock)
      timers = timers.filter((t) => t.at > clock)
      for (const t of due) t.fn()
    },
  }
}

test('hands play the host animation and hide by themselves', () => {
  const f = fixture()
  assert.equal(f.hands.show('rock_paper_scissors'), true)
  assert.deepEqual(f.played, ['rock-paper-scissors'])
  f.advance(3000)
  assert.deepEqual(f.played, ['rock-paper-scissors', 'none'])
  assert.equal(f.hands.current(), undefined)
})

test('a new animation restarts the timer; unknown names are rejected', () => {
  const f = fixture()
  f.hands.show('clap')
  f.advance(2000)
  f.hands.show('thinking')
  f.advance(2000)
  assert.equal(f.hands.current(), 'thinking')
  f.advance(2000)
  assert.deepEqual(f.played, ['clap', 'thinking', 'none'])
  assert.equal(f.hands.show('wave'), false)
})

test("Stack-chan's words bring out the hands", () => {
  const shown = []
  const onFragment = createExpressionCues({ show: (n) => shown.push(n), now: () => 0, cues: HAND_CUES })
  onFragment({ role: 'assistant', delta: '좋아, 가위 바위 보!' })
  assert.deepEqual(shown, ['rock_paper_scissors'])
  const other = []
  const next = createExpressionCues({ show: (n) => other.push(n), now: () => 0, cues: HAND_CUES })
  next({ role: 'assistant', delta: '축하해!' })
  next({ role: 'user', delta: '' })
  next({ role: 'assistant', delta: '' })
  assert.deepEqual(other, ['clap'])
})
