import assert from 'node:assert/strict'
import test from 'node:test'
import { requestJson } from './https-json-core.js'

// A stand-in for the SDK client: the test drives its callbacks by hand.
function setup() {
  const s = { closed: 0, queue: [], timers: new Map(), nextTimer: 1 }
  const platform = {
    createClient(options) {
      s.options = options
      return {
        request: (request) => (s.request = request),
        close: () => s.closed++,
      }
    },
    schedule(fn, ms) {
      const id = s.nextTimer++
      s.timers.set(id, { fn, ms })
      return id
    },
    cancel: (id) => s.timers.delete(id),
    encode: (text) => new TextEncoder().encode(text).buffer,
    decode: (chunks) => chunks.map((chunk) => new TextDecoder().decode(chunk)).join(''),
  }
  // Runs the zero-delay timers, as the device does once the SDK callback has returned.
  s.settle = () => {
    for (const [id, timer] of [...s.timers]) {
      if (timer.ms !== 0) continue
      s.timers.delete(id)
      timer.fn()
    }
  }
  s.fire = (ms) => {
    for (const [id, timer] of [...s.timers]) {
      if (timer.ms !== ms) continue
      s.timers.delete(id)
      timer.fn()
    }
  }
  return { s, platform }
}

const reader = (text) => ({ read: () => new TextEncoder().encode(text).buffer })

test('a 200 answer resolves the parsed body, and the client closes only after the callback returned', async () => {
  const { s, platform } = setup()
  const promise = requestJson(platform, 'example.com', '/a')
  assert.equal(s.options.host, 'example.com')
  assert.equal(s.options.port, 443)
  s.request.onHeaders(200)
  s.request.onReadable.call(reader('{"ok":'), 6)
  s.request.onReadable.call(reader('true}'), 5)
  s.request.onDone(null)
  assert.equal(s.closed, 0, 'still inside the SDK callback')
  s.settle()
  assert.equal(s.closed, 1)
  assert.deepEqual(await promise, { ok: true })
})

test('a refused request rejects with its HTTP status', async () => {
  const { s, platform } = setup()
  const promise = requestJson(platform, 'example.com', '/a')
  s.request.onHeaders(401)
  s.request.onDone(null)
  s.settle()
  await assert.rejects(promise, /^Error: HTTP 401$/)
  assert.equal(s.closed, 1)
})

test('the reason from the socket replaces the blank error the SDK reports first', async () => {
  const { s, platform } = setup()
  const promise = requestJson(platform, 'example.com', '/a')
  s.request.onDone(new Error())
  s.options.onError(new Error('tls handshake failed'))
  s.settle()
  await assert.rejects(promise, /tls handshake failed/)
})

test('a failure with no reason still gets a name', async () => {
  const { s, platform } = setup()
  const promise = requestJson(platform, 'example.com', '/a')
  s.request.onDone(new Error())
  s.options.onError()
  s.settle()
  await assert.rejects(promise, /connection failed/)
})

test('a socket error after a refusal keeps the HTTP status', async () => {
  const { s, platform } = setup()
  const promise = requestJson(platform, 'example.com', '/a')
  s.request.onHeaders(403)
  s.options.onError(new Error('reset'))
  s.settle()
  await assert.rejects(promise, /^Error: HTTP 403$/)
})

test('no answer in time rejects with timeout and closes the client', async () => {
  const { s, platform } = setup()
  const promise = requestJson(platform, 'example.com', '/a', {}, 15000)
  s.fire(15000)
  s.settle()
  await assert.rejects(promise, /timeout/)
  assert.equal(s.closed, 1)
})

test('a body is sent in the pieces the socket takes, with its length', () => {
  const { s, platform } = setup()
  void requestJson(platform, 'example.com', '/a', { method: 'POST', headers: { a: 'b' }, body: 'hello' })
  assert.equal(s.request.method, 'POST')
  assert.equal(s.request.headers.get('content-length'), '5')
  assert.equal(s.request.headers.get('connection'), 'close')
  assert.equal(s.request.headers.get('a'), 'b')
  const sent = []
  const writer = { write: (piece) => sent.push(new TextDecoder().decode(piece)) }
  s.request.onWritable.call(writer, 3)
  s.request.onWritable.call(writer, 10)
  s.request.onWritable.call(writer, 10)
  assert.deepEqual(sent, ['hel', 'lo'])
})

test('a body that is not JSON rejects', async () => {
  const { s, platform } = setup()
  const promise = requestJson(platform, 'example.com', '/a')
  s.request.onHeaders(200)
  s.request.onReadable.call(reader('<html>'), 6)
  s.request.onDone(null)
  s.settle()
  await assert.rejects(promise, SyntaxError)
})

test('a 200 body that arrived whole is the answer even when the server hangs up before the SDK reports the end', async () => {
  const { s, platform } = setup()
  const promise = requestJson(platform, 'example.com', '/a')
  s.request.onHeaders(200)
  s.request.onReadable.call(reader('{"ok":true}'), 11)
  s.request.onDone(new Error())
  s.options.onError()
  s.settle()
  assert.deepEqual(await promise, { ok: true })
})

test('a body cut short by the hang-up is still a failure', async () => {
  const { s, platform } = setup()
  const promise = requestJson(platform, 'example.com', '/a')
  s.request.onHeaders(200)
  s.request.onReadable.call(reader('{"ok":'), 6)
  s.options.onError()
  s.settle()
  await assert.rejects(promise, /connection failed/)
})

test('a hang-up before any answer is a failure', async () => {
  const { s, platform } = setup()
  const promise = requestJson(platform, 'example.com', '/a')
  s.options.onError()
  s.settle()
  await assert.rejects(promise, /connection failed/)
})

test('a request can be cut off by its caller, and closes its client', async () => {
  const { s, platform } = setup()
  let abort
  const promise = requestJson(platform, 'example.com', '/a', { onAbort: (fn) => (abort = fn) })
  s.request.onHeaders(200)
  abort()
  abort()
  s.settle()
  await assert.rejects(promise, /interrupted/)
  assert.equal(s.closed, 1)
})
