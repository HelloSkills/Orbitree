# Deploy Orbitree to the FIREBAT server

Orbitree stores workspace content in the browser's IndexedDB. The server stores only today's aggregate count of browsers that opened the app. A local date flag prevents repeat counting in the same browser on the same UTC day. No notes, Telegram data or account identifiers reach the server. HTTP access logs and application request logs are disabled. Cloudflare and the platform hosting the tunnel still handle connection metadata needed to deliver web traffic.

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

Clone the project. No application credentials or `.env` file are required:

```bash
sudo install -d -o helloskills -g helloskills /srv/projects
git clone git@github.com:HelloSkills/Orbitree.git /srv/projects/orbitree
cd /srv/projects/orbitree
```

## Install the GitHub Actions runner

In **HelloSkills/Orbitree → Settings → Actions → Runners**, choose **New self-hosted runner**, then **Linux** and **x64**. On the FIREBAT, follow GitHub's displayed download and configuration commands. The runner registration token is temporary; enter it only in the server terminal and do not share it.

When `config.sh` asks for labels, keep the defaults, including `self-hosted`, `Linux`, and `X64`. Install and start the runner as a system service:

```bash
sudo ./svc.sh install helloskills
sudo ./svc.sh start
```

Before the first deployment after the privacy change, remove the old system services if they were installed previously:

```bash
sudo systemctl disable --now orbitree-notify-tunnel.service orbitree-watch-tunnel.service
sudo rm -f /etc/systemd/system/orbitree-notify-tunnel.service /etc/systemd/system/orbitree-watch-tunnel.service
sudo systemctl daemon-reload
```

The deploy script attempts this cleanup when the runner has non-interactive administrator access. If it cannot remove the old units, it still clears the credentials and personal databases, then reports that the units need manual cleanup.

Run the first deployment and verify the runner is online in GitHub:

```bash
cd /srv/projects/orbitree
./deploy/update.sh
docker compose --profile tunnel ps
docker compose --profile tunnel logs --no-color cloudflared | grep -Eo 'https://[a-z0-9]+(-[a-z0-9]+)+\.trycloudflare\.com' | tail -1
```

Each push to `main` starts a deployment. The workflow summary shows the current Quick Tunnel URL. Quick Tunnel URLs can change after a server reboot, deployment or `cloudflared` restart, so update the Mini App URL in BotFather when that happens.

The first deployment after the privacy change stops the old notifier services, removes Telegram credentials and admin identifiers from `.env`, deletes the old `orbitree_user_data` volume and any legacy SQLite files in `backend/data`, then starts the new daily aggregate counter. The old volume contains account profiles and workspaces. Notes and groups previously stored only on the server are erased by this migration. Browser-local workspace data is retained and moved to one device-local workspace key.

The counter estimates active browsers today. It cannot count people exactly because it has no account or device identifier. A person using more than one browser or device may be counted more than once. The hosting platform and Cloudflare tunnel still carry network traffic and may process connection metadata such as IP addresses outside Orbitree's database and application logs.
