<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ values: string[] }>()
const path = computed(() => {
  const values = props.values.slice(-40).map(Number).filter(Number.isFinite)
  if (!values.length) return ''
  if (values.length === 1) return '50,17 50,17'
  const low = Math.min(...values),
    range = Math.max(...values) - low
  return values
    .map(
      (price, i) =>
        `${4 + (92 * i) / (values.length - 1)},${range ? 30 - (26 * (price - low)) / range : 17}`,
    )
    .join(' ')
})
</script>
<template>
  <svg
    class="spark"
    viewBox="0 0 100 34"
    aria-hidden="true"
    preserveAspectRatio="none"
  >
    <circle
      v-if="props.values.length === 1"
      cx="50"
      cy="17"
      r="2"
      fill="currentColor"
    />
    <polyline
      v-else
      :points="path"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      vector-effect="non-scaling-stroke"
      stroke-linejoin="round"
      stroke-linecap="round"
    />
  </svg>
</template>
