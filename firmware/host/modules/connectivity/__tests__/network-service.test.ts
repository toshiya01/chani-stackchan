import assert from 'node:assert/strict'
import { dirname, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { resetModules } from '../../testing/fakes/modules.js'
import { writeAliasPackage, writeAliasPackageSubpath } from '../../testing/node-alias-package.js'
import FakeWiFi, { getFakeWiFiInstances, resetFakeWiFi } from './fakes/ecma-wifi.js'
import NTP, { resetNTP } from './fakes/ntp.js'

/** Map Moddable bare imports to local Node test doubles. */
function installBareSpecifierPackages(): void {
  const modulesRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
  for (const name of ['network-power', 'wifi-power-policy']) {
    writeAliasPackage(modulesRoot, name, resolve(modulesRoot, `connectivity/${name}.js`))
  }
  writeAliasPackage(modulesRoot, 'modules', resolve(modulesRoot, 'testing/fakes/modules.js'), {
    hasDefaultExport: true,
  })
  writeAliasPackage(modulesRoot, 'network-state', resolve(modulesRoot, 'connectivity/network-state.js'))
  writeAliasPackage(modulesRoot, 'saved-wifi', resolve(modulesRoot, 'connectivity/saved-wifi.js'))
  writeAliasPackage(modulesRoot, 'time', resolve(modulesRoot, 'testing/fakes/time.js'), {
    hasDefaultExport: true,
  })
  writeAliasPackage(modulesRoot, 'timer', resolve(modulesRoot, 'testing/fakes/timer.js'), {
    hasDefaultExport: true,
  })
  writeAliasPackage(modulesRoot, 'ecma-wifi', resolve(modulesRoot, 'connectivity/__tests__/fakes/ecma-wifi.js'), {
    hasDefaultExport: true,
  })
  writeAliasPackageSubpath(modulesRoot, 'mc', 'config', resolve(modulesRoot, 'testing/fakes/mc-config.js'), {
    hasDefaultExport: true,
  })
}

const ntpSocket = { io: class FakeUDP {} }
const ntpDNS = { io: class FakeDNS {} }

/** Reset platform doubles and install a complete NTP provider for each test. */
async function setup(configValues: Record<string, unknown> = {}) {
  installBareSpecifierPackages()
  resetModules()
  resetFakeWiFi()
  resetNTP()
  ;(globalThis as typeof globalThis & { device: unknown }).device = {
    network: { ntp: { client: { io: NTP, servers: ['default.invalid'], socket: ntpSocket, dns: ntpDNS } } },
  }
  const [networkService, mcConfig, timer, time] = await Promise.all([
    import('../network-service.js'),
    import('../../testing/fakes/mc-config.js'),
    import('../../testing/fakes/timer.js'),
    import('../../testing/fakes/time.js'),
  ])
  mcConfig.resetConfig(configValues)
  timer.default.reset()
  time.default.reset()
  const traces: string[] = []
  ;(globalThis as typeof globalThis & { trace: (...messages: unknown[]) => void }).trace = (...messages) => {
    traces.push(messages.map(String).join(''))
  }
  return { NetworkService: networkService.NetworkService, traces, timer: timer.default, time: time.default }
}

test('NetworkService connects through ECMA-419 Wi-Fi and resolves after IP address', async () => {
  const { NetworkService } = await setup()
  let connected = false
  const service = new NetworkService({ ssid: 'stackchan-ap', password: 'secret' })

  service.connect(() => {
    connected = true
  })

  assert.deepEqual(getFakeWiFiInstances()[0]?.connectOptions, {
    SSID: 'stackchan-ap',
    password: 'secret',
    secure: true,
  })
  getFakeWiFiInstances()[0]?.emitGotIP('192.0.2.20')
  assert.equal(connected, true)
  service.close()
})

test('NetworkService synchronizes time after IP when sntp is configured', async () => {
  const { NetworkService, time } = await setup({ sntp: 'pool.ntp.org' })
  const service = new NetworkService({ ssid: 'stackchan-ap', password: 'secret' })
  const originalNow = Date.now
  Date.now = () => 0

  try {
    service.connect()
    getFakeWiFiInstances()[0]?.emitGotIP()

    assert.deepEqual(NTP.instances[0].options, { io: NTP, servers: ['pool.ntp.org'], socket: ntpSocket, dns: ntpDNS })
    NTP.instances[0].respond()
    assert.equal(time.ticks, NTP.nextTime / 1000)
    assert.equal(NTP.instances[0].closed, true)
    service.close()
  } finally {
    Date.now = originalNow
  }
})

test('NetworkService scanAndConnect connects when the target access point is found', async () => {
  const { NetworkService } = await setup()
  FakeWiFi.scanResults = [{ ssid: 'other-ap' }, { ssid: 'stackchan-ap' }]
  let connected = false
  const service = new NetworkService({ ssid: 'stackchan-ap', password: 'secret' })

  service.scanAndConnect(() => {
    connected = true
  })
  getFakeWiFiInstances()[0]?.emitGotIP()

  assert.equal(connected, true)
  assert.equal(getFakeWiFiInstances()[0]?.connectOptions?.SSID, 'stackchan-ap')
  service.close()
})

test('NetworkService scanAndConnect reports scan exhaustion when the target access point is not found', async () => {
  const { NetworkService } = await setup()
  FakeWiFi.scanResults = [{ ssid: 'other-ap' }]
  let failureReason = ''
  const service = new NetworkService({ ssid: 'stackchan-ap', password: 'secret' })

  service.scanAndConnect(undefined, (reason) => {
    failureReason = reason ?? ''
  })

  assert.equal(failureReason, 'Access point "stackchan-ap" not found')
  assert.equal(getFakeWiFiInstances()[0]?.connectOptions, undefined)
  service.close()
})

test('NetworkService scanAndConnect falls back to the strongest saved network when the main one is out of range', async () => {
  const { NetworkService } = await setup()
  FakeWiFi.scanResults = [
    { ssid: 'cafe', rssi: -70 },
    { ssid: 'hotspot', rssi: -40 },
  ]
  const joined: string[] = []
  const service = new NetworkService({
    ssid: 'home',
    password: 'secret',
    networks: [
      { ssid: 'cafe', password: 'latte' },
      { ssid: 'hotspot', password: 'phone' },
    ],
    onJoined: (ssid) => joined.push(ssid),
  })

  service.scanAndConnect()
  getFakeWiFiInstances()[0]?.emitGotIP()

  assert.deepEqual(getFakeWiFiInstances()[0]?.connectOptions, { SSID: 'hotspot', password: 'phone', secure: true })
  assert.deepEqual(joined, ['hotspot'])
  assert.equal(service.matchesCredentials({ ssid: 'home', password: 'secret' }), true)
  service.close()
})

test('NetworkService scanAndConnect joins the strongest known network even when the main one is in range', async () => {
  const { NetworkService } = await setup()
  FakeWiFi.scanResults = [
    { ssid: 'home', rssi: -82 },
    { ssid: 'hotspot', rssi: -40 },
  ]
  const trying: string[] = []
  const service = new NetworkService({
    ssid: 'home',
    password: 'secret',
    networks: [{ ssid: 'hotspot', password: 'phone' }],
    onTrying: (ssid) => trying.push(ssid),
  })

  service.scanAndConnect()

  assert.deepEqual(getFakeWiFiInstances()[0]?.connectOptions, { SSID: 'hotspot', password: 'phone', secure: true })
  assert.deepEqual(trying, ['hotspot'])
  service.close()
})

test('NetworkService scanAndConnect tries a network that just failed after the others', async () => {
  const { NetworkService } = await setup()
  FakeWiFi.scanResults = [
    { ssid: 'home', rssi: -82 },
    { ssid: 'hotspot', rssi: -40 },
  ]
  const service = new NetworkService({
    ssid: 'home',
    password: 'secret',
    networks: [{ ssid: 'hotspot', password: 'phone' }],
    avoid: ['hotspot'],
  })

  service.scanAndConnect()

  assert.deepEqual(getFakeWiFiInstances()[0]?.connectOptions, { SSID: 'home', password: 'secret', secure: true })
  service.close()
})

for (const end of ['close', 'timeout', 'disconnect', 'error'] as const) {
  test(`NetworkService cancels NTP on ${end} and ignores its late reply`, async () => {
    const { NetworkService, time, timer } = await setup({ sntp: 'pool.ntp.org' })
    const service = new NetworkService({ ssid: 'ap', connectionTimeoutMs: 50 })
    const now = Date.now
    Date.now = () => 0
    let connected = 0
    try {
      service.connect(() => connected++)
      getFakeWiFiInstances()[0].emitGotIP()
      const ntp = NTP.instances[0]
      if (end === 'close') service.close()
      else if (end === 'timeout') timer.advance(50)
      else if (end === 'error') ntp.respond(new Error('NTP failed'))
      else getFakeWiFiInstances()[0].emitDisconnected()
      assert.equal(ntp.closed, true)
      const previousTime = time.ticks
      ntp.respond()
      assert.equal(time.ticks, previousTime)
      assert.equal(connected, 0)
    } finally {
      Date.now = now
      service.close()
    }
  })
}

test('NetworkService scans for, joins and reports an open network', async () => {
  const { NetworkService } = await setup()
  FakeWiFi.scanResults = [{ ssid: 'cafe', rssi: -50 }]
  const joined: string[][] = []
  const service = new NetworkService({
    ssid: 'cafe',
    password: '',
    onJoined: (ssid, password) => joined.push([ssid, password]),
  })

  service.scanAndConnect()
  getFakeWiFiInstances()[0]?.emitGotIP()

  assert.deepEqual(getFakeWiFiInstances()[0]?.connectOptions, { SSID: 'cafe' })
  assert.deepEqual(joined, [['cafe', '']])
  service.close()
})
