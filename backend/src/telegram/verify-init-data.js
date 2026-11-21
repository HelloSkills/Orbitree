import { createHmac, timingSafeEqual } from 'node:crypto'

const maxAgeSeconds = 60 * 60
const clockSkewSeconds = 30

export function verifyInitData(initData, botToken, now = Date.now()) {
  const entries = [...new URLSearchParams(initData)]
  const params = new Map(entries)
  if (params.size !== entries.length) return null

  const hash = params.get('hash')
  if (!hash || !/^[a-f0-9]{64}$/i.test(hash)) return null
  params.delete('hash')

  const dataCheckString = [...params.keys()].sort()
    .map((key) => `${key}=${params.get(key)}`)
    .join('\n')
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest()
  const expected = createHmac('sha256', secret).update(dataCheckString).digest()
  if (!timingSafeEqual(expected, Buffer.from(hash, 'hex'))) return null

  const rawAuthDate = params.get('auth_date')
  if (!rawAuthDate || !/^\d+$/.test(rawAuthDate)) return null
  const authDate = Number(rawAuthDate)
  const age = Math.floor(now / 1000) - authDate
  if (!Number.isSafeInteger(authDate) || age < -clockSkewSeconds || age > maxAgeSeconds) return null

  try {
    const profile = JSON.parse(params.get('user') ?? 'null')
    if (!profile || !Number.isSafeInteger(profile.id) || profile.id <= 0 ||
        typeof profile.first_name !== 'string') return null
    return profile
  } catch {
    return null
  }
}
