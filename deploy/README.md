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

For the admin panel, open Orbitree in Telegram once as `@helloskills`, then read the verified account ID from the backend user database:

```bash
cd /srv/projects/orbitree
docker compose exec backend node --input-type=module -e "import {DatabaseSync} from 'node:sqlite'; const db=new DatabaseSync('/app/data/users.sqlite',{readOnly:true}); console.log(db.prepare(\"SELECT telegram_id FROM users WHERE lower(json_extract(profile_json,'$.username'))='helloskills'\").all()); db.close()"
```

Set the returned number as `ADMIN_TELEGRAM_ID` in `.env`, keep `ADMIN_TELEGRAM_USERNAME=helloskills`, and redeploy. The server checks both values against Telegram's signed Mini App profile.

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
