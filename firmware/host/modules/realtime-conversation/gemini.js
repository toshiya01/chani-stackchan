// Gemini Live conversation with the same surface the Stack-chan MOD uses from
// the OpenAI Conversation: connect(), close(), setVolume(), setMuted(), muted,
// stats, onStateChanged/onError. Audio stays native (geminiTransport.c); this
// class only speaks the control protocol. No Moddable imports: host-tested.

const SETUP_TIMEOUT_MS = 10000

class GeminiError extends Error {
  constructor(message, code, stage) {
    super(message)
    this.code = code
    this.stage = stage
  }
}

export default class GeminiConversation {
  #state = 'idle'
  #platform
  #options
  #key
  #transport
  #muted = false
  #volume = 0.5
  #pending
  #setupTimer
  #closing
  #failed = false
  #finalStats

  constructor(options, platform) {
    if (typeof options?.apiKey !== 'string' || !options.apiKey.trim()) throw new TypeError('apiKey is required')
    for (const name of ['onStateChanged', 'onTranscript', 'onEvent', 'onError'])
      if (options[name] !== undefined && typeof options[name] !== 'function')
        throw new TypeError(`${name} must be a function`)
    this.#key = options.apiKey
    this.#options = {
      model: options.model ?? 'gemini-4-live',
      voice: options.voice ?? 'Leda',
      instructions: options.instructions ?? '',
      vadSilenceMs: options.vadSilenceMs ?? 500,
      endpoint: options.endpoint,
      discard: options.discard === true,
      onStateChanged: options.onStateChanged,
      onTranscript: options.onTranscript,
      onEvent: options.onEvent,
      onError: options.onError,
    }
    this.#platform = platform
  }

  get state() {
    return this.#state
  }
  get muted() {
    return this.#muted
  }
  get volume() {
    return this.#volume
  }
  get stats() {
    return this.#transport?.stats ?? this.#finalStats
  }

  setVolume(value) {
    // >1 is software gain (CoreS3 speaker is quiet at unity); native side clips
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 2)
      throw new RangeError('volume must be between 0 and 2')
    this.#transport?.setVolume(value)
    this.#volume = value
  }

  // Gemini has no server-side mute: the native uplink sends silence instead.
  async setMuted(value) {
    this.#transport?.setMuted(Boolean(value))
    this.#muted = Boolean(value)
    return this.#muted
  }

  sendText(text) {
    if (this.#state !== 'connected') throw new Error('Not connected')
    this.#transport.send(JSON.stringify({ realtimeInput: { text: String(text) } }))
  }

  connect() {
    if (this.#state !== 'idle') return Promise.reject(new Error(`Cannot connect from ${this.#state}`))
    this.#setState('connecting')
    const promise = new Promise((resolve, reject) => {
      this.#pending = { resolve, reject }
    })
    try {
      this.#transport = this.#platform.createTransport((event) => this.#onTransport(event))
      this.#transport.setVolume(this.#volume)
      this.#transport.setMuted(this.#muted)
      this.#transport.start({ apiKey: this.#key, endpoint: this.#options.endpoint, discard: this.#options.discard })
      this.#setupTimer = this.#platform.setTimeout(() => {
        this.#setupTimer = undefined
        this.#fail(new GeminiError('No setupComplete from Gemini', 'setup_timeout', 'setup'))
      }, SETUP_TIMEOUT_MS)
    } catch (error) {
      this.#fail(error)
    }
    return promise
  }

  close() {
    if (this.#closing) return this.#closing
    this.#closing = (async () => {
      if (this.#state !== 'error' && this.#state !== 'idle') this.#setState('closing')
      this.#clearSetupTimer()
      this.#pending?.reject(new GeminiError('Closed before setup', 'cancelled', 'close'))
      this.#pending = undefined
      const transport = this.#transport
      if (transport) {
        await transport.close()
        this.#finalStats = transport.stats
      }
      if (this.#state !== 'error') this.#setState('closed')
      return { finalized: !this.#failed }
    })()
    return this.#closing
  }

  #setup() {
    const { model, voice, instructions, vadSilenceMs } = this.#options
    // Library voices are locale ids (ko-kr-concierge-4); classic voices are names (Leda).
    const voiceConfig = voice.includes('-') ? { voice } : { prebuiltVoiceConfig: { voiceName: voice } }
    return {
      setup: {
        model: `models/${model}`,
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig } },
        systemInstruction: { parts: [{ text: instructions }] },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        realtimeInputConfig: { automaticActivityDetection: { silenceDurationMs: vadSilenceMs } },
      },
    }
  }

  #onTransport(event) {
    switch (event.type) {
      case 'open':
        try {
          this.#transport.send(JSON.stringify(this.#setup()))
        } catch (error) {
          this.#fail(error)
        }
        return
      case 'message':
        this.#onMessage(event.data)
        return
      case 'error':
        this.#fail(
          new GeminiError(event.detail ?? 'Gemini transport failed', event.code ?? -1, event.stage ?? 'transport'),
        )
        return
      case 'closed':
        if (!this.#closing) this.#fail(new GeminiError('Gemini connection closed', 'connection_lost', 'transport'))
    }
  }

  #onMessage(data) {
    let message
    try {
      message = JSON.parse(data)
    } catch {
      return
    }
    if (message.setupComplete && this.#pending) {
      this.#clearSetupTimer()
      this.#setState('connected')
      this.#pending.resolve()
      this.#pending = undefined
    }
    const content = message.serverContent
    // Never log transcripts here: they are the user's speech.
    if (content?.inputTranscription?.text)
      this.#notify('onTranscript', { role: 'user', text: content.inputTranscription.text })
    if (content?.outputTranscription?.text)
      this.#notify('onTranscript', { role: 'assistant', text: content.outputTranscription.text })
    this.#notify('onEvent', message)
  }

  #fail(error) {
    if (this.#closing || this.#state === 'error') return
    this.#failed = true
    this.#clearSetupTimer()
    this.#setState('error')
    this.#notify('onError', error)
    this.#pending?.reject(error)
    this.#pending = undefined
    void this.close()
  }

  #clearSetupTimer() {
    if (this.#setupTimer !== undefined) this.#platform.clearTimeout(this.#setupTimer)
    this.#setupTimer = undefined
  }

  #setState(state) {
    this.#state = state
    this.#notify('onStateChanged', state)
  }

  #notify(name, value) {
    try {
      this.#options[name]?.(value)
    } catch {
      // Callback failures must not break the protocol or native cleanup.
    }
  }
}
