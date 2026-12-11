import assert from 'node:assert/strict'
import test from 'node:test'
import { createTodos, MAX_TODO_CHARS, MAX_TODOS, todoNote } from './todos.js'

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

test('tasks are added once, trimmed, saved and capped', () => {
  const s = store()
  const todos = createTodos(s)
  assert.equal(todos.add(' 우유   사기 '), 'added')
  assert.equal(todos.add('우유 사기'), 'known')
  assert.equal(todos.add(''), 'empty')
  assert.equal(todos.add(null), 'empty')
  assert.equal(todos.add('가'.repeat(100)), 'added')
  assert.deepEqual(JSON.parse(s.box.text), ['우유 사기', '가'.repeat(MAX_TODO_CHARS)])
  for (let i = 2; i < MAX_TODOS; i++) assert.equal(todos.add(`일 ${i}`), 'added')
  assert.equal(todos.add('하나 더'), 'full')
  assert.equal(createTodos(s).list().length, MAX_TODOS)
  assert.deepEqual(createTodos(store('broken')).list(), [])
})

test('finishing a task removes the matching ones, or all of them', () => {
  const s = store(JSON.stringify(['우유 사기', '빨래 하기', '우유 배달 취소']))
  const todos = createTodos(s)
  assert.deepEqual(todos.done('빨래'), ['빨래 하기'])
  assert.deepEqual(todos.done('없는 일'), [])
  assert.equal(s.box.writes, 1)
  assert.deepEqual(todos.done('우유'), ['우유 사기', '우유 배달 취소'])
  assert.deepEqual(todos.list(), [])
  todos.add('산책')
  assert.deepEqual(todos.done('all'), ['산책'])
})

test('the note lists the tasks for the model, or says the list is empty', () => {
  assert.equal(todoNote(['가', '나']), ' 사용자의 할 일 목록: 1) 가 2) 나 할 일을 물으면 이걸로 대답해.')
  assert.equal(todoNote([]), ' 사용자의 할 일 목록은 비어 있어.')
})
