import assert from 'node:assert/strict'
import test from 'node:test'
import { createRoutines, createSpeakUp } from './routines.js'

function fixture(stored = '') {
  let date = new Date(2026, 11, 10, 6, 0, 0)
  let pending = []
  const fired = []
  const saved = []
  const routines = createRoutines({
    read: () => stored,
    write: (text) => saved.push(text),
    later: (fn, ms) => {
      const handle = { fn, at: date.getTime() + ms }
      pending.push(handle)
      return handle
    },
    cancel: (handle) => {
      pending = pending.filter((p) => p !== handle)
    },
    now: () => date,
    fire: (message) => fired.push(message),
  })
  return {
    routines,
    fired,
    saved,
    advance(ms) {
      date = new Date(date.getTime() + ms)
      const due = pending.filter((p) => p.at <= date.getTime())
      pending = pending.filter((p) => p.at > date.getTime())
      for (const p of due) p.fn()
    },
  }
}
const HOUR = 3600000

test('a daily reminder fires at its time every day and is saved', () => {
  const f = fixture()
  assert.equal(f.routines.add('07:00', '아침 인사'), true)
  assert.deepEqual(JSON.parse(f.saved.at(-1)), [{ at: '07:00', message: '아침 인사' }])
  f.advance(HOUR)
  assert.deepEqual(f.fired, ['아침 인사'])
  f.advance(24 * HOUR)
  assert.deepEqual(f.fired, ['아침 인사', '아침 인사'])
})

test('saved reminders come back after a reset; the same time replaces; five at most; bad input refused', () => {
  const f = fixture(JSON.stringify([{ at: '08:30', message: '약 먹기' }, { at: 'soon', message: 'x' }, 7]))
  assert.deepEqual(f.routines.list(), [{ at: '08:30', message: '약 먹기' }])
  f.routines.add('8:30', '비타민')
  assert.deepEqual(f.routines.list(), [{ at: '08:30', message: '비타민' }])
  f.advance(3 * HOUR)
  assert.deepEqual(f.fired, ['비타민'])
  assert.equal(f.routines.add('25:00', 'x'), false)
  assert.equal(f.routines.add('09:00', ''), false)
  for (const at of ['10:00', '11:00', '12:00', '13:00']) assert.equal(f.routines.add(at, 'm'), true)
  assert.equal(f.routines.add('14:00', 'm'), false)
})

test('clear cancels everything', () => {
  const f = fixture()
  f.routines.add('07:00', '아침 인사')
  assert.equal(f.routines.clear(), 1)
  assert.equal(f.saved.at(-1), '[]')
  f.advance(48 * HOUR)
  assert.deepEqual(f.fired, [])
})

function speaker({ active = false, starts = true } = {}) {
  let clock = 0
  const timers = []
  const log = []
  const session = {
    active,
    say: (text) => {
      if (!session.active) return false
      log.push(`say ${text}`)
      return true
    },
    start: async () => {
      log.push('start')
      session.active = starts
      return starts
    },
    stop: async () => {
      log.push('stop')
      session.active = false
    },
  }
  const speakUp = createSpeakUp({
    session,
    later: (fn, ms) => timers.push({ fn, at: clock + ms }),
    now: () => clock,
    listenMs: 45000,
  })
  return {
    speakUp,
    session,
    log,
    advance(ms) {
      clock += ms
      const due = timers.filter((t) => t.at <= clock)
      for (const t of due) timers.splice(timers.indexOf(t), 1)
      for (const t of due) t.fn()
    },
  }
}

test('speaking up during a conversation just says it', async () => {
  const f = speaker({ active: true })
  assert.equal(await f.speakUp('안녕'), true)
  assert.deepEqual(f.log, ['say 안녕'])
})

test('speaking up while idle opens a session and closes it when nobody answers', async () => {
  const f = speaker()
  assert.equal(await f.speakUp('안녕'), true)
  assert.deepEqual(f.log, ['start', 'say 안녕'])
  f.advance(45000)
  assert.deepEqual(f.log, ['start', 'say 안녕', 'stop'])
})

test('an answer keeps the session open; a failed start reports false', async () => {
  const f = speaker()
  await f.speakUp('안녕')
  f.advance(10000)
  f.speakUp.heard()
  f.advance(40000)
  assert.deepEqual(f.log, ['start', 'say 안녕'])
  const g = speaker({ starts: false })
  assert.equal(await g.speakUp('안녕'), false)
})
