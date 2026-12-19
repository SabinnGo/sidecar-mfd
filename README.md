# Sidecar MFD

A second screen for Star Citizen. Use it on a phone or tablet next to your keyboard, or on a touchscreen plugged into the gaming PC. It shows live game state and performance, and gives you touch buttons that send game actions.

> Unofficial fan tool. Not made or endorsed by Cloud Imperium Games. Built on the Star Citizen SDK (`starcitizen-sdk-sc-5.0.4`) under the Star Citizen Developer Terms: free, non-commercial use only.

## How it works

```
 Star Citizen --gRPC (127.0.0.1:2942)--> SidecarMFD.exe on your PC --Wi-Fi--> phones and tablets
                                                     |
                                                     +--> browser and touch windows on the PC
```

* `SidecarMFD.exe` runs on the gaming PC and sits in the tray. It connects to the game's telemetry service with your passphrase and serves the Sidecar page on your local network.
* The game's own service stays on **Local Only**. Only Sidecar is reachable on your LAN, and only by devices you linked with a code.
* Your passphrase stays on the PC. It is never sent to a phone, and it is not saved to disk.
* Nothing goes to the internet.

## Setup (Windows gaming PC)

Nothing to install. You need only **`SidecarMFD.exe`**.

1. In the game: **Options > Comms, FOIP, VR & Head Tracking**, at the end of the list:
   * **Game Telemetry**: Yes
   * **Game Telemetry Actions**: Yes (for the buttons)
   * **Game Telemetry Debug Info**: Yes (for FPS, frame times, VRAM, ping, server FPS and shard)
   * Leave **Local Services Access** on **Local Only**.
2. Double-click **`SidecarMFD.exe`**. It goes to the tray (bottom right, near the clock) and opens the Sidecar page in your browser.
   * The first time, Windows SmartScreen may say "Windows protected your PC", because the file isn't signed. Click **More info > Run anyway**.
   * When Windows Firewall asks, allow it on **Private networks**, so your phone can reach it.
3. On that page, paste the passphrase: click **Game Telemetry Passphrase** in the game options to copy it. You paste it again each time you start Sidecar, because it's never saved.

To stop, right-click the tray icon and choose **Quit Sidecar MFD**. Click the tray icon to open the page again.

### Updates

