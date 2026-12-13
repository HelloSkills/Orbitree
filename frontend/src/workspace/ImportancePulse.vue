<script setup lang="ts">
import type { Importance } from './demo'

defineProps<{ level?: Importance }>()
</script>

<template>
  <span v-if="level === 1 || level === 2 || level === 3" :key="level" class="pulse" :data-level="level" aria-hidden="true">
    <i v-for="n in level" :key="n" :style="{ '--wave': n - 1 }" />
  </span>
</template>

<style scoped>
.pulse {
  --period: 4.2s;
  --strength: .38;
  --spread: 12;
  --width: 166;
  --height: 60;
  position: absolute;
  inset: -2px;
  pointer-events: none;
  color: var(--accent);
  opacity: var(--strength);
}
.topic-node > .pulse { --width: 116; --height: 116; inset: 0; }
.orbit-note > .pulse { --width: 146; --height: 52; }
.orbit-topic > .pulse { --width: 92; --height: 92; inset: 0; }
.pulse[data-level="2"] { --strength: .62; --spread: 22; }
.pulse[data-level="3"] { --period: 3.8s; --strength: .86; --spread: 32; }

.pulse i {
  position: absolute;
  inset: 0;
  border-radius: 999px;
  border: 1px solid currentColor;
  box-shadow: 0 0 6px color-mix(in srgb, currentColor 38%, transparent);
  opacity: 0;
  /* Independent curves keep the ring moving through the peak of its glow. */
  animation:
    expand var(--period) cubic-bezier(.15,.42,.3,1) infinite,
    fade var(--period) ease-in-out infinite;
  animation-delay: calc(var(--wave) * var(--period) * .17);
}
.pulse[data-level="1"] i {
  animation-name: expand, fade-low;
  animation-timing-function: cubic-bezier(.17,.42,.34,.97), ease-in-out;
}
@keyframes expand {
  from { transform: scale(1); }
  to {
    transform: scale(
      calc(1 + 2 * var(--spread) / var(--width)),
      calc(1 + 2 * var(--spread) / var(--height))
    );
  }
}
@keyframes fade {
  0%, 78%, 100% { opacity: 0; }
  17% { opacity: .88; }
}
@keyframes fade-low {
  0%, 89%, 100% { opacity: 0; }
  19.4% { opacity: .88; }
}
@media (prefers-reduced-motion: reduce) {
  .pulse[data-level] i { animation: none; }
  .pulse i:first-child { inset: -4px; opacity: 1; }
}
</style>
