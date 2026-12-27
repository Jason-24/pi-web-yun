# Mac 版 PI-YUN

PI-YUN.app 会启动 PI-YUN 服务，并在浏览器中打开 PI-YUN。

[English](./macos-app.md)

## 安装

1. 使用本地构建的 `packaging/macos/out/PI-YUN-macos-<架构>.zip`。如果最新正式版已附带桌面包，也可以直接下载。
   - [Apple 芯片（M1 及更新）](https://github.com/Jason-24/pi-web-yun/releases/latest/download/PI-YUN-macos-arm64.zip)
   - [Intel](https://github.com/Jason-24/pi-web-yun/releases/latest/download/PI-YUN-macos-x64.zip)

   不确定是哪种？打开苹果菜单 → 关于本机：显示**芯片**的是 Apple 芯片，显示**处理器**的是 Intel。
2. 打开 zip，把 **PI-YUN** 拖到**应用程序**文件夹。
3. 从“应用程序”中打开 PI-YUN。

需要 macOS 13.5 或更新版本。

## 第一次打开

这个 App 没有经过 Apple 公证，所以第一次打开时 macOS 会拦下来，提示 Apple 无法验证 PI-YUN。只需要处理一次：

1. 在提示框中点**完成**。
2. 打开**系统设置 → 隐私与安全性**，滚动到**安全性**，在关于 PI-YUN 的那一行旁边点**仍要打开**。
3. 在接下来的提示框中再点**仍要打开**，并输入密码。

这个按钮在被拦下后大约一小时内有效；如果找不到了，再打开一次 PI-YUN，重复以上步骤。之后通过 App 自身更新时不会再出现这一步。

如果 macOS 提示 PI-YUN **已损坏**，说明下载不完整，请重新下载。

## 使用

- PI-YUN 会在默认浏览器中打开。第一次启动最多需要半分钟，之后大约一秒。
- 这个 App 没有窗口，也不在 Dock 中显示，它在菜单栏里显示为 **Y**：打开 PI-YUN、显示服务器日志、端口、登录时启动、版本号、检查更新、退出 PI-YUN。如果你在浏览器中把 PI-YUN 安装成了应用（PWA），Dock 里就只有那一个 PI-YUN 图标。
- PI-YUN 运行时再次打开 PI-YUN.app，会打开页面。菜单栏把 Y 收起来时也可以这样回到 PI-YUN。
- 从 Y 菜单退出会同时停止服务。
- 如果端口已被占用（多半是用 `npx` 或 `pi-yun` 启动的 PI-YUN），App 会提示你打开正在那里运行的 PI-YUN，或换一个端口。
- Y 菜单里的**端口：30141…**可以更改端口。PI-YUN 会以新地址重启；书签、已安装的网页应用（PWA）以及浏览器为 PI-YUN 保存的内容（例如主题）都属于旧地址，不会带过来。
- 在 Y 菜单里勾选**登录时启动**，每次登录后 PI-YUN 会自动启动，但不打开页面：需要时在 Y 菜单中选择“打开 PI-YUN”。macOS 会把它列在 系统设置 → 通用 → 登录项 中，在那里也可以关闭。电脑重启后，要等你登录，PI-YUN 才能访问。
- 菜单语言跟随 macOS：英文、简体中文、繁体中文、韩文和俄文。

PI-YUN.app 读写的 `~/.pi/agent` 和 `pi` 命令行、npm 版 PI-YUN 是同一个：会话、设置、模型和插件都是共用的。

Agent 和终端运行的命令使用与“终端”App 里的 shell 相同的环境：`~/.zprofile` 和 `~/.zshrc` 设置的 `PATH` 和变量都在，所以 Homebrew、nvm、conda 装的工具和你在那里 export 的 API key 都能用。App 在服务启动时读取它们：改了这些文件后，从 Y 菜单退出 PI-YUN 再重新打开。App 自带的 Node.js 排在这个 `PATH` 的最后：你自己装的 Node.js 仍然是你的项目使用的那个。

## 连接安卓手机

在菜单栏的 **Y** 菜单中开启**手机远程访问（测试版）**并设置密码。服务重启后，用 [PI-YUN 安卓版](../packaging/android/README.md) 扫描配对页的二维码。仅使用此功能时，无需开启局域网访问。以后可以选择**连接手机…**重新打开配对页。

## 从其他设备访问

想在同一 Wi-Fi 下用手机或平板使用 PI-YUN，就在 Y 菜单中选择**允许其他设备访问**，并设置一个至少 8 个字符的密码。PI-YUN 会重启并开始在网络上监听；之后可以在 Y 菜单里复制访问地址（`http://<这台 Mac 的地址>:<端口>`），或者更改密码。所有浏览器（包括这台 Mac 上的）都需要用这个密码登录一次。再次选择该项即可关闭。

同一网络中知道密码的人可以在这台 Mac 上执行命令，而且连接不加密：只在你信任的网络中开启，要从其他地方访问请使用可信的 VPN。Mac 睡眠时无法访问。密码保存在 `~/Library/Application Support/PI-YUN/remote-access-password`，只有你的用户可以读取。

## 更新

有新版本发布时，菜单栏的 Y 上会出现一个红点，Y 菜单里的**检查更新…**会变成**更新到 <版本>…**。打开一次菜单红点就会消失，这一项会一直留到你更新为止。更新会下载新版 App 并校验，然后重启 PI-YUN（正在运行的会话会停止），已经打开的页面会保留。App 需要放在你有写入权限的文件夹里，例如“应用程序”：直接在“下载”文件夹中打开的 App 无法替换自己，会提示你先移动。

PI-YUN 启动时会检查一次新版本，之后每天检查一次；想马上检查，就选**检查更新…**。它上面的版本号会打开[发布页面](https://github.com/Jason-24/pi-web-yun/releases)，可以查看每个版本的更新内容。

## 文件

| 路径 | 内容 |
| --- | --- |
| `/Applications/PI-YUN.app` | App 本身 |
| `~/Library/Caches/PI-YUN/runtime/` | 服务使用的 Node.js 和 PI-YUN 副本，每个版本第一次启动时生成。它是缓存：Time Machine 不备份它，删掉后 App 会重新生成 |
| `~/Library/Application Support/PI-YUN/` | 其他设备访问用的密码（设置过才有） |
| `~/Library/Application Support/PI-YUN/remote-access-password` | 其他设备访问用的密码（设置过才有） |
| `~/Library/Logs/PI-YUN/server.log` | 最近一次运行的服务器日志（Y → 显示服务器日志） |
| `~/.pi/agent/` | pi 的数据，与命令行共用 |

卸载：退出 PI-YUN，把 App 拖进废纸篓即可。剩下的东西都很小，只有运行时副本较大，它是缓存，清理缓存时会一并清掉；想删干净，再删除 `~/Library/Caches/PI-YUN`、`~/Library/Application Support/PI-YUN` 和 `~/Library/Logs/PI-YUN`。除非也想删除 pi 的数据，否则保留 `~/.pi/agent`。

## 构建

`packaging/macos/build-app.sh` 构建 App 和它的 zip；`.github/workflows/macos-app.yml` 在每次发布时运行它。可用选项见脚本开头的说明。
