# Link resilience — why the 4WD4M link drops and what the app does about it

The car and the app talk over three local links: classic Bluetooth (SPP), BLE
(registered, waiting on firmware), and the car's Wi-Fi WebSocket. This note is
about the drop behaviour — the field report "it works, but resets or aborts
sometimes" — and where to look when it happens again.

## What can break a working link

| Cause                                        | Where it shows                      | What the app does                                            |
| -------------------------------------------- | ----------------------------------- | ------------------------------------------------------------ |
| Phone leaves the car's AP / router           | `socket.onclose`, code 1006         | Announces the drop, raises the reconnect dialog naming Wi-Fi |
| Car reboots (brownout, watchdog)             | Socket closes, car re-advertises    | Same dialog; no auto-redial (owner decision U-120)           |
| ESP32 heap exhausted by WebSocket handshakes | Closes right after connect          | Connection churn is now impossible — see below               |
| App backgrounded                             | Android kills the socket            | Dialog on return, user reconnects                            |
| Signal/hold loss                             | Car's own 2 s failsafe stops motors | App shows "car silent" after 8 s without a frame             |

## The churn fix (U-LINK1, 2026-11-09)

`wifiService` is a singleton shared by both hub instances (the Control Panel and
the Remote window), and the reconnect dialog can fire while an attempt is
already running. `connect()` used to close any existing socket and dial again —
including a socket still in `CONNECTING` — so a second caller tore down a
healthy handshake and started another. Every collision cost the car a full
WebSocket handshake, and the 4WD4M firmware documents free heap collapsing to
~15 KB in exactly that window, which is when a "working" link dies.

`connect()` now joins an in-flight dial to the same car instead of restarting
it (`src/services/wifiService.ts`). A dial to a _different_ URL still replaces
the old socket, and after a timeout the socket is nulled, so an explicit retry
still dials fresh. Pinned by `wifiService.test.ts`.

## Reading a drop after the fact

Unexpected Wi-Fi drops are written to `app_logs` (`scope = link/wifi`) with the
socket's own closing facts:

```json
{
  "code": 1006,
  "reason": "abnormal",
  "wasClean": false,
  "uptimeMs": 4210,
  "frames": 2
}
```

Read them in the admin **Logs → Fleet diagnostics** panel. How to interpret:

- **`uptimeMs` < 2 s, `frames` 0** — the handshake itself failed: wrong IP, car
  not on that network, or the car's web layer is down. Not a mid-session reset.
- **`uptimeMs` seconds–minutes, `frames` > 0, code 1006** — the link was real and
  then died: power, range, or the car rebooted.
- **code 1000 / `wasClean: true` without user action** — the car closed on
  purpose (mode/transport switch, web page toggle).

Manual disconnects and connect timeouts are deliberately not logged: they carry
no information about the car.

## The reset nobody told the phone about (2026-12-13)

Owner report: *"the reset car is not acknowledged by the app, but the car
restarts."* Root cause on the phone side: a brownout reset tears the car's TCP
stack down **without sending a close**, so no `onclose` ever fires. The app kept
`wifiConnected` true over a dead socket, and every control press vanished.

The 8 s silence rule (`carSilence.ts`, U-121) already noticed a car that stops
sending STATE, but it only disabled the deck and showed a banner. It now also
recovers the link:

1. The silence tick sees no STATE frame for `CAR_SILENT_MS` (8 s).
2. ONE `GET http://<current-car-host>:80/status` probe decides the truth.
   A parked WebSocket (the car's own BT/heap parking) still answers HTTP, so it
   is NOT a drop: the silence clock is re-armed and nothing is shown.
3. Only when `/status` also fails does the app close the socket, clear the
   verified link, and raise the existing Reconnect dialog (method: Wi-Fi). The
   drop is written to `app_logs` as `Wi-Fi link lost (car stopped answering)`.

One dialog per link session (`silenceDropRef`). Reconnect then runs the normal
`handleWifiConnect` route, which already sweeps the phone's subnet when the
remembered address is stale — so a car that moved to another router is found
after the same tap.

## Connect did nothing on the home router (2026-12-13)

Owner report: *"nothing happens and the connect button is disabled too"* while
the phone and car were both on the home router. Two causes:

1. `connectWifi` refused to act at all when `resolveDial()` returned null
   ("The car has not reported an address yet"), so no search ever ran. Connect
   now always runs, and the address step is the hub's job.
2. The stored address was still the car-hotspot constant
   (`ws://192.168.245.1:81`). From the home router that address can never
   answer, so the dial burned its whole timeout before any search began.
   `handleWifiConnect` now sees that combination (AP constant + a phone that is
   not on a car-hotspot subnet) and runs `findCarForUser()` FIRST: the
   remembered lease, then a bounded sweep of the phone's own `/24`.

The busy state is what greys the button, so a shorter path to the answer also
removes the "button is disabled" look.

## The reconnect card says what dropped (2026-12-13)

Owner: *"the reconnecting screen should show the proper data about which method
and networks to connect and then only confirm, not just show the same reconnect
message for every connection break or off."*

`linkPrompt.ts` now takes `network` and `address` and quotes them on the card
only when the car reported them: `Last link: network nijandangal_2.4,
address 192.168.1.47.` A reset and a plain drop keep separate sentences, and a
car that never reported a network produces no `Last link:` claim at all.
Pinned by `reconnectPrompt.test.ts`.
