<script setup lang="ts">
import type { MarginFill } from '../../shared/margin'
import { directionLabel, marginActionLabel } from '../composables/marginLabels'
import { jst, marketName, quantity } from '../composables/presentation'
defineProps<{ fills: MarginFill[] }>()
</script>
<template>
  <div class="fills margin-history">
    <article
      v-for="fill in fills"
      :key="fill.request_id + ':' + fill.position_id"
    >
      <div>
        <RouterLink :to="'/market/' + fill.symbol">
          <strong>{{ marketName(fill.symbol) }}</strong>
        </RouterLink>
        <small>{{ jst(fill.executed_at) }} JST</small>
      </div>
      <div>
        <b>
          {{ marginActionLabel(fill) }} · {{ directionLabel(fill.direction) }}
          {{ fill.leverage }}倍
        </b>
        <small>
          {{ quantity(fill.quantity) }} 株 · 平均
          {{ quantity(fill.price) }} HEWCoin / 株
        </small>
        <small v-if="fill.action === 'close'">
          確定損益 {{ quantity(fill.realized_pnl) }} ／ 受取額
          {{ quantity(fill.returned_collateral) }} HEWCoin
        </small>
        <small v-else>
          保証金 {{ quantity(fill.collateral) }} ／ 約定代金
          {{ quantity(fill.settled_amount) }} HEWCoin
        </small>
      </div>
    </article>
  </div>
</template>
