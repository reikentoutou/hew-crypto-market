<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Instrument, Portfolio } from '../../shared/market'
import { api } from '../api'
import { login } from '../auth'
import { errorStatus, message, quantity } from '../composables/presentation'
import { usePolling } from '../composables/usePolling'
import { useMarketClosed } from '../composables/useMarketClosed'
import OrderTicket from './OrderTicket.vue'
const emit = defineEmits<{ filled: [] }>()
const query = usePolling(
  () => 'admin-portfolio',
  () => api<Portfolio>('/admin/portfolio', { role: 'admin' }),
)
const state = query.data
const selected = ref<Instrument>('GAME')
const row = computed(() =>
  state.value?.tokens.find((item) => item.symbol === selected.value),
)
const closed = useMarketClosed(() => state.value)
function update(portfolio: Portfolio) {
  state.value = portfolio
  void query.refresh()
  emit('filled')
}
</script>
<template>
  <p v-if="query.error.value" class="notice" role="alert">
    {{ message(query.error.value) }}
    <button
      v-if="[401, 403].includes(errorStatus(query.error.value))"
      class="text-button"
      @click="login('admin', '/admin')"
    >
      再ログイン
    </button>
    <button v-else class="text-button" @click="query.refresh">
      再読み込み
    </button>
  </p>
  <section
    v-if="state && ![401, 403].includes(errorStatus(query.error.value))"
    class="panel operator-desk"
  >
    <div class="panel-top">
      <h2>運営口座</h2>
      <span class="subtle">ランキング対象外</span>
    </div>
    <dl class="asset-metrics">
      <div>
        <dt>現金残高</dt>
        <dd>{{ quantity(state.balance) }}</dd>
      </div>
      <div>
        <dt>清算評価額</dt>
        <dd>
          {{ quantity(state.total) }}
          <small>HEWCoin</small>
        </dd>
      </div>
    </dl>
    <div class="data-table holdings">
      <div class="table-row table-head">
        <span>銘柄</span>
        <span>保有株数</span>
        <span>売却可能株数</span>
      </div>
      <div
        v-for="position in state.tokens"
        :key="position.symbol"
        class="table-row"
      >
        <strong>{{ position.name }}</strong>
        <span>{{ quantity(position.quantity) }}</span>
        <span>
          {{ quantity(position.available_quantity) }}
        </span>
      </div>
    </div>
    <label for="operator-stock">発注銘柄</label>
    <select id="operator-stock" v-model="selected">
      <option
        v-for="item in state.tokens"
        :key="item.symbol"
        :value="item.symbol"
      >
        {{ item.name }}
      </option>
    </select>
    <OrderTicket
      v-if="row"
      :key="row.symbol"
      :instrument="row"
      :account="state"
      role="admin"
      :closed="closed"
      :waiting="!state.accepting && !closed"
      @filled="update"
    />
  </section>
</template>
