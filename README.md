<div align="center">

<img src="./public/icons/yun-mark-192.png" alt="PI-YUN Logo" width="72" height="72" />

# PI-YUN

**面向 [pi 编程智能体](https://github.com/earendil-works/pi) 的本地浏览器工作空间**

复用本地配置与会话文件，在浏览器中完成多项目协作、代码审阅、终端交互与扩展管理。

[![npm version](https://img.shields.io/npm/v/pi-yun?style=flat-square&color=1f6f54&label=npm)](https://www.npmjs.com/package/pi-yun)
[![CI](https://img.shields.io/github/actions/workflow/status/Jason-24/pi-web-yun/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/Jason-24/pi-web-yun/actions/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.19.0-2c3e50?style=flat-square)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/license-MIT-4b5563?style=flat-square)](./LICENSE)

简体中文 · [日本語](./docs/README.ja.md) · [Русский](./docs/README.ru.md)

[核心功能](#核心功能) · [快速开始](#快速开始) · [架构概览](#架构概览) · [配置与安全](#配置与安全) · [扩展与集成](#扩展与集成) · [本地开发](#本地开发)

</div>

---

![PI-YUN 工作空间示例，展示项目导航与对话界面](./docs/screenshot2.png)

<p align="center"><sub>使用示例数据展示的 PI-YUN 工作空间（Breeze 主题）</sub></p>

## 设计原则

| 本地优先，零迁移 | 浏览零开销 | 原生协议兼容 |
| --- | --- | --- |
| 直接读写 `~/.pi/agent` 中的配置、凭据与 `.jsonl` 会话文件，与 `pi` CLI 无缝互通，不引入私有存储格式。 | 查阅历史会话、项目树与文件差异时仅读取本地磁盘，仅在发送提示词时按需启动进程内 `AgentSession`。 | 完整遵循 `pi` 扩展协议与 TUI 语义，为 CLI 编写的扩展无需修改即可运行，不发明私有扩展字段。 |

## 核心功能

| 模块 | 能力说明 |
| --- | --- |
| **项目与会话** | 按项目分组管理、全文搜索、置顶、归档、未读标记与 HTML 导出；支持从历史消息分叉（Fork）或会话内分支切换。 |
| **工作台与多智能体** | 在首页、对话、历史、系统提示词、工具定义、智能体与分支视图间切换；支持侧聊（Side Chat）、子智能体并发控制与只读隔离。 |
| **文件预览与 Git 差异** | 目录树浏览、拖拽上传、轻量文本编辑、Unified / Split Diff 查看与行级 `@` 引用；支持代码高亮、Markdown、KaTeX、Mermaid、SVG、PlantUML（按需确认渲染）、CSV/TSV、HTML 沙箱、PDF、DOCX 与多媒体预览。 |
| **Git worktree 与终端** | 通过项目选择器创建或切换 Git worktree，同仓库会话自动归类；内置基于 `xterm.js` 与 `node-pty` 的交互式终端。详见 [worktree 指南](./docs/worktrees.zh-CN.md)。 |
| **模型、MCP 与工具权限** | 图形化管理模型服务商、OAuth / API Key 凭据、默认模型、思考等级、工具预设（无 / 只读 / 默认 / 完整）、Code mode、MCP 服务、插件与技能。 |
| **多端适配与外观** | 支持桌面与移动端 PWA 安装及 Web Push 完成通知；内置 14 套浅色、深色与高对比度主题（默认跟随系统），支持简体中文、繁体中文、英文、韩文与俄文界面。 |

## 快速开始

### 桌面启动器

[Windows 桌面版](./docs/windows-app.zh-CN.md) 和 [macOS 菜单栏版](./docs/macos-app.zh-CN.md) 均自带 Node.js。macOS 版在默认浏览器中打开 PI-YUN。

Windows 版完整解压 ZIP 后，运行 `PI-YUN.exe` 即可打开独立窗口。若系统缺少 WebView2 运行时或初始化失败，PI-YUN 会改用默认浏览器。关闭窗口会隐藏到系统托盘，单击托盘图标即可恢复。要停止服务，请在托盘菜单中选择 **退出 PI-YUN**。

### 安卓客户端

PI-YUN 安卓版支持 Android 10 及以上的 ARM64 手机。请从[本项目的正式发布页](https://github.com/Jason-24/pi-web-yun/releases)选择带有 `PI-YUN-android-arm64.apk` 的版本。在 Windows 托盘或 macOS 的 **Y** 菜单中开启**手机远程访问（测试版）**，用手机上的 PI-YUN 扫描配对码。电脑需要保持运行。详见[安卓安装与构建说明](./packaging/android/README.md)。

### 环境要求

- **通过 npm 运行时**需要 Node.js `22.19.0` 或更高版本（可通过 `node --version` 检查）
- **浏览器**：Chrome / Edge / Firefox `≥ 111`，Safari / iOS Safari `≥ 16.2`

### 运行方式

**方式一：直接使用 `npx` 启动（推荐）**

```bash
npx pi-yun@latest
```

**方式二：全局安装**

```bash
npm install -g pi-yun@latest
pi-yun
```

服务默认仅绑定本机地址 [http://127.0.0.1:30141](http://127.0.0.1:30141)，就绪后会自动尝试打开浏览器。首次使用时，前往 **设置 → 模型** 登录模型服务商或配置 API Key。

**方式三：Docker Compose（源码构建）**

```bash
cp .env.example .env
# 编辑 .env，将 PI_WEB_PASSWORD 设为足够长的随机密码
mkdir -p workspace
docker compose up --build -d
```

容器默认以非特权 `node` 用户运行，并仅映射至宿主机回环地址 `127.0.0.1:30141`（可通过 `PI_WEB_PORT` 调整）。持久化卷与宿主机目录挂载详见 [Docker 指南](./docs/docker.md)。

### CLI 命令参考

| 命令 | 说明 |
| --- | --- |
| `pi-yun [options]` | 启动 PI-YUN 服务（常用选项见下方配置表） |
| `pi-yun version` | 查看已安装版本（等效 `-v` / `--version`） |
| `pi-yun status` | 列出当前运行中的 PI-YUN 服务 |
| `pi-yun stop [--port <port>]` | 停止指定端口或默认端口的运行实例 |
| `pi-yun open [--port <port>]` | 在默认浏览器中打开运行中的实例 |
| `pi-yun update [--check]` | 更新全局 npm 安装，或加 `--check` 仅检查新版本 |
| `pi-yun --help` | 显示完整命令行帮助 |

> 更新全局安装前建议先运行 `pi-yun stop`，再执行 `pi-yun update`；卸载使用 `npm uninstall -g pi-yun`。

## 架构概览

PI-YUN 采用基于 Next.js（App Router）的本地单进程架构，将 `pi` SDK 嵌入服务端运行：

```mermaid
flowchart LR
    Browser["浏览器 / PWA"]
    subgraph Server["PI-YUN 本地服务 (Next.js)"]
        API["REST API"]
        SSE["SSE 事件流"]
        Wrapper["AgentSession (pi SDK)"]
        PTY["文件 / 终端服务"]
    end
    Store["~/.pi/agent (.jsonl 与配置)"]
    Repo["项目目录 / Git worktree"]
    MCP["MCP 服务与扩展"]

    Browser -->|"浏览与指令"| API
    SSE -->|"实时流推送"| Browser
    API -->|"只读加载历史"| Store
    API -->|"发送提示词"| Wrapper
    Wrapper -->|"subscribe()"| SSE
    Wrapper --> Store
    Wrapper --> MCP
    Wrapper --> Repo
    API --> PTY
    PTY --> Repo
    PTY -->|"输出 / 变更"| SSE
```

- **只读浏览**：会话列表与上下文分页直接读取 `.jsonl` 文件（或复用已打开会话的内存状态），避免无谓的进程与内存占用。
- **按需会话与空闲回收**：发送消息时创建进程内 `AgentSessionWrapper`，在无活动超过 `PI_WEB_IDLE_TIMEOUT_MS` 后自动释放（支持扩展保活租约）。
- **单向实时流**：对话输出、工具执行、子智能体状态、文件变更监听与 PTY 终端流均通过 SSE 推送至前端。

## 配置与安全

命令行选项优先级高于对应的环境变量：

| 类别 | 选项 / 环境变量 | 说明 | 默认值 |
| --- | --- | --- | --- |
| **网络** | `--port <port>`、`-p <port>` / `PORT` | 服务监听端口 | `30141` |
| **网络** | `--hostname <host>`、`-H <host>` / `PI_WEB_HOSTNAME` | 服务监听地址 | `127.0.0.1` |
| **启动** | `--no-open` / `PI_WEB_NO_OPEN=1` | 禁止启动后自动打开浏览器 | 自动打开 |
| **安全** | `PI_WEB_PASSWORD` | 启用浏览器密码登录；API 支持用户名为 `pi` 的 Basic Auth | 未启用 |
| **安全** | `PI_WEB_ALLOWED_HOSTS` | 允许的额外代理或自定义主机名（逗号分隔，精确匹配） | 未设置 |
| **安全** | `PI_WEB_FRAME_ANCESTORS` | 允许通过 iframe 嵌入的额外来源（逗号分隔，如 `https://portal.example.com`） | 仅允许同源 |
| **运行** | `PI_WEB_IDLE_TIMEOUT_MS` | 会话空闲自动关闭时间（毫秒，`0` 为禁用） | `600000` |
| **运行** | `PI_WEB_SHUTDOWN_DEADLINE_MS` | 关闭时等待扩展处理的最长时间（毫秒） | `5000` |
| **运行** | `PI_CODEMODE_MAX_WORKERS` | Code mode 脚本的并发 worker 上限 | `8` |
| **目录** | `PI_WEB_WORKTREE_BASE_SUFFIX` | 新建 Git worktree 所在文件夹名后缀 | `-worktrees` |
| **数据** | `PI_CODING_AGENT_DIR` | pi 配置、凭据与会话数据的存储目录 | `~/.pi/agent` |
| **应用** | `PI_WEB_APP_NAME` | PWA 显示名称（修改后需重启服务） | `PI-YUN` |
| **应用** | `PI_WEB_SKIP_VERSION_CHECK=1` | 禁用版本更新检查 | 未设置 |

自定义端口并禁用自动打开浏览器示例：

```bash
pi-yun --port 8080 --no-open
```

### 远程访问与安全模型

> [!WARNING]
> PI-YUN 驱动具备本地命令执行与文件读写能力的编程智能体。监听非本机地址前请务必设置高强度 `PI_WEB_PASSWORD`；密码本身不会加密 HTTP 流量，跨公网或不可信网络访问时请配合可信 VPN 或 HTTPS 反向代理使用。

**PowerShell：**

```powershell
$env:PI_WEB_PASSWORD = '替换为足够长的随机密码'
pi-yun --hostname 0.0.0.0
```

**Bash / zsh：**

```bash
PI_WEB_PASSWORD='替换为足够长的随机密码' pi-yun --hostname 0.0.0.0
```

安全边界与代理说明：

- **默认回环监听**：未显式指定 `--hostname` 时仅监听 `127.0.0.1`，不向局域网暴露端口。
- **主机名与嵌入校验**：经反向代理转发自定义域名时，将准确主机名加入 `PI_WEB_ALLOWED_HOSTS`；默认通过 `CSP frame-ancestors 'self'` 与 `X-Frame-Options: SAMEORIGIN` 阻止跨源嵌入，按需通过 `PI_WEB_FRAME_ANCESTORS` 放行。
- **目录访问限制**：文件浏览器与上传/读取接口严格限定在已选择或已知的项目与会话目录范围内。
- **出站代理**：服务端模型与 API 请求支持标准 `HTTP_PROXY`、`HTTPS_PROXY` 和 `NO_PROXY` 环境变量。

### 数据与兼容性说明

- **共享数据目录**：PI-YUN 默认与 `pi` CLI 共享 `~/.pi/agent`；同时使用两者时，请确保进程能够访问相同的工作目录与数据目录。
- **模型配置热更新**：修改已打开会话当前使用的模型配置后，需在界面中重新选择该模型使其生效。
- **容器镜像来源**：上游项目的 Docker 镜像并非 PI-YUN 发布产物，容器化部署请始终基于本仓库源码构建。

## 扩展与集成

PI-YUN 面向下游嵌入方与 `pi` 扩展作者提供三组可选接口，日常使用无需配置。完整规范请参阅 [docs/integrations.md](./docs/integrations.md)。

| 接口 | 机制 | 适用场景 |
| --- | --- | --- |
| **扩展网页卡片** | `pi.events` (`pi-web/v1/*`) | 将工具调用或命令渲染为聊天内交互卡片 / 右侧标签页，同时保留 CLI TUI |
| **下游会话右键菜单** | 浏览器事件 `pi-web:session-row-contextmenu` | Electron 壳或外部宿主接管侧边栏会话行的上下文菜单 |
| **扩展会话保活** | `globalThis[Symbol.for("@agegr/pi-web/session-liveness/v1")]` | 含后台异步任务的服务端扩展阻止会话因空闲被自动回收 |

### 体验扩展网页卡片

安装示例扩展后新建会话即可触发：

```bash
pi install npm:@agegr/pi-ask-user
pi install npm:@agegr/pi-tic-tac-toe
```

- `/ask-user-demo`：在聊天流中以交互卡片形式收集用户输入。
- `/tic-tac-toe`：在右侧工作区标签页中打开棋盘。

开发自定义网页卡片请参阅 [Web Cards 开发指南](./docs/integrations.md#web-cards-for-extension-tools-and-commands)。

<details>
<summary><strong>下游会话右键菜单示例（<code>pi-web:session-row-contextmenu</code>）</strong></summary>

在宿主页面监听可取消的 `pi-web:session-row-contextmenu` 事件，并在同步回调中调用 `preventDefault()` 接管菜单渲染：

```js
window.addEventListener("pi-web:session-row-contextmenu", (event) => {
  event.preventDefault();
  const { id, path, cwd, name, clientX, clientY, refresh } = event.detail;

  void openSessionMenu({ id, path, cwd, name, clientX, clientY }).then((changed) => {
    if (changed) refresh();
  });
});
```

- `event.detail` 提供 `id`、`path`、`cwd`、可选 `name`、指针坐标及 `refresh()` 回调（用于列表变更后刷新）。
- 若未被取消，PI-YUN 会展示内置菜单（置顶、重命名、分叉、标为已读/未读、归档、新标签页打开、删除）。
- 会话行的 `⋯` 按钮始终打开内置菜单且不派发该事件；尚未落盘的会话保留浏览器原生右键菜单。详见 [integrations.md](./docs/integrations.md#downstream-session-context-menu)。

</details>

<details>
<summary><strong>扩展会话保活示例（<code>@agegr/pi-web/session-liveness/v1</code>）</strong></summary>

存在脱离当前回合的后台任务时，在服务端扩展中注册会话级保活租约：

```js
const liveness = globalThis[Symbol.for("@agegr/pi-web/session-liveness/v1")];
const release = liveness?.version === 1
  ? liveness.register({
      name: "my-extension",
      sessionId,
      sessionFile: sessionFile || undefined,
      isActive: () => detachedJobs.size > 0,
    })
  : () => {};
```

- 每个活跃会话注册一次，在会话关闭、替换或重载时调用返回的幂等 `release()`。
- `isActive` 必须同步、低开销且严格限定于传入的 `sessionId` / `sessionFile`；抛错时默认保守保留会话。
- 租约仅阻止自动空闲回收，显式关闭与停止清理仍优先生效。详见 [integrations.md](./docs/integrations.md#extension-session-liveness)。

</details>

## 本地开发

```bash
git clone https://github.com/Jason-24/pi-web-yun.git
cd pi-web-yun
npm install
npm run dev
```

开发服务使用 Turbopack，运行于 [http://127.0.0.1:30141](http://127.0.0.1:30141)。

> [!IMPORTANT]
> 开发服务运行期间请勿执行 `next build` 或 `npm run build`：生产构建会覆写 `.next/` 并破坏正在运行的 `npm run dev`。发布构建请在独立的干净工作目录中完成。

### 质量检查

| 命令 | 用途 |
| --- | --- |
| `npm test` | 运行单元测试 |
| `npx tsc --noEmit` | TypeScript 类型检查 |
| `npm run lint` | ESLint 代码检查 |
| `npm run check` | 依次执行 lint、类型检查与单元测试 |
| `npm run test:e2e` | 运行 Playwright 端到端测试 |

### 发布说明

本项目的 npm 包名为 `pi-yun`，版本号同步维护在 `package.json` 与 `package-lock.json` 中。仓库保留的上游发布工作流限定于 `agegr/pi-web` 执行，向本仓库推送标签不会自动发布 npm 包或 Docker 镜像。`npm run release` 会依次执行安装、递增补丁版本、构建与发布，请在独立的干净检出目录中操作。完整流程见 [发布指南](./docs/release.md)。

### 参与贡献

欢迎提交 Issue 与 Pull Request。为避免偏离轻量网页前端的定位，建议在开发新功能前先阅读 [贡献指南（中文）](./docs/CONTRIBUTING.zh-CN.md)（[English](./CONTRIBUTING.md)）并提交 Issue 讨论方案；提交代码前请确保本地检查通过。

### 相关文档

| 文档 | 说明 |
| --- | --- |
| [AGENTS.md](./AGENTS.md) | 架构说明、目录索引与开发约定 |
| [贡献指南（中文）](./docs/CONTRIBUTING.zh-CN.md) · [English](./CONTRIBUTING.md) | 产品范围、界面准则与 PR 流程 |
| [worktree 指南](./docs/worktrees.zh-CN.md) | Git worktree 切换与多分支会话管理 |
| [pi 插件使用指南](./docs/extensions.zh-CN.md) | 插件安装、配置与扩展界面兼容性 |
| [Docker 指南](./docs/docker.md) | 镜像源码构建、Compose 与卷挂载说明 |
| [终端说明](./docs/terminal.md) | 内置 PTY 终端行为与排障说明 |
| [多语言说明](./docs/i18n.md) | 内置语言包（`en` / `zh-CN` / `zh-TW` / `ko` / `ru`）与扩展方法 |
| [HTTP/2 说明](./docs/http2.md) | 反向代理配置与 SSE 连接并发说明 |
| [集成接口](./docs/integrations.md) | 下游事件、会话保活与网页卡片规范 |
| [发布指南](./docs/release.md) | `pi-yun` 版本构建、npm 发布与标签流程 |

## 致谢与许可证

PI-YUN 基于 [Pi Web (`agegr/pi-web`)](https://github.com/agegr/pi-web) 开发，依托 [pi](https://github.com/earendil-works/pi) 编程智能体生态。感谢上游项目及所有贡献者。

技术栈基于 Next.js、React、Tailwind CSS、TypeScript、`xterm.js` 与 `node-pty`。

本项目采用 [MIT License](./LICENSE) 开源。
