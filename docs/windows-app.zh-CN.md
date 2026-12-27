# Windows 版 PI-YUN

Windows 版 PI-YUN 自带 Node.js，启动后会打开独立的 WebView2 窗口。若系统缺少 WebView2 运行时或初始化失败，PI-YUN 会改用默认浏览器。

[English](./windows-app.md)

## 安装

1. 使用本地构建的 `packaging/windows/out/PI-YUN-windows-<架构>.zip`。如果最新正式版已附带桌面包，也可以直接下载。
   - [x64（大多数电脑）](https://github.com/Jason-24/pi-web-yun/releases/latest/download/PI-YUN-windows-x64.zip)
   - [Arm64（骁龙等 Arm 电脑）](https://github.com/Jason-24/pi-web-yun/releases/latest/download/PI-YUN-windows-arm64.zip)

   不确定是哪种？打开 设置 → 系统 → 系统信息：**系统类型**会写明 x64 或 ARM。
2. 右键点击 zip → **全部解压缩…**，解压到一个长期保留的文件夹，例如你的用户文件夹。不要放在 Program Files 下：PI-YUN 需要在自己的文件夹里写入文件。zip 里有几千个小文件，Windows 自带的解压要花几分钟；装了 [7-Zip](https://www.7-zip.org/) 的话用它解压会快很多。
3. 打开 **PI-YUN** 文件夹，运行 **PI-YUN.exe**。想从开始菜单启动，可以右键点击它 → **固定到“开始”屏幕**。

需要 Windows 10 或 11。

## 第一次打开

这个应用没有使用 Windows 代码签名证书签名，所以第一次打开时，Microsoft Defender SmartScreen 可能会提示“Windows 已保护你的电脑”。点**更多信息**，再点**仍要运行**。只需要一次。

## Shell 命令

pi 通过 Bash 执行命令，而 Windows 自带的系统里没有 Bash。可以安装 [Git for Windows](https://git-scm.com/download/win)（它带有 Git Bash），或者在 PI-YUN 的 设置 → 常规 中打开**使用 PowerShell 替代 Bash**。

## 使用

- 关闭窗口后，PI-YUN 会隐藏到系统托盘，服务继续运行。单击托盘图标或再次运行 **PI-YUN.exe** 即可恢复窗口。
- 右键点击托盘图标，可以在默认浏览器中打开 PI-YUN、查看服务器日志，或选择 **退出 PI-YUN** 停止服务。在任务管理器中结束 PI-YUN.exe 也会停止它启动的服务。
- 启动前设置 `PI_WEB_NO_OPEN=1`，即可只启动托盘服务。
- 如果端口已被占用（多半是用 `npx` 或 `pi-yun` 启动的 PI-YUN），应用会提示你打开正在那里运行的 PI-YUN，或换一个端口。
- 托盘图标菜单里的**端口：30141…**可以更改端口。PI-YUN 会以新地址重启；书签、已安装的网页应用（PWA）以及浏览器为 PI-YUN 保存的内容（例如主题）都属于旧地址，不会带过来。
- 在托盘图标的菜单里勾选**登录时启动**，每次登录 Windows 后 PI-YUN 会自动启动，并隐藏窗口。单击图标即可打开窗口。任务管理器的“启动应用”里会列出它，在那里也可以关闭。电脑重启后，要等你登录，PI-YUN 才能访问。
- 菜单语言跟随 Windows 的显示语言：英文、简体中文、繁体中文、韩文和俄文。

Windows 版 PI-YUN 读写的 `%USERPROFILE%\.pi\agent` 和 `pi` 命令行、npm 版 PI-YUN 是同一个：会话、设置、模型和插件都是共用的。应用自带的 Node.js 排在命令所用 `PATH` 的最后：你自己装的 Node.js 仍然是你的项目使用的那个。

## 连接安卓手机

右键点击托盘图标，开启**手机远程访问（测试版）**并设置密码。服务重启后，用 [PI-YUN 安卓版](../packaging/android/README.md) 扫描配对页的二维码。仅使用此功能时，无需开启局域网访问。以后可以选择**连接手机…**重新打开配对页。

## 从其他设备访问

想在同一 Wi-Fi 下用手机或平板使用 PI-YUN，就在托盘图标的菜单中选择**允许其他设备访问**，并设置一个至少 8 个字符的密码。PI-YUN 会重启并开始在网络上监听；之后可以在菜单里复制访问地址（`http://<这台电脑的地址>:<端口>`），或者更改密码。独立窗口和每个浏览器都需要分别用这个密码登录一次。再次选择该项即可关闭。第一次开启时，Windows Defender 防火墙会询问是否允许 node.exe 接受连接：在专用网络上允许即可。

同一网络中知道密码的人可以在这台电脑上执行命令，而且连接不加密：只在你信任的网络中开启，要从其他地方访问请使用可信的 VPN。电脑睡眠时无法访问。密码加密保存在 `%LOCALAPPDATA%\PI-YUN\remote-access-password`，只有你的 Windows 账户可以解开。

## 更新

有新版本发布时，托盘图标上会出现一个红点，菜单里的**检查更新…**会变成**下载 PI-YUN <版本>…**。打开一次菜单红点就会消失，这一项会一直留到你更新为止。选择下载会在浏览器中下载新的 zip。然后退出 PI-YUN，把 zip 解压覆盖到原来的 PI-YUN 文件夹：Windows 会锁住正在运行的程序的文件，所以应用不会自己替换自己。

PI-YUN 启动时会检查一次新版本，之后每天检查一次；想马上检查，就选**检查更新…**。它上面的版本号会打开[发布页面](https://github.com/Jason-24/pi-web-yun/releases)，可以查看每个版本的更新内容。

## 文件

| 路径 | 内容 |
| --- | --- |
| 你解压出来的 `PI-YUN` 文件夹 | 应用和自带的 Node.js |
| `%LOCALAPPDATA%\PI-YUN\WebView2` | 独立窗口的 Cookie 和本地偏好设置，与默认浏览器分开保存 |
| `%LOCALAPPDATA%\PI-YUN\remote-access-password` | 其他设备访问用的密码（加密保存，设置过才有） |
| `HKEY_CURRENT_USER\Software\PI-YUN` | 应用的开关设置 |
| `%LOCALAPPDATA%\PI-YUN\Logs\server.log` | 服务器日志（托盘图标 → 显示服务器日志）。自定义端口的日志名为 `server-<端口>.log`。 |
| `%USERPROFILE%\.pi\agent\` | pi 的数据，与命令行共用 |

卸载：如果开启了**登录时启动**，先把它关掉；然后退出 PI-YUN，删除 `PI-YUN` 文件夹（用 Shift+Delete 跳过回收站，删除几千个文件会快很多）、`%LOCALAPPDATA%\PI-YUN` 和注册表项 `HKEY_CURRENT_USER\Software\PI-YUN`。除非也想删除 pi 的数据，否则保留 `%USERPROFILE%\.pi\agent`。

## 构建

`packaging/windows/build-app.sh` 构建 zip。启动器需要 .NET SDK，手机远程访问所需的 `packet.dll` 需要 Visual Studio C++ 工具。`.github/workflows/windows-app.yml` 在每次发布时运行脚本并测试启动和手机连接。可用选项见脚本开头的说明。
