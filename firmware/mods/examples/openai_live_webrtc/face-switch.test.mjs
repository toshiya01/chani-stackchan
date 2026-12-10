import assert from 'node:assert/strict'
import test from 'node:test'
import { cardFace, createVoiceFace, faceFor } from './face-switch.js'

test('Korean requests pick a face', () => {
  assert.equal(faceFor('강아지로 변신해 봐'), 'dog')
  assert.equal(faceFor('댕댕이 얼굴 해 봐'), 'dog')
  assert.equal(faceFor('선글라스 껴 봐'), 'sunglasses')
  assert.equal(faceFor('게슴츠레하게 째려 봐'), 'jitome')
  assert.equal(faceFor('이제 원래 얼굴로 돌아와'), 'normal')
  assert.equal(faceFor('변신 풀어'), 'normal')
})

test('sentences that only mention the words do not change the face', () => {
  assert.equal(faceFor('강아지 키우고 싶어'), undefined)
  assert.equal(faceFor('선글라스 어디서 샀어?'), undefined)
  assert.equal(faceFor('오늘 날씨 어때'), undefined)
})

test('one change per user turn, split deltas still match, the robot never triggers it', () => {
  const changed = []
  const onFragment = createVoiceFace({ change: (name) => changed.push(name) })
  onFragment({ role: 'assistant', delta: '강아지로 변신할게!' })
  onFragment({ role: 'user', delta: '강아지로 ' })
  onFragment({ role: 'user', delta: '변신해 봐' })
  onFragment({ role: 'user', delta: ' 선글라스 껴 봐' })
  assert.deepEqual(changed, ['dog'])
  onFragment({ role: 'assistant', delta: '멍!' })
  onFragment({ role: 'user', delta: '원래대로 해' })
  assert.deepEqual(changed, ['dog', 'normal'])
})

test('a card always picks the same costume, and tapping it again takes it off', () => {
  const face = cardFace('04A1B2C3D4E5F6', 'normal')
  assert.ok(['dog', 'sunglasses', 'jitome'].includes(face))
  assert.equal(cardFace('04A1B2C3D4E5F6', 'normal'), face)
  assert.equal(cardFace('04A1B2C3D4E5F6', face), 'normal')
  const faces = new Set(['01', '02', '03'].map((uid) => cardFace(uid, 'normal')))
  assert.equal(faces.size, 3)
})

test('a costume card adds its role to the instructions, a normal face adds nothing', async () => {
  const { CARD_ROLES, roleNote } = await import('./face-switch.js')
  for (const name of Object.keys(CARD_ROLES)) assert.ok(roleNote(name).includes(CARD_ROLES[name]))
  assert.equal(roleNote('normal'), '')
  assert.equal(roleNote(undefined), '')
  assert.equal(roleNote('toString'), '')
})
