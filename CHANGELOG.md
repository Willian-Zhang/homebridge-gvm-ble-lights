# Changelog

All notable changes to this plugin are documented here.

## 1.6.1

### Fixed

- A light could stay unreachable after macOS restarted its Bluetooth service,
  with every connect timing out until Homebridge was restarted. The macOS
  bindings of `@stoprocent/noble` keep their native handle of a light across
  such a reset, although the reset invalidates it. macOS then did connect to
  the light within a second, but the event was dropped inside the process
  (`No peripheral found` in the system log), so the plugin gave up on a working
  connection after 10s, over and over. The plugin now replaces the whole
  Bluetooth session once the adapter is back. It also does so, at most every
  5 minutes, when all connects to an advertising light time out while no other
  light is connected or connecting, in case the reset itself went unnoticed.

## 1.6.0

### Changed

- Every status report of the light is answered the way the official GVM app
  does. A capture of the app's Bluetooth traffic showed it echoing each report
  (sent about every 5s) within milliseconds, with the same values and `48`
  in place of `03`; the plugin never answered. The link stays up without it,
  so it is a precaution in case the light relies on it for something else.
  The echo is skipped while a command is on the wire, since it would carry the
  values from before that command.

### Fixed

- The light's answer to the request sent after connecting is no longer logged
  as `can't recognize state_cat 83`. That request was taken for a status
  request, but the same capture showed the light answering it with what
  appears to be its color temperature range (`20 38`, 3200K - 5600K); the
  status report only ever arrives on its own.

## 1.5.0

### Changed

- Installing and upgrading the plugin no longer compiles anything. The BLE
  library `@abandonware/noble` ships no prebuilt binaries, so every install ran
  node-gyp on its native addon (about 30s of a 40s upgrade on a Mac, needing
  Xcode command line tools), and on Linux its Bluetooth socket dependency was
  built from source as well. It has been replaced by its maintained fork
  `@stoprocent/noble`, which ships prebuilt binaries for macOS, Linux (x64, arm,
  arm64) and Windows. Device ids are unchanged, so existing accessories and
  configured `id`s keep working.

  Two behaviour differences of the new library are handled: a pending connect
  is now cancelled through its `cancelConnect` (which the old macOS bindings
  lacked), and since it emits `disconnect` for every light *before* reporting
  that the adapter went down, the rescan after a disconnect waits until the
  adapter state is known. Otherwise a scan requested from a resetting adapter
  left the plugin believing it was scanning, delaying the reconnect by up to
  5 minutes until the stale-scan watchdog stepped in.
- When Bluetooth access is denied, the log names the `node` binary that needs
  it and where to allow it, instead of "try add this app to the whitelist".
  Homebridge runs as a background service and never gets the macOS permission
  prompt, and macOS ties the permission of a binary that isn't signed by its
  developer to that exact build. Homebrew's `node` is such a binary, so a
  `brew upgrade` silently revoked the permission and the plugin only reported
  `unauthorized` after the next restart, without saying which file to allow.
  Granting it doesn't change the adapter state on its own, Homebridge has to
  be restarted.

### Added

- The channel selected on the light is logged when the light connects and
  whenever it changes. The status report carries it in the byte that was
  logged as `idonknowwhat`; the light's brightness and color temperature may
  differ after a channel change, which the log now explains. Changing the
  channel on the light drops the Bluetooth link, the plugin reconnects on its
  own about a minute later.

### Fixed

- A notification with trailing bytes after a valid frame threw an exception
  in the Bluetooth event handler: the header check only ever looked at the
  first frame and the length check was off by one, so the parser read past the
  end of the buffer. Every frame is now checked on its own, and a malformed one
  is logged and dropped.

## 1.4.2

### Fixed

- A scan that stopped producing discoveries is restarted. The plugin believed
  it was scanning for 13 hours without a single `discover` event (not even the
  light's own advertisement), while the light was not connected to the Mac at
  the OS level. `scanning` is only cleared by noble's `scanStop` event, and
  CoreBluetooth can stop scanning silently without one (observed after the Mac
  slept), so the watchdog now restarts the scan when nothing at all was
  discovered for 5 minutes while a device is still missing. This also drops
  noble's per-scan duplicate filter, which suppressed the light's advertisements
  for the rest of a scan session once they had been ignored while the handler
  was busy.

## 1.4.1

### Fixed

- The light was never found again after a connect attempt timed out on macOS,
  leaving the plugin scanning forever (`Not every device is connected, making
  sure we are scanning` / `Already scanning` every poll) until Homebridge was
  restarted or the light was power-cycled.

  The macOS bindings of `@abandonware/noble` do not implement `cancelConnect`;
  the call threw and the disconnect that should have followed was skipped. As
  CoreBluetooth never times out a pending connect on its own, it completed
  behind the plugin's back and the connected light stopped advertising.
  Failed connects now always cancel the pending OS connection, and the
  watchdog releases a peripheral that is still connected at the OS level while
  the plugin considers it idle.

## 1.4.0

### Fixed

- Brightness and color temperature were lost when HomeKit switched the light on
  (scene, automation or "turn on" with a remembered state). HomeKit writes the
  characteristics of one request separately and deliberately writes `On` last,
  assuming the accessory remembers what it received while it was off. GVM lights
  acknowledge those values but restore their own latched output while powering
  on, so everything written before the `On` was dropped and the only way to get
  the value to stick was to change it to something else and back.

  Writes are now collected for a moment and committed in an order the light
  honours: `On` first, then color temperature and brightness once the light has
  settled. Switching on always re-asserts both values, and values written while
  the light is off are re-applied on the next power-on.

### Changed

- Commands are paced instead of being pushed into a single connection interval,
  since they are written without a response and the light silently drops what it
  cannot keep up with.
- State reports coming from the light no longer overwrite a value that is still
  waiting to be written, which used to make the HomeKit slider jump back to the
  old value right after the user moved it.

### Added

- Homebridge v2 is declared as supported (`engines.homebridge`).
- `npm test` checks the order and pacing of the commands a HomeKit write
  produces, without needing a light or a Bluetooth adapter.

## Version history

- 1.3.0 fix: device stops responding after a Bluetooth adapter reset, all BLE calls are now bounded by a timeout and reconnection is watchdog-driven
- 1.2.9 fix: try fix BLE device refuse to connect 5
- 1.2.8 fix: color range restriction
- 1.2.7 fix: color space restriction
- 1.2.6 fix: color space
- 1.2.5 fix: color int type
- 1.2.4 fix: color range range
- 1.2.3 fix: color range specify
- 1.2.2 chore: more log
- 1.2.1 fix: temp range is not correct
- 1.2.0 fix: try fix brightness out of control when color temperature is out of range
- 1.1.15 fix: try fix BLE device refuse to connect 4
- 1.1.14 fix: try fix BLE device refuse to connect 3
- 1.1.13 fix: try fix BLE device refuse to connect 2
- 1.1.12 fix: fix BLE device refuse to connect
- 1.1.11 fix: a bug stops reconneceting to device after reset try 3
- 1.1.10 fix: a bug stops reconneceting to device after reset try 2
- 1.1.9 fix: a bug stops reconneceting to device after reset (Homebridge YOU SHOULD DOCUMENT LIFETIME PROPERLY!!!)
- 1.1.8 fix: stops working after 10 reconnection Homebridge limitation
- 1.1.7 fix: sometime device no response after interal state change of BLE server
