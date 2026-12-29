# 安装前本机识别

## 接入

在浏览器加载 `reader.js`，并把 `assets/` 整个目录平铺到同源 `/device-ocr/`。运行时只需这两部分，测试和构建目录不对外发布。

```js
const controller = new AbortController();
const result = await window.miaowuOCR.read(file, {
  signal: controller.signal,
  onProgress: text => { statusElement.textContent = text; }
});
```

- `file` 是裁剪后的 Blob 或 File，建议 JPG / PNG。请在 UI 层先限制类型、原图大小和像素，确认裁剪与预览。识别模块拒绝超过 10 MiB 或 2400 万像素的图片。上限是容错措施，并不代表所有移动设备都有足够解码内存。
- 每次最多一个活动识别任务。开始下一个、关闭弹窗时取消上一个。取消会抛出 `AbortError`，其他失败可提示改用手动选择。冷启动或识别超出 60 秒会终止本地 Worker。收到未知结果时不覆盖用户已经填写的字段。
- 常规返回对象只含 `sys, win, build, arch, chip, mac, view`。任何字段都有可能缺失，需用户核对。仅凭桌面图标、壁纸和 Dock 无法可靠确认系统，不自动判定。若能辨认出完整的访达菜单，或同时识别回收站、此电脑和任务栏文字，返回系统大类 `sys` 和 `desktopHint: true`，其他字段为空。这类提示仅用于引导用户打开系统信息窗口，不能自动确认设备。识别核心采用文字提取和结构化规则，没有连接云端模型。
- 图片在浏览器本地解码、缩放和灰度处理。送入 Worker 的是像素重编码得到的 PNG，无原始 EXIF。Worker 从同一站点加载识别程序及语言包，不使用远程图片地址、不上传图片、不使用 IndexedDB 缓存用户数据。原始识别文本仅供当前内存中的字段解析，不写入日志或存储。
- 展示时仅用 `textContent`，不能把识别结果直接当成 HTML 或自动安装许可。

## 部署与验证

网页 CSP 需允许同源 `worker-src`、`connect-src` 和 `img-src blob:`。Worker 脚本自身若下发 CSP，允许 `script-src 'self' 'wasm-unsafe-eval'`，`connect-src 'self'`。不需要一般性 `unsafe-eval`。所有 `.js` 文件提供 JavaScript MIME 类型，包括 `.wasm.js`。语言包 `.traineddata.gz` 可用 `application/octet-stream`。不必额外提供 CDN。第一次识别会下载同源静态资源合计约 8.3 MiB，具体值受 CPU 指令集及传输压缩影响。

程序固定使用 Tesseract.js 7 的 Worker 作业协议，页面可在语言包加载途中立即终止任务。升级 Tesseract.js 前核对 Worker 消息格式和核心文件名。

在此目录运行 `npm ci --ignore-scripts` 和 `node stage.cjs` 可重建运行资源。中文包的旧版 Tesseract 参数会在构建时注释，二进制模型区保持原样。第三方声明见 `assets/NOTICE.txt`。

本地已安装 Playwright 和 Chrome 时运行 `node verify.cjs`。它只在回环地址启动测试站点，使用 16 组渲染截图核对字段、取消和同源访问。可以将已知不能认作系统页的 JPEG 路径作为额外参数传入。真实拍摄的反光、倾斜、多语言混排、低内存手机和微信嵌入浏览器仍需实机验证。
