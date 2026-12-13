import { onMounted, ref, type InjectionKey, type Ref } from 'vue'
import { setAppTooltipsEnabled } from './appTooltip'
import { themeScheme, type ThemeScheme } from './ThemeScheme'
import { linkAnimations, type LinkAnimationKind } from './linkAnimation'
import { deletionAnimations, type DeletionKind } from './gravityCollapse'

export const priorityAnimations = [
  { id: 'comet', label: 'Комета' },
  { id: 'breath', label: 'Дыхание' },
  { id: 'waves', label: 'Волны' },
] as const
export type PriorityAnimation = typeof priorityAnimations[number]['id']
export const defaultPriorityAnimation: PriorityAnimation = 'breath'
export const priorityAnimationKey: InjectionKey<Readonly<Ref<PriorityAnimation>>> = Symbol('priorityAnimation')

export const backgrounds = [
  { id: 'space', label: 'Космос' },
  { id: 'plain', label: 'Без фона' },
] as const
type Background = typeof backgrounds[number]['id']
export const palettes = themeScheme
export type AppearancePalette = ThemeScheme
export type { Background as AppearanceBackground }
export const chainAnimations = [
  { id: 'standard', label: 'Стандарт' },
  { id: 'dashed', label: 'Пунктир' },
  { id: 'pulse', label: 'Импульс' },
] as const
export type ChainAnimation = typeof chainAnimations[number]['id']

const settingsKey = 'orbitree:appearance'
const defaultEdgeSpeed = 25
const defaultLinkSpeed = 25
const defaultBreathingStrength = 50

function normalizeSpeed(value: number, fallback: number) {
  return Number.isFinite(value) ? Math.max(1, Math.min(100, Math.round(value))) : fallback
}

