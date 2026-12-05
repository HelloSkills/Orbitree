export const themeScheme = [
  { id: 'standard', label: 'Стандартная' },
  { id: 'neon', label: 'Неон' },
  { id: 'monochrome', label: 'Чёрно-белая' },
  { id: 'ocean', label: 'Тёмный океан' },
  { id: 'amethyst', label: 'Аметистовый закат' },
  { id: 'aqua', label: 'Ледяная лагуна' },
] as const

export type ThemeScheme = typeof themeScheme[number]['id']
