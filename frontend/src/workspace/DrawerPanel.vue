<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<{ open: boolean; side?: 'left' | 'right'; stacked?: boolean }>(), { side: 'right', stacked: false })
const keepStackedDuringLeave = ref(false)
const stackedClass = computed(() => props.stacked || keepStackedDuringLeave.value)
const panel = ref<HTMLElement>()

watch(() => props.open, async open => {
  if (!open) return
  await nextTick()
  if (props.open && panel.value) panel.value.scrollTop = 0
}, { immediate: true, flush: 'post' })

watch(() => props.stacked, (stacked) => {
  if (stacked) keepStackedDuringLeave.value = true
  else if (props.open) keepStackedDuringLeave.value = false
}, { immediate: true })

function preserveStackOnLeave() {
  keepStackedDuringLeave.value ||= props.stacked
}

function releaseStackAfterLeave() {
  keepStackedDuringLeave.value = false
}
</script>

<template>
  <Transition name="workspace-drawer" @before-leave="preserveStackOnLeave" @after-leave="releaseStackAfterLeave">
    <aside ref="panel" v-show="open" v-bind="$attrs" class="workspace-drawer" :class="[`workspace-drawer-${side}`, { 'workspace-drawer-open': open, 'workspace-drawer-stacked': stackedClass }]">
      <slot />
    </aside>
  </Transition>
</template>
