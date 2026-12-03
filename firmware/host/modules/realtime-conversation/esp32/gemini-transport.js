// Gemini Live native transport, polled through the shared transport-core.
// The core calls the xs_live_transport_* names; route them to geminiTransport.c.
import { createTransport } from 'realtimeConversation/transport-core'
import Timer from 'timer'

// Native classes and function literals must be declared in the platform module.
class NativeGeminiTransport extends Native('xs_gemini_transport_destructor') {}

const bindings = {
  xs_live_transport_constructor: native('xs_gemini_transport_constructor'),
  xs_live_transport_start: native('xs_gemini_transport_start'),
  xs_live_transport_send: native('xs_gemini_transport_send'),
  xs_live_audio_quiesce: native('xs_gemini_audio_quiesce'),
  xs_live_transport_mute: native('xs_gemini_transport_mute'),
  xs_live_transport_volume: native('xs_gemini_transport_volume'),
  xs_live_transport_stats: native('xs_gemini_transport_stats'),
  xs_live_transport_diagnostics: native('xs_gemini_transport_diagnostics'),
  xs_live_transport_close: native('xs_gemini_transport_close'),
  xs_live_transport_read: native('xs_gemini_transport_read'),
  xs_live_transport_release: native('xs_gemini_transport_release'),
}

export default createTransport({ Timer, Base: NativeGeminiTransport, native: (name) => bindings[name], ArrayBuffer })
