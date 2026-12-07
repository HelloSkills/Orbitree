<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<{ open: boolean; side?: 'left' | 'right' }>(), { side: 'right' })
const panel = ref<HTMLElement>()

watch(() => props.open, async open => {
  if (!open) return
  await nextTick()
  if (props.open && panel.value) panel.value.scrollTop = 0
}, { immediate: true, flush: 'post' })
</script>

<template>
  <Transition name="workspace-drawer">
    <aside ref="panel" v-show="open" v-bind="$attrs" class="workspace-drawer" :class="[`workspace-drawer-${side}`, { 'workspace-drawer-open': open }]">
      <slot />
    </aside>
  </Transition>
</template>
