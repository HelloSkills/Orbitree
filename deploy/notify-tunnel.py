#!/usr/bin/env python3
"""Message the configured private Telegram chat when Orbitree gets a new URL."""

import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path


app_dir = Path(os.environ.get("ORBITREE_DIR", "/srv/projects/orbitree"))
env_path = app_dir / ".env"
values = {}
if env_path.exists():
    for line in env_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            values[key.strip()] = value.strip().strip("\"'")

token = os.environ.get("TELEGRAM_BOT_TOKEN") or values.get("TELEGRAM_BOT_TOKEN")
chat_id = os.environ.get("TELEGRAM_LINK_CHAT_ID") or values.get("TELEGRAM_LINK_CHAT_ID")
if not token or not chat_id:
    print("Telegram link notification is not configured; skipping.")
    sys.exit(0)

url_pattern = re.compile(r"https://[-a-z0-9]+\.trycloudflare\.com")
tunnel_url = None
for attempt in range(30):
    try:
        logs = subprocess.run(
            ["docker", "compose", "--profile", "tunnel", "logs", "--no-color", "cloudflared"],
            cwd=app_dir,
            check=False,
            capture_output=True,
            text=True,
            timeout=10,
        ).stdout
        matches = url_pattern.findall(logs)
        if matches:
            tunnel_url = matches[-1]
            break
    except (OSError, subprocess.TimeoutExpired):
        pass
    if attempt < 29:
        time.sleep(2)

if not tunnel_url:
    print("Cloudflare Quick Tunnel URL is not available yet; no Telegram message sent.")
    sys.exit(0)

state_path = app_dir / ".cloudflare-url"
previous_url = state_path.read_text(encoding="utf-8").strip() if state_path.exists() else ""
if tunnel_url == previous_url:
    print("Cloudflare URL has not changed; no Telegram message sent.")
    sys.exit(0)

payload = json.dumps({"chat_id": chat_id, "text": f"Orbitree доступен:\n{tunnel_url}"}).encode()
request = urllib.request.Request(
    f"https://api.telegram.org/bot{token}/sendMessage",
    data=payload,
    headers={"Content-Type": "application/json", "User-Agent": "Orbitree-deploy-helper"},
    method="POST",
)
try:
    with urllib.request.urlopen(request, timeout=15) as response:
        result = json.load(response)
    if not result.get("ok"):
        raise RuntimeError("Telegram Bot API returned ok=false")
except (urllib.error.URLError, TimeoutError, RuntimeError):
    print("Telegram notification failed; check Bot API connectivity and TELEGRAM_LINK_CHAT_ID.", file=sys.stderr)
    sys.exit(0)

state_path.write_text(f"{tunnel_url}\n", encoding="utf-8")
print(f"Telegram notified about new Cloudflare URL: {tunnel_url}")
