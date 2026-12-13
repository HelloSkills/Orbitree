export function topicTitleStyle(title: string) {
  const longestWordLength = Math.max(1, ...title.trim().split(/\s+/).map(word => [...word].length))
  return { fontSize: `${Math.max(8, Math.min(14, 146 / longestWordLength))}px` }
}
