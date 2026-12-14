import assert from 'node:assert/strict'
import test from 'node:test'
import { createRadio, radioAfterAnswer, STATIONS } from './radio.js'

const fakeRadio = () => {
  const calls = []
  return {
    calls,
    state: 'idle',
    async start(options) {
      calls.push(['start', options.url, options.reconnect])
      this.state = 'playing'
    },
    stop() {
      calls.push(['stop'])
      this.state = 'idle'
    },
  }
}

test('a known station plays with reconnect on', async () => {
  const webRadio = fakeRadio()
  const radio = createRadio({ webRadio, log: () => {} })
  assert.equal(await radio.play('calm'), true)
  assert.deepEqual(webRadio.calls, [['start', STATIONS.calm.url, true]])
  assert.equal(radio.playing(), true)
})

test('an unknown station falls back to the first one', async () => {
  const webRadio = fakeRadio()
  const radio = createRadio({ webRadio, log: () => {} })
  assert.equal(await radio.play('nope'), true)
  assert.equal(webRadio.calls[0][1], Object.values(STATIONS)[0].url)
})

test('a failed start reports false and stops', async () => {
  const webRadio = { ...fakeRadio(), start: async () => Promise.reject(new Error('x')), stop() {} }
  const radio = createRadio({ webRadio, log: () => {} })
  assert.equal(await radio.play('calm'), false)
  assert.equal(radio.playing(), false)
})

test('stop and playing follow the host state', async () => {
  const webRadio = fakeRadio()
  const radio = createRadio({ webRadio, log: () => {} })
  await radio.play('jazz')
  radio.stop()
  assert.equal(radio.playing(), false)
  assert.deepEqual(webRadio.calls.at(-1), ['stop'])
})

test('without host radio nothing is created', () => {
  assert.equal(createRadio({ webRadio: undefined, log: () => {} }), undefined)
})

test('after the answer the conversation stops before the music starts', async () => {
  const order = []
  let run
  const radio = { play: async (name) => order.push(`play ${name}`) }
  const listen = radioAfterAnswer({
    radio,
    stopSession: async () => order.push('stop'),
    setVolume: () => order.push('volume'),
    later: (fn, ms) => {
      order.push(`wait ${ms}`)
      run = fn
    },
    ms: 3000,
  })
  listen('jazz')
  await run()
  assert.deepEqual(order, ['wait 3000', 'stop', 'volume', 'play jazz'])
  assert.equal(radioAfterAnswer({ radio: undefined }), undefined)
})
