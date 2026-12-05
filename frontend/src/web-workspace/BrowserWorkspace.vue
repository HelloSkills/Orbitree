<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import Workspace from '../workspace/Workspace.vue'
import { createWebWorkspaceStorage, parseBoardExport, serializeBoardExport } from './storage'
import { useWebProfile } from './useWebProfile'

const profile = useWebProfile()
const {
  enabled, board, panel, email, accountEmail, code, busy, error, notice, guestNotesUnknown, resendSeconds,
  show, signIn, enterGuest, begin, continueSignIn, resend, verify, manageSession,
} = profile
const adapter = shallowRef<ReturnType<typeof createWebWorkspaceStorage>>()
const workspace = ref<InstanceType<typeof Workspace>>()
const dialog = ref<HTMLDialogElement>()
const importFile = ref<HTMLInputElement>()
const pendingImport = shallowRef<ReturnType<typeof parseBoardExport>>()
const boardAction = ref(false)
const boardGeneration = ref(0)
const target = computed(() => board.value?.kind === 'account'
  ? accountEmail.value ? `доска аккаунта ${accountEmail.value}` : 'доска текущего аккаунта'
  : enabled.value ? 'гостевая доска' : 'локальная доска')

watch(board, selected => {
  adapter.value?.stop()
  pendingImport.value = undefined
  boardGeneration.value++
  adapter.value = selected && createWebWorkspaceStorage({
    accountId: selected.kind === 'account' ? selected.id : undefined,
    onUnauthorized: () => { if (board.value === selected) profile.requireSignIn() },
    onDisabled: () => { if (board.value === selected) profile.disable() },
    onRemoteBoard: () => { if (board.value === selected) boardGeneration.value++ },
  })
}, { flush: 'sync' })

onBeforeUnmount(() => adapter.value?.stop())

watch(panel, next => {
  const element = dialog.value
  if (!element) return
  if (next) {
    if (!element.open) element.showModal()
    element.querySelector<HTMLElement>('[data-focus]')?.focus()
  } else if (element.open) {
    element.close()
  }
}, { flush: 'post' })

const title = computed(() => {
  switch (panel.value) {
    case 'guest': return 'Гостевой режим'
    case 'guest-notes': return 'Заметки гостевой доски'
    case 'code': return 'Подтвердите почту'
    case 'profile': return enabled.value ? 'Профиль' : 'Перенос доски'
    case 'import': return 'Импорт доски'
    default: return 'Войти в Orbitree'
  }
})

const syncLabels = {
  local: 'Изменения хранятся на этом устройстве.',
  loading: 'Загружаем доску.',
  saved: 'Изменения сохранены на сервере.',
  pending: 'Изменения ждут подтверждения сервера.',
  offline: 'Сервер недоступен. Изменения сохранены на этом устройстве.',
  conflict: 'Доска изменилась на другом устройстве. Ваши правки сохранены в локальной копии.',
  'too-large': 'Доска превышает лимит сервера. Изменения сохранены на этом устройстве.',
  invalid: 'Сервер отклонил формат доски. Изменения сохранены на этом устройстве.',
  'local-error': 'Не удалось сохранить изменения на этом устройстве.',
}
const syncStatus = computed(() => adapter.value?.status.value ?? 'loading')
const boardLoaded = computed(() => workspace.value?.loaded === true)
const syncLabel = computed(() => syncLabels[syncStatus.value])
const recovery = computed(() => adapter.value?.recovery.value)
const profileLabel = computed(() => enabled.value ? 'Профиль' : 'Перенос доски')

function closePanel() {
  if (busy.value || boardAction.value) return
  if (panel.value === 'guest' || panel.value === 'guest-notes' || panel.value === 'code') {
    signIn()
  } else if (panel.value === 'import') {
    pendingImport.value = undefined
    show('profile')
  } else if (board.value) {
    show()
  }
}

