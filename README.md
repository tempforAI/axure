# Prototyle

Prototyle 是一套交互原型设计工具：在画布上拖拽组件、搭页面，给组件加上事件、条件和动作，就能做出可以点击、可以演示的高保真原型，再发布到云端分享给团队和客户评论。

它有三种形态，共用同一套编辑器内核：

| 形态 | 说明 | 代码位置 |
| --- | --- | --- |
| 桌面版 | Windows / macOS / Linux 安装包。创作功能完全离线可用，项目保存为本地 `.prototyle` 文件；登录后也能打开云端项目 | `apps/desktop` |
| 网页版 | 浏览器里就能用全部编辑功能。不连云端时项目存在本浏览器里；连上云端就是完整的在线售卖版（注册、订阅、团队） | `apps/web` |
| 云端服务 | 账号与第三方登录、云端项目与版本、发布分享、评论、实时协作、通知与连接器、订阅支付、企业 SSO 和审计日志 | `apps/server` |

> 服务器目前只写好了代码，没有部署到任何地方。第三方服务的密钥都是占位符，见下文「配置密钥」。

## 功能一览

**编辑器**
- 页面树与文件夹、母版、组件库（基础、表单、容器、流程图、标注）和自定义组件库
- 画布：拖拽、对齐吸附、标尺与参考线、缩放、旋转、组合、图层、锁定和隐藏、样式面板（填充、边框、阴影、圆角、文字）
- 动态面板（多状态）、中继器（数据集、排序、筛选、分页）、表格、树、菜单
- 交互：事件 → 用例（条件分支）→ 动作。动作包括页面跳转、显示隐藏、切换面板状态、设置文本、移动、旋转、改尺寸、设置变量、中继器操作、等待、打开链接等，可带动画
- 全局变量与 `[[ ]]` 表达式（安全沙箱，内置字符串、数学、日期函数）
- 自适应视图、组件注释与自定义注释字段
- 撤销重做、自动保存、版本历史、查找
- 预览、导出 HTML（可离线打开）、导出图片、导出 PDF、生成规格说明文档
- 中文和英文界面，浅色和深色主题

**云端与协作**
- 发布分享链接：公开、仅工作区成员或指定邮箱可见；访问密码、有效期、起始页；可选允许评论、显示注释、下载 HTML
- 在原型上钉评论：回复、@ 成员、标记已解决、按页面分组、可直接链接到某条评论
- 团队工作区与角色（所有者、管理员、编辑者、评论者、查看者），邮件邀请成员
- 多人实时协作编辑与在线状态（团队版及以上）

**账号与登录**
- 邮箱密码注册、邮箱验证、找回密码
- Google、Apple、微信、支付宝、Facebook、GitHub、Microsoft 第三方登录
- 企业单点登录（OIDC、SAML）
- 桌面版可在应用内登录，也可「用浏览器登录」，登录后自动回到桌面版

**通知与连接器**
- 站内通知、邮件通知（可设每日摘要），每类事件可单独开关
- 飞书、Slack、钉钉、企业微信、Microsoft Teams、签名 Webhook、邮件列表

**付费**
- 免费版、专业版、团队版、企业版；按月或按年（年付约省 17%）；人民币和美元两套价格
- Stripe 信用卡订阅、微信支付扫码、支付宝扫码
- 订阅管理：升降级、增减席位、取消与恢复、发票列表、用量显示
- 企业版联系销售表单、SSO、审计日志、私有部署

## 付费计划

| 计划 | 价格 | 主要内容 |
| --- | --- | --- |
| 免费版 | 0 | 3 个云端项目、3 个分享链接、100 MB、版本历史 7 天，分享页带水印 |
| 专业版 | ¥39 / 月或 ¥390 / 年；$6 / 月或 $60 / 年 | 云端项目和分享不限、10 GB、版本历史 1 年、去水印、分享密码和有效期、全部组件和高级交互 |
| 团队版 | 每席位 ¥69 / 月或 ¥690 / 年；$10 / 月或 $100 / 年，至少 2 席 | 专业版全部内容，加团队工作区、角色权限、实时协作、连接器和 Webhook、团队组件库、100 GB、版本历史不限 |
| 企业版 | 联系销售，至少 20 席 | 团队版全部内容，加 SSO、审计日志、私有部署、优先支持、自定义域名 |

