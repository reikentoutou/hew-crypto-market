<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import type { Instrument, Portfolio } from '../../shared/market'
import type { MarginFill, MarginOrder, MarginQuote } from '../../shared/margin'
import { api } from '../api'
import { login } from '../auth'
import {
  amount,
  errorStatus,
  jst,
  marketName,
  message,
  quantity,
  trend,
} from '../composables/presentation'
import { directionLabel } from '../composables/marginLabels'
import MarginConfirmation from './MarginConfirmation.vue'

const props = defineProps<{
  account: Portfolio
  instrument?: Instrument
  closed: boolean
}>()
const emit = defineEmits<{ filled: [state: Portfolio]; refresh: [] }>()
const route = useRoute()
const leverage = ref<1 | 2>(1)
const collateral = ref<100 | 300 | 500>(100)
const busy = ref(false),
  feedback = ref(''),
  reauth = ref(false)
type ConfirmedOrder = MarginOrder & { step: string }
const draft = ref<{
  order: MarginOrder
  quote: MarginQuote
  fingerprint: string
} | null>(null)
const pending = ref<ConfirmedOrder | null>(null)
const positions = computed(() => props.account.margin_positions ?? [])
const key = computed(
  () =>
    `hew.margin.pending:${props.account.market_opened_at}:${props.account.player_id}`,
)
const unavailable = computed(() => props.closed || !props.account.accepting)
function fingerprint(order: MarginOrder) {
  const touched =
    order.action === 'open'
      ? [order.symbol]
      : positions.value
          .filter(
            (pos) =>
              order.action === 'close_all' ||
              pos.position_id === order.position_id,
          )
          .map((pos) => pos.symbol)
  return JSON.stringify([
    props.account.replay_minute,
    props.account.balance,
    positions.value.map((pos) => pos.position_id),
    props.account.tokens
      .filter((row) => touched.includes(row.symbol as Instrument))
      .map((row) => row.step),
  ])
}
const stale = computed(
  () =>
    !!draft.value && draft.value.fingerprint !== fingerprint(draft.value.order),
)
function store(value: ConfirmedOrder | null) {
  pending.value = value
  try {
    if (value) sessionStorage.setItem(key.value, JSON.stringify(value))
    else sessionStorage.removeItem(key.value)
  } catch {}
}
onMounted(() => {
  try {
    const value = JSON.parse(sessionStorage.getItem(key.value) ?? 'null')
    if (value?.action === 'open' && value.direction !== 'long') {
      store(null)
      feedback.value = '送信済みの注文は取引履歴をご確認ください。'
      return
    }
    if (
      value &&
      ['open', 'close', 'close_all'].includes(value.action) &&
      typeof value.request_id === 'string' &&
      typeof value.step === 'string'
    )
      pending.value = value
  } catch {}
})
watch(
  () => props.instrument,
  () => {
    draft.value = null
    feedback.value = ''
  },
)
async function review(order: MarginOrder) {
  if (busy.value || pending.value || unavailable.value) return
  busy.value = true
  feedback.value = ''
  reauth.value = false
  try {
    const before = fingerprint(order)
    const { quote } = await api<{ quote: MarginQuote }>('/margin/quotes', {
      role: 'player',
      method: 'POST',
      body: order,
    })
    if (
      unavailable.value ||
      (order.action === 'open' && order.symbol !== props.instrument)
    )
      return
    draft.value = { order, quote, fingerprint: before }
  } catch (reason) {
    feedback.value = message(reason)
    reauth.value = [401, 403].includes(errorStatus(reason))
    emit('refresh')
  } finally {
    busy.value = false
  }
}
function openPosition() {
  if (!props.instrument) return
  void review({
    action: 'open',
    request_id: crypto.randomUUID(),
    symbol: props.instrument,
    direction: 'long',
    collateral: collateral.value,
    leverage: leverage.value,
  })
}
function closePosition(id?: string) {
  const request_id = crypto.randomUUID()
  void review(
    id
      ? { action: 'close', position_id: id, request_id }
      : { action: 'close_all', request_id },
  )
}
async function submit() {
  if (
    busy.value ||
    (!pending.value && (!draft.value || stale.value || unavailable.value))
  )
    return
  const order =
    pending.value ??
    (draft.value && { ...draft.value.order, step: draft.value.quote.step })
  if (!order) return
  store(order)
  busy.value = true
  feedback.value = ''
  reauth.value = false
  try {
    const result = await api<{ fills: MarginFill[]; state: Portfolio }>(
      '/margin/trades',
      { role: 'player', method: 'POST', body: order },
    )
    store(null)
    draft.value = null
    emit('filled', result.state)
    const first = result.fills[0]
    feedback.value =
      order.action === 'close_all'
        ? `${result.fills.length}件の建玉を返済しました。`
        : first
          ? `${marketName(first.symbol)}の${directionLabel(first.direction)}を${first.action === 'open' ? '新規に建て' : '返済し'}ました。平均約定価格 ${quantity(first.price)} HEWCoin / 株。`
          : '注文が成立しました。'
  } catch (reason) {
    draft.value = null
    const status = errorStatus(reason)
    reauth.value = [401, 403].includes(status)
    if (
      status >= 400 &&
      status < 500 &&
      ![401, 403, 408, 429].includes(status)
    ) {
      store(null)
      feedback.value = message(reason)
      emit('refresh')
    } else feedback.value = '注文結果を取得できませんでした。'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section
    :class="
      instrument ? 'panel order-card margin-desk' : 'margin-desk positions-desk'
    "
  >
    <div class="panel-top">
      <h2>{{ instrument ? '買建（ロング）' : '信用建玉' }}</h2>
      <b v-if="instrument" class="pill">{{ marketName(instrument) }}</b>
      <button
        v-else-if="positions.length"
        class="button"
        :disabled="unavailable || busy || !!pending"
        @click="closePosition()"
      >
        全建玉を返済
      </button>
    </div>
    <template v-if="instrument">
      <dl class="line-items">
        <div>
          <dt>利用可能現金</dt>
          <dd>{{ quantity(account.balance) }} HEWCoin</dd>
        </div>
      </dl>
      <p v-if="unavailable" class="notice">注文受付時間外です。</p>
      <form v-else @submit.prevent="openPosition">
        <fieldset :disabled="busy || !!pending">
          <legend>
            保証金
            <small>HEWCoin</small>
          </legend>
          <div class="choices">
            <label v-for="c in [100, 300, 500] as const" :key="c">
              <input
                v-model="collateral"
                name="margin-collateral"
                type="radio"
                :value="c"
              />
              <span>{{ c }}</span>
            </label>
          </div>
        </fieldset>
        <fieldset :disabled="busy || !!pending">
          <legend>レバレッジ</legend>
          <div class="choices">
            <label v-for="l in [1, 2] as const" :key="l">
              <input
                v-model="leverage"
                name="margin-leverage"
                type="radio"
                :value="l"
              />
              <span>{{ l }}倍</span>
            </label>
          </div>
        </fieldset>
        <p class="margin-note">
          建玉の純資産が当初保証金の20%以下で強制決済されます。
        </p>
        <button class="button primary full" :disabled="busy || !!pending">
          信用注文の見積もり
        </button>
      </form>
      <RouterLink class="back margin-link" to="/portfolio?tab=margin">
        信用建玉を見る ›
      </RouterLink>
    </template>
    <template v-else>
      <p v-if="!positions.length" class="empty">信用建玉はありません。</p>
      <article
        v-for="pos in positions"
        :key="pos.position_id"
        class="margin-position"
      >
        <div class="panel-top">
          <div>
            <RouterLink
              :to="{
                path: '/market/' + pos.symbol,
                query: { order: 'margin' },
              }"
            >
              <strong>{{ marketName(pos.symbol) }}</strong>
            </RouterLink>
            <b class="pill">
              {{ directionLabel(pos.direction) }}・{{ pos.leverage }}倍
            </b>
          </div>
          <button
            class="button"
            :disabled="unavailable || busy || !!pending"
            @click="closePosition(pos.position_id)"
          >
            返済
          </button>
        </div>
        <dl class="margin-values">
          <div>
            <dt>建玉数量</dt>
            <dd>
              <span>{{ quantity(pos.quantity) }}</span>
              <small>株</small>
            </dd>
          </div>
          <div>
            <dt>単独決済の損益</dt>
            <dd :class="trend(pos.unrealized_pnl)">
              <span>{{ quantity(pos.unrealized_pnl) }}</span>
              <small>HEWCoin</small>
            </dd>
          </div>
          <div>
            <dt>維持率</dt>
            <dd>{{ amount(pos.risk_ratio) }}%</dd>
          </div>
          <div v-if="pos.direction === 'long'">
            <dt>借入額</dt>
            <dd>
              <span>{{ quantity(pos.borrowed_cash) }}</span>
              <small>HEWCoin</small>
            </dd>
          </div>
        </dl>
        <p v-if="pos.risk_status === 'liquidation'" class="notice">
          強制決済の基準に達しています。
        </p>
        <details>
          <summary>明細</summary>
          <dl class="line-items">
            <div>
              <dt>新規約定日時</dt>
              <dd>{{ jst(pos.opened_at) }} JST</dd>
            </div>
            <div>
              <dt>保証金</dt>
              <dd>{{ quantity(pos.collateral) }} HEWCoin</dd>
            </div>
            <div>
              <dt>建値／現在値</dt>
              <dd>
                {{ quantity(pos.entry_price) }} ／
                {{ quantity(pos.current_price) }}
              </dd>
            </div>
            <div>
              <dt>単独決済時の純資産</dt>
              <dd>{{ quantity(pos.equity) }} HEWCoin</dd>
            </div>
            <div>
              <dt>全建玉清算時の配分額</dt>
              <dd>{{ quantity(pos.liquidation_equity) }} HEWCoin</dd>
            </div>
          </dl>
        </details>
      </article>
    </template>
    <button v-if="pending" class="button full" :disabled="busy" @click="submit">
      送信済み信用注文の結果を確認
    </button>
    <p v-if="feedback" class="notice" role="status">
      {{ feedback }}
      <button
        v-if="reauth"
        class="text-button"
        @click="login('player', route.fullPath)"
      >
        再ログイン
      </button>
    </p>
    <MarginConfirmation
      v-if="draft"
      :quote="draft.quote"
      :busy="busy"
      :closed="unavailable"
      :stale="stale"
      @cancel="draft = null"
      @confirm="submit"
    />
  </section>
</template>
