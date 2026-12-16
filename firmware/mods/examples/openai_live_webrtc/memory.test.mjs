import assert from 'node:assert/strict'
import test from 'node:test'
import { createMemory, MAX_MEMORIES, MAX_MEMORY_CHARS, memoryNote } from './memory.js'

function store(initial = '') {
  const box = { text: initial, writes: 0 }
  return {
    box,
    read: () => box.text,
    write: (text) => {
      box.text = text
      box.writes++
    },
  }
}

test('remembered facts are saved, trimmed and not repeated', () => {
  const s = store()
  const memory = createMemory(s)
  assert.equal(memory.add('  내 생일은   3월 2일 '), 'saved')
  assert.equal(memory.add('내 생일은 3월 2일'), 'known')
  assert.equal(memory.add('   '), 'empty')
  assert.equal(memory.add(42), 'empty')
  assert.equal(memory.add('가'.repeat(200)), 'saved')
  assert.deepEqual(JSON.parse(s.box.text), ['내 생일은 3월 2일', '가'.repeat(MAX_MEMORY_CHARS)])
  assert.equal(s.box.writes, 2)
})

test('memories survive a restart, and the oldest makes room at the limit', () => {
  const s = store()
  const memory = createMemory(s)
  for (let i = 0; i < MAX_MEMORIES; i++) assert.equal(memory.add(`기억 ${i}`), 'saved')
  assert.equal(memory.add('하나 더'), 'saved')
  assert.equal(memory.add('기억 1'), 'known')
  const kept = createMemory(s).list()
  assert.equal(kept.length, MAX_MEMORIES)
  assert.equal(kept[0], '기억 1')
  assert.equal(kept.at(-1), '하나 더')
  assert.deepEqual(createMemory(store('not json')).list(), [])
  assert.deepEqual(createMemory(store('{"a":1}')).list(), [])
})

test('forgetting removes the matching facts, or everything', () => {
  const s = store(JSON.stringify(['내 생일은 3월 2일', '좋아하는 색은 파랑', '강아지 이름은 콩이']))
  const memory = createMemory(s)
  assert.equal(memory.forget('생일'), 1)
  assert.equal(memory.forget('없는 것'), 0)
  assert.equal(s.box.writes, 1)
  assert.deepEqual(memory.list(), ['좋아하는 색은 파랑', '강아지 이름은 콩이'])
  assert.equal(memory.forget('all'), 2)
  assert.deepEqual(memory.list(), [])
})

test('the note lists the facts for the model, and is empty without any', () => {
  assert.equal(memoryNote([]), '')
  assert.equal(memoryNote(['가', '나']), ' 네가 기억하고 있는 것: 1) 가 2) 나 필요할 때 자연스럽게 써.')
})

test('the persona tells the model to keep important facts on its own, but not secrets', async () => {
  const PERSONA = (await import('./persona.js')).persona()
  assert.match(PERSONA, /기억해.*하지 않아도/)
  assert.match(PERSONA, /비밀번호/)
  assert.doesNotMatch(PERSONA, /기억하라고 하지 않은 것은 저장하지 마/)
})
