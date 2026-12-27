# PI-YUN for Windows

PI-YUN for Windows includes Node.js and opens a dedicated WebView2 window. If the WebView2 Runtime is missing or fails to initialize, PI-YUN opens in your default browser.

[简体中文](./windows-app.zh-CN.md)

## Install

1. Use a local build from `packaging/windows/out/PI-YUN-windows-<arch>.zip`, or download the matching zip when available in the latest release.
   - [x64 (most PCs)](https://github.com/Jason-24/pi-web-yun/releases/latest/download/PI-YUN-windows-x64.zip)
   - [Arm64 (Snapdragon and other Arm PCs)](https://github.com/Jason-24/pi-web-yun/releases/latest/download/PI-YUN-windows-arm64.zip)

   Not sure which? Settings → System → About: **System type** says x64 or ARM.
2. Right-click the zip → **Extract All…**, and extract it to a folder you keep, such as your user folder. Not Program Files: PI-YUN writes inside its own folder. The zip holds thousands of small files, which Windows' own extractor takes minutes over; [7-Zip](https://www.7-zip.org/), if you have it, is much faster.
3. Open the **PI-YUN** folder and run **PI-YUN.exe**. To start it from the Start menu, right-click it → **Pin to Start**.

It needs Windows 10 or 11.

## The First Launch

The app is not signed with a Windows code-signing certificate, so Microsoft Defender SmartScreen may stop the first launch with "Windows protected your PC". Click **More info**, then **Run anyway**. This happens once.

## Shell Commands

pi runs commands through Bash, which Windows does not have. Either install [Git for Windows](https://git-scm.com/download/win), which brings Git Bash, or turn on **Use PowerShell instead of Bash** in PI-YUN's Settings → General.

## Using It

- Closing the window hides PI-YUN in the system tray and keeps the server running. Click the tray icon or run **PI-YUN.exe** again to restore the window.
- Right-click the tray icon to open PI-YUN in your default browser, view the server log or choose **Quit PI-YUN** to stop the server. Ending PI-YUN.exe in Task Manager also stops its server.
- Set `PI_WEB_NO_OPEN=1` before starting PI-YUN to run the server with only the tray icon.
- If its port is already taken, most often by a PI-YUN started with `npx` or `pi-yun`, the app offers to open what runs there or to use another port.
- **Port: 30141…** in the tray icon's menu changes the port. PI-YUN restarts at the new address; bookmarks, an installed web app (PWA) and what the browser keeps for PI-YUN, such as the theme, stay with the old one.
- **Start at Login** in the tray icon's menu starts PI-YUN each time you sign in to Windows, with the window hidden. Click the icon to open it. Task Manager lists it under Startup apps, where you can turn it off too. After a restart, PI-YUN answers only once you have signed in.
- Menus follow the Windows display language: English, Simplified and Traditional Chinese, Korean and Russian.

PI-YUN for Windows reads and writes the same `%USERPROFILE%\.pi\agent` as the `pi` CLI and the npm version of PI-YUN: sessions, settings, models and plugins are shared. The app's own Node.js comes last in the `PATH` its commands see: a Node.js you installed stays the one your projects use.

## Connect an Android Phone

Right-click the tray icon, turn on **Phone Access from Anywhere (Beta)** and set a password. After PI-YUN restarts, scan the pairing code with PI-YUN for Android. You can reopen the page with **Connect a Phone…**. You can leave LAN access off.

## Access from Other Devices

To use PI-YUN from a phone or tablet on the same Wi-Fi, choose **Allow Access from Other Devices** in the tray icon's menu and set a password of at least 8 characters. PI-YUN restarts listening on the network; the menu then copies its address (`http://<this PC's address>:<port>`) and changes the password. Sign in once in the desktop window and separately in each browser. Choose the item again to turn it off. The first time, Windows Defender Firewall asks whether node.exe may accept connections: allow it on private networks.

Anyone on that network who has the password can run commands on this PC, and the connection is not encrypted: turn it on only on a network you trust, and use a trusted VPN to reach PI-YUN from elsewhere. A sleeping PC does not answer. The password is kept encrypted for your Windows account in `%LOCALAPPDATA%\PI-YUN\remote-access-password`.

## Updates

When a new version is released, a red dot appears on the tray icon, and **Check for Updates…** in its menu becomes **Download PI-YUN <version>…**. The dot goes once you open the menu; the item stays until you update. Downloading opens the new zip in your browser. Then quit PI-YUN and extract the zip over your PI-YUN folder: Windows keeps a running app's files locked, so the app does not replace itself.

PI-YUN looks for a new version when it starts and once a day; **Check for Updates…** looks right away. The version above it opens the [releases page](https://github.com/Jason-24/pi-web-yun/releases), with what changed in each version.

## Files

| Path | What |
| --- | --- |
| The `PI-YUN` folder you extracted | The app and its bundled Node.js |
| `%LOCALAPPDATA%\PI-YUN\WebView2` | Window cookies and local preferences, separate from your default browser |
| `%LOCALAPPDATA%\PI-YUN\remote-access-password` | The password for other devices, encrypted, when you set one |
| `HKEY_CURRENT_USER\Software\PI-YUN` | The app's switches |
| `%LOCALAPPDATA%\PI-YUN\Logs\server.log` | Server log (tray icon → Show Server Log). A custom port uses `server-<port>.log`. |
| `%USERPROFILE%\.pi\agent\` | pi's data, shared with the CLI |

To uninstall, turn off **Start at Login** if you use it, then quit PI-YUN and delete the `PI-YUN` folder (Shift+Delete skips the Recycle Bin and is much faster for its thousands of files), `%LOCALAPPDATA%\PI-YUN` and the registry key `HKEY_CURRENT_USER\Software\PI-YUN`. Leave `%USERPROFILE%\.pi\agent` unless you want to remove pi's data too.

## Building It

`packaging/windows/build-app.sh` builds the zip. The launcher requires the .NET SDK and the phone access library requires the Visual Studio C++ tools. The Windows App workflow tests startup and phone access on each release. See the script's header for its options.
