// One small HTTPS request with the host's ECMA-419 client; resolves the parsed JSON body.
// Bodies and headers can hold tokens, so nothing here is ever logged.
import TextDecoder from 'text/decoder'
import Timer from 'timer'

const FETCH_TIMEOUT_MS = 15000

export function fetchJson(host, path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const provider = globalThis.device?.network?.https?.client
    if (!provider) {
      reject(new Error('no https client'))
      return
    }
    const payload = body === undefined ? undefined : ArrayBuffer.fromString(body)
    let sent = 0
    const chunks = []
    let client
    let settled = false
    const finish = (error, value) => {
      if (settled) return
      settled = true
      Timer.clear(timer)
      try {
        client?.close()
      } catch {
        // Already closed.
      }
      if (error) reject(error)
      else resolve(value)
    }
    const timer = Timer.set(() => finish(new Error('timeout')), FETCH_TIMEOUT_MS)
    try {
      client = new provider.io({
        ...provider,
        host,
        port: 443,
        onError: (error) => finish(error ?? new Error('connection failed')),
      })
      client.request({
        method,
        path,
        headers: new Map([
          ['accept-encoding', 'identity'],
          ['connection', 'close'],
          ...Object.entries(headers),
          ...(payload ? [['content-length', String(payload.byteLength)]] : []),
        ]),
        onWritable(count) {
          if (!payload || sent >= payload.byteLength) return
          const size = Math.min(count, payload.byteLength - sent)
          this.write(payload.slice(sent, sent + size))
          sent += size
        },
        onHeaders(status) {
          if (status !== 200) finish(new Error(`HTTP ${status}`))
        },
        onReadable(count) {
          chunks.push(this.read(count))
        },
        onDone(error) {
          if (error) {
            finish(error)
            return
          }
          try {
            const decoder = new TextDecoder()
            const text = chunks.map((chunk) => decoder.decode(chunk, { stream: true })).join('') + decoder.decode()
            finish(undefined, JSON.parse(text))
          } catch (parseError) {
            finish(parseError)
          }
        },
      })
    } catch (error) {
      finish(error)
    }
  })
}
