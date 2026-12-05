<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { normalizeNoteLink, noteLinkHref } from './noteLinks'
import NoteHint from './NoteHint.vue'

const props = withDefaults(defineProps<{ modelValue?: string[]; active: boolean; readonly?: boolean }>(), { modelValue: () => [] })
const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>()
type Row = { id: string; value: string; url?: string; editing?: boolean }
const rows = ref<Row[]>(props.modelValue.flatMap(value => {
  const url = normalizeNoteLink(value)
  return url ? [{ id: crypto.randomUUID(), value: url, url }] : []
}))
const root = ref<HTMLElement>()
const confirming = ref('')
const inputs = new Map<string, HTMLInputElement>()

function save() { emit('update:modelValue', rows.value.flatMap(row => row.url ? [row.url] : [])) }
async function add() {
  if (props.readonly) return
  const row: Row = { id: crypto.randomUUID(), value: '' }
  rows.value.push(row)
  await nextTick()
  inputs.get(row.id)?.focus()
}
function commit(row: Row) {
  if ((row.url && !row.editing) || props.readonly) return
  const url = normalizeNoteLink(row.value)
  if (!url) {
    if (row.url) cancelEdit(row)
    return
  }
  row.url = url
  row.value = url
  row.editing = false
  save()
}
async function edit(row: Row) {
  if (props.readonly) return
  confirming.value = ''
  row.value = row.url ?? ''
  row.editing = true
  await nextTick()
  inputs.get(row.id)?.focus()
  inputs.get(row.id)?.select()
}
function cancelEdit(row: Row) {
  if (row.url) { row.value = row.url; row.editing = false }
  else rows.value = rows.value.filter(item => item.id !== row.id)
}
function blur(row: Row, event: FocusEvent) {
  commit(row)
  if (!row.value.trim() && !(event.relatedTarget instanceof Node && root.value?.contains(event.relatedTarget))) {
    rows.value = rows.value.filter(item => item.id !== row.id)
  }
}
function paste(row: Row, event: ClipboardEvent) {
  event.preventDefault()
  row.value = event.clipboardData?.getData('text/plain') ?? ''
  commit(row)
}
function remove(row: Row) {
  rows.value = rows.value.filter(item => item.id !== row.id)
  confirming.value = ''
  save()
}
function discardDrafts() {
  rows.value = rows.value.filter(row => row.url)
  rows.value.forEach(row => { row.editing = false; row.value = row.url! })
  confirming.value = ''
}
watch(() => props.active, active => { if (!active) discardDrafts() })
function outside(event: PointerEvent) {
  if (event.target instanceof Node && !root.value?.contains(event.target)) {
    confirming.value = ''
    rows.value.forEach(row => commit(row))
    void nextTick(discardDrafts)
  }
}
onMounted(() => document.addEventListener('pointerdown', outside))
onBeforeUnmount(() => document.removeEventListener('pointerdown', outside))
</script>

