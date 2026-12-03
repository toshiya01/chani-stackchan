// Gemini Live entry point: GeminiConversation bound to the CoreS3 native transport.
import GeminiConversation from 'realtimeConversation/gemini'
import Transport from 'realtimeConversation/gemini-transport'
import Timer from 'timer'

export default class GeminiLive extends GeminiConversation {
  constructor(options) {
    super(options, {
      createTransport: (callback) => new Transport(callback),
      setTimeout: (callback, delay) => Timer.set(callback, delay),
      clearTimeout: (timer) => Timer.clear(timer),
    })
  }
}
