<script setup lang="ts">
import { ref } from 'vue'
import { backgrounds, type AppearanceBackground, type AppearanceTheme } from './useAppearance'

defineProps<{ theme: AppearanceTheme; background: AppearanceBackground; imageUrl: string; error: string; busy: boolean }>()
const emit = defineEmits<{ theme: [AppearanceTheme]; background: [AppearanceBackground]; upload: [File] }>()
const open = ref(false)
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
</script>

<template>
  <div class="appearance" @keydown.esc.stop="close">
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
      <div class="appearance-title">Фон холста</div>
      <div class="appearance-options">
        <button v-for="item in backgrounds" :key="item.id" type="button" :disabled="busy" :aria-pressed="background === item.id" @click="emit('background', item.id)">
          <span class="background-swatch" :data-background="item.id"></span>
          {{ item.label }}
        </button>
      </div>
      <div class="appearance-modes">
        <button type="button" :disabled="busy" :aria-pressed="background === 'plain'" @click="emit('background', 'plain')">Без фона</button>
        <button v-if="imageUrl" type="button" :disabled="busy" :aria-pressed="background === 'custom'" @click="emit('background', 'custom')">Мой фон</button>
      </div>
      <button type="button" class="appearance-upload" :disabled="busy" @click="picker?.click()">{{ busy ? 'Загрузка…' : 'Загрузить изображение' }}</button>
      <input ref="picker" type="file" accept="image/*" hidden @change="pickImage">
      <div v-if="error" class="appearance-error" role="status">{{ error }}</div>
    </div>
  </div>
</template>
