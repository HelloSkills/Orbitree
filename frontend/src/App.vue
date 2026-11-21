<script setup lang="ts">
import { useTelegramWebApp } from './WebApp'

const { userInfo, profileSaved } = useTelegramWebApp()
</script>

<template>
  <div class="app">
    <div class="app-title">Orbitree</div>
    <template v-if="userInfo">
      <div>Привет, {{ userInfo.first_name }}!</div>
      <div>{{ profileSaved ? 'Профиль сохранён на этом устройстве.' : 'Профиль доступен в текущем сеансе.' }}</div>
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
