import assert from 'node:assert/strict'
import test from 'node:test'
import { chosen, createVoiceSound, levelFor, nightSound, soundFor, voiceNote, volumeFor } from './voice-settings.js'

test('ten loudness steps map onto the 0..2 gain and back', () => {
  assert.equal(volumeFor(1), 0.2)
  assert.equal(volumeFor(6), 1.2)
  assert.equal(volumeFor(10), 2)
  for (const bad of [0, 11, 2.5, '5', undefined]) assert.equal(volumeFor(bad), undefined)
  assert.equal(levelFor(1.2), 6)
  assert.equal(levelFor(0.05), 1)
  assert.equal(levelFor(5), 10)
  assert.equal(levelFor(undefined), undefined)
})

test('saved choices win, unusable ones fall back to the config', () => {
  const settings = { voice: 'noeul', volume: 1.2 }
  assert.deepEqual(chosen({ voice: 'shida', level: 3 }, settings), { voice: 'shida', volume: 0.6 })
  assert.deepEqual(chosen({ voice: 'toString', level: 99 }, settings), settings)
  assert.deepEqual(chosen(undefined, settings), settings)
})

test('the note tells the model the current loudness and voice', () => {
  assert.equal(
    voiceNote({ voice: 'noeul', volume: 1.2 }),
    ' 지금 음량은 10단계 중 6이야. 지금 목소리는 noeul(한국어 여성, 원래 목소리)야.',
  )
  assert.equal(voiceNote({}), '')
})

test("the user's own words ask for louder, quieter or another voice", () => {
  assert.deepEqual(soundFor('소리 좀 더 크게 해 줘'), { step: 2 })
  assert.deepEqual(soundFor('볼륨 줄여 줘'), { step: -2 })
  assert.deepEqual(soundFor('남자 목소리로 바꿔 줘'), { voice: 'shida' })
  assert.deepEqual(soundFor('원래 목소리로 돌아와'), { voice: 'noeul' })
  assert.equal(soundFor('그 남자 목소리 좋더라'), undefined)
  for (const said of [
    '원래 목소리로',
    '목소리 원래대로 해 줘',
    '아까 그 목소리가 좋아',
    '여자 목소리',
    '목소리 다시 돌려 놔',
  ])
    assert.deepEqual(soundFor(said), { voice: 'noeul' }, said)
  assert.equal(soundFor('오늘 날씨 어때'), undefined)
})

test('split fragments change the sound once per user turn', () => {
  const changes = []
  let mentions = 0
  const hear = createVoiceSound({ change: (c) => changes.push(c), mention: () => mentions++ })
  for (const delta of ['소리 ', '더 크', '게 해 줘', ' 더 크게']) hear({ role: 'user', delta })
  assert.deepEqual(changes, [{ step: 2 }])
  hear({ role: 'assistant', delta: '응' })
  hear({ role: 'user', delta: '더 작게' })
  assert.deepEqual(changes, [{ step: 2 }, { step: -2 }])
  hear({ role: 'assistant', delta: '응' })
  hear({ role: 'user', delta: '목소리가 ' })
  hear({ role: 'user', delta: '예쁘네' })
  assert.equal(mentions, 2) // the first turn and this one; '더 작게' names neither
})

test('at night the voice is half as loud', () => {
  assert.deepEqual(nightSound({ voice: 'noeul', volume: 0.2 }, true), { voice: 'noeul', volume: 0.1 })
  assert.deepEqual(nightSound({ voice: 'noeul', volume: 0.2 }, false), { voice: 'noeul', volume: 0.2 })
})
