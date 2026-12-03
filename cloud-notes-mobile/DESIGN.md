# Design System: 囧人云笔记 · Cloud Notes Mobile（商业版移动端设计宪法）

> **设计基准**：与 PC 端 [DESIGN.md](../DESIGN.md) 100% 同源的 **Daylight Editorial（浅色商业主调）+ Slate Dark（墨炭深色映射）** 双套语义设计系统，专为 `390×844` 现代智能手机人体工学与单手高频知识操作打造，原生适配 Expo / React Native（iOS / Android / Web）。

---

## 1. Visual Theme & Atmosphere
- **核心气质**：瑞士建筑极简秩序 × 温润纸感移动写作体验（Daylight Editorial Commercial SaaS），高信噪比、克制留白、精工边界、零廉价装饰。
- **Density（信息密度）**：认证与长文阅读页舒展留白（`4/10`），笔记/随心记/设置工作台精工平衡（`5/10`），严控单张列表卡片不超过 3 层信息层级。
- **Variance（布局变化度）**：工作台保持高度一致的架构秩序（`4/10`），认证抬头、笔记本概览与点阵知识星系图谱提供清晰的视觉焦点节奏（`6/10`）。
- **Motion（动效哲学）**：基于 `transform` 与 `opacity` 的克制弹簧微交互（`stiffness: 180, damping: 22` / `150ms–220ms cubic-bezier(0.22, 1, 0.36, 1)`），严禁外发光、弹性过度晃动与无意义循环动效。

---

## 2. Color Palette & Semantic Roles

### Daylight Editorial（默认浅色商业主调 — 本轮 8 屏主视觉）
- **Canvas Neutral** (`#F8FAFC`) — 应用底层画布、点阵品牌抬头底板、次级胶囊轨道底色
- **Pure Surface** (`#FFFFFF`) — 精工列表卡片、认证白卡、无边框阅读/写作纸面、上拉伴侣抽屉与弹窗
- **Subtle Surface** (`#F1F5F9`) — 搜索输入框底色、分段胶囊未选中轨道、代码块与轻标签背景
- **Primary Ink** (`#0F172A`) — 页面大标题、卡片主标题、高权重操作文本（**严禁纯黑 `#000000`**）
- **Body Ink** (`#1E293B`) — 长文正文护眼软墨色
- **Secondary Ink** (`#64748B`) — 摘要预览、副标题、辅助说明
- **Muted Ink** (`#94A3B8`) — 时间戳、占位符、底部未激活图标、备案号默认文字
- **Hairline Border** (`#E2E8F0`) — 1px 建筑级卡片描边、顶/底栏分割线、输入框默认边框
- **Brand Cobalt CTA** (`#0958D9`) — 主按钮填充色、悬浮新建 FAB、激活分段主色（配 `#FFFFFF` 文字满足 WCAG AA 对比度）
- **Brand Cobalt Accent** (`#1890FF`) — 输入框聚焦描边、激活 Tab 图标与指示胶囊、显式 `[[双链]]` 实线与链接高亮
- **Cobalt Tint / Soft** (`#EFF6FF` / `#DBEAFE`) — `[[双链]]` 徽标底色、「深度思考」能力标签底色、激活态微底色
- **Semantic Emerald** (`#059669` / `#ECFDF5`) — 「已同步」状态胶囊、永久保存徽标、低延迟探针（如 `1602 ms`）
- **Semantic Amber** (`#D97706` / `#FFFBEB`) — 端到端安全箱加密锁、20 分钟临时随心记倒计时（如 `14:28`）
- **Semantic Slate Teal** (`#0F766E` / `#F0FDFA`) — 「视觉识图」能力标签、AI 语义引力虚线（知识星系图谱）
- **Semantic Crimson** (`#DC2626` / `#FEF2F2`) — 表单校验错误、删除警告、409 版本冲突告警、临近过期提醒

### Slate Dark（墨炭深色映射 — 供后续 RN `useTheme` 双模无缝落地）
- **Canvas Ground** (`#0B1120`) — 深石板底层画布
- **Surface Card** (`#0F172A`) — 卡片、阅读纸面与毛玻璃底栏
- **Elevated Surface** (`#1E293B`) — 上拉伴侣抽屉、弹窗与分段轨道
- **Primary / Body / Secondary Ink** (`#F8FAFC` / `#E2E8F0` / `#94A3B8`)
- **Hairline Border** (`rgba(248, 250, 252, 0.09)`)
- **Accent Sky / CTA** (`#38BDF8` / `#1677FF`)
- **Semantic Teal Dark** (`#2DD4BF`)

---

## 3. Brand Identity: Architectural 囧 Monogram
- 延续 PC 端唯一品牌徽标：平滑圆角方框容器（钴蓝渐变 `#1677FF → #0958D9`）内嵌纯白圆角方窗、上方对称折角斜梁与下方居中知识节点方块。
- 应用于认证页顶部品牌抬头、欢迎空态及「我的设置」版本标识区。

---

