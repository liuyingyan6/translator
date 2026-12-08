# 韩语实时字幕 POC

桌面浏览器 POC：分享正在播放内容的标签页音频，识别韩语并翻译成简体中文，字幕可显示在独立的画中画浮窗中。

## 运行

需要 Node.js 18 或更高版本，以及 Gemini API Key。Google AI Studio 支持英国地区。

1. 在项目目录复制 `.env.example` 为 `.env`；如果已有 `.env`，直接添加 `GEMINI_API_KEY`。
2. 运行 `npm start`。
3. 用最新版 Chrome 或 Edge 打开终端中显示的 `http://127.0.0.1:3000`。
4. 点击“开始监听”，选择播放韩语内容的浏览器标签页，并勾选“分享标签页音频”。
5. 点击“打开字幕浮窗”，将浮窗放在视频上方。

可在 [Google AI Studio](https://aistudio.google.com/api-keys) 创建 API Key。POC 使用 `gemini-3.5-flash-lite` 在同一个请求中识别韩语并翻译为简体中文。该模型有免费层，但有使用限额；免费层提交的内容可能用于改进 Google 产品。费用、限额及服务条款可能变化。

## POC 范围与隐私

- 目前只支持韩语识别 → 简体中文翻译。
- 最适合桌面 Chrome / Edge；浏览器会要求用户主动选择要分享的标签页。
- 字幕每约 5 秒更新一次，识别/翻译延迟取决于网络和服务商。
- 音频会发送到 Google Gemini API；本应用不保存音频或字幕。免费层可能将提交内容用于改进产品，详见 Google AI Studio 条款。
- 这是本地运行的 POC，不是可安装的手机应用，也不能监听未授权的系统音频。
