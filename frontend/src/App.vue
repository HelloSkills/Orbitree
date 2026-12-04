<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import { useTelegramWebApp } from './WebApp'
import { useTelegramLogin } from './WebApp/useTelegramLogin'
import Workspace from './workspace/Workspace.vue'

const BrowserWorkspace = defineAsyncComponent(() => import('./web-workspace/BrowserWorkspace.vue'))
const { initData } = useTelegramWebApp()
const { profile, status, errorMessage, login } = useTelegramLogin(initData)
</script>

<template>
  <BrowserWorkspace v-if="status === 'outside'" />
  <Workspace v-else-if="status === 'ready'" :key="profile?.user.id"
    :user-id="profile?.user.id" :user-name="profile?.user.username" :init-data="initData" />
  <div v-else class="app">
    <div class="app-title">Orbitree</div>
    <div v-if="status === 'loading'" role="status">Подтверждаем вход…</div>
    <template v-else-if="status === 'error'">
      <div role="status">{{ errorMessage }}</div>
      <div><button type="button" @click="login">Повторить</button></div>
    </template>
  </div>
</template>

<style>
html, body, #app {
  width: 100%;
  min-width: 0;
  min-height: 100%;
}

html, body { overflow-x: clip; }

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
