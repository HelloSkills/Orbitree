<script setup lang="ts">
import { useTelegramWebApp } from './WebApp'
import { useTelegramLogin } from './WebApp/useTelegramLogin'

const { initData } = useTelegramWebApp()
const { profile, status, errorMessage, login } = useTelegramLogin(initData)
</script>

<template>
  <div class="app">
    <div class="app-title">Orbitree</div>
    <template v-if="status === 'ready' && profile">
      <div>Привет, {{ profile.user.firstName }}!</div>
      <div>{{ profile.isNew ? 'Профиль создан.' : 'Профиль найден.' }}</div>
    </template>
    <div v-else-if="status === 'loading'" role="status">Подтверждаем вход…</div>
    <template v-else-if="status === 'error'">
      <div role="status">{{ errorMessage }}</div>
      <div><button type="button" @click="login">Повторить</button></div>
    </template>
    <div v-else>Открой Orbitree в Telegram, чтобы загрузить профиль.</div>
  </div>
</template>

<style>
body {
  margin: 0;
  font-family: system-ui, sans-serif;
  background: var(--tg-theme-bg-color, #fff);
  color: var(--tg-theme-text-color, #17171b);
}

.app {
  display: grid;
  gap: 0.75rem;
  max-width: 60rem;
  margin-inline: auto;
  padding: clamp(1rem, 4vw, 3rem);
}

.app-title {
  font-size: 2rem;
  font-weight: 700;
}
</style>
