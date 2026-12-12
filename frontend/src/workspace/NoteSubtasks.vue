<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import type { Subtask } from './demo'

const props = defineProps<{ modelValue?: Subtask[]; readonly: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [items: Subtask[]] }>()
const items = computed(() => props.modelValue ?? [])
const completed = computed(() => items.value.filter(item => item.done).length)
const adding = ref(false)
const draft = ref('')
const field = ref<HTMLInputElement>()
const expandedId = ref('')

function update(item: Subtask, patch: Partial<Subtask>) {
  emit('update:modelValue', items.value.map(row => row.id === item.id ? { ...row, ...patch } : row))
}

async function add() {
  adding.value = true
  await nextTick()
  field.value?.focus()
}

async function saveDraft(continueAdding = false) {
  const title = draft.value.trim()
  if (title) emit('update:modelValue', [...items.value, { id: crypto.randomUUID(), title, done: false }])
  draft.value = ''
  adding.value = !!title && continueAdding
  if (adding.value) {
    await nextTick()
    field.value?.scrollIntoView({ block: 'nearest' })
  }
}

function showFullTitle(id: string, event: FocusEvent) {
  const input = event.currentTarget as HTMLInputElement
  expandedId.value = input.scrollWidth > input.clientWidth ? id : ''
}

function rename(item: Subtask, event: Event) {
  expandedId.value = ''
  if (props.readonly) return
  const input = event.target as HTMLInputElement
  const title = input.value.trim() || item.title
  input.value = title
  if (title !== item.title) update(item, { title })
}
</script>

<template>
  <section v-if="!readonly || items.length" class="subtasks" aria-label="Подзадачи" @keydown.stop>
    <h3 v-if="items.length || adding" class="detail-heading">
      Подзадачи <small v-if="items.length" aria-live="polite">{{ completed }} из {{ items.length }}</small>
    </h3>
    <div v-for="item in items" :key="item.id" class="task" :class="{ done: item.done }">
      <div class="task-title">
        <input :value="item.title" :readonly="readonly" aria-label="Название подзадачи"
          v-app-tooltip="item.title" @blur="rename(item, $event)"
          @focus="showFullTitle(item.id, $event)"
          @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
          @keydown.esc.prevent="($event.target as HTMLInputElement).value = item.title; ($event.target as HTMLInputElement).blur()">
        <span v-if="expandedId === item.id" aria-hidden="true">{{ item.title }}</span>
      </div>
      <button v-if="!readonly" type="button" class="remove" :aria-label="'Удалить подзадачу ' + item.title"
        @click="emit('update:modelValue', items.filter(row => row.id !== item.id))">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>
      </button>
      <button type="button" class="check" :disabled="readonly" :aria-pressed="item.done"
        :aria-label="'Выполнено — ' + item.title" @click="update(item, { done: !item.done })">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4 10-10"/></svg>
      </button>
    </div>
    <form v-if="adding && !readonly" class="task" @submit.prevent="saveDraft(true)">
      <input ref="field" v-model="draft" placeholder="Новая подзадача" aria-label="Новая подзадача"
        enterkeyhint="next" @keydown.esc.prevent="draft = ''; adding = false"
        @blur="saveDraft()">
      <button type="submit" class="check" aria-label="Добавить пункт" @pointerdown.prevent>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 5v14"/></svg>
      </button>
    </form>
    <button v-else-if="!readonly" type="button" class="detail-add" @click="add">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 6 1.5 1.5L7 4m-4 8 1.5 1.5L7 10M4 18h2M11 6h10M11 12h10M11 18h10"/></svg>
      {{ items.length ? 'Добавить подзадачу' : 'Добавить список подзадач' }}
    </button>
  </section>
</template>

<style scoped>
.subtasks { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--detail-gap); }
.subtasks:has(.task) { padding-top: var(--detail-gap); border-top: 2px solid var(--border); }
.task {
  display: flex; align-items: center; min-width: 0; gap: 4px; padding: 3px 4px 3px 14px;
  background: var(--detail-fill); border: 2px solid var(--border); border-radius: 22px;
}
.task + .task { margin-top: -8px; }
.task:focus-within { border-color: var(--accent); }
.task-title, .task > input { min-width: 0; flex: 1; }
.task input {
  display: block; box-sizing: border-box; width: 100%; height: 38px; padding: 0; border: 0;
  background: transparent; color: var(--text); font: inherit; outline: none; text-overflow: ellipsis;
}
.task input:focus { text-overflow: clip; }
.task-title span { display: none; }
@media (hover: none) {
  .task-title:focus-within span {
    display: block; overflow-wrap: anywhere; text-align: left; color: var(--muted);
    font-size: 13px; padding-bottom: 8px;
  }
}
.subtasks svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.task button {
  display: grid; place-items: center; width: 36px; height: 36px; border-radius: 50%;
  padding: 0; border: 0; color: var(--muted); background: transparent;
}
.task .check { border: 2px solid var(--border); }
.task .check[aria-pressed="false"] svg { opacity: 0; }
.task:not(.done) .check:enabled:hover, form.task .check {
  color: var(--success); border-color: currentColor; background: color-mix(in srgb, var(--success) 14%, transparent);
}
.task.done {
  background: color-mix(in srgb, var(--success) 14%, var(--detail-fill));
  border-color: color-mix(in srgb, var(--success) 45%, var(--border));
}
.task.done:focus-within { border-color: var(--success); }
.task.done .check { background: var(--success); border-color: var(--success); color: var(--surface); }
.task.done .check svg { stroke-width: 2.6; }
.task.done input { color: color-mix(in srgb, var(--success) 35%, var(--text)); }
@media (prefers-reduced-motion: no-preference) {
  .task, .task .check { transition: background-color 180ms ease, border-color 180ms ease, color 180ms ease; }
  .check svg { transition: opacity 150ms ease; }
}
.task .remove:hover { color: var(--danger); }
.task button:disabled { cursor: default; }
</style>
