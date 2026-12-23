# PI-YUN 发布指南

本指南针对 `Jason-24/pi-web-yun` 和 npm 包 `pi-yun`。推送与包版本匹配的 `v*` 标签会触发 Windows 和 macOS 桌面构建。桌面工作流会将 ZIP 上传到对应的 GitHub Release，如果不存在就创建草稿。`publish.yml` 仍限定在上游执行，PI-YUN 的 npm 包和容器镜像需要另行发布。

## 本地验证桌面版

在没有开发服务器的独立干净检出目录中运行以下命令。Windows 使用 Git Bash 和 .NET SDK，macOS 使用 Xcode 命令行工具。两者都需要 Node.js 和 npm。指定本地 tarball 可将尚未发布的改动打进桌面版。

```bash
npm ci
npm run build
export PI_WEB_TARBALL="$PWD/$(npm pack --silent | tail -1)"
# Windows x64
ARCH=x64 REQUIRE_LAUNCHER=1 bash packaging/windows/build-app.sh
# 在 Mac 上构建 Apple 芯片版时改用下面的命令
# ARCH=arm64 bash packaging/macos/build-app.sh
```

产物位于 `packaging/<平台>/out/`。两种平台都可指定 `ARCH=x64` 或 `ARCH=arm64`。解压后检查页面、托盘或菜单栏、退出后端口释放情况。手动运行桌面工作流只生成 Actions 构建产物。

在 Windows 上运行 `PI-YUN.exe`，检查 WebView2 独立窗口、关闭后隐藏到托盘、单击托盘图标及再次启动时恢复窗口。缺少 WebView2 运行时或初始化失败时应打开默认浏览器。设置 `PI_WEB_NO_OPEN=1` 只能验证托盘服务，测试窗口前请先取消该设置。

## 发布前检查

1. 在干净的检出目录确认目标提交、工作区状态、`main` 与 `origin/main` 的关系，以及目标提交的 CI 结果。使用 `git fetch origin` 更新远端信息。
2. 确认 `package.json` 和 `package-lock.json` 中的版本一致，并检查目标 npm 版本和远端标签是否已存在：

   ```bash
   npm view pi-yun@<version> version --registry https://registry.npmjs.org/
   git ls-remote --tags origin refs/tags/v<version>
   ```

   查询失败不等于版本或标签不存在；区分未找到与网络、认证等错误。
3. 确认 npm 和 GitHub 的发布权限。运行 `npm test`、`npx tsc --noEmit` 和 `npm run lint`，并根据改动检查相关功能。
4. 从上一个 PI-YUN 发布版本到目标提交整理变更，准备发布说明。不要把上游标签当作本项目的发布记录。

`test-results/` 中的截图、临时验证脚本和开发缓存备份不参与 TypeScript 与 ESLint 检查。保留 `tsconfig.json` 和 `eslint.config.mjs` 对该目录的排除，避免旧 `.next` 路由类型按备份位置解析源码，导致构建报 `TS2307` 或 `TS2344`。

## 版本、构建与 npm 发布

`package.json` 的 `npm run release` 当前依次执行 `npm ci`、`npm version patch --no-git-tag-version`、`npm run build` 和 `npm publish`。它会直接向 npm 发布，递增补丁版本并修改两个版本文件，但不会创建 Git 提交或标签。使用前应确认递增后的版本可用、npm 登录与权限正确，并在没有开发服务器的独立干净检出目录运行；构建会写入 `.next/`。

如果需要其他版本号，或希望在发布前先审查构建和版本文件，可在独立发布目录中分步执行：

```bash
npm ci
npm version <version> --no-git-tag-version
npm run build
npm publish
```

`npm publish` 是实际发布动作；发布成功后不能假定该版本可以重新使用。`prebuild` 会检查安装的 Next.js 版本，`prepack` 会检查构建产物。发布后确认 `npm view pi-yun@<version> version` 返回预期版本，并检查 npm 的 dist-tags。

## 提交、标签和 GitHub Release

将版本文件及准备发布的其他改动提交后，确认提交中的 `package.json` 版本与标签一致。创建附注标签并只推送本次标签：

```bash
git tag -a v<version> -m "Release v<version>"
git push origin main v<version>
```

不要使用 `git push --tags`：本地可能存在从上游或其他来源获取的标签。如果版本尚未改变，也可给已有目标提交打与其版本一致的标签；确保需要发布的全部修改都已提交并包含在标签内。

等待 Windows App 和 macOS App 两个工作流完成。在 GitHub Release 草稿中核对两个平台各自的 x64 和 arm64 ZIP，填写发布说明后再发布。桌面更新检查只读取已公开的最新正式版。

最后核对远端标签、GitHub Release 页面和 npm 版本。标签、GitHub Release 和 npm 发布是独立动作；未执行的步骤不会自动完成。Docker 使用本仓库的 [Docker 指南](./docker.md)自行构建，现有工作流不会为此 fork 自动发布镜像。
