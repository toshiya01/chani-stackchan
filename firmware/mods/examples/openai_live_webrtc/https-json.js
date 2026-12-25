// The device side of requestJson: the host's ECMA-419 HTTPS client, hardened the way the
// host's own requests are (a late DNS answer cannot open a socket after close, and an
// exception inside a socket callback becomes an error instead of a request that never ends).

import { createClosingClient, guardSocketCallbacks } from 'realtimeConversation/http-core'
import { requestJson } from 'openai-live-https-json-core'
import TextDecoder from 'text/decoder'
import Timer from 'timer'

let platform

function devicePlatform() {
  const provider = globalThis.device?.network?.https?.client
  if (!provider) return undefined
  const tcp = provider.socket?.TCP
  const socket = tcp?.io ? { ...provider.socket, TCP: { ...tcp, io: guardSocketCallbacks(tcp.io) } } : provider.socket
  return {
    createClient: (options) => createClosingClient(provider.io, { ...provider, ...options, socket }),
    schedule: (fn, ms) => Timer.set(fn, ms),
    cancel: (timer) => Timer.clear(timer),
    encode: (text) => ArrayBuffer.fromString(text),
    decode(chunks) {
      const decoder = new TextDecoder()
      return chunks.map((chunk) => decoder.decode(chunk, { stream: true })).join('') + decoder.decode()
    },
  }
}

export function fetchJson(host, path, options) {
  platform ??= devicePlatform()
  return platform ? requestJson(platform, host, path, options) : Promise.reject(new Error('no https client'))
}
