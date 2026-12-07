<script setup lang="ts">
import type { MarketRow } from '../../shared/market'
import { amount, percent, trend } from '../composables/presentation'
import SparkLine from './SparkLine.vue'
defineProps<{ rows: MarketRow[] }>()
</script>
<template>
  <div class="quote-list">
    <div class="quote-list-head">
      <span>銘柄</span>
      <span>推移</span>
      <span>現在値</span>
      <span>初値比</span>
    </div>
    <RouterLink
      v-for="row in rows"
      :key="row.symbol"
      :to="'/market/' + row.symbol"
      class="quote-row"
    >
      <span class="security-name">
        <strong :aria-label="row.name">
          <span class="full-name">{{ row.name }}</span>
          <span class="short-name">{{ row.short_name }}</span>
        </strong>
        <small>
          <template v-if="row.group === 'IT学部'">IT学部 · </template>{{ row.symbol }}
        </small>
      </span>
      <SparkLine :values="row.history" :class="trend(row.start_change)" />
      <b>{{ amount(row.price) }}</b>
      <span class="move" :class="trend(row.start_change)">
        {{ percent(row.start_change) }}
      </span>
    </RouterLink>
  </div>
</template>
