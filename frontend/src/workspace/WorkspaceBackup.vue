<script setup lang="ts">
import { ref } from 'vue'
import type { WorkspaceData } from './useWorkspaceData'
import { parseBackup } from './workspaceBackup'

const props = defineProps<{
  disabled: boolean
  snapshot: () => WorkspaceData
  restore: (data: WorkspaceData, appearance: object, archive: string[]) => Promise<void>
}>()
const picker = ref<HTMLInputElement>()
const busy = ref(false)
const error = ref('')

function download() {
  error.value = ''
  try {
    const file = {
      format: 'orbitree', version: 1, workspace: props.snapshot(),
      appearance: JSON.parse(localStorage.getItem('orbitree:appearance') ?? '{}'),
      archive: JSON.parse(localStorage.getItem('orbitree:wormhole:local') ?? '[]'),
    }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: 'application/json' }))
    link.download = 'Orbitree-' + new Date().toISOString().slice(0, 19).replaceAll(':', '-') + '.json'
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(link.href), 60000)
  } catch { error.value = 'Не удалось создать файл. Проверьте доступ к хранилищу браузера.' }
}

async function upload(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || busy.value || props.disabled) return
  busy.value = true
  error.value = ''
  try {
    const backup = parseBackup(await file.text())
    if (!window.confirm(`В файле ${backup.data.topics.length} групп и ${backup.notes} заметок, включая архив.\n\nИмпорт заменит текущую доску, архив и настройки. Чтобы сохранить их, сначала выполните экспорт.\n\nЗаменить данные и перезагрузить страницу?`)) return
    try { await props.restore(backup.data, backup.appearance, backup.archive) }
    catch { error.value = 'Не удалось сохранить данные. Проверьте свободное место и доступ к хранилищу.' }
  } catch { error.value = 'Не удалось прочитать файл. Выберите JSON, экспортированный из Orbitree.' }
  finally { busy.value = false }
}
</script>

<template>
  <div class="backup-actions" role="group" aria-label="Вся доска, архив и настройки">
    <input ref="picker" hidden type="file" accept=".json,application/json" @change="upload">
    <button type="button" :disabled="disabled || busy" @click="picker?.click()" v-app-tooltip="'Загрузить доску и настройки из JSON'">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>Импорт
    </button>
    <button type="button" :disabled="disabled || busy" @click="download" v-app-tooltip="'Сохранить доску, архив и настройки в JSON'">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v13m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>Экспорт
    </button>
  </div>
  <div v-if="error" class="workspace-save-error" role="alert">{{ error }}</div>
</template>

<style scoped>
.backup-actions { display: flex; gap: 8px; margin-bottom: 16px; }
.backup-actions button { flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 40px; border-radius: 20px; border: 1px solid var(--border); color: var(--text); background: var(--surface); font-size: 13px; }
.backup-actions svg { width: 16px; height: 16px; fill: none; stroke: var(--accent); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.backup-actions button:is(:hover, :focus-visible) { border-color: var(--accent); background: var(--active); }
</style>
