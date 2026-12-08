import assert from 'node:assert/strict'
import test from 'node:test'
import { createTimers, createVoiceTimer, parseTimerRequest, secondsUntil } from './timers.js'

test('Korean timer requests become seconds', () => {
  assert.equal(parseTimerRequest('3분 뒤에 알려줘'), 180)
  assert.equal(parseTimerRequest('10초 후에 불러 줘'), 10)
  assert.equal(parseTimerRequest('한 시간 뒤에 깨워 줘'), 3600)
  assert.equal(parseTimerRequest('다섯 분 있다가 말해 줘'), 300)
  assert.equal(parseTimerRequest('3분 동안 뭐 했어?'), undefined)
  assert.equal(parseTimerRequest('오늘 날씨 어때'), undefined)
})

test('alarm times count to the next local HH:MM', () => {
  const now = new Date(2026, 11, 7, 7, 0, 0)
  assert.equal(secondsUntil('07:30', now), 30 * 60)
  assert.equal(secondsUntil('06:00', now), 23 * 3600)
  assert.equal(secondsUntil('25:00', now), undefined)
  assert.equal(secondsUntil('soon', now), undefined)
})

test('a spoken request is read once the user has finished talking', () => {
  const added = []
  const hear = createVoiceTimer({ add: (seconds) => added.push(seconds) })
  for (const delta of ['3', '0초 ', '뒤에 알려줘']) hear({ role: 'user', delta })
  assert.deepEqual(added, []) // "3초" is only a prefix of "30초"
  hear({ role: 'assistant', delta: '알았어' })
  hear({ role: 'assistant', delta: '!' })
  assert.deepEqual(added, [30])
  hear({ role: 'user', delta: '고마워' })
  hear({ role: 'assistant', delta: '응' })
  assert.deepEqual(added, [30])
})

function fixture() {
  let clock = 0
  let pending = []
  const rang = []
  const timers = createTimers({
    later: (fn, ms) => {
      const handle = { fn, at: clock + ms }
      pending.push(handle)
      return handle
    },
    cancel: (handle) => {
      pending = pending.filter((p) => p !== handle)
    },
    now: () => clock,
    ring: (label) => rang.push(label),
  })
  return {
    timers,
    rang,
    advance(ms) {
      clock += ms
      const due = pending.filter((p) => p.at <= clock)
      pending = pending.filter((p) => p.at > clock)
      for (const p of due) p.fn()
    },
  }
}

test('timers ring once, list what is left, and a doubled request makes one timer', () => {
  const f = fixture()
  assert.equal(f.timers.add(60, '라면'), 60)
  assert.equal(f.timers.add(60, '라면'), 60) // the AI tool repeating the voice request
  f.timers.add(300)
  assert.deepEqual(f.timers.list(), [
    { label: '라면', seconds: 60 },
    { label: '', seconds: 300 },
  ])
  f.advance(60000)
  assert.deepEqual(f.rang, ['라면'])
  assert.equal(f.timers.list().length, 1)
})

test('cancel clears everything; bad durations are refused', () => {
  const f = fixture()
  f.timers.add(10)
  f.timers.add(20)
  assert.equal(f.timers.cancelAll(), 2)
  f.advance(60000)
  assert.deepEqual(f.rang, [])
  assert.equal(f.timers.add(0), 0)
  assert.equal(f.timers.add(-5), 0)
  assert.equal(f.timers.add(2 * 24 * 3600), 0)
})
