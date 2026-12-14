import assert from 'node:assert/strict'
import test from 'node:test'
import { createReconnect } from './reconnect.js'

test('jobs run between stop and start, then their notes are said', async () => {
  const log = []
  let run
  const session = {
    stop: async () => log.push('stop'),
    start: async () => {
      log.push('start')
      return true
    },
    say: (text) => log.push(`say ${text}`),
  }
  const r = createReconnect({ session, later: (fn) => (run = fn), cancel: () => {}, ms: 3000 })
  r.soon(async () => {
    log.push('job')
    return '봤어'
  })
  r.soon(async () => '찍었어')
  const pending = run()
  assert.equal(r.busy(), true)
  await pending
  assert.equal(r.busy(), false)
  assert.deepEqual(log, ['stop', 'job', 'start', 'say 봤어 찍었어'])
})

test('a job that never finishes gives way and the conversation comes back', async () => {
  const said = []
  const timers = []
  const session = { stop: async () => {}, start: async () => true, say: (text) => said.push(text) }
  const r = createReconnect({ session, later: (fn) => timers.push(fn), cancel: () => {}, ms: 3000 })
  r.soon(() => new Promise(() => {}))
  const pending = timers[0]()
  await new Promise((resolve) => setImmediate(resolve))
  timers[1]() // the job's time limit
  await pending
  assert.equal(r.busy(), false)
  assert.match(said[0], /끝내지 못했어/)
})
