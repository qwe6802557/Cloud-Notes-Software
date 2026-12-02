# Design System: 囧人云笔记 · Cloud Notes（商业版全站设计宪法）

> **设计基准**：Stitch 项目 `Cloud Notes Design System`（Daylight Editorial + Slate Dark 双套语义化视觉规范），覆盖 Web 商业门户、双栏品牌认证、核心 Markdown 工作台、全景知识网络图谱、随心记跨端暂存、设置中心与管理员 AI 模型控制台，并原生兼容 Electron 桌面端。

---

## 1. Visual Theme & Atmosphere
- **核心气质**：瑞士建筑极简秩序 × 温润纸感长文写作体验（Daylight Editorial Commercial SaaS），克制、精密、高信噪比。
- **Density（信息密度）**：门户页舒展留白（`4/10`），工作台精密克制（`5/10`），数据控制台高清晰有序（`6/10`）。
- **Variance（布局变化度）**：门户页采用非对称 Hero 与交错 Bento 网格（`7/10`），工作台严格遵循 `56px` 主轨 + `260px` 目录树 + 宽幅画布 + `340px` 伴侣栏的工程网格（`4/10`）。
- **Motion（动效哲学）**：基于 `transform` 与 `opacity` 的克制微交互（`150ms–220ms cubic-bezier(0.22, 1, 0.36, 1)`），零浮夸发光与廉价弹跳。

---

## 2. Color Palette & Semantic Roles

### 浅色商业主调（Daylight Editorial — 默认）
- **Canvas Neutral** (`#F8FAFC`) — 应用底层画布、主功能轨、目录树副栏、点阵底纹底板
- **Pure Surface** (`#FFFFFF`) — 编辑器写作纸面、认证卡片、弹窗容器、消息卡片
- **Subtle Surface** (`#F1F5F9`) — 悬停态、次级分段胶囊底色、代码块底色
- **Primary Ink** (`#0F172A`) — 标题、主标签与高权重信息（严禁纯黑 `#000000`）
- **Body Ink** (`#1E293B`) — 长文正文护眼软墨色
- **Secondary Ink** (`#64748B`) — 说明文案、时间戳、元数据
- **Muted Ink** (`#94A3B8`) — 占位符、极弱提示与次级图标
- **Hairline Border** (`#E2E8F0`) — 1px 建筑级精密分割线与卡片描边
- **Brand Cobalt CTA** (`#0958D9`) — 主按钮填充色（搭配 `#FFFFFF` 白字满足 WCAG AA 4.5:1+ 对比度）
- **Brand Cobalt Accent** (`#1890FF`) — 品牌强调色、焦点环、激活态指示线与链接高亮
- **Cobalt Tint / Soft** (`#EFF6FF` / `#DBEAFE`) — 激活态胶囊底色、`[[双链]]` 徽标与「深度思考」能力标签底色
- **Semantic Emerald** (`#059669` / `#ECFDF5`) — 已同步、永久保留、低延迟探针徽标
- **Semantic Amber** (`#D97706` / `#FFFBEB`) — 安全箱加密锁、20 分钟临时倒计时、中等延迟
- **Semantic Slate Teal** (`#0F766E` / `#F0FDFA`) — 「视觉识图」能力标签与 AI 语义引力虚线
- **Semantic Crimson** (`#DC2626` / `#FEF2F2`) — 删除确认、冲突告警、探针失败与临近过期

### 墨炭深色配套（Slate Dark — `[data-theme="dark"]`）
- **Canvas Ground** (`#0B1120`) — 深石板底层画布
- **Surface Card** (`#0F172A`) — 主卡片与编辑区表面
- **Elevated Surface** (`#1E293B`) — 弹窗、浮层与命令面板
- **Primary / Secondary Ink** (`#F8FAFC` / `#94A3B8`)
- **Hairline Border** (`rgba(248, 250, 252, 0.09)`)
- **Accent Sky / CTA** (`#38BDF8` / `#1677FF`)

---

## 3. Brand Identity: Architectural 囧 Monogram
- 以汉字 **「囧」** 为结构基因进行瑞士建筑极简几何抽象：平滑圆角方框容器（钴蓝渐变 `#1677FF → #0958D9`）内嵌纯白圆角方窗、上方对称折角斜梁与下方居中知识节点方块。
- 提供 `cobalt`（标准彩标）、`dark`（深墨底标）、`mono`（单色线框）三态，全端统一于 Web Favicon、门户导航、认证页、56px 主轨及 Electron 桌面安装包。

---

## 4. Typography Architecture
- **Display & UI Sans**：`'Plus Jakarta Sans', 'Noto Sans SC', -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif`
- **Editorial Reading（正文长文）**：默认支持 `LXGW WenKai Screen`（霞鹜文楷）与 `Noto Sans SC`（思源黑体）自由切换，行高 `1.75`，字号 `14px / 16px / 18px`。
- **Monospace Metadata**：`'JetBrains Mono', SFMono-Regular, Consolas, monospace` — 专用于代码块、延迟探针（`1602 ms`）、倒计时（`14:28`）、文件体积、配额数字与快捷键（`Ctrl+K`）。

---

## 5. Layout & Component Architecture
- **商业门户官网（`/` 未登录态 & `/welcome`）**：顶部悬浮架构导航 + 45:55 非对称 Hero（左侧文案单主 CTA + 右侧高定工作台预览视窗）+ 交错不对称 Bento 能力矩阵 + 全端分发区（动态对接 `/api/app/check-update`）+ 极简 Footer；`<768px` 严格单列折叠、零横向溢出。
- **双栏品牌认证页（`/login` & `/register`）**：55:45 左右分栏 `AuthSplitShell`（左点阵品牌视窗 + 右纯白表单卡片含顶部分段切换）。
- **工作台双层导航架构**：左侧 `56px PrimaryIconRail`（Logo / 笔记 / 知识网络 / 随心记 / `Ctrl+K` / 管理员模型台 / 同步 / 设置 / 主题 / 头像）+ `260px` 可折叠目录树副栏（切入图谱或随心记时自动收起释放全宽）。
- **核心写作区与多维伴侣栏**：IDE 多标签页 + 44px 三段精简顶栏 + ByteMD 纸感编辑/预览/分屏画布 + 28px 极细底栏；右侧 `340px` 4-Tab 统一 `RightCompanionPanel`（`RAG 问答` / `反链双链` / `大纲` / `局部图谱`），开启双栏分屏或 `<1280px` 自动切为悬浮覆盖层。
- **弹窗与数据表**：1px 极细边框、弥散柔影、清晰标题/副标题层级，全站零 `#7c3aed` 紫色残留。

---

## 6. Anti-Patterns (Strict Bans)
- 严禁在界面任意位置使用 Emoji 充当图标（统一使用 `1.5px` 细线条矢量图标）。
- 严禁 AI 紫/粉霓虹渐变（`#7c3aed` 清零）与外发光按钮阴影。
- 严禁使用纯黑 `#000000` 背景或文字。
- 严禁门户页出现等宽 3 列模板卡片、居中平庸 Hero 或任何虚构的性能统计数字。
