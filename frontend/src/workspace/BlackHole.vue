<script setup lang="ts">
import { computed } from 'vue'
import type { XYPosition } from '@vue-flow/core'

const props = defineProps<{ center: XYPosition; strength: number }>()
const style = computed(() => ({
  left: `${props.center.x}px`,
  top: `${props.center.y}px`,
  opacity: Math.min(1, props.strength * 1.55),
  transform: `translate(-50%, -50%) scale(${0.34 + 0.66 * props.strength})`,
}))
const particles = Array.from({ length: 31 }, (_, index) => ({
  angle: `${index * 137.508}deg`,
  distance: `${59 + (index * 53) % 53}px`,
  delay: `${-(index * 0.287)}s`,
  duration: `${1.8 + (index % 7) * 0.17}s`,
  size: `${1.4 + (index % 4) * 0.55}px`,
}))
</script>

<template>
  <div class="black-hole" :style="style" aria-hidden="true">
    <span class="black-hole-halo"></span>
    <span v-for="(particle, index) in particles" :key="index" class="black-hole-particle" :style="{
      '--orbit-angle': particle.angle, '--orbit-distance': particle.distance,
      '--orbit-delay': particle.delay, '--orbit-duration': particle.duration, '--particle-size': particle.size,
    }"></span>
    <span class="black-hole-disc"></span>
    <span class="black-hole-core"></span>
  </div>
</template>

<style scoped>
.black-hole {
  position: absolute; z-index: 6; width: 190px; aspect-ratio: 1;
  pointer-events: none; isolation: isolate; will-change: transform, opacity;
  --plasma: color-mix(in srgb, var(--secondary) 70%, #c684ff);
}
.black-hole-halo, .black-hole-disc, .black-hole-core {
  position: absolute; border-radius: 50%;
}
.black-hole-halo {
  inset: 0;
  background: radial-gradient(circle, #03020b78 11%, color-mix(in srgb, var(--plasma) 47%, transparent) 22%, #6d41cf43 37%, transparent 68%);
}
.black-hole-disc {
  inset: 25%;
  background: conic-gradient(from 40deg, transparent 2%, #7b57e126 15%, #e6caff 27%, var(--plasma) 32%, transparent 44%, #543d9d19 62%, #b192fcb8 72%, #e8cdfa 82%, transparent 96%);
  mask-image: radial-gradient(circle, transparent 34%, black 43%, #000c 50%, transparent 69%);
  animation: orbit-black-hole-spin 2.2s linear infinite;
}
.black-hole-core {
  inset: 38%;
  background: radial-gradient(circle at 45% 48%, #020207 47%, #05040c 67%, #191025 82%);
  box-shadow: 0 0 15px color-mix(in srgb, var(--plasma) 60%, transparent);
}
.black-hole-particle {
  position: absolute; left: 50%; top: 50%; width: var(--particle-size); height: var(--particle-size);
  background: #f7e9ff; box-shadow: 0 0 6px var(--plasma); border-radius: 50%;
  animation: orbit-black-hole-fall var(--orbit-duration) var(--orbit-delay) linear infinite;
}
@keyframes orbit-black-hole-spin { to { transform: rotate(360deg); } }
@keyframes orbit-black-hole-fall {
  0% { opacity: 0; transform: rotate(var(--orbit-angle)) translateX(var(--orbit-distance)); }
  19% { opacity: .9; }
  80% { opacity: .72; }
  100% { opacity: 0; transform: rotate(calc(var(--orbit-angle) + 210deg)) translateX(29px); }
}
@media (prefers-reduced-motion: reduce) {
  .black-hole-disc { animation: none; }
  .black-hole-particle { display: none; }
}
</style>
