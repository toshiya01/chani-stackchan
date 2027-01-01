type Done = (error?: unknown) => void

type ServoRecoveryProps = {
  setPower: (enabled: boolean) => void
  reopenPort: () => void
  writeTorque: (torque: boolean, done: Done) => void
  setTimer: (handler: () => void, ms: number) => unknown
  log: (message: string) => void
}

const FAILURES_BEFORE_RESET = 2 // a single missed reply is common while WebRTC is busy
const POWER_OFF_MS = 1000
const SERVO_BOOT_MS = 1500

/**
 * The servos sometimes stop replying until they lose power, and powering them up puts noise on the
 * line that jams the serial port. After repeated failures this does both resets, restores torque and
 * runs the failed command again; its caller only sees a delay.
 */
export function createServoRecovery({ setPower, reopenPort, writeTorque, setTimer, log }: ServoRecoveryProps) {
  let attached = false
  let recovering = false
  let failures = 0
  let torqueOn = false

  function powerCycle(done: Done): void {
    recovering = true
    const finish: Done = (error) => {
      recovering = false
      failures = 0
      log(`servo recovery ${error == null ? 'ok' : 'failed'}`)
      done(error)
    }
    const whileAttached = (next: () => void) => () => {
      if (attached) next()
      else finish(new Error('servo detached during recovery'))
    }
    log('servo not replying; power-cycling')
    setPower(false)
    setTimer(
      whileAttached(() => {
        setPower(true)
        setTimer(
          whileAttached(() => {
            reopenPort()
            writeTorque(torqueOn, finish)
          }),
          SERVO_BOOT_MS,
        )
      }),
      POWER_OFF_MS,
    )
  }

  function run(command: (done: Done) => void, callback?: Done): void {
    command((error) => {
      if (error == null) {
        failures = 0
        callback?.()
        return
      }
      if (recovering || !attached || ++failures < FAILURES_BEFORE_RESET) {
        callback?.(error)
        return
      }
      powerCycle((recoveryError) => {
        if (recoveryError != null) callback?.(recoveryError)
        else command((retryError) => callback?.(retryError))
      })
    })
  }

  return {
    run,
    setTorque(torque: boolean, callback?: Done): void {
      torqueOn = torque
      run((done) => writeTorque(torque, done), callback)
    },
    attach(): void {
      attached = true
      setPower(true)
    },
    detach(): void {
      attached = false
      setPower(false)
    },
  }
}
