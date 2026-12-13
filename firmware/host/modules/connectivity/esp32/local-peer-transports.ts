import createBLELocalPeerRadio from 'ble-local-peer-radio'
import createESPNowLocalPeerRadio, { getLocalPeerId } from 'local-peer-radio'
import type { LocalPeerRadioRegistry } from 'local-peer-radio-types'

const localPeerRadioRegistry: LocalPeerRadioRegistry = {
  defaultTransport: 'espnow',
  // The radio's own address: the util mac-address module can resolve to a stub on this platform.
  localId: getLocalPeerId,
  factories: {
    espnow: createESPNowLocalPeerRadio,
    ble: createBLELocalPeerRadio,
  },
}

export default localPeerRadioRegistry
