#!/usr/bin/env node
// Message the configured private Telegram chat when Orbitree gets a new URL.

import { readFile, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'

const appDir = process.env.ORBITREE_DIR || '/srv/projects/orbitree'
const envPath = `${appDir}/.env`
const values = new Map()
try {
  const envText = await readFile(envPath, 'utf8')
  for (const rawLine of envText.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#') || !line.includes('=')) continue
    const splitAt = line.indexOf('=')
    values.set(line.slice(0, splitAt).trim(), line.slice(splitAt + 1).trim().replace(/^['"]|['"]$/g, ''))
  }
} catch {
  console.log('Telegram link notification is not configured; skipping.')
  process.exit(0)
}

const token = process.env.TELEGRAM_BOT_TOKEN || values.get('TELEGRAM_BOT_TOKEN')
const chatId = process.env.TELEGRAM_LINK_CHAT_ID || values.get('TELEGRAM_LINK_CHAT_ID')
const menuButtonText = process.env.TELEGRAM_MENU_BUTTON_TEXT || values.get('TELEGRAM_MENU_BUTTON_TEXT') || 'Open App'
if (!token) {
  console.log('Telegram bot token is not configured; skipping menu button update.')
  process.exit(0)
}

const urlPattern = /https:\/\/[a-z0-9]+(?:-[a-z0-9]+)+\.trycloudflare\.com/g
const since = process.argv.find((arg) => arg.startsWith('--since='))?.slice('--since='.length)
let tunnelUrl
for (let attempt = 0; attempt < 30; attempt += 1) {
  const args = ['compose', '--profile', 'tunnel', 'logs', '--no-color']
  if (since) args.push('--since', since)
  args.push('cloudflared')
  const logs = spawnSync('docker', args, {
    cwd: appDir,
    encoding: 'utf8',
    timeout: 10_000,
  }).stdout ?? ''
  const matches = [...logs.matchAll(urlPattern)].map((match) => match[0])
  if (matches.length) {
    tunnelUrl = matches.at(-1)
    break
  }
  if (attempt < 29) await sleep(2_000)
}

if (!tunnelUrl) {
  console.log('Cloudflare Quick Tunnel URL is not available yet; no Telegram message sent.')
  process.exit(0)
}

const statePath = `${appDir}/.cloudflare-url`
let previousUrl = ''
try {
  previousUrl = (await readFile(statePath, 'utf8')).trim()
} catch {}
if (tunnelUrl === previousUrl) {
  console.log('Cloudflare URL is unchanged; syncing the Telegram menu button.')
}

try {
  const menuResponse = await fetch(`https://api.telegram.org/bot${token}/setChatMenuButton`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Orbitree-deploy-helper' },
    body: JSON.stringify({
      menu_button: {
        type: 'web_app',
        text: menuButtonText,
        web_app: { url: tunnelUrl },
      },
    }),
    signal: AbortSignal.timeout(15_000),
  })
  const menuResult = await menuResponse.json()
  if (!menuResponse.ok || !menuResult.ok) throw new Error('Telegram Bot API rejected the menu button update.')

  if (chatId && tunnelUrl !== previousUrl) {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Orbitree-deploy-helper' },
      body: JSON.stringify({ chat_id: chatId, text: `Orbitree доступен:\n${tunnelUrl}` }),
      signal: AbortSignal.timeout(15_000),
    })
    const result = await response.json()
    if (!response.ok || !result.ok) throw new Error('Telegram Bot API rejected the message.')
  }
} catch {
  console.error('Telegram menu button update or notification failed; check Bot API connectivity and bot configuration.')
  process.exit(0)
}

await writeFile(statePath, `${tunnelUrl}\n`, 'utf8')
console.log(`Telegram menu button synchronized: ${tunnelUrl}${chatId && tunnelUrl !== previousUrl ? ' (chat notified)' : ''}`)
