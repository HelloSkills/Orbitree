# Deploy Orbitree to the FIREBAT server

GitHub Actions starts a deployment job on each push to `main`. A self-hosted GitHub Actions runner on the FIREBAT receives jobs over outbound HTTPS, so the server does not need a publicly reachable SSH port. The runner is for this private repository; do not add workflows that run untrusted pull request code on it.

## One-time server setup

Run these commands on the FIREBAT as `helloskills`:

```bash
sudo apt update
sudo apt install -y git openssh-client ca-certificates curl gnupg
sudo usermod -aG docker helloskills
```

Log out and back in after adding the Docker group. Create a read-only key for the private repository:

Install Node.js 24 for the small deployment helpers:

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x -o /tmp/nodesource_setup.sh
sudo -E bash /tmp/nodesource_setup.sh
sudo apt install -y nodejs
node -v
```

The deployment helpers use Node's built-in modules and do not need npm packages.

```bash
mkdir -p ~/.ssh && chmod 700 ~/.ssh
ssh-keygen -t ed25519 -C "firebat-orbitree-deploy" -f ~/.ssh/orbitree_deploy
cat ~/.ssh/orbitree_deploy.pub
```

Add the displayed public key in GitHub: **HelloSkills/Orbitree → Settings → Deploy keys**. Leave **Allow write access** unchecked. Keep `~/.ssh/orbitree_deploy` private on the server.

Configure SSH to use the key and trust GitHub's host key:

```bash
cat >> ~/.ssh/config <<'EOF'
Host github.com
  IdentityFile ~/.ssh/orbitree_deploy
  IdentitiesOnly yes
EOF
chmod 600 ~/.ssh/config ~/.ssh/orbitree_deploy
ssh-keyscan github.com >> ~/.ssh/known_hosts
```

Clone the project and set the Telegram bot token locally on the server (never commit `.env`):

```bash
sudo install -d -o helloskills -g helloskills /srv/projects
git clone git@github.com:HelloSkills/Orbitree.git /srv/projects/orbitree
cd /srv/projects/orbitree
cp .env.example .env
nano .env
```

Paste the existing `TELEGRAM_BOT_TOKEN` value into `.env` if Telegram login is enabled. To receive a message when the Quick Tunnel URL changes, open the Orbitree bot's private chat in Telegram, press **Start**, and send `/start`. Then run this on the FIREBAT:

```bash
node /srv/projects/orbitree/deploy/get-telegram-chat-id.js
```

Put the numeric result into `.env` as `TELEGRAM_LINK_CHAT_ID=<id>`. Keep both values private. Optionally set `TELEGRAM_MENU_BUTTON_TEXT` (defaults to `Open App`). The notifier synchronizes the bot's menu button through Telegram Bot API `setChatMenuButton` whenever it runs, and sends the URL to this private chat only when the URL changes. The Quick Tunnel needs no Cloudflare account or token; its current `trycloudflare.com` URL appears in the `cloudflared` container logs.

## Install the GitHub Actions runner

In **HelloSkills/Orbitree → Settings → Actions → Runners**, choose **New self-hosted runner**, then **Linux** and **x64**. On the FIREBAT, follow GitHub's displayed download and configuration commands. The runner registration token is temporary; enter it only in the server terminal and do not share it.

When `config.sh` asks for labels, keep the defaults, including `self-hosted`, `Linux`, and `X64`. Install and start the runner as a system service:

```bash
sudo ./svc.sh install helloskills
sudo ./svc.sh start
```

Run the first deployment and verify the runner is online in GitHub:

```bash
cd /srv/projects/orbitree
./deploy/update.sh
docker compose --profile tunnel ps
docker compose --profile tunnel logs --no-color cloudflared | grep -Eo 'https://[a-z0-9]+(-[a-z0-9]+)+\.trycloudflare\.com' | tail -1
```

Install the boot-time URL change notifier once:

```bash
sudo install -m 0644 deploy/orbitree-notify-tunnel.service /etc/systemd/system/
sudo install -m 0644 deploy/orbitree-watch-tunnel.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now orbitree-notify-tunnel.service
sudo systemctl enable --now orbitree-watch-tunnel.service
```

After that, each push to `main` starts a deployment. The workflow summary shows the current Mini App URL. When the URL changes after a server reboot, deployment, or `cloudflared` restart, the bot's menu button is updated automatically and the new URL is sent to the configured private chat. The profile's **Open App** button (Main Mini App) is a separate BotFather setting; Telegram's public Bot API does not expose a method to change its URL. Update that URL in BotFather manually if you keep using Quick Tunnels.

## Web workspace

The browser profile is disabled by default. It uses [Telegram Login](https://core.telegram.org/bots/telegram-login#registering-your-allowed-urls). In the BotFather Mini App, select a bot and open **Login Widget**. Register the public site URL and the exact callback `https://your-stable-host/api/web-workspace/auth/telegram/callback` under **Allowed URLs**. Keep the default RS256 signing algorithm. The Quick Tunnel changes hostnames, so use a stable HTTPS address for the browser profile. These settings are independent of the Mini App's API and its bot token.

Set `WEB_WORKSPACE_TELEGRAM_CLIENT_ID` and `WEB_WORKSPACE_TELEGRAM_CLIENT_SECRET` from BotFather and set `WEB_WORKSPACE_TELEGRAM_REDIRECT_URI` to the registered callback. Generate `WEB_WORKSPACE_TELEGRAM_SUBJECT_KEY` with `openssl rand -hex 32`. Keep that key and the same Telegram client identity when restoring the web database. Store secrets outside Git. Set `WEB_WORKSPACE_ENABLED=1` and run `docker compose up -d --build backend frontend`.

Serve the profile over HTTPS. The browser retains the HTTP-only session cookie independently of the server's rolling seven-day inactivity deadline. A successful board read or write extends that deadline in SQLite. Before public activation, configure origin IP forwarding and an upstream rate limit. In the bundled setup nginx replaces incoming `X-Forwarded-For` with its immediate peer address and the backend trusts one hop. A tunnel or CDN in front of nginx needs a trusted address configuration at nginx to distinguish visitors. Preserve the public `Host` header so writes can verify the request origin. Exclude the callback query from upstream proxy logs and analytics because it carries a short-lived authorization code.

Web accounts and boards are in the `web_workspace_data` volume. Use encrypted storage and encrypted backups for this volume before accepting real data. Set `WEB_WORKSPACE_ENABLED=0` and rerun `docker compose up -d backend` to return the browser to the local workspace. Keep the volume and keys to resume synchronization later.
