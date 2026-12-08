# 韩中实时字幕

简洁的韩语 → 简体中文字幕网页。分享 YouTube 标签页音频，在 Chrome / Edge 中查看字幕或打开画中画浮窗。

## 使用

1. 从 [Google AI Studio](https://aistudio.google.com/apikey) 创建自己的 Gemini API Key。
2. 打开网站，在页面输入自己的 Key。
3. 选择“实时度”（2 秒、3.5 秒或 5 秒）。
4. 点击“开始监听”，选择 YouTube 标签页并勾选“分享标签页音频”。
5. 需要浮窗时点击“字幕浮窗”。

每位访客使用自己的 API Key 和 Google 配额；网站不提供共享 Key。Key 仅保留在当前页面内存，不会发送给或保存到网站服务器；音频和 Key 从浏览器直接发送至 Google Gemini API。免费层有使用限制，提交内容也可能用于改进 Google 产品；额度和条款以 Google 为准。

## 本地运行

需要 Node.js 18 或更高版本：

```powershell
npm start
```

使用 Chrome / Edge 打开 `http://127.0.0.1:3000`。

## 部署

首次部署前，在仓库的 **Settings → Pages → Build and deployment** 中把 Source 设为 **GitHub Actions**，然后在 Actions 页面重新运行 `Deploy GitHub Pages` 工作流。之后推送到 `main` 分支会自动发布 `public/` 目录：

`https://liuyingyan6.github.io/translator/`

该站点只托管静态文件，没有共享 API Key 或后端 API 账单。
