<script setup lang="ts">
defineProps<{ pinned: boolean; title: string }>()
defineEmits<{ toggle: [] }>()
</script>

<template>
  <button type="button" class="tree-pin-action" :aria-pressed="pinned"
    :aria-label="`${pinned ? 'Открепить' : 'Закрепить'} ${title}`" v-app-tooltip="pinned ? 'Открепить' : 'Закрепить'"
    @click.stop="$emit('toggle')" @dragstart.prevent.stop>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h8v6l2 2v2H6v-2l2-2V3Z" /><path d="M12 13v8" /></svg>
  </button>
</template>
