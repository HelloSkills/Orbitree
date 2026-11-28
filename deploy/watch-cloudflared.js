#!/usr/bin/env node
// Watch Docker events for Orbitree's cloudflared container and notify on URL changes.

import { spawn } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'

const appDir = process.env.ORBITREE_DIR || '/srv/projects/orbitree'
const notifier = `${appDir}/deploy/notify-tunnel.js`
const filters = [
  '--filter', 'type=container',
  '--filter', 'label=com.docker.compose.project=orbitree',
  '--filter', 'label=com.docker.compose.service=cloudflared',
]

async function notifyAfterStart(event) {
  const seconds = Number(event.time ?? 0)
  const since = new Date(Math.max(0, seconds - 2) * 1000).toISOString()
  await sleep(3_000)
  const child = spawn(process.execPath, [notifier, `--since=${since}`], {
    cwd: appDir,
    stdio: 'inherit',
  })
  await new Promise((resolve) => child.once('close', resolve))
}

let notificationQueue = Promise.resolve()
for (;;) {
  const events = spawn('docker', ['events', ...filters, '--format', '{{json .}}'], {
    cwd: appDir,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  let buffer = ''
  events.stdout.setEncoding('utf8')
  events.stdout.on('data', (chunk) => {
    buffer += chunk
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.trim()) continue
      try {
        const event = JSON.parse(line)
        const action = event.Action || event.status
        if (action === 'start' || action === 'restart') {
          notificationQueue = notificationQueue
            .then(() => notifyAfterStart(event))
            .catch(() => console.error('Could not check the new Cloudflare URL after container start.'))
        }
      } catch {
        console.error('Ignored an unreadable Docker event.')
      }
    }
  })
  await new Promise((resolve) => events.once('close', resolve))
  await sleep(5_000)
}
