import { onMounted, ref } from 'vue'
import { linkAnimations, type LinkAnimationKind } from './linkAnimation'

type Theme = 'dark' | 'light'
export const backgrounds = [
  { id: 'space', label: 'Космос' },
  { id: 'plain', label: 'Без фона' },
] as const
type Background = typeof backgrounds[number]['id']
export const palettes = [
  { id: 'standard', label: 'Стандартная' },
  { id: 'neon', label: 'Неон' },
  { id: 'monochrome', label: 'Чёрно-белая' },
  { id: 'ocean', label: 'Тёмный океан' },
  { id: 'amethyst', label: 'Аметистовый закат' },
  { id: 'jade', label: 'Нефрит и янтарь' },
] as const
export type AppearancePalette = typeof palettes[number]['id']
export type { Theme as AppearanceTheme, Background as AppearanceBackground }
export const chainAnimations = [
  { id: 'standard', label: 'Стандарт' },
  { id: 'dashed', label: 'Пунктир' },
  { id: 'pulse', label: 'Импульс' },
] as const
export type ChainAnimation = typeof chainAnimations[number]['id']

const settingsKey = 'orbitree:appearance'
const defaultEdgeSpeed = 20
const defaultLinkSpeed = 30
const defaultBreathingStrength = 40

function normalizeSpeed(value: number, fallback: number) {
  return Number.isFinite(value) ? Math.max(1, Math.min(100, Math.round(value))) : fallback
}

export function useAppearance() {
  const theme = ref<Theme>('dark')
  const palette = ref<AppearancePalette>('standard')
  const background = ref<Background>('space')
  const error = ref('')
  const chainAnimation = ref<ChainAnimation>('pulse')
  const edgeSpeed = ref(defaultEdgeSpeed)
  const linkAnimation = ref<LinkAnimationKind>('helix')
  const linkSpeed = ref(defaultLinkSpeed)
  const breathing = ref(true)
  const breathingStrength = ref(defaultBreathingStrength)
  const magneticField = ref(true)
  const infiniteCanvas = ref(false)
  const testBlackHole = new URLSearchParams(window.location.search).get('blackhole') === '1'
  const blackHoleEnabled = ref(testBlackHole)
  let savedBlackHole = false

  function save() {
    try {
      localStorage.setItem(settingsKey, JSON.stringify({
        theme: theme.value, palette: palette.value, background: background.value,
        chainAnimation: chainAnimation.value, edgeSpeed: edgeSpeed.value,
        linkAnimation: linkAnimation.value, linkSpeed: linkSpeed.value,
        breathing: breathing.value, breathingStrength: breathingStrength.value, magneticField: magneticField.value,
        infiniteCanvas: infiniteCanvas.value,
        blackHoleEnabled: savedBlackHole,
      }))
    } catch {
      error.value = 'Настройки доступны только в текущем сеансе.'
    }
  }

  function setTheme(value: Theme) {
    error.value = ''
    theme.value = value
    save()
  }

  function setBackground(value: Background) {
    error.value = ''
    background.value = value
    save()
  }

  function setPalette(value: AppearancePalette) {
    error.value = ''
    palette.value = value
    save()
  }

  function setChainAnimation(value: ChainAnimation) {
    error.value = ''
    chainAnimation.value = value
    save()
  }

  function setEdgeSpeed(value: number) {
    error.value = ''
    edgeSpeed.value = normalizeSpeed(value, defaultEdgeSpeed)
    save()
  }

  function setLinkAnimation(value: LinkAnimationKind) {
    error.value = ''
    linkAnimation.value = value
    save()
  }

  function setLinkSpeed(value: number) {
    error.value = ''
    linkSpeed.value = normalizeSpeed(value, defaultLinkSpeed)
    save()
  }

  function setBreathing(value: boolean) {
    error.value = ''
    breathing.value = value
    save()
  }

  function setBreathingStrength(value: number) {
    if (!Number.isFinite(value)) return
    error.value = ''
    breathingStrength.value = Math.max(0, Math.min(100, Math.round(value)))
    save()
  }

  function setMagneticField(value: boolean) {
    error.value = ''
    magneticField.value = value
    save()
  }

  function setInfiniteCanvas(value: boolean) {
    error.value = ''
    infiniteCanvas.value = value
    save()
  }

  function setBlackHoleEnabled(value: boolean) {
    error.value = ''
    blackHoleEnabled.value = value
    savedBlackHole = value
    save()
  }

  onMounted(async () => {
    try {
      const saved = JSON.parse(localStorage.getItem(settingsKey) ?? '{}') as Partial<{
        theme: Theme; palette: AppearancePalette; background: Background; chainAnimation: ChainAnimation
        animatedEdges: boolean; edgeSpeed: number; linkAnimation: LinkAnimationKind; linkSpeed: number
        breathing: boolean; breathingStrength: number; magneticField: boolean; infiniteCanvas: boolean; blackHoleEnabled: boolean
      }>
      if (saved.theme === 'light' || saved.theme === 'dark') theme.value = saved.theme
      const savedPalette = palettes.find(item => item.id === saved.palette)
      if (savedPalette) palette.value = savedPalette.id
      const choice = saved.background
      if (choice && backgrounds.some(item => item.id === choice)) background.value = choice
      const savedChainAnimation = chainAnimations.find(item => item.id === saved.chainAnimation)
      if (savedChainAnimation) chainAnimation.value = savedChainAnimation.id
      else if (typeof saved.animatedEdges === 'boolean') chainAnimation.value = saved.animatedEdges ? 'dashed' : 'standard'
      if (typeof saved.edgeSpeed === 'number') edgeSpeed.value = normalizeSpeed(saved.edgeSpeed, defaultEdgeSpeed)
      const savedLink = linkAnimations.find(item => item.id === saved.linkAnimation)
      if (savedLink) linkAnimation.value = savedLink.id
      if (typeof saved.linkSpeed === 'number') linkSpeed.value = normalizeSpeed(saved.linkSpeed, defaultLinkSpeed)
      if (typeof saved.breathing === 'boolean') breathing.value = saved.breathing
      if (typeof saved.magneticField === 'boolean') magneticField.value = saved.magneticField
      if (typeof saved.infiniteCanvas === 'boolean') infiniteCanvas.value = saved.infiniteCanvas
      if (typeof saved.blackHoleEnabled === 'boolean') {
        savedBlackHole = saved.blackHoleEnabled
        if (!testBlackHole) blackHoleEnabled.value = savedBlackHole
      }
      if (typeof saved.breathingStrength === 'number' && Number.isFinite(saved.breathingStrength)) {
        breathingStrength.value = Math.max(0, Math.min(100, Math.round(saved.breathingStrength)))
      }
    } catch {
      // Use the defaults when browser preferences are unavailable.
    }
  })

  return {
    theme, palette, background, error, chainAnimation, edgeSpeed, breathing, breathingStrength,
    linkAnimation, linkSpeed, setLinkAnimation, setLinkSpeed,
    magneticField, infiniteCanvas, setInfiniteCanvas, setTheme, setPalette, setBackground, setChainAnimation, setEdgeSpeed,
    setBreathing, setBreathingStrength, setMagneticField, blackHoleEnabled, setBlackHoleEnabled,
  }
}
