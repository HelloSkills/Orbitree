<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { backgrounds, palettes, type AppearanceBackground, type AppearancePalette, type AppearanceTheme } from './useAppearance'

defineProps<{
  theme: AppearanceTheme; palette: AppearancePalette; background: AppearanceBackground; imageUrl: string; error: string; busy: boolean
  animatedEdges: boolean; edgeSpeed: number
  breathing: boolean; breathingStrength: number
  magneticField: boolean
  blackHoleEnabled: boolean
}>()
const emit = defineEmits<{
  theme: [AppearanceTheme]; palette: [AppearancePalette]; background: [AppearanceBackground]; upload: [File]
  animatedEdges: [boolean]; edgeSpeed: [number]
  breathing: [boolean]; breathingStrength: [number]
  magneticField: [boolean]
  blackHoleEnabled: [boolean]
}>()
const open = ref(false)
const container = ref<HTMLDivElement>()
const trigger = ref<HTMLButtonElement>()
const picker = ref<HTMLInputElement>()

function pickImage(event: Event) {
  const input = event.currentTarget as HTMLInputElement
  const file = input.files?.[0]
  if (file) emit('upload', file)
  input.value = ''
}

function close() {
  if (!open.value) return
  open.value = false
  trigger.value?.focus()
}

function closeOutside(event: MouseEvent) {
  if (open.value && container.value && !event.composedPath().includes(container.value)) open.value = false
}

onMounted(() => document.addEventListener('click', closeOutside, true))
onUnmounted(() => document.removeEventListener('click', closeOutside, true))
</script>

<template>
  <div ref="container" class="appearance" @keydown.esc.stop="close">
    <button ref="trigger" class="appearance-trigger" type="button" :aria-expanded="open" aria-controls="orbitree-appearance" @click="open = !open">
      <span aria-hidden="true">◐</span> <span class="appearance-label">Оформление</span>
      <span class="appearance-short">Тема</span>
    </button>
    <div v-if="open" id="orbitree-appearance" class="appearance-menu">
      <div class="appearance-title">Тема</div>
      <div class="appearance-modes">
        <button type="button" :aria-pressed="theme === 'light'" @click="emit('theme', 'light')">Светлая</button>
        <button type="button" :aria-pressed="theme === 'dark'" @click="emit('theme', 'dark')">Тёмная</button>
      </div>
      <div class="appearance-title">Палитра</div>
      <div class="appearance-palettes">
        <button v-for="item in palettes" :key="item.id" type="button" :aria-pressed="palette === item.id" @click="emit('palette', item.id)">
          <span class="palette-swatch" :data-palette="item.id" aria-hidden="true"></span>{{ item.label }}
        </button>
      </div>
      <div class="appearance-title">Фон холста</div>
      <div class="appearance-options">
        <button v-for="item in backgrounds" :key="item.id" type="button" :disabled="busy" :aria-pressed="background === item.id" @click="emit('background', item.id)">
          <span class="background-swatch" :data-background="item.id"></span>
          {{ item.label }}
        </button>
      </div>
      <button v-if="imageUrl" type="button" :disabled="busy" :aria-pressed="background === 'custom'" @click="emit('background', 'custom')">Мой фон</button>
      <button type="button" class="appearance-upload" :disabled="busy" @click="picker?.click()">{{ busy ? 'Загрузка…' : 'Загрузить изображение' }}</button>
      <input ref="picker" type="file" accept="image/*" hidden @change="pickImage">
      <div class="appearance-title">Связи графа</div>
      <label class="appearance-toggle">
        <input type="checkbox" :checked="animatedEdges" @change="emit('animatedEdges', ($event.currentTarget as HTMLInputElement).checked)">
        <span>Анимированный пунктир</span>
      </label>
      <label v-if="animatedEdges" class="appearance-speed">
        <span>Скорость <span>{{ edgeSpeed }}%</span></span>
        <input type="range" min="1" max="100" step="1" :value="edgeSpeed" :aria-valuetext="`${edgeSpeed}%`"
          @input="emit('edgeSpeed', ($event.currentTarget as HTMLInputElement).valueAsNumber)">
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
      <label class="appearance-toggle">
        <input type="checkbox" :checked="blackHoleEnabled" @change="emit('blackHoleEnabled', ($event.currentTarget as HTMLInputElement).checked)">
        <span>Чёрная дыра <span class="appearance-toggle-hint">удерживай колёсико</span></span>
      </label>
      <div v-if="error" class="appearance-error" role="status">{{ error }}</div>
    </div>
  </div>
</template>
