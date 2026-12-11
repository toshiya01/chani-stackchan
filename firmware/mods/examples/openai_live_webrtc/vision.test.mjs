import assert from 'node:assert/strict'
import test from 'node:test'
import { createVision, PHOTO, VISION_HOST, VISION_PATH, visionAnswer, visionRequest } from './vision.js'

test('the request carries the question and the photo, and never stores it', () => {
  const r = visionRequest({ model: 'm', question: ' 이게 뭐야? ', jpegBase64: 'QUJD', apiKey: 'k' })
  assert.equal(r.method, 'POST')
  assert.equal(r.headers.authorization, 'Bearer k')
  const body = JSON.parse(r.body)
  assert.equal(body.model, 'm')
  assert.equal(body.store, false)
  assert.ok(body.input[0].content[0].text.includes('질문: 이게 뭐야?'))
  assert.equal(body.input[0].content[1].image_url, 'data:image/jpeg;base64,QUJD')
  const blank = JSON.parse(visionRequest({ model: 'm', question: null, jpegBase64: '', apiKey: 'k' }).body)
  assert.ok(blank.input[0].content[0].text.includes('질문: 뭐가 보여?'))
})

test('the answer is the first output text, or empty', () => {
  const reply = {
    output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: ' 컵이 보여. ' }] }],
  }
  assert.equal(visionAnswer(reply), '컵이 보여.')
  assert.equal(visionAnswer({ output: [] }), '')
  assert.equal(visionAnswer(undefined), '')
})

function fixture({ frame = { buffer: new ArrayBuffer(8), width: 320, height: 240 }, fail } = {}) {
  const logs = []
  const seen = { closed: 0, calls: [] }
  const look = createVision({
    capture: async (options) => {
      seen.options = options
      return frame && { ...frame, close: () => seen.closed++ }
    },
    encode: (_buffer, width, height, quality) => {
      seen.encode = { width, height, quality }
      return new ArrayBuffer(5)
    },
    base64: () => 'QUJD',
    request: async (host, path, options) => {
      seen.calls.push({ host, path, options })
      if (fail) throw new Error('HTTP 500')
      return { output: [{ content: [{ type: 'output_text', text: '고양이가 보여.' }] }] }
    },
    settings: { apiKey: 'secret-key' },
    log: (line) => logs.push(line),
  })
  return { look, logs, seen }
}

test('looking takes one photo, encodes it, asks and frees the frame', async () => {
  const f = fixture()
  assert.equal(await f.look('뭐가 보여?'), '고양이가 보여.')
  assert.deepEqual(f.seen.options, PHOTO)
  assert.deepEqual(f.seen.encode, { width: 320, height: 240, quality: PHOTO.quality })
  assert.equal(f.seen.calls[0].host, VISION_HOST)
  assert.equal(f.seen.calls[0].path, VISION_PATH)
  assert.equal(JSON.parse(f.seen.calls[0].options.body).model, 'gpt-6-luna')
  assert.equal(f.seen.closed, 1)
  // Neither the key nor what was seen reaches the log.
  assert.deepEqual(f.logs, ['[openai-live] look ok jpeg=5\n'])
})

test('a failed look answers nothing and still frees the frame', async () => {
  const failed = fixture({ fail: true })
  assert.equal(await failed.look('뭐가 보여?'), '')
  assert.deepEqual(failed.logs, ['[openai-live] look failed: HTTP 500\n'])
  assert.equal(failed.seen.closed, 1)
  const blind = fixture({ frame: null })
  assert.equal(await blind.look('뭐가 보여?'), '')
  assert.deepEqual(blind.logs, ['[openai-live] look failed: no frame\n'])
})
