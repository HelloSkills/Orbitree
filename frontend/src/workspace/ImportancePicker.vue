<script setup lang="ts">
import type { Importance } from './demo'

const level = defineModel<Importance>()
const choices = [
  { value: undefined, label: 'Нет' },
  { value: 1, label: 'Низкий' },
  { value: 2, label: 'Средний' },
  { value: 3, label: 'Высокий' },
] as const
</script>

<template>
  <fieldset class="importance" @keydown.stop>
    <legend class="detail-heading">Приоритет</legend>
    <div class="levels">
      <label v-for="choice in choices" :key="choice.label">
        <input type="radio" name="importance" :checked="level === choice.value" @change="level = choice.value">
        <span>{{ choice.label }}</span>
      </label>
    </div>
  </fieldset>
</template>

<style scoped>
.importance { margin: 0; padding: 0; border: 0; min-width: 0; container-type: inline-size; }
legend { padding: 0; margin-bottom: 8px; }
.levels { display: grid; grid-template-columns: .65fr 1fr 1fr 1fr; gap: 2px; padding: 3px; border: 1px solid var(--border); border-radius: 20px; }
label { position: relative; cursor: pointer; }
input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
span { display: grid; place-items: center; min-height: 34px; font-size: 12px; color: var(--muted); border-radius: 18px; transition: background-color 180ms, color 180ms; }
label:hover span { color: var(--text); }
input:checked + span { background: var(--active); color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
input:focus-visible + span { outline: 2px solid var(--accent); outline-offset: 1px; }
@container (max-width: 255px) { .levels { grid-template-columns: 1fr 1fr; } }
</style>
