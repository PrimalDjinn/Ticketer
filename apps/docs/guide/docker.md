# Run with Docker

This page shows you how to run Tenzi on your own server with Docker Compose, using the published image. It also
covers the optional Cloudflare Tunnel and running the Node build without Docker.

The image runs the Node build of Tenzi. The SQLite database and uploaded files live on one volume, so you can
replace containers freely.

## Before you begin

- A server with Docker and the Docker Compose plugin.
- The file `docker-compose.prod.yml` from the [repository](https://github.com/ChibaLLC/tenzi).
- Optional: an SMTP server for invitation and password reset mail.

## Start Tenzi

1. Generate the app secret and export it:

   ```bash
   export NUXT_APP_SECRET=$(openssl rand -base64 32)
   ```

   Save the value. You need the same value every time you start the stack.

2. Say what's in front of the server, so sign-in limits count each visitor's address (required; see
   [Run behind a reverse proxy](#run-behind-a-reverse-proxy) for every option):

   ```bash
   export NUXT_TRUST_PROXY=none        # or 1 behind Caddy, nginx or Traefik; cloudflare behind Cloudflare Tunnel
   ```

   ::: warning
   Changing `NUXT_APP_SECRET` signs everyone out and makes secrets saved in Settings unreadable: the SMTP password,
   the single sign-on client secret and every integration's signing secret. Push notifications pause for each person
   until they next open Tenzi.
   :::

3. Optional: set the first admin and mail. Without an admin, the first person to register becomes the admin.

   ```bash
   export NUXT_ADMIN_EMAIL=you@example.com
   export NUXT_ADMIN_PASSWORD='<password>'
   export NUXT_MAIL_FROM='Tenzi <support@example.com>'
   export NUXT_MAIL_SMTP_URL='smtps://<user>:<password>@smtp.example.com:465'
   ```

   Replace the values in angle brackets. The admin password needs at least 8 characters. You can also configure mail
   later in **Settings** > **Email**.

4. Start the stack:

   ```bash
   docker compose -f docker-compose.prod.yml up -d
   ```

5. Open `http://127.0.0.1:3000` on the server.

The container refuses to start without `NUXT_APP_SECRET` or `NUXT_TRUST_PROXY`, and prints
`Missing required setting:` and the name.
Database migrations run before the server answers its first request.

## How the compose file is set up

| Setting | Value |
| --- | --- |
| Image | `${TICKETER_IMAGE:-ghcr.io/chiballc/tenzi:latest}`, pulled on every `up` |
| Port | `${TICKETER_BIND:-127.0.0.1}:${TICKETER_PORT:-3000}` on the host, `3000` in the container |
| Volume | `ticketer_data` at `/app/.data` |
| Secrets | `NUXT_APP_SECRET`, `NUXT_MAIL_SMTP_URL` and `NUXT_ADMIN_PASSWORD` are passed as Compose secrets |
| Environment | `NUXT_MAIL_FROM`, `NUXT_ADMIN_EMAIL`, `NUXT_TRUST_PROXY`, `NUXT_SITE_URL`, `NUXT_APP_BASE_URL` |
| Health check | `GET /healthz` (under `NUXT_APP_BASE_URL` when set), which also checks the database |
| Logs | `json-file`, 5 files of 10 MB |

By default the port listens on `127.0.0.1` only. Put a reverse proxy in front of it, use the tunnel described below,
or set `TICKETER_BIND=0.0.0.0` to listen on all interfaces.

## Run behind a reverse proxy

Tenzi limits wrong passwords and other attempts per network address (see
[Limits on sign-in and account forms](/admin/bot-protection#limits-on-sign-in-and-account-forms)). Behind a reverse
proxy or Cloudflare Tunnel, every request comes from the proxy, so tell Tenzi which header holds the visitor's
address. `NUXT_TRUST_PROXY` is required: the container won't start without it. Set it in the same shell or `.env` file
as `NUXT_APP_SECRET`:

| Your setup | Set |
| --- | --- |
| Cloudflare Tunnel (the `tunnel` profile), or Cloudflare proxied DNS in front of the server | `NUXT_TRUST_PROXY=cloudflare` |
| One reverse proxy, such as Caddy, nginx or Traefik | `NUXT_TRUST_PROXY=1` |
| Two proxies in a row, such as Cloudflare proxied DNS in front of nginx | `NUXT_TRUST_PROXY=2` |
| Nothing in front: people connect to the port directly | `NUXT_TRUST_PROXY=none` |

Then restart the container:

```sh
docker compose -f docker-compose.prod.yml up -d
```

Only set it when the proxy is the only way in. With `cloudflare`, anyone who can reach the port directly can send any
`CF-Connecting-IP`, so keep `TICKETER_BIND` at `127.0.0.1` or firewall the port. With a number, your proxy must put the visitor's address last
in `X-Forwarded-For`, as nginx (with `$proxy_add_x_forwarded_for`), Caddy and Traefik do. With `none` and a proxy in
front anyway, the log warns `requests come through a proxy but NUXT_TRUST_PROXY is not set`.

## Serve Tenzi under a path

Tenzi can share a host with other sites, at a path such as `https://example.com/support/`. Every page, API route,
file and the realtime connection then live under that path, and Tenzi doesn't answer anything outside it.

1. Set the path and the public origin, in the same shell or `.env` file as `NUXT_APP_SECRET`:

   ```bash
   export NUXT_APP_BASE_URL=/support/
   export NUXT_SITE_URL=https://example.com
   ```

   `NUXT_SITE_URL` is the origin only; links in emails become `https://example.com/support/…`.

2. Send the path to Tenzi **without removing it**: Tenzi expects to see `/support/…` in every request.

   With Caddy, use `handle`, not `handle_path` (which removes the path):

   ```txt
   example.com {
     redir /support /support/ 308
     handle /support/* {
       reverse_proxy 127.0.0.1:3000
     }
   }
   ```

   With nginx, give `proxy_pass` no path, so the request path is passed on as it is, and let WebSockets through:

   ```nginx
   location /support/ {
     proxy_pass http://127.0.0.1:3000;
     proxy_http_version 1.1;
     proxy_set_header Host $host;
     proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
     proxy_set_header X-Forwarded-Proto $scheme;
     proxy_set_header Upgrade $http_upgrade;
     proxy_set_header Connection "upgrade";
   }
   ```

3. Restart the container:

   ```sh
   docker compose -f docker-compose.prod.yml up -d
   ```

4. Open `https://example.com/support/` and sign in again. The sign-in cookie is named after the path, so adding or
   changing the path signs everyone out once.

Under a path:

| What | Where |
| --- | --- |
| Health check | `/support/healthz` |
| API description | `/support/api/v1/openapi.json` |
| MCP server | `/support/mcp`, which points apps at `/support/.well-known/oauth-protected-resource/mcp` |
| OAuth discovery | `/support/.well-known/oauth-authorization-server` (issuer `https://example.com/support`) |
| Single sign-on callback | `/support/auth/oidc/callback`. Register this URL with your identity provider. |

Some OAuth clients look for the discovery document at the root of the host instead, at
`/.well-known/oauth-authorization-server/support`. If an app can't find Tenzi's sign-in, forward that path to
`/support/.well-known/oauth-authorization-server` in your proxy.

Tenzi's cookies are limited to the path, so other sites on the host don't receive them. They share the browser
origin, though, so only put sites you trust on the same host.

## Back up your data

The `ticketer_data` volume holds everything Tenzi writes:

| Path in the container | Contents |
| --- | --- |
| `/app/.data/db/sqlite.db` | SQLite database, with `sqlite.db-wal` and `sqlite.db-shm` next to it (write-ahead log) |
| `/app/.data/blob/` | Uploaded files |

Back up the whole volume, including the `-wal` file, or stop the container first. The `-wal` file holds recent changes
until SQLite folds them into `sqlite.db`. Compose prefixes the volume name with the project name, for example
`ticketer_ticketer_data`; run `docker volume ls` to find it.

## Choose an image tag

CI publishes the image to GitHub Container Registry:

| Tag | Points to |
| --- | --- |
| `latest` | The latest build of `main` |
| `sha-<short commit>` | One specific commit |

To pin a version or run a fork's image, set `TICKETER_IMAGE`:

```bash
export TICKETER_IMAGE=ghcr.io/chiballc/tenzi:sha-<short-commit>
docker compose -f docker-compose.prod.yml up -d
```

## Upgrade from Ticketer

Tenzi was called Ticketer, and its image was `ghcr.io/chiballc/ticketer`. The old image and its tags stay available
but no longer get updates. To keep updating:

1. Get the current `docker-compose.prod.yml` from the [repository](https://github.com/ChibaLLC/tenzi), or change the
   image in your copy to `ghcr.io/chiballc/tenzi:latest`.
2. If you set `TICKETER_IMAGE`, change it to `ghcr.io/chiballc/tenzi` with the tag you want.
3. Run `docker compose -f docker-compose.prod.yml up -d`.

Your data stays where it is: the service is still called `ticketer`, the volume is still `ticketer_data`, and the
`TICKETER_IMAGE`, `TICKETER_BIND` and `TICKETER_PORT` variables keep their names. Renaming any of them would start a
new, empty volume or ignore your settings.

## Publish through Cloudflare Tunnel

The `tunnel` profile adds a `cloudflared` container, so you don't need to open inbound ports.

1. In the Cloudflare dashboard, create a tunnel and copy its token.
2. Add a public hostname to the tunnel that points to `http://ticketer:3000`.
3. Start the stack with the profile:

   ```bash
   export CLOUDFLARE_TUNNEL_TOKEN=<token>
   export NUXT_TRUST_PROXY=cloudflare
   docker compose -f docker-compose.prod.yml --profile tunnel up -d
   ```

`cloudflared` waits until Tenzi is healthy. WebSockets work through the tunnel. `NUXT_TRUST_PROXY=cloudflare` makes
the sign-in limits count each visitor's own address; see [Run behind a reverse proxy](#run-behind-a-reverse-proxy).

## Build the image yourself

`docker-compose.yml` builds the image from your checkout instead of pulling it, and publishes port 3000 on all
interfaces. Run it from the repository root; the `Dockerfile` there builds the app in `apps/web`:

```bash
export NUXT_APP_SECRET=$(openssl rand -base64 32)
export NUXT_TRUST_PROXY=none
docker compose up --build
```

## Run without Docker

1. Build the Node server:

   ```bash
   pnpm install
   pnpm build:node
   ```

2. Start it from the app's directory:

   ```bash
   cd apps/web
   LIBSQL_URL=file:.data/db/sqlite.db NUXT_APP_SECRET='<secret>' node .output/server/index.mjs
   ```

   `PORT` and `HOST` set where the server listens. Data goes to `.data/` in the working directory, here
   `apps/web/.data/`.

## What's next

- [Create the first admin](/admin/first-admin)
- [Set up email](/admin/email)
- [Environment variables](/reference/environment-variables)
