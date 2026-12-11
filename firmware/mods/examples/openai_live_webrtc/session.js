// Conversation owns the protocol, native media and HTTP worker. This adapter
// only coordinates the host's audio/radio ownership and explicit user actions.
export class LiveSession {
  constructor({
    Conversation,
    audio,
    networkReady,
    acquireLowLatency,
    amp,
    settings,
    onState,
    log,
    tools,
    onTranscript,
    beforeConnect,
  }) {
    Object.assign(this, {
      beforeConnect,
      Conversation,
      audio,
      networkReady,
      acquireLowLatency,
      amp,
      settings,
      onState,
      log,
      tools,
      onTranscript,
    })
  }

  start() {
    if (this.active) return this.active.starting
    const entry = { cancelled: false }
    this.active = entry
    this.onState('connecting')
    entry.starting = this.connect(entry)
    return entry.starting
  }

  async connect(entry) {
    try {
      const gemini = this.settings.provider === 'gemini'
      const key = gemini ? this.settings.geminiApiKey : this.settings.apiKey
      if (typeof key !== 'string' || !key.trim()) {
        entry.failure = 'configuration'
        return false
      }
      const ready = await this.networkReady
      if (entry.cancelled || this.active !== entry) return false
      if (ready?.status !== 'connected') throw new Error('network unavailable')
      await this.beforeConnect?.()
      if (entry.cancelled || this.active !== entry) return false
      entry.releaseAudio = this.audio.acquireExclusive()
      entry.radio = this.acquireLowLatency()
      // The CoreS3 SDK amplifier has a setter but no sample-rate getter.
      // Return it to the SDK's 24 kHz baseline after native audio has stopped.
      entry.ampChanged = true
      this.amp.sampleRate = 48000
      const provider = gemini
        ? {
            apiKey: key,
            model: this.settings.geminiModel,
            voice: this.settings.geminiVoice,
            vadSilenceMs: this.settings.vadSilenceMs,
            endpoint: this.settings.geminiEndpoint,
            discard: this.settings.geminiDiscard,
          }
        : {
            apiKey: key,
            model: this.settings.model,
            voice: this.settings.voice,
            delegation: {
              type: 'responses',
              responses: {
                model: this.settings.backendModel ?? 'gpt-6-luna',
                // The server's own web search answers questions about news and facts; webSearch:false turns it off.
                ...(this.settings.webSearch === false ? {} : { tools: [{ type: 'web_search' }] }),
              },
            },
            // Tools need Responses delegation, so only the OpenAI path gets them (and transcripts).
            tools: this.tools,
            onTranscript: this.onTranscript,
            // Only the voice the server actually uses is logged, never the rest of the session.
            onEvent: (message) => {
              if (message.type === 'session.started')
                this.log?.(
                  `[openai-live] session.started voice=${message.session?.audio?.output?.voice ?? '-'} fields=${Object.keys(message.session ?? {}).join(',')}\n`,
                )
            },
          }
      const conversation = new this.Conversation({
        ...provider,
        instructions: this.settings.instructions,
        onError: (error) => {
          this.#logError(error)
          if (this.active !== entry) return
          entry.failure = 'error'
          void this.stop()
        },
        onStateChanged: (state) => {
          if (this.active !== entry) return
          if (state === 'closed' || state === 'error') void this.stop()
        },
      })
      entry.conversation = conversation
      conversation.setVolume(this.settings.volume ?? 0.1)
      await conversation.connect()
      if (entry.cancelled || this.active !== entry) return false
      this.onState('connected')
      return true
    } catch (error) {
      if (!entry.cancelled) {
        entry.failure = 'error'
        this.#logError(error)
      }
      return false
    } finally {
      if (entry.failure && this.active === entry) await this.stop()
    }
  }

  stop() {
    const entry = this.active
    if (!entry) return Promise.resolve()
    if (entry.closing) return entry.closing
    entry.cancelled = true
    this.onState('closing')
    entry.closing = this.finish(entry)
    return entry.closing
  }

  async finish(entry) {
    try {
      const result = await entry.conversation?.close()
      if (result && !result.finalized) entry.failure = 'error'
    } catch {
      entry.failure = 'error'
    } finally {
      for (const release of [
        () => {
          if (entry.ampChanged) this.amp.sampleRate = 24000
        },
        () => entry.radio?.close(),
        () => entry.releaseAudio?.(),
      ]) {
        try {
          release()
        } catch {
          entry.failure = 'error'
        }
      }
      if (this.active === entry) {
        this.active = undefined
        this.onState(entry.failure ?? 'idle')
      }
    }
  }

  // Asks the live model to say something (OpenAI only); false when no session can take it.
  say(text) {
    const entry = this.active
    if (!entry || entry.cancelled) return false
    return entry.conversation?.appendCommentary?.(text) ?? false
  }

  async setMuted(muted) {
    const entry = this.active,
      conversation = entry?.conversation
    if (!conversation || entry.cancelled) return false
    try {
      await conversation.setMuted(muted)
      return this.active === entry && !entry.cancelled && conversation.muted
    } catch {
      if (this.active === entry) {
        entry.failure = 'error'
        await this.stop()
      }
      return false
    }
  }

  // Code, stage and message only: errors here never carry keys or transcripts.
  #logError(error) {
    this.log?.(
      `[openai-live] error code=${error?.code ?? '-'} stage=${error?.stage ?? '-'} ${error?.message ?? error}\n`,
    )
  }
}
