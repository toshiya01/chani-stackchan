import { DOMAIN } from 'consts'
import { type StartNetworkConnectionOptions, startNetworkConnection, stopNetworkConnection } from 'network-manager'
import Preference from 'preference'
import { parseSavedWiFi, rememberWiFi, type SavedWiFi } from 'saved-wifi'

export type StoredWiFiConnectionOptions = Omit<StartNetworkConnectionOptions, 'ssid' | 'password' | 'networks'> & {
  ssid?: string
  password?: string
  /** Networks known in advance ({ ssid, password } entries); validated before use. */
  networks?: unknown
}

export function readStoredWiFiPreference(key: 'ssid' | 'password'): string {
  const value = Preference.get(DOMAIN.wifi, key)
  return value === undefined || value === null ? '' : String(value)
}

function readSavedWiFi(): SavedWiFi[] {
  return parseSavedWiFi(Preference.get(DOMAIN.wifi, 'saved'))
}

// Networks tried since the last one that got online: the next attempt goes to another one in range,
// so a weak or changed network cannot hold every boot attempt.
let tried: string[] = []

/** Adds a network that got online to the saved list (newest first, ten at most). */
function rememberStoredWiFi(ssid: string, password: string): void {
  tried = []
  const saved = readSavedWiFi()
  const next = JSON.stringify(rememberWiFi(saved, { ssid, password }))
  if (next !== JSON.stringify(saved)) Preference.set(DOMAIN.wifi, 'saved', next)
}

export function connectStoredWiFi(options: StoredWiFiConnectionOptions = {}): boolean {
  // Networks given in advance (options.networks) rank after the ones this device has joined.
  const networks = [...readSavedWiFi(), ...parseSavedWiFi(options.networks)]
  // An empty main SSID still means "stay offline" (the setup screen's clear action), so no fallback here.
  const ssid = options.ssid ?? readStoredWiFiPreference('ssid')
  const password = options.password ?? readStoredWiFiPreference('password')
  if (ssid.length === 0) {
    trace('No Wi-Fi SSID\n')
    return false
  }
  if (password.length === 0) {
    trace('No Wi-Fi password\n')
    return false
  }
  startNetworkConnection({
    ...options,
    ssid,
    password,
    networks: networks.filter((entry) => entry.ssid !== ssid),
    avoid: tried,
    onTrying: (name) => {
      tried = [...tried.filter((other) => other !== name), name]
    },
    onJoined: rememberStoredWiFi,
  })
  return true
}

export function stopStoredWiFiConnection(): void {
  stopNetworkConnection()
}

/** Clears the credentials and every saved network so even manifest defaults are explicitly overridden on the next boot. */
export function clearStoredWiFiCredentials(): void {
  stopStoredWiFiConnection()
  Preference.set(DOMAIN.wifi, 'ssid', '')
  Preference.set(DOMAIN.wifi, 'password', '')
  Preference.set(DOMAIN.wifi, 'saved', '')
}