本地创作（桌面版离线和网页版本地项目）不受计划限制。价格和限额都写在 `packages/api/src/plans.ts`，改这一个文件，网页定价页和服务端校验会一起变。

## 仓库结构

```
packages/
  core      文档模型、表达式引擎、编辑操作、撤销重做、序列化（纯 TypeScript，无界面）
  runtime   原型播放器（预览和分享页用），以及 HTML / 图片 / PDF / 规格说明导出
  editor    React 编辑器界面，桌面版和网页版共用
  api       前后端共享的接口类型、付费计划、带自动续期的 API 客户端
apps/
  server    云端服务（Fastify + PostgreSQL）
  web       网页版（Vite + React）
  desktop   桌面版（Electron）
docs/       架构说明、密钥配置、私有部署
```

更多细节见 [docs/architecture.md](docs/architecture.md)。

## 本地运行

需要 Node.js 22 和 pnpm 10（`corepack enable` 即可）。

```bash
pnpm install
pnpm --filter @prototyle/runtime build   # 先生成独立播放器，预览和导出 HTML 要用

pnpm dev:web        # 网页版 http://localhost:5173 ，不连云端也能完整使用编辑器
pnpm dev:desktop    # 桌面版开发模式
pnpm dev:server     # 云端服务 http://localhost:4000 ，需要 PostgreSQL，见下文
```

启动本地云端服务：

```bash
cd apps/server
cp .env.example .env    # 至少填 DATABASE_URL、JWT_SECRET、ENCRYPTION_KEY
pnpm dev                # 启动时自动建表
```

也可以用 Docker 一次起好数据库和服务：`cd apps/server && docker compose up -d --build`。

让网页版连上本地服务：在 `apps/web/.env.local` 写 `VITE_API_URL=http://localhost:4000`。桌面版在「设置」里填服务器地址，默认就是 `http://localhost:4000`。

## 测试与构建

```bash
pnpm typecheck      # 全仓类型检查
pnpm test           # 全部测试；服务端测试会自己起临时 PostgreSQL，或使用 TEST_DATABASE_URL
pnpm build:web      # 网页版静态文件 → apps/web/dist
pnpm build:server   # 服务端 → apps/server/dist
pnpm build:desktop  # 当前系统的桌面安装包 → apps/desktop/release
```

## 用 GitHub 编译和调试

编译都在 GitHub Actions 上完成，自己的电脑不需要装各平台工具链：

| 工作流 | 什么时候运行 | 做什么 |
| --- | --- | --- |
| `ci.yml` | 每次推送和 PR | 带 PostgreSQL 跑全仓类型检查和测试；构建网页版和服务端并上传为构建产物；试构建服务端 Docker 镜像（不推送） |
| `desktop.yml` | 每次推送和 PR，以及打 `v*` 标签时 | 在 Windows、macOS、Ubuntu 上构建安装包并上传为构建产物：Windows 安装版和便携版（x64、arm64），macOS DMG 和 ZIP（Intel、Apple 芯片），Linux AppImage、deb、tar.gz。打标签时只建草稿 Release，不会公开发布 |
| `pages.yml` | 只能手动运行 | 把网页版部署到 GitHub Pages。这是公开部署，需要时在 Actions 页面手动运行 |

在仓库 Actions 页面打开某次运行，页面底部的 Artifacts 里可以下载安装包和网页版构建结果。安装包还没有代码签名，Windows 和 macOS 第一次打开时会有安全提示。

## 配置密钥

第三方集成都已写好，只差密钥。照 `apps/server/.env.example` 填写，每一项都有中英文说明；没填密钥的登录方式和支付方式会自动隐藏。各平台去哪里申请、回调地址怎么填，见 [docs/configuration.md](docs/configuration.md)。

## 私有部署

企业版客户可以把服务端部署在自己的服务器上，见 [docs/self-hosting.md](docs/self-hosting.md)。

## 名称与素材

Prototyle 的名称、图标和界面素材都是原创的，不使用其他产品的商标、图标或界面截图。
