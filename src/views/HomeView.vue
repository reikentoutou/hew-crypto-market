<script setup lang="ts">
import { computed, ref } from 'vue'
import { api } from '../api'
import { signedIn } from '../auth'
import type { MarketSnapshot } from '../../shared/market'
import {
  amount,
  jst,
  message,
  percent,
  trend,
} from '../composables/presentation'
import { usePolling } from '../composables/usePolling'
import { useMarketClosed } from '../composables/useMarketClosed'
import MarketSession from '../components/MarketSession.vue'
import MarketList from '../components/MarketList.vue'
import SparkLine from '../components/SparkLine.vue'
const market = usePolling(
  () => 'market',
  () => api<MarketSnapshot>('/market'),
)
const closed = useMarketClosed(() => market.data.value)
const group = ref('すべて')
const rows = computed(() =>
  (market.data.value?.tokens ?? []).filter(
    (row) => group.value === 'すべて' || row.group === group.value,
  ),
)
</script>
<template>
  <header class="page-heading">
    <div>
      <h1>マーケット</h1>
      <MarketSession
        v-if="market.data.value"
        :market="market.data.value"
        :closed="closed"
        :show-replay="false"
      />
    </div>
    <RouterLink
      class="button primary"
      :to="closed && !signedIn('player') ? '/ranking' : '/portfolio'"
    >
      {{
        signedIn('player')
          ? '資産を見る'
          : closed
            ? '最終ランキング'
            : '取引に参加'
      }}
    </RouterLink>
  </header>
  <p v-if="market.error.value" class="notice" role="alert">
    {{ message(market.error.value) }}
    <button class="text-button" @click="market.refresh">再読み込み</button>
  </p>
  <template v-if="market.data.value">
    <section class="index-grid" aria-label="指数取引">
      <RouterLink
        v-for="index in market.data.value.indices"
        :key="index.symbol"
        class="index-card"
        :to="'/market/' + index.symbol"
      >
        <div class="index-head">
          <h2>{{ index.name }}</h2>
          <span class="index-chevron" aria-hidden="true">›</span>
        </div>
        <div class="index-body">
          <div>
            <strong>{{ amount(index.price) }}</strong>
            <small>pt</small>
            <p :class="trend(index.start_change)">
              {{ percent(index.start_change) }}
              <span>基準値比</span>
            </p>
          </div>
          <SparkLine
            :values="index.history"
            :class="trend(index.start_change)"
          />
        </div>
      </RouterLink>
    </section>
    <section class="panel">
      <div class="panel-top">
        <h2>個別株</h2>
        <span class="subtle">HEWCoin</span>
      </div>
      <div class="tabs" role="group" aria-label="銘柄の絞り込み">
        <button
          v-for="filter in ['すべて', '学部銘柄', 'IT学部']"
          :key="filter"
          :aria-pressed="group === filter"
          @click="group = filter"
        >
          {{ filter }}
        </button>
      </div>
      <MarketList :rows="rows" />
    </section>
    <p class="timestamp">
      更新 {{ jst(market.data.value.server_time) }} JST
    </p>
  </template>
  <p v-else-if="!market.error.value" class="notice" role="status">
    読み込み中…
  </p>
</template>
