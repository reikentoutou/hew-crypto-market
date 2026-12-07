<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api'
import { signedIn } from '../auth'
import {
  isInstrument,
  isMarketSymbol,
  type MarketSnapshot,
  type Portfolio,
} from '../../shared/market'
import {
  jst,
  message,
  percent,
  quantity,
  trend,
} from '../composables/presentation'
import { usePolling } from '../composables/usePolling'
import { usePortfolio } from '../composables/usePortfolio'
import { useMarketClosed } from '../composables/useMarketClosed'
import MarketSession from '../components/MarketSession.vue'
import CandlePanel from '../components/CandlePanel.vue'
import MarketList from '../components/MarketList.vue'
import MarginDesk from '../components/MarginDesk.vue'
import OrderTicket from '../components/OrderTicket.vue'
import PlayerGate from '../components/PlayerGate.vue'

const route = useRoute()
const symbol = computed(() => route.params.symbol)
const router = useRouter()
const orderMode = computed({
  get: () =>
    isInstrument(symbol.value) && route.query.order === 'margin'
      ? 'margin'
      : 'spot',
  set: (value: 'spot' | 'margin') => {
    void router.replace({
      query: { ...route.query, order: value === 'margin' ? value : undefined },
    })
  },
})
const isStock = computed(() => isInstrument(symbol.value))
const market = usePolling(
  () => (isMarketSymbol(symbol.value) ? 'market' : ''),
  () => api<MarketSnapshot>('/market'),
)
const account = usePortfolio(() => isMarketSymbol(symbol.value))
const marketClosed = useMarketClosed(() => market.data.value)
const closed = computed(
  () => marketClosed.value || account.data.value?.status === 'closed',
)
const row = computed(() => {
  const data = market.data.value
  return (
    data &&
    [...data.tokens, ...data.indices].find(
      (item) => item.symbol === symbol.value,
    )
  )
})
const stock = computed(() =>
  market.data.value?.tokens.find((item) => item.symbol === symbol.value),
)
const members = computed(() => {
  const data = market.data.value
  if (!data || isStock.value) return []
  return symbol.value === 'IT_INDEX'
    ? data.tokens.filter((item) => item.group === 'IT学部')
    : data.tokens
})
const transactionPanel = ref<HTMLElement | null>(null)
const ticketVisible = ref(false)
watch(
  transactionPanel,
  (panel, _previous, cleanup) => {
    ticketVisible.value = false
    if (!panel) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        ticketVisible.value = Boolean(entry?.isIntersecting)
      },
      { threshold: 0.35 },
    )
    observer.observe(panel)
    cleanup(() => observer.disconnect())
  },
  { flush: 'post' },
)
function update(state: Portfolio) {
  account.data.value = state
  account.error.value = null
  void account.refresh()
  void market.refresh()
}
</script>
<template>
  <RouterLink class="back" to="/">‹　マーケット</RouterLink>
  <template v-if="!isMarketSymbol(symbol)">
    <h1>銘柄が見つかりません</h1>
  </template>
  <p v-if="market.error.value" class="notice" role="alert">
    {{ message(market.error.value) }}
    <button class="text-button" @click="market.refresh">再読み込み</button>
  </p>
  <div v-if="row" class="market-layout">
    <section class="panel market-main">
      <div class="symbol-heading">
        <div>
          <div class="symbol-code">
            {{ row.symbol }}
            <span>／ {{ row.group }}</span>
          </div>
          <h1>{{ row.name }}</h1>
        </div>
      </div>
      <MarketSession
        v-if="market.data.value"
        :market="market.data.value"
        :closed="closed"
        :source-link="isStock"
      />
      <div class="spot">
        <strong>{{ quantity(row.price) }}</strong>
        <span>{{ isStock ? 'HEWCoin / 株' : 'pt' }}</span>
      </div>
      <div class="spot-change">
        <b :class="trend(row.start_change)">{{ percent(row.start_change) }}</b>
        <small>{{ isStock ? '初値比' : '基準値比' }}</small>
        <small v-if="!isStock" class="unit-parity">1 pt = 1 HEWCoin / 口</small>
      </div>
      <CandlePanel
        :key="row.symbol"
        :symbol="row.symbol"
        :revision="row.step"
        :replay-minute="market.data.value?.replay_minute"
      />
      <p v-if="market.data.value" class="timestamp">
        更新 {{ jst(market.data.value.server_time) }} JST
      </p>
      <details
        v-if="stock?.opening_price && stock.issued_shares"
        class="stock-details"
      >
        <summary>銘柄情報</summary>
        <dl class="stock-facts">
          <div>
            <dt>初値</dt>
            <dd>
              {{ quantity(stock.opening_price) }}
              <small>HEWCoin</small>
            </dd>
          </div>
          <div>
            <dt>発行株式数</dt>
            <dd>
              {{ quantity(stock.issued_shares) }}
              <small>株</small>
            </dd>
          </div>
          <div>
            <dt>初期時価総額</dt>
            <dd>
              {{ quantity(Number(stock.opening_price) * stock.issued_shares) }}
              <small>HEWCoin</small>
            </dd>
          </div>
          <div>
            <dt>再生基準価格</dt>
            <dd>
              {{ quantity(stock.base_price) }}
              <small>HEWCoin</small>
            </dd>
          </div>
          <div>
            <dt>注文による変動（上限±5%）</dt>
            <dd :class="trend(stock.impact_pct)">
              {{ percent(stock.impact_pct) }}
            </dd>
          </div>
          <div v-if="stock.impact_depth_shares">
            <dt>上限に達する純売買株数</dt>
            <dd>
              {{ quantity(stock.impact_depth_shares) }}
              <small>株</small>
            </dd>
          </div>
          <div v-if="stock.profile" class="stock-profile">
            <dt>値動き</dt>
            <dd>{{ stock.profile }}</dd>
          </div>
        </dl>
      </details>
    </section>
    <aside
      ref="transactionPanel"
      id="transaction-panel"
      class="trade-aside"
      tabindex="-1"
    >
      <PlayerGate
        v-if="!signedIn('player') || account.needsProfile.value"
        :needs-profile="account.needsProfile.value"
        :waiting="market.data.value?.status === 'waiting'"
        :closed="closed"
        @joined="update"
      />
      <template v-else>
        <p v-if="account.error.value" class="notice" role="alert">
          {{ message(account.error.value) }}
          <button class="text-button" @click="account.refresh">
            再読み込み
          </button>
        </p>
        <div
          v-if="account.data.value && isStock"
          class="tabs order-tabs"
          role="group"
          aria-label="取引方法"
        >
          <button
            :aria-pressed="orderMode === 'spot'"
            @click="orderMode = 'spot'"
          >
            現物取引
          </button>
          <button
            :aria-pressed="orderMode === 'margin'"
            @click="orderMode = 'margin'"
          >
            信用取引
          </button>
        </div>
        <MarginDesk
          v-if="
            account.data.value &&
            isInstrument(row.symbol) &&
            orderMode === 'margin'
          "
          :key="account.data.value.player_id + row.symbol"
          :instrument="row.symbol"
          :account="account.data.value"
          :closed="closed || !market.data.value?.accepting"
          @filled="update"
          @refresh="account.refresh"
        />
        <OrderTicket
          v-else-if="account.data.value"
          :key="account.data.value.player_id + row.symbol"
          :account="account.data.value"
          :instrument="row"
          :closed="closed"
          :waiting="!market.data.value?.accepting && !closed"
          @filled="update"
        />
        <p v-else-if="!account.error.value" class="notice" role="status">
          資産を読み込み中…
        </p>
      </template>
    </aside>
    <section v-if="!isStock" class="panel index-members">
      <div class="panel-top">
        <h2>指数1口の構成銘柄</h2>
      </div>
      <p class="allocation">
        {{
          symbol === 'IT_INDEX'
            ? '初期構成比　IT学部の3専攻 各1/3'
            : '初期構成比　ゲーム・CG・ミュージック・カーデザイン 各1/5、IT学部の3専攻 各1/15'
        }}
      </p>
      <MarketList :rows="members" />
    </section>
    <a
      v-if="market.data.value?.accepting && !closed && !ticketVisible"
      href="#transaction-panel"
      class="mobile-order button primary"
    >
      {{ signedIn('player') ? '注文へ' : '取引に参加' }}
      <span aria-hidden="true">↓</span>
    </a>
  </div>
  <p
    v-else-if="isMarketSymbol(symbol) && !market.error.value"
    class="notice"
    role="status"
  >
    銘柄を読み込み中…
  </p>
</template>
