<script setup lang="ts">
import { useId } from 'vue'
defineProps<{ text: string; disabled?: boolean; always?: boolean }>()
const id = useId()
</script>

<template>
  <span class="note-hint" :aria-describedby="disabled ? undefined : id">
    <slot />
    <span v-if="!disabled" :id="id" class="note-hint-popup" :class="{ 'always-tooltip': always }" role="tooltip">{{ text }}</span>
  </span>
</template>

<style scoped>
.note-hint { display: inline-flex; position: relative; justify-self: center; max-width: 100%; }
.note-hint-popup {
  position: absolute; z-index: 20; top: calc(100% + 6px); left: 50%; transform: translateX(-50%);
  width: max-content; max-width: min(280px, calc(100vw - 64px)); box-sizing: border-box;
  padding: 10px 12px; border: 2px solid var(--border); border-radius: 8px; background: var(--surface);
  color: var(--muted); box-shadow: 0 8px 24px #0005; font-size: 12px; font-weight: 400; line-height: 1.5;
  text-align: center; overflow-wrap: anywhere; pointer-events: none; opacity: 0; visibility: hidden;
  transition: opacity 120ms ease;
}
.note-hint:hover .note-hint-popup { opacity: 1; visibility: visible; }
</style>
