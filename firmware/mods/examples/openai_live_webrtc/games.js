// Rock-paper-scissors: the device throws at random, so the model cannot pick
// its hand after hearing what the user threw.

export const THROWS = Object.freeze(['가위', '바위', '보'])
const BEATS = Object.freeze({ 가위: '보', 바위: '가위', 보: '바위' })

// result is from Stack-chan's side; undefined when the user's throw is unusable.
export function playRps(user, random = Math.random) {
  if (!THROWS.includes(user)) return undefined
  const mine = THROWS[Math.min(THROWS.length - 1, Math.floor(random() * THROWS.length))]
  const result = mine === user ? 'draw' : BEATS[mine] === user ? 'win' : 'lose'
  return { mine, user, result }
}
