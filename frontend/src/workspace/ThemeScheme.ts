export const themeScheme = [
  { id: 'standard', label: 'Стандартная' },
  { id: 'neon', label: 'Неон' },
  { id: 'ocean', label: 'Тёмный океан' },
  { id: 'aqua', label: 'Ледяная лагуна' },
  { id: 'amethyst', label: 'Аметистовый закат' },
  { id: 'scarlet', label: 'Алый графит' },
  { id: 'monochrome', label: 'Чёрно-белая' },
] as const

export type ThemeScheme = typeof themeScheme[number]['id']
