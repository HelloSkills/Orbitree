#!/usr/bin/env node
// Print the latest private chat ID that sent a message to the Orbitree bot.

import { readFile } from 'node:fs/promises'

const appDir = process.env.ORBITREE_DIR || '/srv/projects/orbitree'
const envText = await readFile(`${appDir}/.env`, 'utf8')
const values = new Map()
for (const rawLine of envText.split(/\r?\n/)) {
  const line = rawLine.trim()
  if (!line || line.startsWith('#') || !line.includes('=')) continue
  const splitAt = line.indexOf('=')
  values.set(line.slice(0, splitAt).trim(), line.slice(splitAt + 1).trim().replace(/^['"]|['"]$/g, ''))
}

const token = process.env.TELEGRAM_BOT_TOKEN || values.get('TELEGRAM_BOT_TOKEN')
if (!token) throw new Error('TELEGRAM_BOT_TOKEN is missing from .env')

let response
try {
  response = await fetch(`https://api.telegram.org/bot${token}/getUpdates`, {
    headers: { 'User-Agent': 'Orbitree-deploy-helper' },
    signal: AbortSignal.timeout(15_000),
  })
} catch {
  throw new Error("Could not reach Telegram Bot API; check the server's internet connection.")
}

const result = await response.json()
if (!result.ok) throw new Error('Telegram Bot API rejected getUpdates; check whether the bot has a webhook configured.')

const updates = result.result ?? []
for (let i = updates.length - 1; i >= 0; i -= 1) {
  const message = updates[i].message || updates[i].edited_message
  const chat = message?.chat
  if (chat?.type === 'private' && chat.id != null) {
    console.log(chat.id)
    process.exit(0)
  }
}

let botUsername = 'unknown'
try {
  const identityResponse = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
    signal: AbortSignal.timeout(10_000),
  })
  const identity = await identityResponse.json()
  if (identity.ok && identity.result?.username) botUsername = `@${identity.result.username}`
} catch {}

throw new Error(`No private chat found for ${botUsername}. Open that exact bot in Telegram, press Start, send /start, and run this again.`)
