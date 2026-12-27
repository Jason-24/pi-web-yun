# PI-YUN 安卓版

PI-YUN 安卓版在手机上连接 Windows 或 macOS 桌面版。支持 Android 10 及以上的 ARM64 手机。应用包名为 `io.github.jason24.piyun`，可以与上游 Pi Web 并存，各自保存配对和登录状态。网页版和 PWA 仍可独立使用。

## 连接电脑

1. 从 [PI-YUN Releases](https://github.com/Jason-24/pi-web-yun/releases) 选择包含 `PI-YUN-android-arm64.apk` 的正式版本，下载并安装 APK。
2. 在 Windows 托盘或 macOS 的 **Y** 菜单中选择**手机远程访问（测试版）**。首次启用时设置密码。服务会重启，请先等正在运行的会话结束。
3. 在手机上打开 PI-YUN，点击**扫描二维码**，扫描电脑上“方法一”的配对码。以后可用桌面菜单里的**连接手机…**重新打开配对页。

电脑需要保持唤醒并运行桌面版。仅开启手机远程访问时，服务仍然只监听 `127.0.0.1`。手机和电脑通过 EasyTier 连接，手机端会核对电脑的公钥。部分网络无法建立直连。

配对码包含网络密钥和一次性登录码，请勿分享截图。更换手机或配对码泄露后，可在电脑的配对页生成新密钥，所有手机都要重新配对。

## 构建

从仓库根目录进入本目录。使用 JDK 17 或 21、Android SDK 35、Build Tools 35.0.0 和 NDK 26.0.10792818。构建 EasyTier 需要 Bash、Git、rustup、protoc 和 cargo-ndk。完整环境见 [Android App 工作流](../../.github/workflows/android-app.yml)。

```bash
cd packaging/android
export ANDROID_NDK_HOME="$ANDROID_HOME/ndk/26.0.10792818"
cargo install cargo-ndk --version 4.1.2 --locked
bash scripts/build-native.sh
bash gradlew testDebugUnitTest assembleDebug
```

调试包位于 `app/build/outputs/apk/debug/app-debug.apk`。配对单元测试 `bash gradlew testDebugUnitTest` 可单独运行，无需构建 EasyTier。正式版使用单独的长期签名密钥，详见[发布指南](../../docs/release.md)。调试包与正式包签名不同，切换时需要卸载并重新配对。

## 源码与许可

安卓客户端基于 [Pi Web for Android v0.8.0](https://github.com/agegr/pi-web-android/tree/f31632b57e7ccec1a38388ee84a8eaadde2358d7)，保留 [MIT 声明](LICENSE)。PI-YUN 使用独立应用标识、图标、语言资源和发布流程。配对格式的 `piweb` 字段和 TLS 协议名 `pi-web` 保持兼容。

EasyTier JNI 使用固定版本的源码和 [补丁](scripts/easytier.patch) 构建。第三方组件说明及许可随 APK 一起分发，见 [NOTICE](app/src/main/assets/licenses/NOTICE.txt)。
