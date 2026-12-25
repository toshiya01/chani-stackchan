// Wi-Fi networks Stack-chan has joined before (or was given in advance), so it
// can come up in a new place without the setup screen.

export type SavedWiFi = { ssid: string; password: string }

export const MAX_SAVED_WIFI = 10

/** Reads a saved list from preference JSON text or a config array; malformed entries are dropped. */
export function parseSavedWiFi(value: unknown): SavedWiFi[] {
  let list: unknown = value
  if (typeof value === 'string') {
    try {
      list = JSON.parse(value)
    } catch {
      return []
    }
  }
  if (!Array.isArray(list)) return []
  return list
    .filter(
      (entry): entry is SavedWiFi =>
        typeof entry?.ssid === 'string' &&
        entry.ssid.length > 0 &&
        typeof entry.password === 'string' &&
        entry.password.length > 0,
    )
    .map(({ ssid, password }) => ({ ssid, password }))
}

/** Newest first, one entry per SSID, the oldest dropped past the limit. */
export function rememberWiFi(list: SavedWiFi[], entry: SavedWiFi): SavedWiFi[] {
  return [entry, ...list.filter((other) => other.ssid !== entry.ssid)].slice(0, MAX_SAVED_WIFI)
}

/**
 * The known network with the strongest signal among those seen in a scan. Networks in `avoid`
 * (they just failed) are picked only when nothing else is in range.
 */
export function pickWiFi(
  known: SavedWiFi[],
  seen: Array<{ ssid: string; rssi: number }>,
  avoid: string[] = [],
): SavedWiFi | undefined {
  const ranked = seen.filter((item) => known.some((entry) => entry.ssid === item.ssid)).sort((a, b) => b.rssi - a.rssi)
  const best = ranked.find((item) => !avoid.includes(item.ssid)) ?? ranked[0]
  return best && known.find((entry) => entry.ssid === best.ssid)
}
