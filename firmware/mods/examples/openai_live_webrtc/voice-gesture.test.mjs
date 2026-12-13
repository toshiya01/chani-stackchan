import assert from 'node:assert/strict'
import test from 'node:test'
import { createVoiceGesture, gestureFor, holdFor } from './voice-gesture.js'

test('Korean head requests map to gestures', () => {
  assert.equal(gestureFor('고개 끄덕여 봐'), 'nod')
  assert.equal(gestureFor('도리도리 해 봐'), 'shake')
  assert.equal(gestureFor('고개를 저어 봐'), 'shake')
  assert.equal(gestureFor('왼쪽 봐 봐'), 'look_left')
  assert.equal(gestureFor('왼쪽으로 돌려 봐'), 'look_left')
  assert.equal(gestureFor('오른쪽 쳐다봐'), 'look_right')
  assert.equal(gestureFor('위를 봐 봐'), 'look_up')
  assert.equal(gestureFor('위로 올려 봐'), 'look_up')
  assert.equal(gestureFor('아래 봐'), 'look_down')
  assert.equal(gestureFor('밑을 봐'), 'look_down')
  assert.equal(gestureFor('고개 움직여 봐'), 'nod')
})

test('ordinary sentences that mention a direction do not move the head', () => {
  assert.equal(gestureFor('왼쪽 다리가 아파'), undefined)
  assert.equal(gestureFor('위험한 거 아니야?'), undefined)
  assert.equal(gestureFor('오늘 날씨 어때'), undefined)
  // Seen on the device: "가위바위보" read as 위 … 보 and lifted the head.
  assert.equal(gestureFor('가위바위보 하자'), undefined)
  assert.equal(gestureFor('가위 바위 보!'), undefined)
  assert.equal(gestureFor('바위 보여 줘'), undefined)
})

function fixture() {
  const played = []
  const onFragment = createVoiceGesture({ play: (name) => played.push(name) })
  const user = (delta) => onFragment({ role: 'user', delta })
  const robot = (delta) => onFragment({ role: 'assistant', delta })
  return { played, user, robot }
}

test('a request split across transcript deltas plays once', () => {
  const f = fixture()
  f.user('왼쪽')
  f.user(' 봐')
  f.user(' 봐')
  assert.deepEqual(f.played, ['look_left'])
})

test('the next user turn (after the robot speaks) can play again', () => {
  const f = fixture()
  f.user('끄덕여 봐')
  f.robot('헤헤 끄덕끄덕!')
  f.user('끄덕여 봐')
  assert.deepEqual(f.played, ['nod', 'nod'])
})

test("the robot's own words never trigger a gesture", () => {
  const f = fixture()
  f.robot('왼쪽 봐 볼게!')
  assert.deepEqual(f.played, [])
})

test('lifting the head up is looking up', () => {
  for (const said of ['고개 위로 들어봐', '위로 들어 봐', '고개 들어', '고개 좀 올려 봐', '하늘 쳐다봐'])
    assert.equal(gestureFor(said), 'look_up', said)
  assert.equal(gestureFor('가위바위보 하자'), undefined)
})

test('as high as it goes, holding it there, and coming back', () => {
  assert.equal(gestureFor('최대한 위로 들어봐'), 'look_up_max')
  assert.equal(gestureFor('고개 끝까지 올려 봐'), 'look_up_max')
  assert.equal(gestureFor('계속 고개 들고 있어'), 'look_up')
  assert.equal(holdFor('계속 고개 들고 있어'), true)
  assert.equal(holdFor('고개 들어 봐'), false)
  assert.equal(gestureFor('이제 고개 내려'), 'rest')
  assert.equal(gestureFor('원래 자세로 돌아와'), 'rest')
})

test('"계속" heard after the gesture began keeps it there', () => {
  const calls = []
  const hear = createVoiceGesture({
    play: (name, hold) => calls.push(['play', name, hold]),
    keep: (name) => calls.push(['keep', name]),
  })
  for (const delta of ['최대한 위로', ' 계속 고개', ' 들고 있어']) hear({ role: 'user', delta })
  assert.deepEqual(calls, [
    ['play', 'look_up_max', false],
    ['keep', 'look_up_max'],
  ])
})
