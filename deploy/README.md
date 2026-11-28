# Deploy Orbitree to the FIREBAT server

The server checks `origin/main` once a minute, fast-forwards its checkout, then builds and starts the Docker Compose services. The private GitHub repository stays private; use a read-only deploy key on the server.

## One-time server setup

Run these commands on the FIREBAT as `helloskills`:

```bash
sudo apt update
sudo apt install -y git openssh-client
sudo usermod -aG docker helloskills
```

Log out and back in after adding the Docker group. Create a read-only key for this repository:

```bash
ssh-keygen -t ed25519 -C "firebat-orbitree-deploy" -f ~/.ssh/orbitree_deploy
cat ~/.ssh/orbitree_deploy.pub
```

Add the displayed public key in GitHub: **HelloSkills/Orbitree → Settings → Deploy keys**. Leave **Allow write access** unchecked. Keep `~/.ssh/orbitree_deploy` private on the server.

Configure SSH to use that key and trust GitHub's host key:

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
sudo mkdir -p /opt/orbitree
sudo chown helloskills:helloskills /opt/orbitree
git clone git@github.com:HelloSkills/Orbitree.git /opt/orbitree
cd /opt/orbitree
cp .env.example .env
nano .env
```

Paste the existing `TELEGRAM_BOT_TOKEN` value into `.env` if Telegram login is enabled. The quick Cloudflare tunnel needs no token or domain; it prints a new `trycloudflare.com` URL in its container logs after startup or reconnect.

Install the periodic updater:

```bash
sudo install -m 0644 deploy/orbitree-deploy.service /etc/systemd/system/
sudo install -m 0644 deploy/orbitree-deploy.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now orbitree-deploy.timer
sudo systemctl start orbitree-deploy.service
```

## Check deployment and find the current URL

```bash
systemctl status orbitree-deploy.timer
systemctl status orbitree-deploy.service
docker compose --profile tunnel ps
docker compose --profile tunnel logs --no-color cloudflared | grep -Eo 'https://[-a-z]+\.trycloudflare\.com' | tail -1
```

Push changes to `main`; the server should deploy them within about a minute. When the Quick Tunnel reconnects and Cloudflare assigns a different URL, get the current address from the `cloudflared` logs and update the Telegram Mini App URL in BotFather.
