export type RawWiFiScanResult = {
  ssid?: string
  SSID?: string
  rssi?: number
  RSSI?: number
  /** ECMA-419 security name; 'none' is an open network. */
  security?: string
}

export type ScanWiFiNetworksOptions = {
  onFound?: (item: RawWiFiScanResult) => void
  onComplete?: () => void
  onError?: (message?: string) => void
}

export type WiFiScanSession = {
  close(): void
}
