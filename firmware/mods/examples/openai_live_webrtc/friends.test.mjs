import assert from 'node:assert/strict'
import test from 'node:test'
import { createFriendGreeter, helloPayload } from './friends.js'

test('a friend is greeted once, then again only after a while', () => {
  let clock = 0
  const greeted = []
  const receive = createFriendGreeter({ now: () => clock, greet: (name) => greeted.push(name) })
  const hello = { peer: { id: 'a' }, payload: { name: ' 뽀삐 ' } }
  assert.equal(receive(hello), true)
  assert.equal(receive(hello), false)
  assert.equal(receive({ peer: { id: 'b' }, payload: {} }), true)
  clock = 11 * 60 * 1000
  assert.equal(receive(hello), true)
  assert.deepEqual(greeted, ['뽀삐', '친구', '뽀삐'])
  assert.equal(receive({ payload: {} }), false)
})

test('the hello carries a short name, 채니 by default', () => {
  assert.deepEqual(helloPayload(''), { name: '채니' })
  assert.deepEqual(helloPayload('아주아주아주긴로봇이름입니다'), { name: '아주아주아주긴로봇이름입' })
})
