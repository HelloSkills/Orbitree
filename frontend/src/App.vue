<script setup lang="ts">
import { useTelegramWebApp } from './WebApp'
import Workspace from './workspace/Workspace.vue'

useTelegramWebApp()
</script>

<template>
  <Workspace />
</template>

<style>
:root {
  color-scheme: dark;
  /* Device cutouts and Telegram controls occupy separate bands. */
  --app-safe-top: calc(max(env(safe-area-inset-top, 0px), var(--tg-safe-area-inset-top, 0px)) + max(var(--app-fullscreen-top, 0px), var(--tg-content-safe-area-inset-top, 0px)));
  --app-device-safe-bottom: max(env(safe-area-inset-bottom, 0px), var(--tg-safe-area-inset-bottom, 0px));
  --app-safe-bottom: calc(var(--app-device-safe-bottom) + var(--tg-content-safe-area-inset-bottom, 0px));
  --app-safe-left: calc(max(env(safe-area-inset-left, 0px), var(--tg-safe-area-inset-left, 0px)) + var(--tg-content-safe-area-inset-left, 0px));
  --app-safe-right: calc(max(env(safe-area-inset-right, 0px), var(--tg-safe-area-inset-right, 0px)) + var(--tg-content-safe-area-inset-right, 0px));
  --app-height: 100dvh;
  --app-content-height: calc(var(--app-height) - var(--app-safe-top) - var(--app-safe-bottom));
  --app-content-width: calc(100vw - var(--app-safe-left) - var(--app-safe-right));
}

:root[data-telegram-fullscreen="true"] { --app-fullscreen-top: 48px; }
:root[data-telegram-app="true"] { --app-height: min(var(--tg-viewport-height, 100dvh), 100dvh); }

html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }

html, body, #app {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  height: 100%;
  min-height: 0;
}

html, body { overflow: hidden; overscroll-behavior: none; }

body {
  margin: 0;
  font-family: system-ui, sans-serif;
  background: #12121e;
  color: #f0eef9;
}

.app {
  display: grid;
  gap: 0.75rem;
  max-width: 60rem;
  margin-inline: auto;
  padding: calc(var(--app-safe-top) + 1rem) calc(var(--app-safe-right) + 1rem) calc(var(--app-safe-bottom) + 1rem) calc(var(--app-safe-left) + 1rem);
}

.app-title {
  font-size: 2rem;
  font-weight: 700;
}
</style>
