<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ open: boolean }>()
const activeDevices = ref<number>()
const loading = ref(false)
const error = ref('')

async function loadStats() {
  loading.value = true
  error.value = ''
  try {
    const response = await fetch('/api/stats/', { cache: 'no-store' })
    if (!response.ok) throw new Error('Не удалось загрузить статистику')
    const result = await response.json() as { today: number }
    activeDevices.value = result.today
  } catch {
    error.value = 'Счётчик сейчас недоступен.'
  } finally {
    loading.value = false
  }
}

watch(() => props.open, open => { if (open) void loadStats() })
</script>

<template>
  <section class="stats-panel" aria-label="Статистика запусков">
    <header class="stats-heading">
      <strong>Активность</strong>
      <button type="button" class="stats-refresh" :disabled="loading" @click="loadStats">Обновить</button>
    </header>
    <p v-if="error" class="stats-message" role="status">{{ error }}</p>
    <template v-else>
      <p class="stats-label">Активных браузеров сегодня</p>
      <p class="stats-count" role="status">{{ loading && activeDevices === undefined ? '…' : (activeDevices ?? '—') }}</p>
    </template>
    <p class="stats-note">Один браузер учитывается не чаще раза в сутки. Это приблизительное число устройств, не уникальных людей.</p>
  </section>
</template>

<style scoped>
.stats-panel { display: flex; flex-direction: column; min-height: 100%; }
.stats-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 18px; }
.stats-heading strong { font-size: 15px; }
.stats-refresh { display: inline-flex; align-items: center; justify-content: center; min-height: 36px; padding: 5px 12px; border: 2px solid var(--border); border-radius: 999px; background: var(--surface); color: var(--text); font: inherit; font-size: 12px; }
.stats-label { margin: 0; color: var(--muted); font-size: 13px; }
.stats-count { margin: 3px 0 0; font-size: 36px; font-variant-numeric: tabular-nums; }
.stats-note, .stats-message { color: var(--muted); font-size: 13px; }
</style>
