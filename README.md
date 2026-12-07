# ChristmasTree · 3D 粒子手势圣诞树

基于 `Vite + TypeScript + Three.js (GLSL Shader + UnrealBloomPass) + MediaPipe Hands` 构建的 3D 交互粒子圣诞树与拍立得照片/视频墙。

## 核心功能

- **5 层 GPU 粒子圣诞树与星海无缝 Morphing**：松枝波浪粒子树体、双螺旋光带、底座双层旋转星轨光环、八芒树顶星核，以及六角旋转冰晶飘雪与渐宽锥形发光流星。
- **4 套主题自动丝滑轮播**：星尘银金 / 极光炫彩 / 绯红暖冬 / 冰霜星蓝平滑渐变过渡。
- **实时人像手势提取与骨骼重绘**：本地托管 MediaPipe WASM 与 `hand_landmarker.task`（离线秒开、自动降级 CDN），支持 `1280×720` 完整人像场景远景小手提取、双目标主手择优与右上角 21 点骨骼等比重绘：
  - **握拳**：聚合成圣诞树
  - **张开五指**：炸裂成 3D 星海
  - **捏合**：居中放大特写拍立得照片/视频
  - **手掌移动**：驱动 3D 视角平滑旋转
- **3D 拍立得照片 / 视频画廊**：支持多图与视频（单条 ≤ 50 MB）上传并持久化于 IndexedDB；放大视频卡片时自动循环播放。
- **跨端交互与背景音乐**：内置 Web Audio API 水晶八音盒自动循环播放（支持导入本地音频）；支持鼠标拖拽、滚轮切换圣诞树/星海、清屏一键全屏，以及移动端竖屏构图与双击切星海。

## 本地运行

```bash
npm install
npm run dev
npm test
npm run build
```

## Cloudflare Pages CLI 部署

```bash
# 首次使用需登录 Cloudflare 账号（或配置 CLOUDFLARE_API_TOKEN 环境变量）
npx wrangler login

# 构建并部署静态产物 dist/ 到 Cloudflare Pages
npm run deploy:cf
```
