/** Saving accepts any non-empty value; opening is handled separately. */
export function normalizeNoteLink(value: string): string | undefined {
  return value.trim() || undefined
}

export function noteLinkHref(value: string): string | undefined {
  const text = value.trim()
  const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(text) && !/^[\w.-]+:\d+(?:[/?#]|$)/.test(text)
  try {
    const url = new URL(hasScheme ? text : text.startsWith('//') ? `https:${text}` : `https://${text}`)
    if (!['http:', 'https:', 'mailto:', 'tel:', 'ftp:'].includes(url.protocol)) return
    return url.href
  } catch { return }
}
