import assert from 'node:assert/strict'
import test from 'node:test'
import GeminiConversation from '../gemini.js'

function harness(options = {}) {
  let callback
  const sent = [],
    states = [],
    errors = [],
    transcripts = [],
    events = [],
    timers = new Map()
  let started,
    volume,
    muted,
    closes = 0,
    id = 0
  const transport = {
    start: (o) => (started = o),
    send: (text) => sent.push(JSON.parse(text)),
    setVolume: (v) => (volume = v),
    setMuted: (v) => (muted = v),
    get stats() {
      return { underruns: 3 }
    },
    close() {
      closes++
      return Promise.resolve()
    },
  }
  const c = new GeminiConversation(
    {
      apiKey: 'AIzaTEST-key-0123456789',
      instructions: 'be cute',
      onStateChanged: (s) => states.push(s),
      onError: (e) => errors.push(e),
      onTranscript: (t) => transcripts.push(t),
      onEvent: (e) => events.push(e),
      ...options,
    },
    {
      createTransport(cb) {
        callback = cb
        return transport
      },
      setTimeout(cb, delay) {
        timers.set(++id, { cb, delay })
        return id
      },
      clearTimeout: (key) => timers.delete(key),
    },
  )
  return {
    c,
    sent,
    states,
    errors,
    transcripts,
    events,
    emit: (e) => callback(e),
    message: (m) => callback({ type: 'message', data: JSON.stringify(m) }),
    fireTimeout(delay) {
      for (const [key, t] of timers)
        if (t.delay === delay) {
          timers.delete(key)
          t.cb()
        }
    },
    get started() {
      return started
    },
    get volume() {
      return volume
    },
    get muted() {
      return muted
    },
    get closes() {
      return closes
    },
  }
}

async function connected(h) {
  const p = h.c.connect()
  h.emit({ type: 'open' })
  h.message({ setupComplete: {} })
  await p
}

test('connect sends setup with Leda, instructions and VAD, then resolves on setupComplete', async () => {
  const h = harness()
  h.c.setVolume(1.2)
  const p = h.c.connect()
  assert.equal(h.started.apiKey, 'AIzaTEST-key-0123456789')
  assert.equal(h.volume, 1.2)
  assert.equal(h.sent.length, 0, 'setup waits for the socket to open')
  h.emit({ type: 'open' })
  const { setup } = h.sent[0]
  assert.equal(setup.model, 'models/gemini-4-live')
  assert.deepEqual(setup.generationConfig.responseModalities, ['AUDIO'])
  assert.equal(setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Leda')
  assert.equal(setup.systemInstruction.parts[0].text, 'be cute')
  assert.equal(setup.realtimeInputConfig.automaticActivityDetection.silenceDurationMs, 500)
  assert.ok(setup.inputAudioTranscription && setup.outputAudioTranscription)
  h.message({ setupComplete: {} })
  await p
  assert.deepEqual(h.states, ['connecting', 'connected'])
  assert.equal(h.c.state, 'connected')
})

test('library voice ids use voiceConfig.voice', async () => {
  const h = harness({ voice: 'ko-kr-concierge-4' })
  h.c.connect()
  h.emit({ type: 'open' })
  assert.deepEqual(h.sent[0].setup.generationConfig.speechConfig.voiceConfig, { voice: 'ko-kr-concierge-4' })
})

test('transcripts and turn events reach callbacks', async () => {
  const h = harness()
  await connected(h)
  h.message({ serverContent: { inputTranscription: { text: '안녕' } } })
  h.message({ serverContent: { outputTranscription: { text: '히히' }, turnComplete: true } })
  assert.deepEqual(h.transcripts, [
    { role: 'user', text: '안녕' },
    { role: 'assistant', text: '히히' },
  ])
  assert.ok(h.events.some((e) => e.serverContent?.turnComplete))
})

test('mute and text input go through the transport', async () => {
  const h = harness()
  await connected(h)
  assert.equal(await h.c.setMuted(true), true)
  assert.equal(h.muted, true)
  assert.equal(h.c.muted, true)
  h.c.sendText('놀자')
  assert.deepEqual(h.sent.at(-1), { realtimeInput: { text: '놀자' } })
})

test('setup timeout, native error and unexpected close fail once and close the transport', async () => {
  for (const trigger of [
    (h) => h.fireTimeout(10000),
    (h) => h.emit({ type: 'error', code: -1, stage: 'websocket' }),
    (h) => h.emit({ type: 'closed' }),
  ]) {
    const h = harness()
    const p = h.c.connect()
    h.emit({ type: 'open' })
    trigger(h)
    await assert.rejects(p)
    assert.equal(h.errors.length, 1)
    assert.equal(h.states.at(-1), 'error')
    assert.equal(h.closes, 1)
  }
})

test('close is final, idempotent and reports stats', async () => {
  const h = harness()
  await connected(h)
  const [a, b] = [h.c.close(), h.c.close()]
  assert.equal(a, b)
  assert.deepEqual(await a, { finalized: true })
  assert.equal(h.closes, 1)
  assert.deepEqual(h.states.slice(-2), ['closing', 'closed'])
  h.emit({ type: 'closed' }) // the socket close after a requested close is not an error
  assert.equal(h.errors.length, 0)
  assert.equal(h.c.stats.underruns, 3)
})

test('rejects a missing key and bad volume', () => {
  assert.throws(() => new GeminiConversation({}, {}), TypeError)
  const h = harness()
  assert.throws(() => h.c.setVolume(2.5), RangeError)
})

test('endpoint override is passed to the transport and defaults to none', async () => {
  const h = harness({ endpoint: 'ws://192.168.0.57:8765/bench' })
  h.c.connect()
  assert.equal(h.started.endpoint, 'ws://192.168.0.57:8765/bench')
  const d = harness()
  d.c.connect()
  assert.equal(d.started.endpoint, undefined)
})
