<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps<{ modelValue: string; noteId: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const field = ref<HTMLTextAreaElement>()
const height = ref(125)
const scrollable = ref(false)
let capped = false
let observer: ResizeObserver | undefined
let frame = 0
let previousWidth = 0

function measure() {
  const element = field.value
  if (!element || !element.isConnected || !element.getBoundingClientRect().width) return
  // Measure a separate copy so the visible field never collapses between frames.
  const probe = element.cloneNode(false) as HTMLTextAreaElement
  probe.removeAttribute('id')
  probe.removeAttribute('name')
  probe.setAttribute('aria-hidden', 'true')
  probe.tabIndex = -1
  probe.value = props.modelValue
  Object.assign(probe.style, {
    position: 'fixed', left: '-100000px', top: '0', visibility: 'hidden', pointerEvents: 'none',
    width: `${element.getBoundingClientRect().width}px`, height: '0px', minHeight: '0px',
    maxHeight: 'none', transition: 'none', overflow: 'hidden',
  })
  element.parentElement!.append(probe)
  const style = getComputedStyle(probe)
  const naturalHeight = probe.scrollHeight + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth)
  probe.remove()
  const limit = Math.min(360, Math.max(125, window.innerHeight * 0.45))
  const nextHeight = Math.max(125, Math.min(naturalHeight, limit))
  capped = naturalHeight > limit
  const animating = Math.abs(nextHeight - element.getBoundingClientRect().height) > 0.5
    && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  scrollable.value = capped && !animating
  height.value = nextHeight
}

function finishResize(event: TransitionEvent) {
  if (event.target === field.value && event.propertyName === 'height') scrollable.value = capped
}

function scheduleMeasure() {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(measure)
}

watch(() => props.modelValue, scheduleMeasure, { flush: 'post' })
watch(() => props.noteId, () => {
  if (field.value) field.value.scrollTop = 0
  scheduleMeasure()
}, { flush: 'post' })
onMounted(() => {
  measure()
  observer = new ResizeObserver(entries => {
    const width = entries[0]?.contentRect.width ?? 0
    if (width === previousWidth) return
    previousWidth = width
    scheduleMeasure()
  })
  observer.observe(field.value!)
  window.addEventListener('resize', scheduleMeasure)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  cancelAnimationFrame(frame)
  window.removeEventListener('resize', scheduleMeasure)
})
</script>

<template>
  <textarea ref="field" :value="modelValue" :style="{ height: `${height}px`, overflowY: scrollable ? 'auto' : 'hidden' }" rows="1"
    @transitionend="finishResize"
    @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)" />
</template>
