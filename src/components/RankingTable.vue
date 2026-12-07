<script setup lang="ts">
import type { Rank } from '../../shared/market'
import { quantity, percent, trend } from '../composables/presentation'
defineProps<{ rows: Rank[] }>()
</script>
<template>
  <p v-if="!rows.length" class="empty">参加者はまだいません</p>
  <div
    v-else
    class="data-table ranking"
    role="table"
    aria-label="清算評価額順の順位"
  >
    <div class="table-row table-head" role="row">
      <span role="columnheader">順位</span>
      <span role="columnheader">参加者</span>
      <span role="columnheader" aria-sort="descending">
        清算評価額 <small>HEWCoin</small>
      </span>
      <span role="columnheader" aria-label="時価収益率（参加時から）">時価収益率</span>
    </div>
    <div class="table-row" role="row" v-for="(row, i) in rows" :key="i">
      <b class="rank-num" role="cell">{{ row.rank }}</b>
      <strong role="cell">{{ row.nickname }}</strong>
      <b role="cell">{{ quantity(row.total) }}</b>
      <span role="cell" :class="trend(row.mark_return_pct ?? 0)">
        {{ row.mark_return_pct == null ? '—' : percent(row.mark_return_pct) }}
      </span>
    </div>
  </div>
</template>
