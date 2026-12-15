// chani.json on the SD card: one file where a user puts their own OpenAI key,
// Wi-Fi and preferences, so one key-free firmware image serves everybody.
// planSdConfig only decides what to store; the caller reads the file and writes
// the preferences. Nothing here is ever logged except key names and counts.

export const SD_CONFIG_FILE = 'chani.json'
export const SD_CONFIG_MAX_BYTES = 16 * 1024
const SETTINGS_MAX_BYTES = 3800 // one preference string holds about 4000 bytes
const MAX_NETWORKS = 10

const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : undefined)
const flag = (value) => (typeof value === 'boolean' ? value : undefined)

function network(value) {
  const ssid = text(value?.ssid, 32)
  if (!ssid) return undefined
  return { ssid, password: typeof value?.password === 'string' ? value.password.slice(0, 64) : '' }
}

function calendar(value) {
  const clientId = text(value?.clientId, 200)
  const clientSecret = text(value?.clientSecret, 200)
  const refreshToken = text(value?.refreshToken, 600)
  return clientId && clientSecret && refreshToken ? { clientId, clientSecret, refreshToken } : undefined
}

function city(value) {
  const latitude = Number(value?.latitude)
  const longitude = Number(value?.longitude)
  if (!(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180)) return undefined
  return { name: text(value?.name, 20) ?? '', latitude, longitude }
}

// Returns { writes: [[domain, key, value], ...] } or { error } for a file that cannot be used.
export function planSdConfig(source) {
  let config
  try {
    config = JSON.parse(source)
  } catch {
    return { error: 'chani.json is not valid JSON' }
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) return { error: 'chani.json must be an object' }
  const writes = []
  const wifi = network(config.wifi)
  if (wifi) writes.push(['wifi', 'ssid', wifi.ssid], ['wifi', 'password', wifi.password])
  const extra = Array.isArray(config.wifiNetworks) ? config.wifiNetworks.map(network).filter(Boolean) : []
  if (extra.length) writes.push(['wifi', 'saved', JSON.stringify(extra.slice(0, MAX_NETWORKS))])
  const language = text(config.language, 8)
  if (language) writes.push(['ui', 'language', language])
  const timezone = text(config.timezone, 64)
  if (timezone) writes.push(['time', 'timezone', timezone])
  const settings = Object.fromEntries(
    Object.entries({
      apiKey: text(config.openaiApiKey, 300),
      voice: text(config.voice, 20),
      robotName: text(config.robotName, 12),
      userName: text(config.userName, 20),
      instructions: text(config.extraInstructions, 1500),
      weatherCity: city(config.weatherCity),
      webSearch: flag(config.webSearch),
      camera: flag(config.camera),
      proximity: flag(config.proximity),
      radio: flag(config.radio),
      tiltAnswer: flag(config.tiltAnswer),
      nightQuiet: flag(config.nightQuiet),
      visitorPhoto: flag(config.visitorPhoto),
      petting: flag(config.petting),
      // Bearer token for notes from the user's computer (MCP); the MOD needs 32+ characters.
      mcpToken: text(config.mcpToken, 100),
      googleCalendar: calendar(config.googleCalendar),
    }).filter(([, value]) => value !== undefined),
  )
  const encoded = JSON.stringify(settings)
  if (encoded.length > SETTINGS_MAX_BYTES) return { error: 'chani.json settings are too long' }
  if (Object.keys(settings).length) writes.push(['chani', 'settings', encoded])
  return { writes }
}
