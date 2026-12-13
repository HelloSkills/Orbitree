<script setup lang="ts">
import { computed, inject } from 'vue'
import { defaultPriorityAnimation, priorityAnimationKey, type PriorityAnimation } from './useAppearance'
import type { Importance } from './demo'

const props = defineProps<{ level?: Importance; variant?: PriorityAnimation }>()
const selected = inject(priorityAnimationKey)
const effect = computed(() => props.variant ?? selected?.value ?? defaultPriorityAnimation)
</script>

<template>
  <span v-if="level === 1 || level === 2 || level === 3" :key="level" class="pulse" :class="effect" :data-level="level" aria-hidden="true">
    <i v-for="n in (effect === 'waves' ? level : 1)" :key="n" :style="{ '--wave': n - 1 }" />
  </span>
</template>

<style scoped>
.pulse {
  --period: 4.2s;
  --strength: .38;
  --cycle: 4.2s;
  --blur: 10px;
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
.pulse[data-level="2"] { --strength: .62; --spread: 22; --cycle: 3.3s; --blur: 18px; }
.pulse[data-level="3"] { --period: 3.8s; --strength: .86; --spread: 32; --cycle: 2.5s; --blur: 27px; }
.priority-sample > .pulse[data-level] { --width: 40; --height: 20; --spread: 7; --blur: 9px; }

.pulse i {
  position: absolute;
  inset: 0;
  border-radius: 999px;
}
.comet { filter: drop-shadow(0 0 4px currentColor); }
.comet i {
  overflow: hidden;
  padding: 2px;
  -webkit-mask: linear-gradient(black 0 0) content-box, linear-gradient(black 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(black 0 0) content-box, linear-gradient(black 0 0);
  mask-composite: exclude;
}
.comet i::before {
  content: '';
  position: absolute;
  left: 50%;
  top: 50%;
  width: 150%;
  aspect-ratio: 1;
  background: conic-gradient(transparent 62%, currentColor 96%, white 99%, transparent);
  animation: comet-spin var(--cycle) linear infinite;
}
.comet[data-level="3"] i::before {
  background: repeating-conic-gradient(transparent 0deg 95deg, currentColor 172deg, white 178deg, transparent 180deg);
}
@keyframes comet-spin {
  from { transform: translate(-50%, -50%) rotate(0turn); }
  to { transform: translate(-50%, -50%) rotate(1turn); }
}
.breath i {
  border: 1px solid currentColor;
  box-shadow: 0 0 var(--blur) currentColor, 0 0 5px currentColor;
  animation: priority-breathe var(--cycle) ease-in-out infinite;
}
@keyframes priority-breathe {
  0%, 100% { opacity: .16; transform: scale(1); }
  48% { opacity: 1; transform: scale(1.025); }
}
.waves i {
  border: 1px solid currentColor;
  box-shadow: 0 0 6px color-mix(in srgb, currentColor 38%, transparent);
  opacity: 0;
  /* Independent curves keep the ring moving through the peak of its glow. */
  animation:
    expand var(--period) cubic-bezier(.15,.42,.3,1) infinite,
    fade var(--period) ease-in-out infinite;
  animation-delay: calc(var(--wave) * var(--period) * .17);
}
.waves[data-level="1"] i {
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
  .comet i::before { animation: none; transform: translate(-50%, -50%); }
  .pulse i:first-child { inset: -4px; opacity: 1; }
}
</style>
