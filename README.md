# 囧人云笔记（Cloud Notes）

一个面向多端协同与离线优先体验的全栈云笔记与个人知识网络平台，涵盖 PC Web 端、Electron 桌面端以及 React Native / Expo 移动端（Android / iOS）。

## 简介

项目采用前后端分离与多端协同架构：

- **cloud-notes-front**：Web 与 Electron 桌面端应用，负责多标签 Markdown 写作、双向链接与力导向知识图谱、混合检索与知识库溯源问答、端到端加密安全箱、本地目录增量镜像及 PWA 离线壳。
- **cloud-notes-mobile**：React Native / Expo 跨平台移动客户端，覆盖多层目录面包屑、移动端排版与双链交互、Hermes 双引擎 AES-GCM 加密、回收站管理以及自托管 OTA 热更新分发。
- **cloud-notes-node**：Express 5 + MongoDB 后端服务，承担无状态鉴权、双链拓扑与标题重命名自动改写、回收站 30 天物理清理与孤儿图片回收、流式 ZIP 导出、向量分块缓存及版本更新中心。

## 界面预览

在线体验：[notes.yanggenbwebsite.site](https://notes.yanggenbwebsite.site/)

![产品门户首页](assets/screenshots/landing.png)

| 多标签沉浸写作与双向反链（浅色） | 实时分屏编辑与墨炭阅读画布（深色） |
| :---: | :---: |
| ![多标签沉浸写作与双向反链](assets/screenshots/workbench.png) | ![实时分屏编辑与墨炭阅读画布](assets/screenshots/split-dark.png) |

| 全景力导向知识网络图谱 | 侧栏局部知识雷达与双链穿梭 |
| :---: | :---: |
| ![全景力导向知识网络图谱](assets/screenshots/knowledge-graph.png) | ![侧栏局部知识雷达与双链穿梭](assets/screenshots/local-graph.png) |

| 历史版本快照与并排 Diff 审查 | 全局离线闪电检索与快捷指令面板 |
| :---: | :---: |
| ![历史版本快照与并排 Diff 审查](assets/screenshots/version-diff.png) | ![全局离线闪电检索与快捷指令面板](assets/screenshots/command-palette.png) |

## 多端协同与桌面原生能力

- **离线优先增量同步与版本幂等收敛**：编辑器写入统一经同步队列防抖合并并携带 `baseVersion` 进行幂等校验，支持弱网断连后自动重放与冲突双版本对照审查，减少多窗口并发保存时的误报冲突与数据覆盖。
- **Electron 桌面原生体验**：采用 `contextIsolation` 安全沙箱与预加载通信桥，默认启用 GPU 硬件加速并内置崩溃自愈回退；支持与云端目录树同构的本地 Markdown 增量镜像、桌面安装包与便携版自动更新检测。
- **移动端极速 OTA 热更新**：基于自托管 Expo Updates 协议（`runtimeVersion` 严格兼容校验）分发前端 Bundle 与静态资源，常规功能迭代无需重新安装原生 APK。
- **Web 首屏分包与 PWA 离线壳**：核心编辑与图谱依赖按路由和模块异步拆包，代码高亮按常用语言集按需加载，配合生产环境 Service Worker 实现静态外壳离线秒开。

## 核心功能

- **沉浸式排版与多标签分屏写作**：内置霞鹜文楷（屏幕优化）、思源黑体与等宽代码块字体自由切换，支持纯净浅色 / 墨炭深色双主题、IDE 式多标签固定栏、单栏阅读 / 编辑 / 分屏 / 专注禅模式及文章大纲抽屉。
- **双向链接与知识网络图谱**：支持 `[[笔记标题]]` 自动补全、Ghost Link 虚链感知、双链悬浮预览与标题重命名自动改写；提供全景力导向知识图谱与编辑器侧栏局部雷达，支持按笔记本筛选、隐藏孤岛与物理排斥参数实时调节。
- **混合检索与知识库溯源问答**：融合中文分词稀疏匹配与归一化 `Float32Array` 向量缓存，支持按「全库 / 当前笔记本 / 单篇」三段式范围发起基于标准兼容推理与向量接口的流式问答并输出引用角标；全局命令面板提供毫秒级本地离线检索与快捷指令。
- **零知识端到端加密安全箱**：采用 PBKDF2-SHA256 密钥派生与 AES-GCM-256 DEK/KEK 双层信封架构，密文完全在客户端完成加解密；修改 PIN 码仅需重新包裹主密钥（`O(1)` 无损改密），开启加密时自动清理历史明文快照。移动端内置纯 JS 密码学引擎，与 Web / 桌面端密文完全互通。
- **随心记跨端即时传输站**：支持文本速记与文件/文件夹跨端中转，区分 20 分钟临时条目与永久存储空间，支持一键转存为正式 Markdown 笔记。
- **版本快照、回收站与数据可移植**：支持历史快照时间线浏览、并排 / 单列行级 Diff 审查与一键回滚；回收站保留 30 天并支持单篇恢复、彻底删除、一键清空及无引用孤儿图片自动回收；支持将整个笔记本的非加密笔记按目录树流式导出为 ZIP 备份包。
- **无状态鉴权与生产安全基线**：采用无状态 HMAC-SHA256 签名图形验证码（含防重放校验）与 JWT 鉴权，发布接口强制校验独立 `RELEASE_SECRET` 并使用常量时间比对，内置 `/health` 健康探针与优雅停机钩子。

## 技术栈

| 模块 | 主要技术 |
| :--- | :--- |
| Web / 桌面端 | React 18、Ant Design 5、ByteMD、Less、CRACO、highlight.js、PWA Service Worker、Electron 33 |
| 移动端 | React Native 0.86、Expo SDK 57、Expo Router、React 19、TypeScript 6、Reanimated 4、`@noble/ciphers`、`@noble/hashes`、Expo Updates |
| 后端服务 | Node.js、Express 5、Mongoose 8、Joi、JWT、Helmet、Multer、Archiver 8、svg-captcha |
| 数据与基础设施 | MongoDB、Nginx（`gzip_static` / SSE 零缓冲）、PM2、GitHub Actions |

## 目录结构

```text
Cloud-Notes-Software/
├── cloud-notes-front/          # React 18 Web 前端与 Electron 桌面端
│   ├── electron/               # 主进程、安全 Preload 桥与本地镜像模块
│   ├── public/                 # Web 清单、站点图标与 PWA Service Worker
│   ├── src/                    # 业务页面、工作台组件、图谱、安全箱与同步引擎
│   └── tests/                  # 桌面打包与发版元数据单元测试
├── cloud-notes-mobile/         # React Native / Expo 移动端（Android / iOS）
│   ├── scripts/                # OTA 热更新与原生 APK 发布脚本
│   ├── src/                    # 文件路由、加密工具、回收站与更新上下文
│   └── tests/                  # Hermes 双引擎加密与核心逻辑单测
├── cloud-notes-node/           # Express 5 + MongoDB 后端 API 服务
│   ├── src/                    # 模型、控制器、服务层（双链/检索/生命周期/安全）
│   ├── tests/                  # 安全箱、检索、双链与生命周期单元测试
│   ├── ecosystem.config.js     # PM2 生产运行配置
│   └── nginx.conf.example      # 生产 Nginx 反向代理参考配置
├── assets/screenshots/         # README 线上实景预览截图
├── scripts/                    # 桌面端自动化发布脚本与部署入口
├── .github/workflows/          # 质量门禁、Windows 桌面端与 Android APK CI
├── deploy-core.ps1             # 腾讯云生产环境一键构建与平滑部署脚本
└── package.json                # 根目录并发开发与打包命令
```

## 本地开发

### 环境要求

- Node.js `>= 20`
- npm `>= 9`
- MongoDB（默认连接 `mongodb://localhost:27017/cloud_note`）

### 安装与配置

```bash
# 安装根目录及各端依赖
npm install
npm --prefix cloud-notes-front install
npm --prefix cloud-notes-mobile install
npm --prefix cloud-notes-node install
```

复制后端环境变量模板并填写数据库地址、高强度鉴权密钥及独立发布密钥：

```bash
cp cloud-notes-node/.env.example cloud-notes-node/.env
```

### 启动服务

```bash
# 同时启动 PC 前端与后端（推荐）
npm run dev

# 分模块独立启动
npm run dev:backend     # 后端 API（http://localhost:3001）
npm run dev:front       # PC Web 前端（http://localhost:3000）
npm --prefix cloud-notes-mobile start   # 移动端 Expo Metro（http://localhost:8081）
```

Windows 环境也可直接使用根目录快捷脚本 `.\start-dev.ps1` 与 `.\start-mobile.ps1`。

## 测试与构建

```bash
# 后端单元测试
npm --prefix cloud-notes-node test

# PC 前端 / 桌面端 Lint、单测与生产构建
npm --prefix cloud-notes-front exec eslint -- src electron --max-warnings=0
node --test cloud-notes-front/tests/desktopPackaging.test.js
npm --prefix cloud-notes-front run build

# Electron Windows 安装包与便携版构建
npm --prefix cloud-notes-front run electron-pack
npm --prefix cloud-notes-front run electron-pack:dir

# 移动端类型检查、Lint 与单元测试
npm --prefix cloud-notes-mobile exec tsc -- --noEmit
npm --prefix cloud-notes-mobile exec eslint -- src --max-warnings=0
node --test cloud-notes-mobile/tests/*.test.cjs
```

## 部署与热更新

- **生产部署**：`deploy-core.ps1` 支持 `-Mode all | front | backend | status`，自动完成前端静态打包分发、Nginx 校验重载、后端源码更新与 PM2 平滑重启，并执行线上探活校验。
- **Nginx 要点**：建议开启 `gzip_static on;`，对 `/sw.js` 与 `/index.html` 禁用强缓存，对 `/api/ai/` 流式问答接口关闭响应缓冲（`proxy_buffering off`），并暴露 `/health` 探针路径。
- **移动端 OTA 热更新**：保持 `cloud-notes-mobile/app.json` 中的 `runtimeVersion` 与存量原生包一致后，执行 `npm --prefix cloud-notes-mobile run release:ota`（从环境变量或 `cloud-notes-node/.env` 读取独立 `RELEASE_SECRET`），自动完成打包上传与线上版本登记。
- **桌面端发布**：通过 `.github/workflows/build-windows.yml` 或本地打包产物配合 `scripts/publish-desktop.js` 发布安装包与便携版。

## License

MIT
