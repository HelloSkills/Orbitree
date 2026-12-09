<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { useDrawerSwipeClose } from './useDrawerSwipeClose'
defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<{ open: boolean; side?: 'left' | 'right' }>(), { side: 'right' })
const emit = defineEmits<{ 'swipe-close': [] }>()
const panel = ref<HTMLElement>()
const swipeClose = useDrawerSwipeClose(panel, props.side, () => emit('swipe-close'), () => props.open)

function finishLeave() {
  swipeClose.reset()
}

watch(() => props.open, async open => {
  if (!open) return
  swipeClose.reset()
  await nextTick()
  if (props.open && panel.value) panel.value.scrollTop = 0
}, { immediate: true, flush: 'post' })
</script>

<template>
  <Transition name="workspace-drawer" @after-leave="finishLeave">
    <aside ref="panel" v-show="open" v-bind="$attrs" class="workspace-drawer"
      :class="[`workspace-drawer-${side}`, { 'workspace-drawer-open': open }]"
      :style="swipeClose.style()"
      @pointerdown.capture="swipeClose.listeners.pointerdown" @pointermove.capture="swipeClose.listeners.pointermove"
      @pointerup.capture="swipeClose.listeners.pointerup" @pointercancel.capture="swipeClose.listeners.pointercancel"
      @lostpointercapture.capture="swipeClose.listeners.lostpointercapture" @click.capture="swipeClose.preventSwipeClick">
      <slot />
    </aside>
  </Transition>
</template>