## 4. Typography Architecture
- **Display & UI Sans**：`'Plus Jakarta Sans', 'Noto Sans SC', -apple-system, 'PingFang SC', sans-serif` — 标题字距微收（`-0.02em`），靠字重与墨色对比建立层级。
- **Editorial Reading（正文阅读/写作）**：正文 `16px`，行高 `1.75`，段落间距舒展，护眼软墨色 `#1E293B`。
- **Monospace Metadata**：`'JetBrains Mono', monospace` — 专用于倒计时（`14:28` / `59s`）、存储配额（`109.4 MB / 2 GB`）、模型响应延迟（`1602 ms`）、版本号（`v1.0.29`）、笔记/双链计数与代码块。

---

## 5. Mobile Layout & Component Architecture (`390×844`)
- **架构感 4-Tab 极细毛玻璃底栏**：`笔记 / 笔记本 / 随心记 / 我的`，`1px #E2E8F0` 顶边线，`rgba(255,255,255,0.92)` 磨砂通透底板，激活态使用钴蓝图标与极简微胶囊指示，高度含底部安全区，触控热区 `>= 48px`。
- **精工卡片规范（Editorial Hairline）**：`#FFFFFF` 卡片、`12px` 圆角、`1px solid #E2E8F0`、极轻弥散阴影 `0 1px 3px rgba(15,23,42,0.04)`；单卡严格三层信息（标题 + 至多 2 行摘要 + 等宽元数据与克制微徽标）。
- **四维上拉伴侣抽屉（`NoteCompanionBottomSheet`）**：对齐 PC 340px `RightCompanionPanel`，顶部拖拽手柄 + 4 段胶囊切换（`RAG 问答` / `反向双链` / `大纲` / `局部图谱`）。
- **表单规范**：标签上置、错误提示下置、输入框高度 `48px`、`8px–10px` 圆角、聚焦钴蓝描边，零悬浮占位标签。

---

## 6. 8-Screen Commercial Blueprint
1. **01 · 商业认证页（登录 / 注册）**：顶部点阵品牌抬头（囧 Monogram + `Daylight Workspace`）+ 纯白分段认证卡（账号登录 / 注册新账号）+ 图形验证码 + 底部服务节点配置与 `蜀ICP备2026054363号-1`。
2. **02 · 全部笔记工作台（首页）**：顶栏标题 + 「已同步」绿点微胶囊 & 「全库 RAG」按钮 + 搜索框 + 4 胶囊筛选（全部 / 最近 / 收藏 / 文件夹）+ 精工 3 层笔记卡 + 右下角钴蓝 FAB + 4-Tab 毛玻璃底栏。
3. **03 · 笔记本与多级目录页**：顶部多级面包屑 + 笔记本精工卡片（等宽计数、默认笔记本激活态、端到端加密安全箱琥珀锁）+ 文件夹下钻行卡 + 4-Tab 底栏。
4. **04 · 笔记沉浸阅读 + 四维伴侣抽屉**：纯白无边长文阅读区（代码块、`[[双链]]` 钴蓝徽标）+ 半高圆角上拉 `NoteCompanionBottomSheet`（`RAG 问答 / 反向双链 / 大纲 / 局部图谱`）。
5. **05 · Markdown 写作态 + 行内 AI & 幽灵双链**：极简保存状态顶栏 + 纯白写作纸面 + 键盘上方双层悬浮轨（上层 `GhostLinkSuggestStrip` 钴蓝双链建议 + `InlineAIToolbar` 润色/续写/总结，底层 Markdown 符号栏）。
6. **06 · 随心记跨端传输对话流**：顶栏存储配额等宽进度条（`109.4 MB / 2 GB`）+「全部 / 20分钟临时 / 永久保存」分段胶囊 + 对话流卡片（文本/链接/图片/文件夹、`14:28` 琥珀倒计时、一键转正式笔记）+ 底部极速多模态输入舱。
7. **07 · 全库 RAG 问答 & 局部知识星系图谱**：顶部「知识问答 / 星系图谱」分段切换 + 点阵工程画布星系图谱（钴蓝核 + 钴蓝实线显式双链 + 深青 `#0F766E` 虚线 AI 语义引力）+ 带 `[1]` `[2]` 可溯源引用胶囊与延迟探针的 RAG 问答区。
8. **08 · 我的设置与动态 AI 模型中心**：用户档案与离线队列状态卡 + 2 列动态 AI 模型网格（集成钴蓝「深度思考」与深青「视觉识图」紧凑徽章，零溢出）+ 安全箱主密码 + `v1.0.29` OTA 更新卡 + 4-Tab 底栏。

---

## 7. Strict Anti-Patterns (Banned)
- 严禁在界面任何位置使用 Emoji 充当图标（统一采用 1.5px 极细线条矢量图标）。
- 严禁 AI 紫/粉霓虹渐变（`#7c3aed`、`#8b5cf6`、`#a855f7` 彻底清零）与按钮外发光阴影。
- 严禁使用纯黑 `#000000` 背景或文字。
- 严禁任何横向滚动溢出（390px 视口严格适配）、虚构营销口号或夸张渐变大标题。
