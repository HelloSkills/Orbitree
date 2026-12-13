<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'

type AdminUser = {
  id: number
  username: string
  firstName: string
  lastLoginAt: string | null
  active: boolean
}

const props = defineProps<{ initData?: string; open: boolean }>()
const users = ref<AdminUser[]>([])
const loading = ref(false)
const error = ref('')
let refreshTimer: ReturnType<typeof setInterval> | undefined

async function loadUsers() {
  if (!props.initData) return
  loading.value = true
  error.value = ''
  try {
    const response = await fetch('/api/telegram/users', {
      headers: { 'x-telegram-init-data': props.initData }, cache: 'no-store',
    })
    if (!response.ok) throw new Error('Не удалось загрузить пользователей')
    const data = await response.json() as { users: AdminUser[] }
    users.value = data.users
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Ошибка загрузки'
  } finally {
    loading.value = false
  }
}

watch(() => props.open, (isOpen) => {
  if (refreshTimer) clearInterval(refreshTimer)
  refreshTimer = undefined
  if (!isOpen) return
  void loadUsers()
  refreshTimer = setInterval(() => void loadUsers(), 30_000)
})

function formatDate(value: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short' }).format(date)
}

onBeforeUnmount(() => { if (refreshTimer) clearInterval(refreshTimer) })
</script>

<template>
  <div class="admin-panel" aria-label="Пользователи бота">
    <header class="admin-heading">
      <strong>Пользователи</strong>
      <button type="button" class="admin-refresh" :disabled="loading" @click="loadUsers">Обновить</button>
    </header>
    <p v-if="error" class="admin-message" role="status">{{ error }}</p>
    <p v-else-if="loading && !users.length" class="admin-message" role="status">Загрузка…</p>
    <div v-else class="admin-table-wrap">
      <table class="admin-table">
        <thead><tr><th>Никнейм</th><th>ID</th><th>Последний заход</th><th>Активность сейчас</th></tr></thead>
        <tbody>
          <tr v-for="user in users" :key="user.id">
            <td>{{ user.username ? `@${user.username}` : user.firstName || 'Без имени' }}</td>
            <td>{{ user.id }}</td>
            <td>{{ formatDate(user.lastLoginAt) }}</td>
            <td><span class="admin-status" :data-active="user.active">{{ user.active ? 'В сети' : 'Не в сети' }}</span></td>
          </tr>
          <tr v-if="!users.length"><td colspan="4" class="admin-message">Пока нет пользователей</td></tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.admin-panel { display: flex; flex-direction: column; min-height: 100%; }
.admin-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
.admin-heading strong { font-size: 15px; }
.admin-refresh { display: inline-flex; align-items: center; justify-content: center; min-height: 36px; padding: 5px 12px; border: 2px solid var(--border); border-radius: 999px; background: var(--surface); color: var(--text); font: inherit; font-size: 12px; }
.admin-table-wrap { overflow: auto; }
.admin-table { width: 100%; border-collapse: collapse; text-align: left; font-size: 13px; }
.admin-table th, .admin-table td { padding: 9px 10px; border-bottom: 1px solid var(--border); white-space: nowrap; }
.admin-table th { color: var(--muted); font-weight: 550; }
.admin-status { color: var(--muted); }
.admin-status[data-active="true"] { color: #71d6a1; }
.admin-message { padding: 12px 4px; color: var(--muted); font-size: 13px; }
</style>
