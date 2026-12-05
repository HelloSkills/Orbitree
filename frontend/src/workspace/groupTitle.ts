export function nextGroupTitle(groups: readonly { title: string }[]): string {
  let highest = 0
  for (const group of groups) {
    const match = /^Новая группа(?: (\d+))?$/i.exec(group.title.trim())
    if (!match) continue
    const number = match[1] ? Number(match[1]) : 1
    if (Number.isSafeInteger(number)) highest = Math.max(highest, number)
  }
  return highest ? `Новая группа ${highest + 1}` : 'Новая группа'
}
