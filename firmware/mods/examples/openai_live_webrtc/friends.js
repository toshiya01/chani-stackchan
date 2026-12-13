// Chani meets Chani: robots running this MOD greet each other over ESP-NOW.
// Experimental (needs two robots). Each robot says hello now and then while idle;
// a hello from a robot not met in the last while gets a greeting back.

export const FRIEND_SERVICE = 'chani-friends'
export const HELLO = 'hello'
const MET_AGAIN_MS = 10 * 60 * 1000

const cleanName = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 12) : '')

export const helloPayload = (robotName) => ({ name: cleanName(robotName) || '채니' })

// Feed it received hello messages; greet(name) runs once per friend per MET_AGAIN_MS.
export function createFriendGreeter({ now, greet }) {
  const metAt = new Map()
  return (message) => {
    const id = message?.peer?.id
    if (typeof id !== 'string' || !id) return false
    if (now() - (metAt.get(id) ?? -Infinity) < MET_AGAIN_MS) return false
    metAt.set(id, now())
    greet(cleanName(message?.payload?.name) || '친구')
    return true
  }
}
