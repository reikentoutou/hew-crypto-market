<script setup lang="ts">
import { isInstrument, type Position } from '../../shared/market'
import { amount, percent, positionUnit, quantity, trend } from '../composables/presentation'
import SparkLine from './SparkLine.vue'

defineProps<{ positions: Position[]; asOf: number }>()

const quoteTime = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

function signedAmount(value: string | null) {
  if (value == null) return '—'
  const rounded = Number(Number(value).toFixed(4)) || 0
  return (rounded > 0 ? '+' : '') + amount(rounded, 4)
}
</script>

<template>
  <p v-if="!positions.length" class="empty">
    保有銘柄なし
    <RouterLink to="/">銘柄を探す</RouterLink>
  </p>
  <template v-else>
    <div class="holdings-meta">
      <span>金額単位：HEWCoin</span>
      <span>{{ quoteTime.format(asOf * 1000) }} JST 更新</span>
    </div>
    <ul class="spot-holdings" aria-label="現物保有銘柄">
      <li v-for="item in positions" :key="item.symbol" class="holding">
        <div class="holding-header">
          <div>
            <h3>
              <RouterLink :to="'/market/' + item.symbol" class="holding-name">
                {{ item.name }} <span aria-hidden="true">›</span>
              </RouterLink>
            </h3>
            <div class="holding-size">
              保有数量 {{ quantity(item.quantity) }} {{ positionUnit(item.symbol) }}
            </div>
          </div>
          <SparkLine :values="item.history" class="holding-spark" />
        </div>
        <dl class="holding-values">
          <div>
            <dt>現在値</dt>
            <dd class="key-value">
              {{ amount(item.price, 4) }}<small v-if="!isInstrument(item.symbol)"> pt</small>
            </dd>
          </div>
          <div>
            <dt>平均取得単価</dt>
            <dd>{{ item.average_cost == null ? '—' : amount(item.average_cost, 4) }}</dd>
          </div>
          <div>
            <dt>初値比</dt>
            <dd :class="trend(item.start_change)">
              {{ signedAmount(item.change_amount) }}<small v-if="!isInstrument(item.symbol)"> pt</small>
              <span class="change-percent">{{ percent(item.start_change) }}</span>
            </dd>
          </div>
          <div>
            <dt>評価損益</dt>
            <dd :class="trend(item.unrealized_profit ?? 0)">
              {{ signedAmount(item.unrealized_profit) }}
            </dd>
          </div>
          <div>
            <dt>評価損益率</dt>
            <dd class="key-value" :class="trend(item.unrealized_return_pct ?? 0)">
              {{ item.unrealized_return_pct == null ? '—' : percent(item.unrealized_return_pct) }}
            </dd>
          </div>
          <div>
            <dt>清算価値</dt>
            <dd>{{ amount(item.value) }}</dd>
          </div>
        </dl>
      </li>
    </ul>
  </template>
</template>

<style scoped>
.holdings-meta,
.holding-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.holdings-meta,
.holding-size,
.holding-values dt {
  color: var(--muted);
  font-size: 0.75rem;
}
.holdings-meta {
  flex-wrap: wrap;
  padding: 12px 0;
  border-bottom: 1px solid var(--rule);
  font-variant-numeric: tabular-nums;
}
.spot-holdings {
  margin: 0;
  padding: 0;
  list-style: none;
}
.holding {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1.65fr) minmax(0, 6fr);
  align-items: center;
  gap: 20px;
  padding: 15px 0;
}
.holding + .holding {
  border-top: 1px solid var(--rule);
}
.holding-header {
  flex-wrap: wrap;
}
.holding-name {
  overflow-wrap: anywhere;
}
.holding-name::after {
  position: absolute;
  inset: 0;
  content: '';
}
.holding:hover .holding-name {
  text-decoration: underline;
  text-underline-offset: 3px;
}
.holding-name span {
  color: var(--muted);
}
.holding-size {
  margin-top: 4px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.holding-spark {
  width: 60px;
  height: 19px;
  color: #677480;
}
.holding-values {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 10px;
  align-self: center;
  text-align: right;
}
.holding-values dd {
  margin-top: 3px;
  font-size: 0.94rem;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.holding-values .key-value {
  font-weight: 700;
}
.change-percent {
  display: block;
  font-size: 0.78rem;
}
@media (max-width: 900px) {
  .holding {
    display: block;
  }
  .holding-values {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px 8px;
    margin-top: 12px;
    text-align: left;
  }
}
@media (max-width: 500px) {
  .holding-values {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
