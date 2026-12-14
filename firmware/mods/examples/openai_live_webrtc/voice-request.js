// Hears a request in the user's own words. The transcript arrives in pieces, and a long
// sentence may still be arriving when the model starts answering, so every new piece is
// checked against what was heard so far. match(text) returns what was asked (or nothing);
// act(asked) runs once per request. A pause starts a new sentence.
const NEW_SENTENCE_MS = 8000

export function createVoiceRequest({ match, act, now = () => Date.now() }) {
  let heard = ''
  let lastAt = -Infinity
  return ({ role, delta }) => {
    if (role !== 'user' || typeof delta !== 'string') return
    const t = now()
    if (t - lastAt > NEW_SENTENCE_MS) heard = ''
    lastAt = t
    heard = (heard + delta).slice(-200)
    const asked = match(heard)
    if (!asked) return
    heard = ''
    act(asked)
  }
}