export function useAppearance() {
  const palette = ref<AppearancePalette>('ocean')
  const background = ref<Background>('space')
  const error = ref('')
  const chainAnimation = ref<ChainAnimation>('pulse')
  const edgeSpeed = ref(defaultEdgeSpeed)
  const linkAnimation = ref<LinkAnimationKind>('helix')
  const linkSpeed = ref(defaultLinkSpeed)
  const deletionAnimation = ref<DeletionKind>('nova')
  const priorityAnimation = ref<PriorityAnimation>(defaultPriorityAnimation)
  const breathing = ref(true)
  const breathingStrength = ref(defaultBreathingStrength)
  const magneticField = ref(true)
  const infiniteCanvas = ref(false)
  const orbitEnabled = ref(false)
  const orbitLeft = ref(true)
  const orbitRight = ref(false)
  const tooltipsEnabled = ref(true)
  // Temporarily disabled, including saved preferences and the old test URL.
  const blackHoleEnabled = ref(false)

  function save() {
    try {
      localStorage.setItem(settingsKey, JSON.stringify({
        palette: palette.value, background: background.value,
        chainAnimation: chainAnimation.value, edgeSpeed: edgeSpeed.value,
        linkAnimation: linkAnimation.value, linkSpeed: linkSpeed.value,
        deletionAnimation: deletionAnimation.value,
        priorityAnimation: priorityAnimation.value,
        breathing: breathing.value, breathingStrength: breathingStrength.value, magneticField: magneticField.value,
        infiniteCanvas: infiniteCanvas.value,
        orbitEnabled: orbitEnabled.value,
        orbitLeft: orbitLeft.value, orbitRight: orbitRight.value,
        tooltipsEnabled: tooltipsEnabled.value,
        blackHoleEnabled: false,
      }))
    } catch {
      error.value = 'Настройки доступны только в текущем сеансе.'
    }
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

  function setDeletionAnimation(value: DeletionKind) {
    error.value = ''
    deletionAnimation.value = value
    save()
  }

  function setPriorityAnimation(value: PriorityAnimation) {
    error.value = ''
    priorityAnimation.value = value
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

  function setOrbitEnabled(value: boolean) {
    error.value = ''
    orbitEnabled.value = value
    orbitLeft.value = value
    orbitRight.value = false
    save()
  }
  function setOrbitSide(side: 'left' | 'right', value: boolean) {
    if (!orbitEnabled.value || (!value && !(side === 'left' ? orbitRight.value : orbitLeft.value))) return
    error.value = ''
    if (side === 'left') orbitLeft.value = value
    else orbitRight.value = value
    save()
  }

  function setTooltipsEnabled(value: boolean) {
    error.value = ''
    tooltipsEnabled.value = value
    setAppTooltipsEnabled(value)
    save()
  }

  onMounted(async () => {
    try {
      const saved = JSON.parse(localStorage.getItem(settingsKey) ?? '{}') as Partial<{
        palette: AppearancePalette; background: Background; chainAnimation: ChainAnimation
        animatedEdges: boolean; edgeSpeed: number; linkAnimation: LinkAnimationKind; linkSpeed: number
        deletionAnimation: DeletionKind
        priorityAnimation: PriorityAnimation
        breathing: boolean; breathingStrength: number; magneticField: boolean; infiniteCanvas: boolean; orbitEnabled: boolean; orbitLeft: boolean; orbitRight: boolean; tooltipsEnabled: boolean
      }>
      const savedPalette = palettes.find(item => item.id === saved.palette)
      const savedPriority = priorityAnimations.find(item => item.id === saved.priorityAnimation)
      if (savedPriority) priorityAnimation.value = savedPriority.id
      if (savedPalette) palette.value = savedPalette.id
      const choice = saved.background
      if (choice && backgrounds.some(item => item.id === choice)) background.value = choice
      const savedChainAnimation = chainAnimations.find(item => item.id === saved.chainAnimation)
      if (savedChainAnimation) chainAnimation.value = savedChainAnimation.id
      else if (typeof saved.animatedEdges === 'boolean') chainAnimation.value = saved.animatedEdges ? 'dashed' : 'standard'
      if (typeof saved.edgeSpeed === 'number') edgeSpeed.value = normalizeSpeed(saved.edgeSpeed, defaultEdgeSpeed)
      const savedLink = linkAnimations.find(item => item.id === saved.linkAnimation)
      if (savedLink) linkAnimation.value = savedLink.id
      const savedDeletion = deletionAnimations.find(item => item.id === saved.deletionAnimation)
      if (savedDeletion) deletionAnimation.value = savedDeletion.id
      if (typeof saved.linkSpeed === 'number') linkSpeed.value = normalizeSpeed(saved.linkSpeed, defaultLinkSpeed)
      if (typeof saved.breathing === 'boolean') breathing.value = saved.breathing
      if (typeof saved.magneticField === 'boolean') magneticField.value = saved.magneticField
      if (typeof saved.infiniteCanvas === 'boolean') infiniteCanvas.value = saved.infiniteCanvas
      if (typeof saved.orbitEnabled === 'boolean') orbitEnabled.value = saved.orbitEnabled
      orbitLeft.value = orbitEnabled.value && saved.orbitLeft !== false
      orbitRight.value = orbitEnabled.value && saved.orbitRight === true
      if (orbitEnabled.value && !orbitLeft.value && !orbitRight.value) orbitLeft.value = true
      if (typeof saved.tooltipsEnabled === 'boolean') tooltipsEnabled.value = saved.tooltipsEnabled
      if (typeof saved.breathingStrength === 'number' && Number.isFinite(saved.breathingStrength)) {
        breathingStrength.value = Math.max(0, Math.min(100, Math.round(saved.breathingStrength)))
      }
    } catch {
      // Use the defaults when browser preferences are unavailable.
    }
    setAppTooltipsEnabled(tooltipsEnabled.value)
  })

  return {
    deletionAnimation, setDeletionAnimation,
    priorityAnimation, setPriorityAnimation,
    palette, background, error, chainAnimation, edgeSpeed, linkAnimation, linkSpeed, setLinkAnimation, setLinkSpeed, breathing, breathingStrength,
    magneticField, infiniteCanvas, setInfiniteCanvas, setPalette, setBackground, setChainAnimation, setEdgeSpeed,
    setBreathing, setBreathingStrength, setMagneticField, blackHoleEnabled,
    orbitEnabled, setOrbitEnabled, orbitLeft, orbitRight, setOrbitSide, tooltipsEnabled, setTooltipsEnabled,
  }
}
