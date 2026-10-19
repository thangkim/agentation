<script setup lang="ts">
// =============================================================================
// AddRow — "Add: shadow · transform" — reveals optional fields on demand
// =============================================================================

defineProps<{
  items: { key: string; label: string }[]
}>()

const emit = defineEmits<{
  add: [key: string]
}>()
</script>

<template>
  <p v-if="items.length > 0" class="add-row">
    <span class="add-prefix">Add:</span>
    <template v-for="(item, i) in items" :key="item.key">
      <span v-if="i > 0" class="add-sep" aria-hidden="true"> · </span>
      <button type="button" class="add-item" @click="emit('add', item.key)">{{ item.label }}</button>
    </template>
  </p>
</template>

<style scoped>
.add-row {
  margin: 2px 0 0;
  padding: 0 2px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--cp-text-secondary);
}

.add-prefix {
  margin-right: 4px;
}

.add-sep {
  color: var(--cp-text-tertiary);
}

.add-item {
  padding: 0;
  font: inherit;
  color: inherit;
  background: none;
  border: none;
  cursor: pointer;
  transition: color 0.15s;

  &:hover {
    color: #fff;
    text-decoration: underline;
    text-underline-offset: 2px;
  }
}
</style>
