import assert from 'node:assert/strict'
import test from 'node:test'
import { createExpressionCues, createExpressions, cueFor, EXPRESSIONS, NEUTRAL } from './expression.js'

function fixture() {
  let clock = 0
  let timers = []
  const applied = []
  const faces = createExpressions({
    apply: (face) => applied.push(face),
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
    faces,
    applied,
    last: () => applied[applied.length - 1],
    advance(ms) {
      clock += ms
      const due = timers.filter((t) => t.at <= clock)
      timers = timers.filter((t) => t.at > clock)
      for (const t of due) t.fn()
    },
  }
}

test('every expression is a complete face (emotion, eyes, color) built from host features', () => {
  const emotions = ['NEUTRAL', 'ANGRY', 'SAD', 'HAPPY', 'SLEEPY', 'DOUBTFUL', 'COLD', 'HOT']
  const effects = [undefined, 'heart', 'angry', 'sweat', 'tear', 'sleepy', 'notes']
  for (const [name, face] of Object.entries({ ...EXPRESSIONS, neutral: NEUTRAL })) {
    assert.ok(emotions.includes(face.emotion), `${name} emotion`)
    assert.ok(effects.includes(face.effect), `${name} effect`)
    for (const side of ['left', 'right']) assert.ok(face.eyes[side] >= 0 && face.eyes[side] <= 1, `${name} eye`)
    assert.equal(face.color.length, 3, `${name} color`)
  }
})

test('the new composite expressions really differ from the plain emotions', () => {
  assert.notEqual(EXPRESSIONS.wink.eyes.left, EXPRESSIONS.wink.eyes.right)
  assert.ok(EXPRESSIONS.surprised.mouth > 0.5)
  assert.notDeepEqual(EXPRESSIONS.shy.color, NEUTRAL.color)
  assert.ok(EXPRESSIONS.squint.eyes.left < 0.6 && EXPRESSIONS.squint.eyes.right < 0.6)
  assert.equal(EXPRESSIONS.singing.effect, 'notes')
})

test('an expression shows, then the face returns to neutral on its own', () => {
  const f = fixture()
  assert.equal(f.faces.show('happy'), true)
  assert.deepEqual(f.last(), EXPRESSIONS.happy)
  f.advance(3000)
  assert.deepEqual(f.last(), EXPRESSIONS.happy)
  f.advance(2000)
  assert.deepEqual(f.last(), NEUTRAL)
  assert.equal(f.faces.current(), undefined)
})

test('a new expression replaces the old one and restarts the hold', () => {
  const f = fixture()
  f.faces.show('happy')
  f.advance(3000)
  f.faces.show('wink')
  f.advance(3000)
  assert.deepEqual(f.last(), EXPRESSIONS.wink)
  assert.equal(f.faces.current(), 'wink')
  f.advance(2000)
  assert.deepEqual(f.last(), NEUTRAL)
})

test('unknown names are rejected and clear() resets immediately', () => {
  const f = fixture()
  assert.equal(f.faces.show('dance'), false)
  assert.equal(f.applied.length, 0)
  f.faces.show('sad')
  f.faces.clear()
  assert.deepEqual(f.last(), NEUTRAL)
  f.advance(10000)
  assert.equal(f.applied.length, 2)
})

test("cues in Stack-chan's own words pick an expression", () => {
  assert.equal(cueFor('헤헤 좋아!'), 'happy')
  assert.equal(cueFor('흥, 몰라!'), 'angry')
  assert.equal(cueFor('으앙 슬퍼'), 'sad')
  assert.equal(cueFor('하암 졸려'), 'sleepy')
  assert.equal(cueFor('헉! 진짜?'), 'surprised')
  assert.equal(cueFor('에헤 부끄러워'), 'shy')
  assert.equal(cueFor('메롱이다'), 'wink')
  assert.equal(cueFor('흐음, 수상한데?'), 'squint')
  assert.equal(cueFor('랄라라~'), 'singing')
  assert.equal(cueFor('덜덜 추워'), 'cold')
  assert.equal(cueFor('땀나, 더워'), 'nervous')
  assert.equal(cueFor('오늘은 맑아'), undefined)
})

function cueFixture() {
  let clock = 0
  const shown = []
  const onFragment = createExpressionCues({ show: (name) => shown.push(name), now: () => clock })
  return {
    shown,
    robot: (delta) => onFragment({ role: 'assistant', delta }),
    user: (delta) => onFragment({ role: 'user', delta }),
    advance(ms) {
      clock += ms
    },
  }
}

test('cues across deltas fire once each, and only new words can fire again', () => {
  const f = cueFixture()
  f.robot('헤')
  f.robot('헤 좋아')
  f.advance(2000)
  f.robot(' 오늘은 맑아')
  assert.deepEqual(f.shown, ['happy'])
  f.robot(' 헉 진짜?')
  assert.deepEqual(f.shown, ['happy', 'surprised'])
})

test('cues are throttled so the face does not flicker', () => {
  const f = cueFixture()
  f.robot('헤헤')
  f.advance(500)
  f.robot(' 흥')
  assert.deepEqual(f.shown, ['happy'])
})

test("the user's words never change the face, and a user turn starts a fresh answer", () => {
  const f = cueFixture()
  f.user('헤헤 웃어 봐')
  assert.deepEqual(f.shown, [])
  f.robot('헤헤')
  f.user('또 해 봐')
  f.advance(2000)
  f.robot('헤헤')
  assert.deepEqual(f.shown, ['happy', 'happy'])
})

// Seen on the device: the AI's wink and shy were replaced by "헤헤 → happy" 1-2 s later.
test('a cue never replaces an expression the AI chose while it is held', () => {
  const f = fixture()
  f.faces.show('wink')
  f.advance(2000)
  assert.equal(f.faces.showCue('happy'), false)
  assert.equal(f.faces.current(), 'wink')
  f.advance(2500)
  assert.equal(f.faces.showCue('happy'), true)
  assert.equal(f.faces.current(), 'happy')
})

test('a cue may replace another cue, and the AI may replace a cue', () => {
  const f = fixture()
  f.faces.showCue('happy')
  assert.equal(f.faces.showCue('surprised'), true)
  assert.equal(f.faces.show('shy'), true)
  assert.equal(f.faces.current(), 'shy')
})

// On the device HAPPY alone only trims the bottom of the eye and read as the normal face.
test('happy squints into smiling eyes so it differs from the normal face', () => {
  assert.ok(EXPRESSIONS.happy.eyes.left <= 0.5 && EXPRESSIONS.happy.eyes.right <= 0.5)
  assert.equal(EXPRESSIONS.happy.emotion, 'HAPPY')
})
