import assert from 'node:assert/strict'
import test from 'node:test'
import { createVisitorCheck, MAX_PER_DAY } from './visitor.js'

const setup = (answer = '있음') => {
  let t = new Date(2026, 11, 14, 9, 0, 0).getTime()
  const said = []
  let looks = 0
  const check = createVisitorCheck({
    look: async () => {
      looks++
      return answer
    },
    greet: async () => said.push('hi'),
    now: () => t,
    ready: () => true,
  })
  return { check, said, looks: () => looks, advance: (ms) => (t += ms) }
}

test('a person in the photo gets a greeting', async () => {
  const v = setup('있음')
  assert.equal(await v.check(), true)
  assert.deepEqual(v.said, ['hi'])
})

test('nobody in the photo, no greeting', async () => {
  const v = setup('없음')
  assert.equal(await v.check(), false)
  assert.deepEqual(v.said, [])
})

test('checks are spaced and capped per day, and the cap resets the next day', async () => {
  const v = setup('없음')
  await v.check()
  await v.check() // too soon
  assert.equal(v.looks(), 1)
  for (let i = 0; i < MAX_PER_DAY + 5; i++) {
    v.advance(11 * 60 * 1000)
    await v.check()
  }
  assert.ok(v.looks() <= MAX_PER_DAY + 1) // the day may roll over once in this loop
  v.advance(24 * 3600 * 1000)
  const before = v.looks()
  await v.check()
  assert.equal(v.looks(), before + 1)
})

test('nothing happens while busy', async () => {
  const check = createVisitorCheck({
    look: async () => assert.fail('no look'),
    greet: async () => assert.fail('no greet'),
    now: () => 0,
    ready: () => false,
  })
  assert.equal(await check(), false)
})
