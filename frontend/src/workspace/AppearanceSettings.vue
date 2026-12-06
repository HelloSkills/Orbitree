<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import DrawerPanel from './DrawerPanel.vue'
import LinkAnimation from './LinkAnimation.vue'
import { linkAnimations, type LinkAnimationKind } from './linkAnimation'
import { backgrounds, chainAnimations, palettes, type AppearanceBackground, type AppearancePalette, type AppearanceTheme, type ChainAnimation } from './useAppearance'

defineProps<{
  overDetail: boolean
  theme: AppearanceTheme; palette: AppearancePalette; background: AppearanceBackground; error: string
  chainAnimation: ChainAnimation; edgeSpeed: number
  linkAnimation: LinkAnimationKind; linkSpeed: number
  breathing: boolean; breathingStrength: number
  magneticField: boolean
  infiniteCanvas: boolean
  blackHoleEnabled: boolean
  orbitEnabled: boolean
  orbitAvailable: boolean
}>()
const emit = defineEmits<{
  theme: [AppearanceTheme]; palette: [AppearancePalette]; background: [AppearanceBackground]
  chainAnimation: [ChainAnimation]; edgeSpeed: [number]
  linkAnimation: [LinkAnimationKind]; linkSpeed: [number]
  breathing: [boolean]; breathingStrength: [number]
  magneticField: [boolean]
  infiniteCanvas: [boolean]
  blackHoleEnabled: [boolean]
  orbitEnabled: [boolean]
}>()
const open = ref(false)
const container = ref<HTMLDivElement>()
const trigger = ref<HTMLButtonElement>()

function close() {
  if (!open.value) return
  open.value = false
  trigger.value?.focus()
}

function closeOutside(event: PointerEvent) {
  if (!open.value || !container.value) return
  const path = event.composedPath()
  const clickedInMenu = path.some(target => target instanceof Element && target.id === 'orbitree-appearance')
  if (!path.includes(container.value) && !clickedInMenu) open.value = false
}

onMounted(() => document.addEventListener('pointerdown', closeOutside, true))
onUnmounted(() => document.removeEventListener('pointerdown', closeOutside, true))
</script>

<template>
  <div ref="container" class="appearance" @keydown.esc.stop="close">
    <button ref="trigger" class="appearance-trigger" type="button" aria-label="Оформление" title="Оформление"
      :aria-expanded="open" aria-controls="orbitree-appearance" @click="open = !open">
      <span aria-hidden="true">◐</span><span class="appearance-label">Оформление</span>
    </button>
    <Teleport defer to=".workspace-grid">
    <DrawerPanel :open="open" side="right" :stacked="overDetail" id="orbitree-appearance"
      class="appearance-menu" @keydown.esc.stop="close">
      <label v-if="orbitAvailable" class="appearance-toggle orbit-setting">
        <input type="checkbox" :checked="orbitEnabled" @change="emit('orbitEnabled', ($event.currentTarget as HTMLInputElement).checked)">
        <span>Орбита <span class="appearance-toggle-hint">Пять закрепов вне сборки и очистки</span></span>
      </label>
      <div class="appearance-title">Тема</div>
      <div class="appearance-modes">
        <button type="button" :aria-pressed="theme === 'light'" @click="emit('theme', 'light')">Светлая</button>
        <button type="button" :aria-pressed="theme === 'dark'" @click="emit('theme', 'dark')">Тёмная</button>
      </div>
      <div class="appearance-title">Тема графа</div>
      <div class="appearance-palettes">
        <button v-for="item in palettes" :key="item.id" type="button" :aria-pressed="palette === item.id" @click="emit('palette', item.id)">
          <span class="palette-swatch" :data-palette="item.id" aria-hidden="true"></span>{{ item.label }}
        </button>
      </div>
      <div class="appearance-title">Фон холста</div>
      <div class="appearance-options">
        <button v-for="item in backgrounds" :key="item.id" type="button" :aria-pressed="background === item.id" @click="emit('background', item.id)">
          <span class="background-swatch" :data-background="item.id"></span>
          {{ item.label }}
        </button>
      </div>
      <label class="appearance-toggle">
        <input type="checkbox" :checked="infiniteCanvas" @change="emit('infiniteCanvas', ($event.currentTarget as HTMLInputElement).checked)">
        <span>Бесконечный холст</span>
      </label>
      <div class="appearance-title">Связи графа</div>
      <div class="chain-animation-options" role="group" aria-label="Стиль чейнов">
        <button v-for="item in chainAnimations" :key="item.id" type="button" :aria-pressed="chainAnimation === item.id"
          @click="emit('chainAnimation', item.id)">
          <span class="chain-animation-preview" :data-animation="item.id" aria-hidden="true"><i></i></span>{{ item.label }}
        </button>
      </div>
      <label v-if="chainAnimation !== 'standard'" class="appearance-speed">
        <span>Скорость <span>{{ edgeSpeed }}%</span></span>
        <input type="range" min="1" max="100" step="1" :value="edgeSpeed" :aria-valuetext="`${edgeSpeed}%`"
          @input="emit('edgeSpeed', ($event.currentTarget as HTMLInputElement).valueAsNumber)">
      </label>
      <div class="appearance-title">Анимация связок</div>
      <div class="chain-animation-options link-animation-options" role="group" aria-label="Анимация перетаскиваемой связки">
        <button v-for="item in linkAnimations" :key="item.id" type="button" :aria-pressed="linkAnimation === item.id" @click="emit('linkAnimation', item.id)">
          <span class="link-animation-miniature"><LinkAnimation :animation="item.id" :speed="linkSpeed" :active="open" miniature :color-key="theme + palette" /></span>
          {{ item.label }}
        </button>
      </div>
      <label class="appearance-speed">
        <span>Скорость связок <span>{{ linkSpeed }}%</span></span>
        <input type="range" min="1" max="100" step="1" :value="linkSpeed" :aria-valuetext="`${linkSpeed}%`" @input="emit('linkSpeed', ($event.currentTarget as HTMLInputElement).valueAsNumber)">
      </label>
      <div class="appearance-title">Движение узлов</div>
      <label class="appearance-toggle">
        <input type="checkbox" :checked="breathing" @change="emit('breathing', ($event.currentTarget as HTMLInputElement).checked)">
        <span>Дыхание графа</span>
      </label>
      <label v-if="breathing" class="appearance-speed">
        <span>Размах <span>{{ breathingStrength }}%</span></span>
        <input type="range" min="0" max="100" step="1" :value="breathingStrength" :aria-valuetext="`${breathingStrength}%`"
          @input="emit('breathingStrength', ($event.currentTarget as HTMLInputElement).valueAsNumber)">
      </label>
      <label class="appearance-toggle">
        <input type="checkbox" :checked="magneticField" @change="emit('magneticField', ($event.currentTarget as HTMLInputElement).checked)">
        <span>Магнитное поле</span>
      </label>
      <label v-if="false" class="appearance-toggle">
        <input type="checkbox" :checked="blackHoleEnabled" @change="emit('blackHoleEnabled', ($event.currentTarget as HTMLInputElement).checked)">
        <span>Чёрная дыра <span class="appearance-toggle-hint">удерживай колёсико</span></span>
      </label>
      <div v-if="error" class="appearance-error" role="status">{{ error }}</div>
    </DrawerPanel>
    </Teleport>
  </div>
</template>
