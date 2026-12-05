export function createResendTransport({ apiKey, from }) {
  if (!apiKey || !from) throw new Error('Configure WEB_WORKSPACE_RESEND_API_KEY and WEB_WORKSPACE_MAIL_FROM')

  return async ({ email, code }) => {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [email],
        subject: 'Код входа в Orbitree',
        text: `Код входа в Orbitree: ${code}\nКод действует 10 минут. Если вы не запрашивали вход, проигнорируйте это письмо.`,
      }),
    })
    await response.body?.cancel()
    if (!response.ok) throw new Error('Email transport rejected the request')
  }
}
