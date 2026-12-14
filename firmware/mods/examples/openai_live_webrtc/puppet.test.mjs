import assert from 'node:assert/strict'
import test from 'node:test'
import { createPuppet, createPuppetVoice, danceRequest, FRAME_MS, RECORD_MS } from './puppet.js'
import { createVoiceRequest } from './voice-request.js'

const setup = ({ reads = [], stored = '' } = {}) => {
  const calls = []
  let text = stored
  let i = 0
  const puppet = createPuppet({
    readRotation: async () => reads[i++ % Math.max(1, reads.length)] ?? { success: false, reason: 'x' },
    setTorque: async (on) => calls.push(['torque', on]),
    perform: async (steps, sec) => {
      calls.push(['perform', steps.length, sec])
      return true
    },
    pause: (ms) => calls.push(['pause', ms]),
    sleep: async () => {},
    read: () => text,
    write: (t) => {
      text = t
    },
  })
  return { puppet, calls, stored: () => text }
}

test('learning relaxes the head, records the hand-moved poses and saves them', async () => {
  const { puppet, calls, stored } = setup({
    reads: [
      { success: true, value: { y: 0.123456, p: -0.2, r: 0 } },
      { success: true, value: { y: 0.3, p: -0.1, r: 0 } },
    ],
  })
  const note = await puppet.learn()
  assert.equal(calls[0][0], 'pause')
  assert.ok(calls[0][1] > RECORD_MS)
  assert.deepEqual(calls[1], ['torque', false])
  const frames = JSON.parse(stored())
  assert.equal(frames.length, RECORD_MS / FRAME_MS)
  assert.deepEqual(frames[0], { y: 0.123, p: -0.2, r: 0 })
  assert.match(note, /기억했어/)
})

test('if the head cannot be read nothing is saved', async () => {
  const { puppet, stored } = setup()
  assert.match(await puppet.learn(), /못/)
  assert.equal(stored(), '')
})

test('dancing replays the saved poses; nothing saved means no dance', async () => {
  const saved = JSON.stringify([
    { y: 0, p: 0, r: 0 },
    { y: 0.2, p: 0, r: 0 },
  ])
  const { puppet, calls } = setup({ stored: saved })
  assert.equal(await puppet.dance(), true)
  assert.deepEqual(calls.at(-1), ['perform', 2, FRAME_MS / 1000])
  assert.equal(await setup().puppet.dance(), false)
  assert.equal(await setup({ stored: '{bad' }).puppet.dance(), false)
})

test('what the user says about dancing', () => {
  for (const t of ['춤 가르쳐 줄게', '내가 춤 알려 줄게', '춤 배워 볼래', '춤 따라 해 봐'])
    assert.equal(danceRequest(t), 'learn', t)
  for (const t of ['춤 춰', '춤춰 봐', '배운 춤 보여 줘', '춤 한번 춰 줘']) assert.equal(danceRequest(t), 'dance', t)
  for (const t of ['춤 가르켜 줄게', '춤을 가리켜 줄게', '댄스 알려줄게', '춤 연습하자'])
    assert.equal(danceRequest(t), 'learn', t)
  for (const t of ['어제 춤 췄어', '춤 좋아해?', '노래 불러줘']) assert.equal(danceRequest(t), undefined, t)
})

test('spoken requests learn between sessions and dance at once, each only once', async () => {
  let t = 0
  const jobs = []
  const quiet = []
  const { puppet } = setup({ stored: JSON.stringify([{ y: 0, p: 0, r: 0 }]) })
  const voice = createPuppetVoice({
    puppet,
    reconnectSoon: (job) => jobs.push(job),
    quiet: (ms) => quiet.push(ms),
    now: () => t,
  })
  const hear = createVoiceRequest({ ...voice.requests[0], now: () => t })
  hear({ role: 'user', delta: '춤 ' })
  hear({ role: 'assistant', delta: '좋아' })
  hear({ role: 'user', delta: '가르쳐 줄게' })
  assert.equal(jobs.length, 1)
  assert.equal(voice.learn(), false) // the model's own call for the same request
  t += 60000
  hear({ role: 'user', delta: '춤 춰' })
  assert.deepEqual(quiet, [RECORD_MS])
  assert.equal(await voice.dance(), true) // already dancing counts as danced
  assert.equal(quiet.length, 1)
})

test('a servo that never answers cannot stall the lesson', async () => {
  const never = new Promise(() => {})
  let text = ''
  const puppet = createPuppet({
    readRotation: () => never,
    setTorque: () => never,
    perform: async () => true,
    pause: () => {},
    sleep: async () => {},
    read: () => text,
    write: (t) => {
      text = t
    },
  })
  assert.match(await puppet.learn(), /못/)
})
