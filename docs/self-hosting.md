# 私有部署

企业版客户可以把 Prototyle 云端服务部署在自己的服务器或内网里。

## 用 Docker Compose

```bash
git clone https://github.com/tempforAI/axure.git prototyle
cd prototyle/apps/server
cp .env.example .env
```

编辑 `.env`：

- `JWT_SECRET`、`ENCRYPTION_KEY`：填随机值（`openssl rand -base64 32`）
- `PUBLIC_API_URL`：服务对外地址，例如 `https://prototyle-api.example.com`
- `PUBLIC_APP_URL`：网页版对外地址
- `SELF_HOSTED=true`：所有工作区获得企业版全部功能，计费页面关闭
- `SMTP_*`：公司邮件服务器
- 需要的话填企业 SSO 之外的第三方登录密钥（见 [configuration.md](configuration.md)）

然后启动：

```bash
docker compose up -d --build
curl http://localhost:4000/health
```

数据库表在启动时自动创建和升级（`MIGRATE_ON_START=true`）。数据在 Docker 卷 `pgdata` 里，请定期备份（`pg_dump`）。

## 网页版

```bash
pnpm install
pnpm --filter @prototyle/runtime build
VITE_API_URL=https://prototyle-api.example.com pnpm build:web
```

把 `apps/web/dist` 放到任意静态文件服务器（Nginx、对象存储加 CDN 都可以）。网页版是单页应用，使用 `#/` 路由，不需要额外的重写规则。

## 反向代理

生产环境请在服务前面放 https 反向代理，并设 `TRUST_PROXY=true`。实时协作走 WebSocket（`/api/v1/realtime`），代理需要转发 `Upgrade` 头。Nginx 示例：

```nginx
location / {
  proxy_pass http://127.0.0.1:4000;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
}
```

## 多实例

当前实时协作的消息分发在单个进程内完成。需要多个服务实例时，先只跑一个实例处理 `/api/v1/realtime`，或者把实时消息分发换成 Redis（代码在 `apps/server/src/realtime`，是一个可替换的 PubSub 接口）。

## 桌面版

员工在桌面版「设置」里把服务器地址改成 `PUBLIC_API_URL` 即可。
