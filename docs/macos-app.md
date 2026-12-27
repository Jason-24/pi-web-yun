# PI-YUN for Mac

PI-YUN.app starts the PI-YUN server and opens PI-YUN in your browser.

[简体中文](./macos-app.zh-CN.md)

## Install

1. Use a local build from `packaging/macos/out/PI-YUN-macos-<arch>.zip`, or download the matching zip when available in the latest release.
   - [Apple silicon (M1 and later)](https://github.com/Jason-24/pi-web-yun/releases/latest/download/PI-YUN-macos-arm64.zip)
   - [Intel](https://github.com/Jason-24/pi-web-yun/releases/latest/download/PI-YUN-macos-x64.zip)

   Not sure which? Apple menu → About This Mac: **Chip** means Apple silicon, **Processor** means Intel.
2. Open the zip and drag **PI-YUN** into **Applications**.
3. Open PI-YUN from Applications.

The app needs macOS 13.5 or later.

## The First Launch

The app is not notarized by Apple, so macOS stops the first launch with a message that Apple could not verify PI-YUN. This happens once:

1. Click **Done** in that message.
2. Open **System Settings → Privacy & Security** and scroll to **Security**. Next to the line about PI-YUN, click **Open Anyway**.
3. Click **Open Anyway** again in the next message and enter your password.

The button appears for about an hour after the blocked launch; if it is gone, open PI-YUN again and repeat. Updates from the app itself skip this step.

If macOS says PI-YUN **is damaged**, the download is incomplete. Download it again.

## Using It

- PI-YUN opens in your default browser. The first start takes up to half a minute, the next ones about a second.
- The app has no window and no Dock icon. It lives in the menu bar as **Y**: Open PI-YUN, Show Server Log, Port, Start at Login, the version, Check for Updates, Quit PI-YUN. If you installed PI-YUN as an app from the browser (PWA), that is the one PI-YUN icon in the Dock.
- Open PI-YUN.app again while it runs and it opens the page. This also works when the menu bar hides the Y.
- Quit from the Y menu stops the server.
- If its port is already taken, most often by a PI-YUN started with `npx` or `pi-yun`, the app offers to open what runs there or to use another port.
- **Port: 30141…** in the Y menu changes the port. PI-YUN restarts at the new address; bookmarks, an installed web app (PWA) and what the browser keeps for PI-YUN, such as the theme, stay with the old one.
- **Start at Login** in the Y menu starts PI-YUN each time you log in, without opening the page: choose Open PI-YUN in the Y menu when you need it. macOS lists it under System Settings → General → Login Items, where you can turn it off too. After a restart, PI-YUN answers only once you have logged in.
- Menus follow the macOS language: English, Simplified and Traditional Chinese, Korean and Russian.

PI-YUN.app reads and writes the same `~/.pi/agent` as the `pi` CLI and the npm version of PI-YUN: sessions, settings, models and plugins are shared.

Commands the agent and the terminal run see the same environment as a shell in Terminal: the `PATH` and variables your `~/.zprofile` and `~/.zshrc` set, so tools from Homebrew, nvm or conda and API keys you export there work. The app reads them when the server starts: after editing those files, quit PI-YUN from the Y menu and open it again. The app's own Node.js comes last in that `PATH`: a Node.js you installed stays the one your projects use.

## Connect an Android Phone

In the **Y** menu, turn on **Phone Access from Anywhere (Beta)** and set a password. After PI-YUN restarts, scan the pairing code with PI-YUN for Android. You can reopen the page with **Connect a Phone…**. You can leave LAN access off.

## Access from Other Devices

To use PI-YUN from a phone or tablet on the same Wi-Fi, choose **Allow Access from Other Devices** in the Y menu and set a password of at least 8 characters. PI-YUN restarts listening on the network; the Y menu then copies its address (`http://<this Mac's address>:<port>`) and changes the password. Every browser signs in once with it, this Mac's included. Choose the item again to turn it off.

Anyone on that network who has the password can run commands on this Mac, and the connection is not encrypted: turn it on only on a network you trust, and use a trusted VPN to reach PI-YUN from elsewhere. A sleeping Mac does not answer. The password is kept in `~/Library/Application Support/PI-YUN/remote-access-password`, readable by your user only.

## Updates

When a new version is released, a red dot appears on the Y in the menu bar, and **Check for Updates…** in the Y menu becomes **Update to <version>…**. The dot goes once you open the menu; the item stays until you update. Updating downloads the new app, checks it, restarts PI-YUN (running sessions stop) and keeps the pages you have open. The app must be in a folder you can write to, such as Applications: one opened straight from Downloads cannot replace itself, and says so.

PI-YUN looks for a new version when it starts and once a day; **Check for Updates…** looks right away. The version above it opens the [releases page](https://github.com/Jason-24/pi-web-yun/releases), with what changed in each version.

## Files

| Path | What |
| --- | --- |
| `/Applications/PI-YUN.app` | The app |
| `~/Library/Caches/PI-YUN/runtime/` | The server's copy of Node.js and PI-YUN, made at the first start of each version. A cache: Time Machine skips it, and the app makes it again if it is gone |
| `~/Library/Application Support/PI-YUN/` | The password for other devices, when you set one |
| `~/Library/Application Support/PI-YUN/remote-access-password` | The password for other devices, when you set one |
| `~/Library/Logs/PI-YUN/server.log` | The last run's server log (Y → Show Server Log) |
| `~/.pi/agent/` | pi's data, shared with the CLI |

To uninstall, quit PI-YUN and move the app to the Trash. What stays is small, apart from the runtime copy, a cache that cache cleaners remove too; to remove everything, also delete `~/Library/Caches/PI-YUN`, `~/Library/Application Support/PI-YUN` and `~/Library/Logs/PI-YUN`. Leave `~/.pi/agent` unless you want to remove pi's data too.

## Building It

`packaging/macos/build-app.sh` builds the app and its zip; `.github/workflows/macos-app.yml` runs it for each release. See the script's header for its options.