<template>
  <section v-if="!readonly || rows.length" ref="root" class="note-links" aria-label="Ссылки заметки" @keydown.stop>
    <NoteHint v-if="!rows.length && !readonly" text="Добавить ссылки к заметке">
    <button type="button" class="note-link-control" aria-label="Добавить ссылку" @click="add">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2" /></svg>
    </button>
    </NoteHint>
    <div v-for="row in rows" :key="row.id" class="note-link-entry">
      <div class="note-link-row">
        <div v-if="row.url && !row.editing" class="note-link-address">
          <a :href="noteLinkHref(row.url)" target="_blank" rel="noopener noreferrer" :aria-describedby="`link-tip-${row.id}`">
            <span>{{ row.url }}</span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4 10 14M10 4H4v16h16v-6" /></svg>
          </a>
          <span :id="`link-tip-${row.id}`" class="note-link-tooltip" role="tooltip">{{ row.url }}</span>
        </div>
        <input v-else :ref="element => { if (element) inputs.set(row.id, element as HTMLInputElement); else inputs.delete(row.id) }"
          v-model="row.value" type="text" inputmode="url" autocomplete="url" placeholder="Вставьте ссылку"
          aria-label="Адрес ссылки"
          @paste="paste(row, $event)" @blur="blur(row, $event)"
          @keydown.enter.prevent="commit(row)" @keydown.esc.prevent="cancelEdit(row)">
        <div v-if="row.url && !row.editing && !readonly" class="note-link-actions">
          <button type="button" class="note-link-control note-link-edit" :aria-label="`Редактировать ссылку ${row.url}`" @click="edit(row)">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 5 5 5M4 20l5-1L20 8a2 2 0 0 0-5-5L4 14z" /></svg>
          </button>
          <button type="button" class="note-link-control note-link-delete" :aria-label="`Удалить ссылку ${row.url}`"
            :aria-expanded="confirming === row.id" @click="confirming = confirming === row.id ? '' : row.id">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M5.5 7l1 13h11l1-13M9 7V4h6v3" /></svg>
          </button>
          <div v-if="confirming === row.id" class="note-link-confirm" role="group" aria-label="Подтверждение удаления ссылки" @keydown.esc="confirming = ''">
            <span>Удалить ссылку?</span>
            <button type="button" class="note-link-confirm-delete" @click="remove(row)">Удалить</button>
            <button type="button" @click="confirming = ''">Отмена</button>
          </div>
        </div>
      </div>
    </div>
    <NoteHint v-if="rows.length && !readonly" text="Добавить ещё ссылку">
    <button type="button" class="note-link-control" aria-label="Добавить ещё ссылку" @click="add">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
    </button>
    </NoteHint>
  </section>
</template>

<style scoped>
.note-links { --link-height: 44px; display: grid; gap: 20px; margin: 0; min-width: 0; }
.note-links > .note-link-control { justify-self: center; }
.note-link-row { display: flex; align-items: start; gap: 8px; min-width: 0; }
.note-link-address, .note-link-row input { flex: 1; min-width: 0; }
.note-link-address { position: relative; }
.note-link-address a, .note-link-row input {
  display: flex; align-items: center; gap: 8px; box-sizing: border-box; width: 100%; height: var(--link-height);
  padding: 8px 12px; border: 1px solid var(--border); border-radius: 7px;
  background: var(--surface); color: var(--text); font: inherit; text-decoration: none; outline: none;
}
.note-link-address a span { min-width: 0; flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.note-link-address a:hover, .note-link-address a:focus-visible, .note-link-row input:focus { border-color: var(--accent); }
.note-links svg { width: 18px; height: 18px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.workspace .note-link-control {
  display: grid; place-items: center; flex: 0 0 var(--link-height); width: var(--link-height); height: var(--link-height);
  padding: 0; border: 1px solid var(--border); border-radius: 7px; background: transparent; color: var(--muted);
}
.workspace .note-link-control:hover { color: var(--accent); border-color: var(--accent); }
.note-link-actions { position: relative; display: flex; gap: 6px; flex: 0 0 auto; }
.workspace .note-link-delete, .workspace .note-link-edit { opacity: .35; transition: opacity 160ms ease, color 160ms ease, border-color 160ms ease; }
.workspace .note-link-edit:hover, .workspace .note-link-edit:focus-visible { opacity: 1; }
.workspace .note-link-delete:hover, .workspace .note-link-delete:focus-visible, .workspace .note-link-delete[aria-expanded="true"] { opacity: 1; color: #d66b7d; border-color: #d66b7d; }
.note-link-tooltip, .note-link-confirm { position: absolute; z-index: 20; padding: 10px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); box-shadow: 0 8px 24px #0005; }
.note-link-tooltip { bottom: calc(100% + 6px); left: 0; box-sizing: border-box; width: 100%; overflow-wrap: anywhere; font-size: 12px; line-height: 1.5; opacity: 0; visibility: hidden; pointer-events: none; transition: opacity 120ms ease; }
.note-link-address:hover .note-link-tooltip, .note-link-address:focus-within .note-link-tooltip { opacity: 1; visibility: visible; }
.note-link-confirm { right: 0; top: calc(100% + 6px); display: flex; flex-wrap: wrap; gap: 8px; width: 210px; }
.note-link-confirm > span { width: 100%; font-size: 13px; }
.workspace .note-link-confirm button { padding: 5px 9px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface); font-size: 12px; }
.workspace .note-link-confirm .note-link-confirm-delete { color: #d66b7d; }
</style>
