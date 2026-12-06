import assert from 'node:assert/strict'
import test from 'node:test'
import { timeNote, withTime } from './time-note.js'

test('the note gives the local date, weekday, time and part of the day', () => {
  const note = timeNote(new Date(2026, 11, 7, 7, 5))
  assert.match(note, /2026년 12월 7일 월요일 오전 7시 5분\(아침\)/)
  assert.match(timeNote(new Date(2026, 11, 7, 0, 30)), /오전 12시 30분\(새벽\)/)
  assert.match(timeNote(new Date(2026, 11, 7, 19, 0)), /오후 7시 0분\(저녁\)/)
})

test('no note before the clock has synced', () => {
  assert.equal(timeNote(new Date(0)), '')
})

test('instructions are read fresh at each session start; other settings pass through', () => {
  let now = new Date(2026, 11, 7, 8, 0)
  const settings = withTime({ instructions: '너는 스택챈이야.', volume: 1.2 }, () => now)
  assert.match(settings.instructions, /^너는 스택챈이야\. 지금은 .*오전 8시 0분/)
  now = new Date(2026, 11, 7, 21, 0)
  assert.match(settings.instructions, /오후 9시 0분\(저녁\)/)
  assert.equal(settings.volume, 1.2)
})