function download(recover = false) {
  const snapshot = recover ? recovery.value : workspace.value?.getSnapshot()
  if (!snapshot) return
  try {
    const url = URL.createObjectURL(new Blob([serializeBoardExport(snapshot)], { type: 'application/json' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = recover ? 'orbitree-recovery.json' : 'orbitree-board.json'
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch {
    error.value = 'Не удалось подготовить файл доски.'
  }
}

async function selectImport(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || boardAction.value) return
  const selected = board.value
  boardAction.value = true
  error.value = ''
  try {
    const snapshot = parseBoardExport(await file.text())
    if (board.value !== selected || panel.value !== 'profile') return
    pendingImport.value = snapshot
    show('import')
  } catch {
    if (board.value === selected) error.value = 'Не удалось прочитать файл. Выберите JSON, экспортированный из Orbitree.'
  } finally {
    boardAction.value = false
  }
}

async function applyImport() {
  const selected = board.value
  if (!pendingImport.value || !workspace.value || boardAction.value) return
  boardAction.value = true
  try {
    await workspace.value.replaceSnapshot(pendingImport.value)
    if (board.value !== selected) return
    pendingImport.value = undefined
    boardGeneration.value++
    show('profile')
    notice.value = 'Доска импортирована.'
  } catch {
    if (board.value === selected) error.value = 'Не удалось сохранить импортированную доску.'
  } finally {
    boardAction.value = false
  }
}

async function acceptServerBoard() {
  const storage = adapter.value
  if (!storage || boardAction.value) return
  boardAction.value = true
  error.value = ''
  try {
    await storage.acceptServerBoard()
    if (adapter.value !== storage) return
    boardGeneration.value++
    notice.value = 'Открыта серверная доска. Копию локальных правок можно скачать.'
  } catch {
    if (adapter.value === storage) error.value = 'Не удалось открыть серверную доску.'
  } finally {
    boardAction.value = false
  }
}
</script>

<template>
  <Workspace v-if="board && adapter" ref="workspace" :key="boardGeneration" :storage-adapter="adapter">
    <template #board-tools>
      <div class="workspace-actions">
        <button type="button" class="web-profile-trigger" :title="syncLabel" @click="show('profile')">
          {{ profileLabel }}
          <span v-if="board.kind === 'account'" class="web-profile-indicator" :data-status="syncStatus">
            <span class="web-profile-visually-hidden" role="status">{{ syncLabel }}</span>
          </span>
        </button>
      </div>
    </template>
  </Workspace>
  <div v-else class="web-profile-background">
    <p v-if="enabled === undefined" role="status">Загружаем Orbitree…</p>
  </div>

  <dialog ref="dialog" class="web-profile-dialog" aria-labelledby="web-profile-heading" @cancel.prevent="closePanel">
    <h1 id="web-profile-heading">{{ title }}</h1>

    <form v-if="panel === 'email'" class="web-profile-content" @submit.prevent="begin">
      <label for="web-profile-email">Почта</label>
      <input id="web-profile-email" v-model="email" type="email" autocomplete="email" maxlength="254"
        required data-focus :disabled="busy">
      <button type="submit" class="web-profile-primary" :disabled="busy">Войти</button>
      <button type="button" class="web-profile-link" :disabled="busy" @click="show('guest')">Использовать гостевой режим</button>
      <button v-if="board" type="button" class="web-profile-link" :disabled="busy" @click="show()">К доске</button>
    </form>

    <div v-else-if="panel === 'guest'" class="web-profile-content">
      <p>Гостевые заметки сохраняются на этом устройстве и доступны в этом браузере по текущему адресу сайта. При очистке данных сайта заметки могут пропасть.</p>
      <div class="web-profile-actions">
        <button type="button" data-focus @click="signIn">Назад</button>
        <button type="button" class="web-profile-primary" @click="enterGuest">Я принимаю</button>
      </div>
    </div>

    <div v-else-if="panel === 'guest-notes'" class="web-profile-content">
      <p v-if="guestNotesUnknown">Не удалось проверить гостевую доску. Если на этом устройстве есть гостевые заметки, после входа они останутся в гостевой доске.</p>
      <p v-else>У вас есть заметки на этом устройстве. После входа они останутся в гостевой доске и не попадут в аккаунт. Вы можете вернуться к ним в гостевом режиме.</p>
      <button type="button" class="web-profile-primary" :disabled="busy" @click="continueSignIn">Продолжить вход</button>
      <button type="button" data-focus :disabled="busy" @click="enterGuest">Вернуться к гостевой доске</button>
    </div>

    <form v-else-if="panel === 'code'" class="web-profile-content" @submit.prevent="verify">
      <p>Мы отправили код на <strong>{{ email.trim() }}</strong>. Он действует 10 минут.</p>
      <label for="web-profile-code">Код из письма</label>
      <input id="web-profile-code" v-model="code" type="text" inputmode="numeric" autocomplete="one-time-code"
        maxlength="6" pattern="[0-9]{6}" required data-focus :disabled="busy">
      <button type="submit" class="web-profile-primary" :disabled="busy">Подтвердить</button>
      <div class="web-profile-actions">
        <button type="button" class="web-profile-link" :disabled="busy" @click="signIn">Изменить почту</button>
        <button type="button" class="web-profile-link" :disabled="busy || resendSeconds > 0" @click="resend">
          Отправить снова<span v-if="resendSeconds"> ({{ resendSeconds }} с)</span>
        </button>
      </div>
    </form>

    <div v-else-if="panel === 'profile'" class="web-profile-content">
      <p class="web-profile-target">{{ target }}</p>
      <p role="status">{{ syncLabel }}</p>
      <div v-if="board?.kind === 'account'" class="web-profile-content">
        <button v-if="syncStatus === 'conflict'" type="button" :disabled="boardAction" @click="acceptServerBoard">Открыть серверную доску</button>
        <button v-if="recovery" type="button" :disabled="boardAction" @click="download(true)">Скачать копию локальных правок</button>
        <button type="button" :disabled="busy || boardAction" @click="manageSession(false)">Выйти на остальных устройствах</button>
        <button type="button" :disabled="busy || boardAction" @click="manageSession(true)">Выйти</button>
      </div>
      <button v-else-if="enabled" type="button" class="web-profile-primary" @click="signIn">Войти по почте</button>
      <div class="web-profile-actions">
        <button type="button" :disabled="busy || boardAction || !boardLoaded" @click="download()">Экспорт JSON</button>
        <button type="button" :disabled="busy || boardAction || !boardLoaded" @click="importFile?.click()">Импорт JSON</button>
        <input ref="importFile" type="file" accept=".json,application/json" hidden @change="selectImport">
      </div>
      <button type="button" class="web-profile-link" data-focus :disabled="busy || boardAction" @click="show()">Закрыть</button>
    </div>

    <div v-else-if="panel === 'import'" class="web-profile-content">
      <p>Импорт заменит содержимое выбранной доски. Будет обновлена {{ target }}.</p>
      <div class="web-profile-actions">
        <button type="button" data-focus :disabled="boardAction" @click="closePanel">Отмена</button>
        <button type="button" class="web-profile-primary" :disabled="boardAction" @click="applyImport">Заменить доску</button>
      </div>
    </div>

    <p v-if="error" class="web-profile-error" role="alert">{{ error }}</p>
    <p v-if="notice" class="web-profile-notice" role="status">{{ notice }}</p>
  </dialog>
</template>

<style scoped>
.web-profile-background {
  display: grid;
  min-height: 100dvh;
  place-items: center;
  background: #12121e;
  color: #f0eef9;
}
.web-profile-dialog {
  box-sizing: border-box;
  width: min(440px, calc(100% - 32px));
  max-height: calc(100dvh - 32px);
  overflow: auto;
  padding: clamp(18px, 5vw, 28px);
  border: 1px solid light-dark(#d8d5e8, #454159);
  border-radius: 16px;
  color-scheme: dark;
  color: light-dark(#25243a, #f0eef9);
  background: light-dark(#faf9ff, #191925);
  box-shadow: 0 16px 70px #08071166;
}
:global(.workspace[data-theme="light"]) ~ .web-profile-dialog { color-scheme: light; }
.web-profile-dialog::backdrop { background: #0c0b18a8; }
.web-profile-dialog h1 { margin: 0 0 18px; font-size: 1.4rem; }
.web-profile-dialog p { margin: 0; line-height: 1.5; overflow-wrap: anywhere; }
.web-profile-content { display: grid; gap: 12px; }
.web-profile-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.web-profile-dialog button,
.web-profile-dialog input:not([hidden]) {
  box-sizing: border-box;
  min-height: 42px;
  padding: 8px 12px;
  border: 1px solid light-dark(#bcb5d3, #545068);
  border-radius: 8px;
  background: transparent;
  color: inherit;
  font: inherit;
}
.web-profile-dialog button:hover:enabled { background: light-dark(#ece4fc, #33294d); }
.web-profile-dialog button { cursor: pointer; }
.web-profile-dialog button:disabled { opacity: .58; cursor: default; }
.web-profile-dialog :is(button, input):focus-visible {
  outline: 2px solid light-dark(#6945ba, #b8a5fc);
  outline-offset: 3px;
}
.web-profile-dialog .web-profile-primary {
  border-color: transparent;
  background: light-dark(#6945ba, #b8a5fc);
  color: light-dark(#fff, #21183e);
  font-weight: 650;
}
.web-profile-dialog .web-profile-primary:hover:enabled { background: light-dark(#57369d, #c8baff); }
.web-profile-dialog .web-profile-link {
  border-color: transparent;
  color: light-dark(#6237ac, #c9b9ff);
}
.web-profile-target { text-transform: capitalize; }
.web-profile-dialog .web-profile-error { margin-top: 12px; color: light-dark(#a72742, #ffabb8); }
.web-profile-dialog .web-profile-notice { margin-top: 12px; }
.web-profile-indicator { width: 7px; height: 7px; border-radius: 50%; background: var(--muted); }
.web-profile-indicator[data-status="saved"] { background: var(--success); }
.web-profile-indicator[data-status="pending"] { background: light-dark(#9e6914, #ecbb69); }
.web-profile-indicator:is([data-status="offline"], [data-status="conflict"], [data-status="too-large"], [data-status="invalid"], [data-status="local-error"]) {
  background: light-dark(#a72742, #ffabb8);
}
.web-profile-visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
}
</style>
