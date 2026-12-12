<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { prepareDeletion, type DeletionKind } from './gravityCollapse'

const props = defineProps<{ kind: DeletionKind; active: boolean; colorKey: string }>()
const host = ref<HTMLElement>()
const sample = ref<HTMLElement>()
const visible = ref(false)
const reduced = ref(false)
let observer: IntersectionObserver
let preference: MediaQueryList

function updateMotion() {
  reduced.value = preference.matches
}

onMounted(() => {
  preference = matchMedia('(prefers-reduced-motion: reduce)')
  updateMotion()
  preference.addEventListener('change', updateMotion)
  observer = new IntersectionObserver(([entry]) => { visible.value = entry.isIntersecting })
  observer.observe(host.value!)
})
onBeforeUnmount(() => {
  observer.disconnect()
  preference.removeEventListener('change', updateMotion)
})

watch(() => [props.active, props.colorKey, visible.value, reduced.value], (_, __, onCleanup) => {
  if (!props.active || !visible.value || reduced.value) return
  let timer: number
  let effect: ReturnType<typeof prepareDeletion> | undefined
  let reveal: Animation | undefined
  let stopped = false
  async function replay() {
    if (!host.value || !sample.value) return
    effect = prepareDeletion([{ id: props.kind, element: sample.value }], host.value, props.kind)
    await effect.play()
    if (stopped) return
    // Hide the preview before resetting the deletion transform on the ball.
    reveal = host.value.animate(
      [{ opacity: 0 }, { opacity: 1 }],
      { duration: 680, easing: 'ease-in-out', fill: 'backwards' },
    )
    effect.dispose()
    reveal.onfinish = () => {
      if (!stopped) timer = window.setTimeout(replay, 900)
    }
  }
  timer = window.setTimeout(replay, 600)
  onCleanup(() => {
    stopped = true
    clearTimeout(timer)
    effect?.dispose()
    reveal?.cancel()
  })
}, { flush: 'post' })
</script>

<template>
  <span ref="host" class="deletion-preview" :data-palette="colorKey" aria-hidden="true">
    <span ref="sample" class="deletion-sample"></span>
  </span>
</template>

<style scoped>
.deletion-preview {
  --accent: var(--graph-accent);
  --secondary: var(--graph-secondary);
  display: grid;
  position: relative;
  place-items: center;
  will-change: opacity;
  width: 100%;
  overflow: hidden;
  pointer-events: none;
}
.deletion-sample {
  will-change: transform;
  width: 18px;
  height: 18px;
  box-sizing: border-box;
  border: 2px solid var(--accent);
  border-radius: 50%;
  background: radial-gradient(circle at 34% 26%, color-mix(in srgb, var(--accent) 42%, var(--surface)), var(--surface) 85%);
  box-shadow: 0 0 12px color-mix(in srgb, var(--accent) 22%, transparent);
}
</style>
