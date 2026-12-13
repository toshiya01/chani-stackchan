import assert from 'node:assert/strict'
import test from 'node:test'
import { persona } from './persona.js'

test('the default persona is 채니 and names nobody', () => {
  const text = persona()
  assert.ok(text.startsWith("너는 '채니'(이)야."))
  assert.ok(!text.includes('사용자는'))
  assert.ok(text.includes('move_head'))
  assert.ok(!text.includes('add_calendar_event'))
})

test('names, the calendar guide and extra words come from the settings', () => {
  const text = persona({ robotName: ' 뽀삐 ', userName: '민지', extra: '  존댓말을 써. ', calendar: true })
  assert.ok(text.startsWith("너는 '뽀삐'(이)야."))
  assert.ok(text.includes(' 사용자는 민지(이)야.'))
  assert.ok(text.includes('add_calendar_event'))
  assert.ok(text.endsWith(' 존댓말을 써.'))
  assert.ok(persona({ robotName: 42 }).startsWith("너는 '채니'(이)야."))
})
