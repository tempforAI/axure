# 架构说明

## 总览

```
            ┌──────────── packages/core ────────────┐
            │ 文档模型 · 表达式 · 编辑操作 · 撤销重做 │
            └───────────────────────────────────────┘
               ▲                ▲               ▲
   packages/runtime      packages/editor     packages/api
   播放器与导出           React 编辑器界面     接口类型 · 计划 · 客户端
        ▲    ▲             ▲        ▲            ▲      ▲
        │    └─────────────┤        │            │      │
   apps/web（网页版）───────┘   apps/desktop（桌面版） apps/server（云端）
```

四个包都以 TypeScript 源码形式导出，由各应用的打包器（Vite、esbuild、tsup）直接编译。

## packages/core

- **文档模型**（`model.ts`）：项目由页面、母版、组件库、全局变量、自适应视图、注释字段、样式组成。每个页面或母版是一个「图」：`widgets` 是按 ID 索引的组件表，`rootIds` 是顶层顺序。组合用 `childIds`，动态面板的每个状态和中继器的模板各自有子组件列表，子组件坐标相对于容器。这种扁平结构让任何修改都能写成按 ID 定位的补丁。
- **编辑操作**（`ops.ts`）：新增、删除、移动、对齐、分布、组合、转动态面板、转中继器、转母版、复制粘贴（重新生成 ID 并改写交互里的引用）等，全部是纯函数，作用在 Immer 草稿上。
- **撤销重做**（`history.ts`）：每次修改用 Immer 生成正反向补丁，连续拖动这类操作按合并键合成一步。实时协作直接传这些补丁。
- **表达式**（`expression.ts`）：`[[ ]]` 里的表达式先分词、再用 Pratt 解析器生成语法树，最后在白名单内求值。只能访问自有属性和列出的方法，无法碰到原型链或全局对象。
- **交互**（`interactions.ts`）：事件 → 用例 → 条件 → 动作的数据结构、条件求值、动作的文字描述。
- **序列化**（`serialization.ts`）：`.prototyle` 文件就是带版本号的 JSON，读入时做结构校验和版本迁移。

## packages/runtime

- **播放器**：用原生 DOM 渲染页面和组件，执行交互、变量、动态面板切换、中继器数据操作、动画、自适应视图切换。预览窗口、分享页、导出的 HTML 都用它。
- **独立打包**：`pnpm --filter @prototyle/runtime build` 生成 `dist/prototyle-player.js`，网页版和桌面版构建时会把它复制进去，导出 HTML 时内嵌这个文件，所以导出的原型可以离线打开。
- **导出**：HTML（多文件 zip 或单文件）、PNG/JPG（html2canvas）、PDF（jsPDF）、规格说明文档（可用 Word 打开的 HTML）。

## packages/editor

React 18 + zustand。主要目录：`store`（文档、视口、选择、界面状态、剪贴板）、`canvas`（画布、组件层、选择框、标尺、吸附、行内文字编辑）、`panels`（页面、组件库、母版、大纲、注释、评论、样式）、`interactions`（交互面板和动作编辑器）、`dialogs`、`menus`、`collab`（实时协作和评论层）、`storage`（本地 IndexedDB、云端、文件、内存）。

编辑器不直接依赖运行环境。宿主（网页版或桌面版）通过 `EditorProps` 传入：

- `StorageAdapter`：项目的列出、读取、保存、版本历史
- `PlatformBridge`：打开和保存文件、预览窗口、原生菜单命令、播放器地址
- `CloudContext`：登录用户、工作区、API 客户端、实时连接（可选）

另外有两个轻量子入口：`@prototyle/editor/i18n` 和 `@prototyle/editor/storage`，让网页版首页不必加载整个编辑器。

## packages/api

前后端共用的接口类型、付费计划表（`plans.ts`）、`ApiClient`（自动续期令牌、并发请求共用一次刷新）、`RealtimeClient`（断线重连）。

## apps/server

Fastify 5 + PostgreSQL（`pg`），所有接口在 `/api/v1` 下：

| 模块 | 内容 |
| --- | --- |
| `routes/auth.ts`、`oauth/*`、`services/sso.ts` | 注册登录、令牌轮换（检测刷新令牌重用）、七个第三方登录、OIDC 和 SAML 单点登录、桌面版登录接力 |
| `routes/projects.ts` | 云端项目、修订号乐观锁（冲突返回 409）、版本历史、缩略图 |
| `routes/realtime.ts`、`realtime/*` | WebSocket 实时协作：广播补丁、在线状态、光标 |
| `routes/shares.ts` | 发布分享、密码、有效期、访问范围 |
| `routes/comments.ts` | 钉住评论、回复、@、解决 |
| `routes/notifications.ts`、`services/connectors/*` | 站内与邮件通知、飞书 / Slack / 钉钉 / 企业微信 / Teams / Webhook / 邮件，投递记录和重试 |
| `routes/billing.ts`、`services/billing/*` | Stripe 订阅、微信支付和支付宝扫码订单、席位、发票、到期处理 |
| `routes/enterprise.ts` | 企业版咨询、SSO 配置、审计日志 |

安全要点：密码用 scrypt 哈希；第三方登录用 state 加 PKCE 并绑定浏览器 Cookie；所有回跳地址走白名单；连接器密钥和 SSO 证书用 `ENCRYPTION_KEY` 加密存储；对外请求的 Webhook 地址会检查不能指向内网；登录类接口有限流。

## apps/web

Vite + React，`HashRouter`，所以能部署在任意静态托管（包括 GitHub Pages）。不配置 `VITE_API_URL` 时是纯本地模式。编辑器、预览、分享页和设置页按需加载。

## apps/desktop

Electron。主进程负责窗口、原生菜单、文件读写（保存时先写临时文件再替换，并留 `.bak`）、最近文件、`prototyle://` 协议（登录回跳和双击打开文件）、用系统钥匙串加密保存登录令牌。渲染进程运行在 `app://` 自定义协议下，开启上下文隔离和沙箱，内容安全策略只允许连接设置里的服务器。渲染进程只能通过预加载脚本暴露的 `prototyleDesktop` 接口调用主进程，且只能读写用户在对话框里选过的路径。

## 数据同步与冲突

- 本地项目：自动保存到 IndexedDB（网页版）或 `.prototyle` 文件（桌面版），并保留最近 50 个版本。
- 云端项目：保存时带上当前修订号，服务端发现修订号过期就返回 409，编辑器弹出冲突对话框（载入最新、另存副本或覆盖）。开启实时协作时，修改以补丁形式即时同步，不会产生冲突。
