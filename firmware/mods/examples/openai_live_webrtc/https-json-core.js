// One small HTTPS request that resolves the parsed JSON body. No device imports, so it runs
// under node tests; https-json.js supplies the platform.
// platform: createClient(options) -> { request, close }, schedule(fn, ms), cancel(timer),
// encode(text) -> ArrayBuffer, decode(chunks) -> text.
// Bodies and headers can hold tokens, so nothing here is ever logged.
const TIMEOUT_MS = 15000

export function requestJson(
  platform,
  host,
  path,
  { method = 'GET', headers = {}, body, onAbort } = {},
  timeoutMs = TIMEOUT_MS,
) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : platform.encode(body)
    const chunks = []
    let sent = 0
    let client
    let done = false
    let failure
    let status
    let lost = false // the connection went; the reason, or a whole body, may still save the request
    const finish = (error) => {
      if (done) return
      done = true
      failure = error
      platform.cancel(timer)
      // Closing TLS inside the SDK's own callback left the next request to fail on the device,
      // so the callback returns first (as the host's http-core does).
      platform.schedule(() => {
        try {
          client?.close()
        } catch {
          // Already closed.
        }
        // Seen on the device: a server that hangs up right behind a chunked body makes the SDK
        // report a failure although every byte arrived. A 200 body that parses is the answer.
        if (failure && !(lost && status === 200)) {
          reject(failure)
          return
        }
        try {
          resolve(JSON.parse(platform.decode(chunks)))
        } catch (parseError) {
          reject(failure ?? parseError)
        }
      }, 0)
    }
    const timer = platform.schedule(() => finish(new Error('timeout')), timeoutMs)
    onAbort?.(() => finish(new Error('interrupted')))
    try {
      client = platform.createClient({
        host,
        port: 443,
        // The SDK reports a blank Error to onDone and only then the reason here.
        onError(error) {
          if (done && lost) failure = error ?? new Error('connection failed')
          else if (!done) {
            lost = true
            finish(error ?? new Error('connection failed'))
          }
        },
      })
      client.request({
        method,
        path,
        headers: new Map([
          ['accept-encoding', 'identity'],
          // Without this the end of a chunked answer did not reach the device until the 15 s timeout.
          ['connection', 'close'],
          ...Object.entries(headers),
          ...(payload ? [['content-length', String(payload.byteLength)]] : []),
        ]),
        onWritable(count) {
          if (done || !payload || sent >= payload.byteLength) return
          const size = Math.min(count, payload.byteLength - sent)
          this.write(payload.slice(sent, sent + size))
          sent += size
        },
        onHeaders(code) {
          status = code
          if (code !== 200) finish(new Error(`HTTP ${code}`))
        },
        onReadable(count) {
          if (!done) chunks.push(this.read(count))
        },
        onDone(error) {
          if (error && !done) lost = true
          finish(error ? new Error('request failed') : undefined)
        },
      })
    } catch (error) {
      finish(error)
    }
  })
}
