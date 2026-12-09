<script setup lang="ts">
import { nextTick, ref } from 'vue'
import type { DemoNote } from './demo'
import TreePin from './TreePin.vue'

const props = defineProps<{ note: DemoNote; active: boolean; pinned: boolean; completed?: boolean; readonly?: boolean }>()
const emit = defineEmits<{ select: [event: MouseEvent]; pin: []; rename: [title: string]; remove: [] }>()
const editing = ref(false)
const title = ref('')
const input = ref<HTMLInputElement>()
async function rename() {
  title.value = props.note.title
  editing.value = true
  await nextTick()
  input.value?.focus()
  input.value?.select()
}
function save() {
  if (!editing.value) return
  editing.value = false
  if (title.value.trim()) emit('rename', title.value.trim())
}
</script>

<template>
  <div class="tree-note-row" :draggable="!readonly && !editing" :data-note-id="note.id" :data-pinned="pinned">
    <input v-if="editing" ref="input" v-model="title" class="tree-topic-rename-input" :aria-label="`Название заметки ${note.title}`"
      maxlength="180" @keydown.enter.stop.prevent="save" @keydown.esc.stop.prevent="editing = false" @blur="save">
    <button v-else class="tree-note" :aria-pressed="active" @click="emit('select', $event)">
      <span class="note-symbol" :class="{ 'is-completed': completed }">{{ completed ? '✓' : note.image ? '▧' : '·' }}</span>
      <span class="tree-note-label" :class="{ 'is-completed': completed }">{{ note.title }}</span>
    </button>
    <template v-if="!readonly && !editing">
      <TreePin :pinned="pinned" :title="`заметку ${note.title}`" @toggle="emit('pin')" />
      <button type="button" class="tree-rename-topic" :aria-label="`Переименовать заметку ${note.title}`" v-app-tooltip="'Переименовать заметку'" @click.stop="rename" @dragstart.prevent.stop>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 4 4 4M4 20l4.5-1 11-11a2.12 2.12 0 0 0-3-3l-11 11L4 20Z" /></svg>
      </button>
      <button type="button" class="tree-delete-topic" :aria-label="`Удалить заметку ${note.title}`" v-app-tooltip="'Удалить заметку'" @click.stop="emit('remove')" @dragstart.prevent.stop>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M5.5 7l1 13h11l1-13M9 7V4h6v3" /></svg>
      </button>
    </template>
    <span class="tree-note-count-slot" aria-hidden="true"></span>
  </div>
</template>
