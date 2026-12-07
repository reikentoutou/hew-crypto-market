<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import MarginDesk from '../components/MarginDesk.vue'
import MarginHistory from '../components/MarginHistory.vue'
import { marginActionLabel } from '../composables/marginLabels'
import { signedIn } from '../auth'
import type { Portfolio } from '../../shared/market'
import {
  jst,
  message,
  marketName,
  positionUnit,
  percent,
  quantity,
  trend,
} from '../composables/presentation'
import { usePortfolio } from '../composables/usePortfolio'
import { api } from '../api'
import type { MarketSnapshot } from '../../shared/market'
import { usePolling } from '../composables/usePolling'
import { useMarketClosed } from '../composables/useMarketClosed'
import PlayerGate from '../components/PlayerGate.vue'

const query = usePortfolio()
const state = query.data
const guestMarket = usePolling(
  () => (!signedIn('player') || query.needsProfile.value ? 'market' : ''),
  () => api<MarketSnapshot>('/market'),
)
const closed = useMarketClosed(() => state.value ?? guestMarket.data.value)
const route = useRoute(),
  router = useRouter()
const pane = computed({
  get: () =>
    route.query.tab === 'margin' || route.query.tab === 'history'
      ? route.query.tab
      : 'positions',
  set: (value: 'positions' | 'margin' | 'history') => {
    void router.replace({
      query: { ...route.query, tab: value === 'positions' ? undefined : value },
    })
  },
})
const lastAutomatic = computed(() =>
  state.value?.margin_history?.find(
    (fill) => fill.action === 'close' && fill.reason !== 'manual',
  ),
)
const positions = computed(() =>
  state.value
    ? [...state.value.tokens, ...state.value.indices].filter(
        (item) => Number(item.quantity) > 0,
      )
    : [],
)
function onJoined(value: Portfolio) {
  state.value = value
  query.error.value = null
  void query.refresh()
}
</script>
<template>
  <header class="page-heading">
    <div>
      <h1>資産</h1>
      <p v-if="state" class="subtle">
        {{ state.nickname }}　参加 {{ jst(state.joined_at) }} JST
      </p>
    </div>
    <RouterLink to="/ranking" class="button">ランキング</RouterLink>
  </header>
  <PlayerGate
    v-if="!signedIn('player') || query.needsProfile.value"
    :needs-profile="query.needsProfile.value"
    :waiting="guestMarket.data.value?.status === 'waiting'"
    :closed="closed"
    @joined="onJoined"
  />
  <template v-else>
    <p v-if="query.error.value" class="notice" role="alert">
      {{ message(query.error.value) }}
      <button class="text-button" @click="query.refresh">再読み込み</button>
    </p>
    <template v-if="state">
      <section class="panel asset-summary">
        <h2>{{ closed ? '最終清算評価額' : '清算評価額' }}</h2>
        <div class="spot">
          <strong>{{ quantity(state.total) }}</strong>
          <span>HEWCoin</span>
        </div>
        <dl class="asset-metrics">
          <div>
            <dt>利用可能現金</dt>
            <dd>{{ quantity(state.balance) }}</dd>
          </div>
          <div>
            <dt>現物評価額</dt>
            <dd>{{ quantity(state.token_value) }}</dd>
          </div>
          <div>
            <dt>信用建玉評価額</dt>
            <dd>{{ quantity(state.margin_equity ?? 0) }}</dd>
          </div>
          <div>
            <dt>損益</dt>
            <dd :class="trend(state.profit)">
              {{ Number(state.profit) > 0 ? '+' : ''
              }}{{ quantity(state.profit) }}
            </dd>
          </div>
        </dl>
      </section>
      <section class="panel benchmark">
        <div class="panel-top"><h2>参加時からの収益率</h2></div>
        <div class="comparison">
          <div>
            <small>資産</small>
            <strong :class="trend(state.return_pct)">
              {{ percent(state.return_pct) }}
            </strong>
          </div>
          <div>
            <small>全学部指数</small>
            <strong :class="trend(state.benchmark_return_pct)">
              {{ percent(state.benchmark_return_pct) }}
            </strong>
          </div>
        </div>
      </section>
      <section class="panel">
        <div class="tabs" role="group" aria-label="資産の表示切替">
          <button
            :aria-pressed="pane === 'positions'"
            @click="pane = 'positions'"
          >
            現物保有
          </button>
          <button :aria-pressed="pane === 'margin'" @click="pane = 'margin'">
            信用建玉
          </button>
          <button :aria-pressed="pane === 'history'" @click="pane = 'history'">
            取引履歴
          </button>
        </div>
        <template v-if="pane === 'positions'">
          <p v-if="!positions.length" class="empty">
            保有銘柄なし
            <RouterLink to="/">銘柄を探す</RouterLink>
          </p>
          <div v-else class="data-table holdings">
            <div class="table-row table-head">
              <span>銘柄</span>
              <span>保有数量</span>
              <span>清算価値</span>
            </div>
            <RouterLink
              class="table-row"
              v-for="item in positions"
              :key="item.symbol"
              :to="'/market/' + item.symbol"
            >
              <strong>{{ item.name }}</strong>
              <span>
                {{ quantity(item.quantity) }} {{ positionUnit(item.symbol) }}
              </span>
              <span>{{ quantity(item.value) }}</span>
            </RouterLink>
          </div>
        </template>
        <template v-else-if="pane === 'margin'">
          <p v-if="lastAutomatic" class="notice">
            {{ marginActionLabel(lastAutomatic) }} ·
            {{ marketName(lastAutomatic.symbol) }} ·
            {{ jst(lastAutomatic.executed_at) }} JST
            <button class="text-button" @click="pane = 'history'">
              履歴を見る
            </button>
          </p>
          <dl class="asset-metrics credit-metrics">
            <div>
              <dt>拘束保証金</dt>
              <dd>{{ quantity(state.margin_collateral ?? 0) }}</dd>
            </div>
            <div>
              <dt>信用評価損益</dt>
              <dd>{{ quantity(state.margin_unrealized_pnl ?? 0) }}</dd>
            </div>
          </dl>
          <MarginDesk
            :account="state"
            :closed="closed"
            @filled="onJoined"
            @refresh="query.refresh"
          />
        </template>
        <template v-else>
          <div v-if="state.trade_count" class="panel-top">
            <span class="subtle">
              全 {{ state.trade_count }} 件<span
                v-if="
                  state.trade_count >
                  state.trades.length + (state.margin_history?.length ?? 0)
                "
                >（現物・信用各60件まで表示）</span
              >
            </span>
          </div>
          <template v-if="state.margin_history?.length">
            <h3 class="history-heading">信用取引</h3>
            <MarginHistory :fills="state.margin_history" />
          </template>
          <h3 v-if="state.trades.length" class="history-heading">現物取引</h3>
          <p
            v-if="!state.trades.length && !state.margin_history?.length"
            class="empty"
          >
            取引はまだありません
          </p>
          <div v-if="state.trades.length" class="fills">
            <article v-for="fill in state.trades" :key="fill.request_id">
              <div>
                <RouterLink :to="'/market/' + fill.symbol">
                  <strong>{{ marketName(fill.symbol) }}</strong>
                </RouterLink>
                <small>{{ jst(fill.executed_at) }} JST</small>
              </div>
              <div>
                <b>
                  {{ fill.side === 'buy' ? '購入' : '売却' }}
                  · 受渡額
                  {{ quantity(fill.settled_amount ?? fill.amount) }} HEWCoin
                </b>
                <small>
                  {{ quantity(fill.quantity) }}
                  {{ positionUnit(fill.symbol) }} · 平均
                  {{ quantity(fill.price) }} HEWCoin /
                  {{ positionUnit(fill.symbol) }}
                </small>
              </div>
            </article>
          </div>
        </template>
      </section>
    </template>
    <p v-else-if="!query.error.value" class="notice" role="status">
      読み込み中…
    </p>
  </template>
</template>
