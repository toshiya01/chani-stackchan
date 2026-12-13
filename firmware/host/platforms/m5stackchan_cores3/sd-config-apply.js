// Reads chani.json from the SD card at boot and stores what it holds. Only key
// names and counts are logged; values (the OpenAI key, Wi-Fi passwords) never are.
import Preference from 'preference'
import { planSdConfig, SD_CONFIG_FILE, SD_CONFIG_MAX_BYTES } from 'stackchan-sd-config-plan'
import SDCard from 'stackchan-sdcard'

export default function applySdConfig() {
  let bytes
  try {
    bytes = SDCard.readTopLevelFile(SD_CONFIG_FILE, SD_CONFIG_MAX_BYTES)
  } catch (error) {
    trace(`[sd-config] card not read: ${error?.message ?? error}\n`)
    return 0
  }
  if (!bytes) return 0
  const plan = planSdConfig(String.fromArrayBuffer(bytes))
  if (plan.error) {
    trace(`[sd-config] ${plan.error}\n`)
    return 0
  }
  let changed = 0
  for (const [domain, key, value] of plan.writes) {
    if (Preference.get(domain, key) === value) continue
    Preference.set(domain, key, value)
    changed++
    trace(`[sd-config] stored ${domain}.${key}\n`)
  }
  trace(`[sd-config] ${SD_CONFIG_FILE} read, ${changed} changed\n`)
  return changed
}
