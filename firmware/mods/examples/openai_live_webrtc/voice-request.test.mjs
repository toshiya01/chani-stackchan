import assert from 'node:assert/strict'
import test from 'node:test'
import { createVoiceRequest } from './voice-request.js'

const setup = () => {
  let t = 0
  const acts = []
  const hear = createVoiceRequest({
    match: (text) => (/춤/.test(text) && /가르쳐/.test(text) ? 'learn' : undefined),
    act: (asked) => acts.push(asked),
    now: () => t,
  })
  return { hear, acts, wait: (ms) => (t += ms) }
}

test('a request is heard even when the answer starts before the sentence has arrived', () => {
  const { hear, acts } = setup()
  hear({ role: 'user', delta: '춤 ' })
  hear({ role: 'assistant', delta: '오' })
  hear({ role: 'user', delta: '가르쳐 줄게' })
  assert.deepEqual(acts, ['learn'])
  hear({ role: 'user', delta: ' 알았지' })
  assert.deepEqual(acts, ['learn']) // once per request
})

test('a pause starts a new sentence', () => {
  const { hear, acts, wait } = setup()
  hear({ role: 'user', delta: '춤 좋아해?' })
  wait(9000)
  hear({ role: 'user', delta: '수학 가르쳐 줘' })
  assert.deepEqual(acts, [])
})
