# Prototyle Server

The cloud backend of Prototyle: accounts and sign-in, workspaces and roles, cloud projects with version history, real-time co-editing, published prototypes, comments, notifications and connectors, billing (Stripe, WeChat Pay, Alipay) and Enterprise features (SSO, audit logs, self-hosting).

[中文说明见下方](#中文说明)

- Node.js 20+ · Fastify 5 · PostgreSQL 13+ (plain SQL migrations, no ORM)
- REST API under `/api/v1` (contract: `packages/api/src/client.ts` and `types.ts`)
- WebSocket `/api/v1/realtime?token=<accessToken>`
- Errors are always `{ "error": { "code": "...", "message": "...", "details": ... } }`

## Contents

1. [Quick start (development)](#quick-start-development)
2. [Configuration](#configuration)
3. [Database migrations](#database-migrations)
4. [Tests](#tests)
5. [Self-hosting with Docker](#self-hosting-with-docker)
6. [Getting provider keys](#getting-provider-keys)
7. [URLs to register with providers](#urls-to-register-with-providers)
8. [API overview](#api-overview)
9. [Real-time protocol](#real-time-protocol)
10. [Design notes and limits](#design-notes-and-limits)

## Quick start (development)

```bash
# from the repository root
pnpm install
cd apps/server
cp .env.example .env            # defaults work for local development
# start PostgreSQL, e.g. docker run -d -p 5432:5432 -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=prototyle postgres:16
pnpm dev                        # http://localhost:4000, migrations run on start
```

Without SMTP settings every email (verification links, password resets, invitations) is printed to the server log, so you can sign up and click through locally. Without `JWT_SECRET` a random secret is used in development and sessions end when the server restarts.

Useful scripts (in `apps/server`):

| Command | What it does |
| --- | --- |
| `pnpm dev` | Run with reload (`tsx watch src/index.ts`) |
| `pnpm build` | Bundle to `dist/index.js` and `dist/migrate.js`, copy SQL to `dist/migrations` |
| `pnpm start` | Run the bundle (`node dist/index.js`) |
| `pnpm migrate` | Apply pending migrations and exit |
| `pnpm test` | Vitest against a real PostgreSQL |
| `pnpm typecheck` | `tsc -p .` |

## Configuration

All settings are environment variables; [`.env.example`](./.env.example) lists and explains every one (in English and Chinese). The essentials for production:

| Variable | Notes |
| --- | --- |
| `NODE_ENV=production` | Enables strict checks |
| `DATABASE_URL` | PostgreSQL connection string |
| `PUBLIC_API_URL` | Public https URL of this server, used in every callback URL |
| `PUBLIC_APP_URL` | Public URL of the web app; share links are `${PUBLIC_APP_URL}/#/s/<slug>` |
| `JWT_SECRET` | ≥ 32 characters: `openssl rand -hex 32` |
| `ENCRYPTION_KEY` | 32 bytes (hex or base64), encrypts stored connector and SSO secrets. Keep it stable. |
| `SMTP_*`, `MAIL_FROM` | Outgoing email |
| `TRUST_PROXY=true` | When running behind a reverse proxy |

Every integration switches on only when all of its variables are present: `GET /api/v1/auth/providers` reports the sign-in methods and `GET /api/v1/workspaces/:id/billing` the payment providers this server can use. Unconfigured features answer `501 not_configured`.

`SELF_HOSTED=true` gives every workspace all Enterprise features and turns billing off.

## Database migrations

Migrations are plain SQL files in `src/db/migrations` (`0001_init.sql`, ...), applied in order inside a transaction each and recorded in `schema_migrations`. A PostgreSQL advisory lock makes concurrent starts safe.

- By default the server applies pending migrations on start (`MIGRATE_ON_START=true`).
- To run them separately: `pnpm migrate` (source) or `node dist/migrate.js` (built), with `DATABASE_URL` set.
- To change the schema, add a new numbered file; never edit an applied one.

## Tests

```bash
pnpm --filter @prototyle/server test
```

The tests use a real PostgreSQL. If `TEST_DATABASE_URL` is set (e.g. `postgres://postgres:postgres@localhost:5432/postgres`) it is used; otherwise the test setup starts a throwaway cluster with `initdb` and `pg_ctl` on a random port (PostgreSQL server binaries must be installed; `PG_BIN` can point at their directory; as root the cluster runs as `nobody`). Each test file gets its own database. No test calls a real third-party service: OAuth providers, Stripe, WeChat Pay, Alipay and webhook targets are mocked, with generated RSA keys for signature checks.

Covered: registration, login, refresh-token rotation and reuse detection, email verification and password reset; OAuth with Google (id_token, nonce, PKCE), GitHub, WeChat and Alipay (RSA2 signed responses); account linking; project CRUD, revision conflicts, plan limits, versions; real-time join/patch/ack/broadcast/presence with two WebSocket clients; shares with password, expiry, access modes and watermark; comments, mentions, replies, reactions, guest comments, notification preferences and emails; Feishu, DingTalk and webhook signatures, retries, the SSRF guard; Stripe webhook signatures; WeChat Pay request signing, callback verification and decryption; Alipay signing and notifications; plan expiry reminders; SSO (OIDC) with JIT provisioning; plan gating.

## Self-hosting with Docker

`Dockerfile` (multi-stage, pnpm) and `docker-compose.yml` (PostgreSQL 16 + server) live in this folder. The image is built from the repository root because the server bundles the shared workspace packages.

```bash
cd apps/server
cp .env.example .env
# edit .env: JWT_SECRET, ENCRYPTION_KEY, PUBLIC_API_URL, PUBLIC_APP_URL, SMTP_*, SELF_HOSTED=true ...
docker compose up -d --build
curl http://localhost:4000/health
```

- Compose sets `DATABASE_URL` to its own PostgreSQL; set `POSTGRES_PASSWORD` in `.env` to change the database password.
- Build the image alone with `docker build -f apps/server/Dockerfile -t prototyle-server .` from the repository root.
- Put the server behind an https reverse proxy (nginx, Caddy, a load balancer) and set `TRUST_PROXY=true`. The proxy must pass WebSocket upgrades for `/api/v1/realtime`. Apple sign-in and SAML need https.
- Host the web app (`apps/web`) anywhere static and point it at `PUBLIC_API_URL`; set `PUBLIC_APP_URL` to where it is served.
- Back up the PostgreSQL volume. Project documents, versions and published snapshots are all in the database.
- Several server instances can share one database: background jobs take advisory locks. Real-time rooms are per instance (see limits below), so use sticky sessions or a single instance for co-editing.

Self-hosted servers usually set `SELF_HOSTED=true`, configure SMTP and enterprise SSO, and leave payment variables empty.

## Getting provider keys

Register the callback URLs from the next section with each provider.

**Google** – Google Cloud Console → APIs & Services → Credentials → Create OAuth client ID → *Web application*. Add the redirect URI. Configure the OAuth consent screen (scopes `openid email profile`). Copy the client ID and secret into `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.

**Apple** – Apple Developer → Certificates, Identifiers & Profiles. Create an App ID with *Sign in with Apple*, then a *Services ID* (this is `APPLE_CLIENT_ID`) with your domain and the return URL. Create a key with *Sign in with Apple*, download the `.p8` file (`APPLE_PRIVATE_KEY`), note its Key ID (`APPLE_KEY_ID`) and your Team ID (`APPLE_TEAM_ID`). Apple only accepts https return URLs.

**WeChat (微信)** – WeChat Open Platform (open.weixin.qq.com) → Management Center → Website application. Requires a verified developer account. Set the authorized callback domain to the host of `PUBLIC_API_URL`. Copy AppID / AppSecret into `WECHAT_APP_ID` / `WECHAT_APP_SECRET`. Link your other WeChat apps to the same Open Platform account so users share one `unionid`.

**Alipay (支付宝)** – Alipay Open Platform (open.alipay.com) → create a web/mobile application, add *获取会员信息* (user info) for sign-in and *电脑网站支付* / *当面付* for payments. Choose RSA2 keys: generate the key pair with Alipay's key tool, upload your application public key, and copy your application private key to `ALIPAY_PRIVATE_KEY` and the **Alipay public key** to `ALIPAY_PUBLIC_KEY`. Set the authorization redirect URL. Use `ALIPAY_PAY_*` only if payments use a different application. Sandbox gateway: `https://openapi-sandbox.dl.alipaydev.com/gateway.do`.

**Facebook** – Meta for Developers → Create app → add *Facebook Login* → Valid OAuth Redirect URIs. App ID and App Secret go to `FACEBOOK_APP_ID` / `FACEBOOK_APP_SECRET`. Request the `email` permission.

**GitHub** – Settings → Developer settings → OAuth Apps → New OAuth App. Authorization callback URL as below. Client ID and a generated client secret go to `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`.

**Microsoft** – Microsoft Entra admin center → App registrations → New registration. Supported account types decide `MICROSOFT_TENANT` (`common` for work and personal accounts, `organizations`, `consumers` or a tenant ID). Add a *Web* redirect URI, create a client secret under Certificates & secrets.

**Stripe** – Dashboard → Developers → API keys: secret key to `STRIPE_SECRET_KEY`. Developers → Webhooks → Add endpoint with the URL below and the events `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`; copy the signing secret to `STRIPE_WEBHOOK_SECRET`. Optionally create Products/Prices and set `STRIPE_PRICE_*`; otherwise prices come from the built-in plan table. Enable the Customer Portal (Settings → Billing → Customer portal) for card and invoice management. Use test keys (`sk_test_…`) until you go live.

**WeChat Pay (微信支付)** – WeChat Pay merchant platform (pay.weixin.qq.com). You need a merchant ID (`WECHATPAY_MCH_ID`) bound to an AppID of an official account, mini program or app (`WECHATPAY_APP_ID`). Under Account Center → API security: set the APIv3 key (32 characters, `WECHATPAY_API_V3_KEY`), apply for the merchant API certificate (`apiclient_key.pem` → `WECHATPAY_MCH_PRIVATE_KEY`, its serial number → `WECHATPAY_MCH_SERIAL_NO`), and download the platform certificate or the WeChat Pay public key (`WECHATPAY_PLATFORM_CERT`, its serial / public key ID → `WECHATPAY_PLATFORM_CERT_SERIAL`). Enable Native payment (QR code) and, for mobile browsers, H5 payment with your domain.

**Slack (optional)** – api.slack.com/apps → Create app → OAuth & Permissions: add the bot scope `incoming-webhook` and the redirect URL below. Copy Client ID / Secret. Without these users can still paste an incoming webhook URL.

**Feishu / DingTalk / WeCom / Teams** – no server keys. Users add a custom bot (飞书自定义机器人, 钉钉自定义机器人, 企业微信群机器人) or a Teams workflow webhook to their group and paste its URL (and signing secret for Feishu/DingTalk) in the app.

**Email (SMTP)** – any SMTP service (Amazon SES, SendGrid, Mailgun, Tencent/Alibaba Cloud mail, your own server). Configure SPF/DKIM for the `MAIL_FROM` domain.

## URLs to register with providers

Replace `https://api.example.com` with your `PUBLIC_API_URL`.

| Purpose | URL |
| --- | --- |
| OAuth callback (google, apple, wechat, alipay, facebook, github, microsoft) | `https://api.example.com/api/v1/auth/oauth/<provider>/callback` |
| Enterprise OIDC redirect URI | `https://api.example.com/api/v1/auth/sso/oidc/callback` |
| SAML ACS | `https://api.example.com/api/v1/auth/sso/saml/<workspaceId>/acs` |
| SAML SP entity ID / metadata | `https://api.example.com/api/v1/auth/sso/saml/<workspaceId>/metadata` |
| Stripe webhook | `https://api.example.com/api/v1/billing/webhooks/stripe` |
| WeChat Pay notify URL (sent with each order) | `https://api.example.com/api/v1/billing/webhooks/wechatpay` |
| Alipay notify URL (sent with each order) | `https://api.example.com/api/v1/billing/webhooks/alipay` |
| Slack OAuth redirect | `https://api.example.com/api/v1/connectors/slack/oauth/callback` |

The SSO values are also shown to workspace admins in the SSO settings (`serviceProvider` in `GET /workspaces/:id/sso`).

## API overview

All routes are under `/api/v1`. Authenticated routes take `Authorization: Bearer <accessToken>`.

| Area | Routes |
| --- | --- |
| Health | `GET /health`, `GET /api/v1/health` |
| Auth | `GET /auth/providers`, `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/exchange`, `/auth/verify-email`, `/auth/resend-verification`, `/auth/forgot-password`, `/auth/reset-password` |
| OAuth | `GET /auth/oauth/:provider/start?redirect=…[&link=<accessToken>]`, `GET|POST /auth/oauth/:provider/callback` → redirects to `redirect?code=…` (exchange with `POST /auth/exchange`) or `?error=…&error_description=…` |
| SSO | `GET /auth/sso/lookup?email=`, `GET /auth/sso/start?q=<email or workspace slug>&redirect=`, `GET /auth/sso/oidc/callback`, `POST /auth/sso/saml/:workspaceId/acs`, `GET /auth/sso/saml/:workspaceId/metadata` |
| Me | `GET|PATCH|DELETE /me`, `POST /me/password`, `DELETE /me/providers/:provider`, `GET /me/sessions`, `DELETE /me/sessions/:id` |
| Workspaces | `GET|POST /workspaces`, `GET|PATCH|DELETE /workspaces/:id`, `GET /workspaces/:id/members`, `PATCH|DELETE /workspaces/:id/members/:userId`, `GET|POST /workspaces/:id/invitations`, `DELETE /workspaces/:id/invitations/:invitationId`, `POST /invitations/:token/accept` |
| Projects | `GET|POST /workspaces/:id/projects` (`?q=&cursor=&limit=`), `GET|PUT|PATCH|DELETE /projects/:id`, `POST /projects/:id/duplicate`, `GET|POST /projects/:id/versions`, `GET /projects/:id/versions/:versionId`, `POST /projects/:id/versions/:versionId/restore`, `GET /projects/:id/mentionable` |
| Shares | `GET|POST /projects/:id/shares`, `PATCH|DELETE /shares/:id`, public: `GET /public/shares/:slug`, `POST /public/shares/:slug/unlock`, `GET /public/shares/:slug/prototype` (header `x-share-token`), `GET|POST /public/shares/:slug/comments` |
| Comments | `GET|POST /projects/:id/comments`, `PATCH|DELETE /comments/:id`, `POST /comments/:id/resolve`, `POST /comments/:id/reactions` |
| Notifications | `GET /notifications`, `POST /notifications/read`, `GET|PUT /notifications/preferences` |
| Connectors | `GET|POST /workspaces/:id/connectors`, `PATCH|DELETE /connectors/:id`, `POST /connectors/:id/test`, `GET /connectors/:id/deliveries`, `GET /connectors/slack/oauth/start|callback` |
| Billing | `GET /billing/plans`, `GET /workspaces/:id/billing`, `POST /workspaces/:id/billing/{checkout,portal,cancel,resume,seats,plan}`, `GET /billing/orders/:id`, `GET /invoices/:id/html`, `POST /billing/webhooks/{stripe,wechatpay,alipay}`, `POST /enterprise/leads` |
| Enterprise | `GET|PUT /workspaces/:id/sso`, `GET /workspaces/:id/audit-logs`, `GET /workspaces/:id/audit-logs/export?token=` (CSV) |

Notable error codes: `validation_error` (400), `unauthorized` / `refresh_token_reused` / `password_required` (401), `forbidden` / `sso_required` (403), `not_found` (404), `revision_conflict` (409, `details.revision`), `share_expired` (410), `plan_limit` (402), `payment_required` (402, seat increase on a prepaid plan: pay through checkout), `not_configured` (501).

Generic webhook connectors sign each request: `X-Prototyle-Timestamp: <unix seconds>` and `X-Prototyle-Signature: sha256=<hex HMAC-SHA256(secret, "<timestamp>.<raw body>")>`, plus `X-Prototyle-Event` and `X-Prototyle-Delivery`. Failed deliveries are retried (3 attempts in total) and logged.

## Real-time protocol

Connect to `wss://<api>/api/v1/realtime?token=<accessToken>` (an invalid token closes with code 4401). Messages are JSON (`ClientMessage` / `ServerMessage` in `packages/api/src/types.ts`):

- `join {projectId, revision}` → `joined {revision, clientId, peers, catchUp}`; `catchUp` holds the patches since `revision` or a full `project` snapshot.
- `patch {projectId, baseRevision, patches, opId}` → `ack {opId, revision}` to the sender, `patch {revision, patches, fromClientId, userId}` to the others, or `reject {opId, reason}` (`not_joined`, `forbidden`, `plan_limit`, `stale`, `apply_failed`, ...). Patches are applied with `applyProjectPatches` from `@prototyle/core`. A save over HTTP is broadcast as a root `replace` patch.
- `presence {projectId, presence}` → `presence` to the others (each client gets a color); leaving or disconnecting sends `peer-left`.
- `notification` and `comment` events are pushed to signed-in clients. `ping` → `pong`.

Co-editing requires a plan with the `realtime` feature (Team, Enterprise, self-hosted) and an editor role.

## Design notes and limits

- Access tokens are HS256 JWTs (15 minutes). Refresh tokens rotate on every use; presenting a used one revokes the whole session (`refresh_token_reused`). Passwords use scrypt. Connector and SSO secrets are encrypted with AES-256-GCM.
- OAuth flows use a state stored in the database plus an http-only binding cookie (login-CSRF protection), PKCE where supported and nonce checks for OpenID Connect. Redirects are only allowed to `PUBLIC_APP_URL`, `CORS_ORIGINS`, the desktop scheme (`prototyle://`) and, outside production, localhost. Apple and SAML post back cross-site, which needs https for the `SameSite=None` cookie.
- Webhook URLs are checked against private, loopback and link-local addresses when saved and again on every connection (DNS rebinding); redirects are not followed.
- WeChat Pay and Alipay plans are prepaid periods that do not renew by themselves; reminders go out 7 and 1 days before the end and the plan expires afterwards. Stripe plans are subscriptions synced from webhooks. Invoices are numbered `PT-YYYY-NNNNNN` and printable at `/invoices/:id/html`.
- Enterprise plans are sales-assisted: `POST /workspaces/:id/billing/plan` with `enterprise` answers `contact_sales`; set the plan for a customer with an SQL update on `subscriptions` (or use self-hosted mode).
- The real-time hub uses an in-memory pub/sub (`src/realtime/pubsub.ts`). A `PubSub` interface is there for a Redis/NATS implementation; until then run co-editing on one instance or with sticky sessions per project.
- Each real-time patch rewrites the project's JSON document; very large projects with many simultaneous editors will be bound by database write throughput.
- SAML sign-in is implemented with `@node-saml/node-saml` and covered by configuration and metadata tests; the OIDC flow is tested end to end. Test SAML with your IdP before rollout.

---

## 中文说明

Prototyle 云端服务：账号与登录、团队空间与权限、云端项目与版本历史、实时协作、原型发布、评论、通知与消息连接器、计费（Stripe、微信支付、支付宝）以及企业版功能（单点登录、审计日志、私有部署）。

- Node.js 20+ · Fastify 5 · PostgreSQL 13+（纯 SQL 迁移，无 ORM）
- REST 接口前缀 `/api/v1`（接口约定见 `packages/api/src/client.ts` 与 `types.ts`）
- WebSocket 地址 `/api/v1/realtime?token=<accessToken>`
- 错误格式统一为 `{ "error": { "code": "...", "message": "...", "details": ... } }`

### 本地开发

```bash
pnpm install                     # 在仓库根目录执行
cd apps/server
cp .env.example .env             # 本地开发直接使用默认值即可
# 启动 PostgreSQL，例如：docker run -d -p 5432:5432 -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=prototyle postgres:16
pnpm dev                         # http://localhost:4000，启动时自动执行迁移
```

未配置 SMTP 时，所有邮件（验证邮箱、重置密码、邀请）都会输出到服务日志，便于本地注册和调试。

### 配置

所有配置均通过环境变量设置，[`.env.example`](./.env.example) 中逐项给出了中英文说明。生产环境至少需要：`NODE_ENV=production`、`DATABASE_URL`、`PUBLIC_API_URL`、`PUBLIC_APP_URL`、`JWT_SECRET`（`openssl rand -hex 32`）、`ENCRYPTION_KEY`（32 字节，请勿更换）、`SMTP_*` 与 `MAIL_FROM`；部署在反向代理后请设置 `TRUST_PROXY=true`。

每项第三方集成只有在其全部变量都填写后才会启用；未配置的功能返回 `501 not_configured`。设置 `SELF_HOSTED=true` 后所有空间获得企业版功能，并关闭计费。

### 数据库迁移

迁移文件为 `src/db/migrations` 下按序编号的 SQL 文件，逐个在事务中执行，并记录在 `schema_migrations` 表中；通过 PostgreSQL 咨询锁保证多实例同时启动时的安全。默认在启动时自动迁移（`MIGRATE_ON_START=true`），也可手动执行 `pnpm migrate` 或 `node dist/migrate.js`。修改表结构时请新增迁移文件，不要修改已执行过的文件。

### 测试

```bash
pnpm --filter @prototyle/server test
```

测试使用真实的 PostgreSQL：若设置了 `TEST_DATABASE_URL` 则直接使用，否则测试会用 `initdb` 与 `pg_ctl` 在随机端口临时启动一个数据库实例（需安装 PostgreSQL 服务端程序，可用 `PG_BIN` 指定目录；以 root 运行时会以 `nobody` 用户启动）。每个测试文件使用独立的数据库。测试不会调用任何真实的第三方服务：OAuth、Stripe、微信支付、支付宝和 Webhook 均为模拟，签名校验使用临时生成的 RSA 密钥。

### 使用 Docker 私有部署

```bash
cd apps/server
cp .env.example .env
# 编辑 .env：JWT_SECRET、ENCRYPTION_KEY、PUBLIC_API_URL、PUBLIC_APP_URL、SMTP_*、SELF_HOSTED=true 等
docker compose up -d --build
curl http://localhost:4000/health
```

- `docker-compose.yml` 包含 PostgreSQL 16 与服务端，`DATABASE_URL` 自动指向内置数据库；可在 `.env` 中设置 `POSTGRES_PASSWORD` 修改数据库密码。
- 单独构建镜像：在仓库根目录执行 `docker build -f apps/server/Dockerfile -t prototyle-server .`。
- 生产环境请在前面放置 https 反向代理（nginx、Caddy 或负载均衡），设置 `TRUST_PROXY=true`，并允许 `/api/v1/realtime` 的 WebSocket 升级。Apple 登录和 SAML 需要 https。
- Web 前端（`apps/web`）可部署到任意静态托管，并指向 `PUBLIC_API_URL`。
- 请定期备份 PostgreSQL 数据卷：项目、历史版本和已发布的原型快照都保存在数据库中。
- 多个服务实例可共用一个数据库（后台任务有数据库锁），但实时协作的房间目前在单实例内存中，协作场景请使用单实例或按项目的会话保持。

### 获取各平台密钥

请先在各平台登记下表中的回调地址（将 `https://api.example.com` 替换为你的 `PUBLIC_API_URL`）。

| 用途 | 地址 |
| --- | --- |
| 第三方登录回调 | `https://api.example.com/api/v1/auth/oauth/<provider>/callback` |
| 企业 OIDC 回调 | `https://api.example.com/api/v1/auth/sso/oidc/callback` |
| SAML ACS | `https://api.example.com/api/v1/auth/sso/saml/<workspaceId>/acs` |
| SAML 元数据 / Entity ID | `https://api.example.com/api/v1/auth/sso/saml/<workspaceId>/metadata` |
| Stripe Webhook | `https://api.example.com/api/v1/billing/webhooks/stripe` |
| 微信支付通知（随订单自动提交） | `https://api.example.com/api/v1/billing/webhooks/wechatpay` |
| 支付宝异步通知（随订单自动提交） | `https://api.example.com/api/v1/billing/webhooks/alipay` |
| Slack OAuth 回调 | `https://api.example.com/api/v1/connectors/slack/oauth/callback` |

- **微信登录**：在微信开放平台（open.weixin.qq.com）完成开发者资质认证，创建“网站应用”，授权回调域填写 `PUBLIC_API_URL` 的域名，将 AppID / AppSecret 填入 `WECHAT_APP_ID` / `WECHAT_APP_SECRET`。把公众号、小程序等绑定到同一开放平台账号，用户即可共享同一个 `unionid`。
- **支付宝登录与支付**：在支付宝开放平台（open.alipay.com）创建网页/移动应用，开通“获取会员信息”（登录）和“电脑网站支付”“当面付”（支付）。签名方式选 RSA2：用支付宝密钥工具生成密钥对并上传应用公钥；`ALIPAY_PRIVATE_KEY` 填应用私钥，`ALIPAY_PUBLIC_KEY` 填**支付宝公钥**。若支付使用另一个应用，请填写 `ALIPAY_PAY_*`。沙箱网关：`https://openapi-sandbox.dl.alipaydev.com/gateway.do`。
- **微信支付（APIv3）**：在微信支付商户平台（pay.weixin.qq.com）获取商户号（`WECHATPAY_MCH_ID`），并关联公众号 / 小程序 / App 的 AppID（`WECHATPAY_APP_ID`）。在“账户中心 → API 安全”中设置 APIv3 密钥（32 位，`WECHATPAY_API_V3_KEY`），申请商户 API 证书（`apiclient_key.pem` 填入 `WECHATPAY_MCH_PRIVATE_KEY`，证书序列号填入 `WECHATPAY_MCH_SERIAL_NO`），下载平台证书或“微信支付公钥”（填入 `WECHATPAY_PLATFORM_CERT`，序列号 / 公钥 ID 填入 `WECHATPAY_PLATFORM_CERT_SERIAL`）。开通 Native 支付（扫码）及 H5 支付。
- **Stripe**：在 Stripe 后台获取 Secret key（`STRIPE_SECRET_KEY`）；在 Webhooks 中添加上表地址，订阅 `checkout.session.completed`、`customer.subscription.*`、`invoice.paid`、`invoice.payment_failed`，签名密钥填入 `STRIPE_WEBHOOK_SECRET`；如需管理卡片和发票，请启用 Customer Portal。上线前请使用测试密钥。
- **Google / Apple / Facebook / GitHub / Microsoft**：分别在 Google Cloud Console、Apple Developer、Meta for Developers、GitHub OAuth Apps、Microsoft Entra 中创建 OAuth 应用并登记回调地址，详见上文英文部分的逐步说明。
- **飞书 / 钉钉 / 企业微信 / Teams**：无需服务端密钥。用户在群内添加自定义机器人（飞书、钉钉可开启“签名校验”），在 Prototyle 中粘贴 Webhook 地址和签名密钥即可。
- **Slack（可选）**：在 api.slack.com/apps 创建应用，添加 `incoming-webhook` 权限和回调地址后填写 `SLACK_CLIENT_ID` / `SLACK_CLIENT_SECRET`；不配置时用户也可以直接粘贴 Incoming Webhook 地址。
- **邮件**：任意 SMTP 服务均可（阿里云 / 腾讯云邮件推送、Amazon SES、SendGrid 等），请为 `MAIL_FROM` 的域名配置 SPF / DKIM。

### 说明与限制

- 访问令牌为 15 分钟有效的 HS256 JWT；刷新令牌每次使用后轮换，重复使用旧令牌会注销整个会话。密码使用 scrypt 存储，连接器与 SSO 密钥使用 AES-256-GCM 加密。
- 通用 Webhook 请求带有 `X-Prototyle-Timestamp` 与 `X-Prototyle-Signature: sha256=<HMAC-SHA256(secret, "时间戳.原始请求体") 的十六进制>`；失败会重试（共 3 次）并记录投递日志。Webhook 地址在保存和每次连接时都会校验，禁止访问内网、回环等地址。
- 微信支付与支付宝为预付费套餐，不会自动续费，到期前 7 天和 1 天发送提醒，到期后自动降级；Stripe 为自动续费订阅。发票编号格式为 `PT-YYYY-NNNNNN`，可在 `/invoices/:id/html` 打印。
- 企业版需联系销售开通（可在数据库 `subscriptions` 表中为客户设置套餐，或使用私有部署模式）。
- 实时协作目前使用进程内的发布/订阅，已预留 `PubSub` 接口，可扩展为 Redis / NATS 以支持多实例。
