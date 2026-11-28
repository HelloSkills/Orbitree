#!/usr/bin/env python3
"""Print the latest private chat ID that sent a message to the Orbitree bot."""

import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path


app_dir = Path(os.environ.get("ORBITREE_DIR", "/srv/projects/orbitree"))
env_path = app_dir / ".env"
values = {}
for line in env_path.read_text(encoding="utf-8").splitlines():
    line = line.strip()
    if line and not line.startswith("#") and "=" in line:
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip().strip("\"'")

token = os.environ.get("TELEGRAM_BOT_TOKEN") or values.get("TELEGRAM_BOT_TOKEN")
if not token:
    sys.exit("TELEGRAM_BOT_TOKEN is missing from .env")

request = urllib.request.Request(
    f"https://api.telegram.org/bot{token}/getUpdates",
    headers={"User-Agent": "Orbitree-deploy-helper"},
)
try:
    with urllib.request.urlopen(request, timeout=15) as response:
        result = json.load(response)
except (urllib.error.URLError, TimeoutError) as error:
    sys.exit("Could not reach Telegram Bot API; check the server's internet connection.")

if not result.get("ok"):
    sys.exit("Telegram Bot API rejected getUpdates; check whether the bot has a webhook configured.")

for update in reversed(result.get("result", [])):
    message = update.get("message") or update.get("edited_message")
    chat = (message or {}).get("chat", {})
    if chat.get("type") == "private" and chat.get("id") is not None:
        print(chat["id"])
        break
else:
    sys.exit("No private chat found. Open the bot in Telegram, press Start, send /start, and run this again.")