Sidecar checks the [releases page](https://github.com/SabinnGo/sidecar-mfd/releases) when it starts and every 6 hours. When there's a new version, the tray shows a notice and **Settings > Updates** on the PC page shows **Update to vX**. One click downloads it, checks its SHA-256 fingerprint against GitHub's, swaps `SidecarMFD.exe`, and restarts Sidecar. Touch windows come back and phones reconnect by themselves.

* Nothing to redo: layouts, linked screens and touch window positions live in `sidecar-layout.json`, `sidecar-devices.json` and `sidecar-windows.json`, which updates don't touch.
* The previous version is kept as `SidecarMFD.old.exe`. **Go back to vX** (Settings, or the tray menu under Version) switches back, and you can switch forward again the same way.
* You can turn off automatic checks there too, and check by hand with **Check now**.
* To publish a new version: build it, then make a GitHub release tagged `vX.Y.Z` (higher than the current one) with `SidecarMFD.exe` attached.

### Link a phone or tablet

1. Put it on the same Wi-Fi as the PC and open the address shown in **Settings** on the PC page (for example `http://192.168.1.20:8090`).
2. Type the **4-digit code** shown on the PC (Settings, or the screens strip in Customise). Phones show a number keypad.

The code changes after each use and every 10 minutes. After 5 wrong codes, linking pauses for a minute. A linked device stays linked until you **Unlink** it in Customise.

### Touch windows on the PC

A touch window shows Sidecar on a screen of the gaming PC (for example a small touchscreen) **without ever taking focus from the game**, so tapping it doesn't stop your keyboard and mouse controls.

* Open one from **Settings > Open a touch window**, the **＋ Open a touch window** box in Customise, or the tray menu. Open as many as you like.
* None open by themselves the first time. Windows that were open when you quit come back at the next start, where you left them.
* Each window: **Settings** tab inside it, or the tray menu, for full screen, always on top, move to the next screen, close.
* Touch windows need Microsoft Edge WebView2, which Windows 10 and 11 normally have.

## Customise (on the PC)

* **Screens strip** (top): every screen that uses Sidecar, in its real proportions, with a small preview of what it shows: this PC's browser, each touch window, and each linked phone or tablet. Click one to edit for that screen. **Default** is what any screen shows unless you choose otherwise.
* **Modes** (under the strip): Combat, Quantum, Mining / salvage, Turret, On foot, Menu. Sidecar switches mode by itself as you play, or you can lock one from the top bar. For each mode, pick which layout the selected screen shows.
* **Canvas** (middle): the layout, at the shape of the selected screen. Drag widgets to move them, drag a widget's bottom-right corner to resize it, click one to change its settings. Phones held upright show the widgets stacked one under the other.
* **Widgets** (left): Buttons (any game actions), Power buttons, Defence, Ship, Quantum travel, Operator mode, Guns, You, Vitals, Where you are, Contract, Status, and the performance widgets: client FPS and frame times, video memory, network, game server, history graph, components and power, shard and clock, single value.
* **Game actions** (left, below the widgets): click one to add it to the selected Buttons widget, or drag it onto any Buttons widget. In a Buttons widget you can relabel, recolour, widen, reorder and remove buttons.
* **Copy for this screen** makes a separate copy of a layout for the selected screen, so you can change it without changing the others.
* **Save** sends everything to every screen. Layouts are kept in `sidecar-layout.json` and linked screens in `sidecar-devices.json`, next to `SidecarMFD.exe`. **Export** and **Import** move layouts between PCs.

Layouts from the first version of Sidecar are carried over: your button lists and hidden panels become the starting layouts.

## Other tabs

* **Contract**: the tracked contract in full, plus every contract you tracked since Sidecar started. The game only shares the contract you are tracking.
* **All actions**: every action the game currently allows, each with a button.
* **Settings**: linking code, touch windows, connection, passphrase, demo, device options.

### About the buttons

* The game decides which actions are allowed. A button the game doesn't offer shows "not offered".
* A button sends an action **only when you press it**. Nothing is ever triggered automatically from telemetry, as the SDK licence requires. There are no macros.
* The game has no power pips in its telemetry, so Sidecar shows which components are powered and gives you the power toggles the game offers (all, engines, weapons, shields).

### Try it without the game

On the PC page, **Settings > Try a demo (fake game)**. A built-in fake game cycles through on foot, flight, quantum travel, turret, mining and EVA.

## Advanced options

You don't need these. The server inside accepts them when run from source (`node bridge.js …`):

```
  --game <host:port>   Game telemetry service (default 127.0.0.1:2942)
  --port <n>           Port for the page (default 8090)
  --bind <addr>        0.0.0.0 = whole LAN (default), 127.0.0.1 = this PC only
  --data-dir <path>    Where to keep layouts and linked devices
  --mock               Start in demo mode
  --no-browser         Don't open the page on the PC at start
  --rate <hz>          Updates per second to devices (default 10)
```

## Security notes

* The page uses plain HTTP on your LAN, like the game's own service. Use it only on a network you trust (your home Wi-Fi, not public Wi-Fi).
* A linked device can see your telemetry and press the buttons. Unlink devices you no longer use (Customise > select it > Unlink).
* Device tokens are stored only as hashes. The passphrase and Customise work from the PC only.

## Files

| File | What it does |
|---|---|
| `SidecarMFD.exe` | The app: the tray app and touch windows (.NET, WebView2) with the server (Node.js) packed inside |
| `source/bridge.js` | Server: game connection, web server, linking codes, devices, WebSocket |
| `source/lib/game.js` | gRPC client: streaming, reconnects, passphrase errors, contract caching, actions |
| `source/lib/proto.js` | Loads the schemas from the SDK's `crates/sc-telemetry-proto/proto` |
| `source/lib/mock.js` | Fake game server for testing |
| `source/public/` | The page (plain HTML/CSS/JS): `core.js` state and buttons, `widgets.js` widgets, `layouts.js` default layouts, `editor.js` Customise, `app.js` tabs and connection |
| `source/host/` | The Windows tray app and touch windows (C#) |
| `source/build/build.js` | Makes `SidecarMFD.exe` (needs Node.js 22 and the .NET 8 SDK) |
| `source/test/` | `smoke.js` (frames, modes, actions) and `link.js` (codes, tokens, screens, touch windows, layouts, performance history) |

## Download

Get `SidecarMFD.exe` from the [Releases page](https://github.com/SabinnGo/sidecar-mfd/releases/latest). Double-click it, nothing to install. Each release must be tagged `vX.Y.Z` and include an asset named exactly `SidecarMFD.exe`, because the built-in updater looks for that.

## Licence

Sidecar MFD's own code is under the GPL v3 ([LICENSE](LICENSE)). The Star Citizen telemetry schemas bundled in the .exe come from the Star Citizen SDK and stay under the Star Citizen Developer Terms ([LICENSES](LICENSES/LicenseRef-StarCitizen-Developer-Terms.txt)), so the tool and anything built on it must stay free and non-commercial. See [NOTICE](NOTICE).

Unofficial and independent: not made, endorsed or supported by Roberts Space Industries or Cloud Imperium Games. Star Citizen is a trademark of Cloud Imperium Games.
