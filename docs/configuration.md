# 配置密钥

服务端所有配置都在 `apps/server/.env`（模板是 `apps/server/.env.example`，每项都有中英文注释）。下面 `API` 指 `PUBLIC_API_URL`，例如 `https://api.example.com`；`APP` 指 `PUBLIC_APP_URL`，即网页版地址。

没有填密钥的登录方式不会出现在登录页，没有填密钥的支付方式不会出现在结算页，所以可以只配一部分。

## 必填

| 变量 | 说明 |
| --- | --- |
| `DATABASE_URL` | PostgreSQL 16 连接串 |
| `JWT_SECRET` | 至少 32 个字符的随机串，签发登录令牌用 |
| `ENCRYPTION_KEY` | 32 字节随机数的 base64，用来加密数据库里保存的连接器密钥和 SSO 证书。生成：`openssl rand -base64 32` |
| `PUBLIC_API_URL`、`PUBLIC_APP_URL` | 服务端和网页版对外地址，回调地址和邮件里的链接都由它们拼出 |
| `SMTP_*`、`MAIL_FROM` | 发验证邮件、找回密码和通知邮件。不填时邮件只打印到日志 |

## 第三方登录

每个平台都要在其开发者后台登记回调地址：`API/api/v1/auth/oauth/<平台>/callback`。

| 平台 | 变量 | 去哪里申请 | 回调地址中的 `<平台>` |
| --- | --- | --- | --- |
| Google | `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` | Google Cloud Console → API 和服务 → 凭据 → OAuth 客户端 ID（Web 应用） | `google` |
| Apple | `APPLE_CLIENT_ID`（Services ID）、`APPLE_TEAM_ID`、`APPLE_KEY_ID`、`APPLE_PRIVATE_KEY`（.p8 内容） | Apple Developer → Certificates, Identifiers & Profiles；需付费开发者账号，回调必须是 https | `apple` |
| 微信 | `WECHAT_APP_ID`、`WECHAT_APP_SECRET` | 微信开放平台 → 网站应用（扫码登录）；需企业主体认证，授权回调域填 API 的域名 | `wechat` |
| 支付宝 | `ALIPAY_APP_ID`、`ALIPAY_PRIVATE_KEY`（应用私钥）、`ALIPAY_PUBLIC_KEY`（支付宝公钥） | 支付宝开放平台 → 网页/移动应用 → 开通「获取会员信息」 | `alipay` |
| Facebook | `FACEBOOK_APP_ID`、`FACEBOOK_APP_SECRET` | Meta for Developers → 创建应用 → Facebook 登录 | `facebook` |
| GitHub | `GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET` | GitHub → Settings → Developer settings → OAuth Apps | `github` |
| Microsoft | `MICROSOFT_CLIENT_ID`、`MICROSOFT_CLIENT_SECRET`、`MICROSOFT_TENANT`（默认 `common`） | Azure 门户 → Microsoft Entra ID → 应用注册 | `microsoft` |

## 企业单点登录

企业版工作区的管理员在网页版「设置 → 单点登录」里自己填身份提供方信息，不需要改环境变量。页面上会显示要交给身份提供方的地址：

- OIDC 回调：`API/api/v1/auth/sso/oidc/callback`
- SAML ACS：`API/api/v1/auth/sso/saml/<工作区 ID>/acs`
- SAML 元数据：`API/api/v1/auth/sso/saml/<工作区 ID>/metadata`

## 支付

| 方式 | 变量 | 回调（通知）地址 |
| --- | --- | --- |
| Stripe 信用卡订阅 | `STRIPE_SECRET_KEY`、`STRIPE_WEBHOOK_SECRET`；`STRIPE_PRICE_*` 可选，留空时按内置价格表生成 | 在 Stripe 后台添加 Webhook：`API/api/v1/billing/webhooks/stripe` |
| 微信支付（Native 扫码） | `WECHATPAY_MCH_ID`、`WECHATPAY_APP_ID`、`WECHATPAY_MCH_SERIAL_NO`、`WECHATPAY_MCH_PRIVATE_KEY`、`WECHATPAY_PLATFORM_CERT`、`WECHATPAY_PLATFORM_CERT_SERIAL` | `API/api/v1/billing/webhooks/wechatpay`（API v3） |
| 支付宝（当面付扫码） | `ALIPAY_PAY_APP_ID`、`ALIPAY_PAY_PRIVATE_KEY`、`ALIPAY_PAY_PUBLIC_KEY` | `API/api/v1/billing/webhooks/alipay` |

微信支付和支付宝是一次性付款，按所选周期（月或年）开通，到期前 7 天和 1 天会提醒续费。Stripe 是自动续费订阅。`INVOICE_ISSUER` 和 `INVOICE_ISSUER_DETAILS` 是发票上显示的开票方信息。

## 连接器

| 连接器 | 配置方式 |
| --- | --- |
| Slack | 服务端填 `SLACK_CLIENT_ID`、`SLACK_CLIENT_SECRET`（api.slack.com → Your Apps，权限 `incoming-webhook`，Redirect URL：`API/api/v1/connectors/slack/oauth/callback`），用户在设置页点「添加到 Slack」 |
| 飞书、钉钉、企业微信、Microsoft Teams | 不需要服务端密钥。用户在群里添加「自定义机器人」后，把 Webhook 地址（以及飞书、钉钉的签名密钥）填到设置页 |
| Webhook | 用户填自己的 https 地址，Prototyle 用该连接器的密钥对请求做 HMAC-SHA256 签名（请求头里带时间戳和签名） |
| 邮件 | 用户填收件人列表，走上面的 SMTP |

## 网页版

`apps/web/.env`：

| 变量 | 说明 |
| --- | --- |
| `VITE_API_URL` | 服务端地址。留空就是纯本地模式：编辑器完整可用，项目存在浏览器里，云端页面显示「未配置云端」 |
| `VITE_BASE` | 网页版部署的路径前缀，部署在 GitHub Pages 项目页时是 `/axure/` |

网页版的地址要写进服务端的 `PUBLIC_APP_URL`（或 `CORS_ORIGINS`），否则浏览器跨域请求会被拒绝。

## 桌面版

桌面版在「设置」里填服务器地址和网页版地址（网页版地址用于「用浏览器登录」）。打包后的桌面版以 `app://` 来源访问服务端，服务端默认允许。
