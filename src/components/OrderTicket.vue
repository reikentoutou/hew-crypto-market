<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { api } from '../api'
import { login } from '../auth'
import {
  isMarketSymbol,
  type Fill,
  type MarketRow,
  type Order,
  type Portfolio,
  type Quote,
} from '../../shared/market'
import {
  amount,
  errorStatus,
  message,
  marketName,
  positionUnit,
  quantity,
} from '../composables/presentation'
const props = withDefaults(
  defineProps<{
    instrument: MarketRow
    account: Portfolio
    closed: boolean
    waiting?: boolean
    role?: 'player' | 'admin'
  }>(),
  { role: 'player' },
)
const emit = defineEmits<{ filled: [state: Portfolio] }>()
const side = ref<Order['side']>('buy'),
  size = ref<Order['amount']>(100),
  draft = ref<Quote | null>(null)
type Pending = Order & { step: number }
const pending = ref<Pending | null>(null),
  busy = ref(false),
  feedback = ref(''),
  dialog = ref<HTMLDialogElement | null>(null)
const storeKey = computed(
  () => `hew.pending.issue3:${props.role}:${props.account.player_id}`,
)
const apiPrefix = computed(() => (props.role === 'admin' ? '/admin' : ''))
const reauthenticate = ref(false)
const current = computed(() =>
  [...props.account.tokens, ...props.account.indices].find(
    (row) => row.symbol === props.instrument.symbol,
  ),
)
const stale = computed(
  () =>
    !!draft.value &&
    Math.max(props.instrument.step, current.value?.step ?? 0) >
      draft.value.step,
)
onMounted(() => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storeKey.value) ?? 'null')
    if (
      saved &&
      isMarketSymbol(saved.symbol) &&
      saved.request_id &&
      Number.isInteger(saved.step)
    )
      pending.value = saved
  } catch {
    /* セッション保存が使えなくても画面内で再確認可能。 */
  }
})
function close() {
  dialog.value?.close()
  draft.value = null
}
watch(
  () => props.instrument.symbol,
  () => {
    close()
    feedback.value = ''
  },
)
async function review() {
  if (props.closed || props.waiting || pending.value || busy.value) return
  const symbol = props.instrument.symbol
  busy.value = true
  reauthenticate.value = false
  feedback.value = ''
  try {
    const req: Order = {
      request_id: crypto.randomUUID(),
      symbol,
      side: side.value,
      amount: size.value,
    }
    const result = await api<{ quote: Quote }>(apiPrefix.value + '/quotes', {
      role: props.role,
      method: 'POST',
      body: req,
    })
    if (props.closed || props.waiting || symbol !== props.instrument.symbol)
      return
    draft.value = result.quote
    await nextTick()
    dialog.value?.showModal()
  } catch (reason) {
    reauthenticate.value = [401, 403].includes(errorStatus(reason))
    feedback.value = message(reason)
  } finally {
    busy.value = false
  }
}
function save(value: Pending | null) {
  pending.value = value
  try {
    if (value) sessionStorage.setItem(storeKey.value, JSON.stringify(value))
    else sessionStorage.removeItem(storeKey.value)
  } catch {
    /* 同じ画面では同一注文IDを保持する。 */
  }
}
async function submit() {
  if (
    busy.value ||
    (!pending.value &&
      (!draft.value || stale.value || props.closed || props.waiting))
  )
    return
  const q = draft.value
  const order =
    pending.value ??
    (q && {
      request_id: q.request_id,
      symbol: q.symbol,
      side: q.side,
      amount: q.amount,
      step: q.step,
    })
  if (!order) return
  save(order)
  busy.value = true
  reauthenticate.value = false
  feedback.value = ''
  try {
    const result = await api<{ trade: Fill; state: Portfolio }>(
      apiPrefix.value + '/trades',
      {
        role: props.role,
        method: 'POST',
        body: order,
      },
    )
    save(null)
    close()
    const fill = result.trade
    const paid = quantity(fill.settled_amount ?? fill.amount)
    feedback.value = `${marketName(fill.symbol)} ${fill.side === 'buy' ? '購入' : '売却'}約定 · 受渡額 ${paid} HEWCoin · 平均 ${quantity(fill.price)} HEWCoin / ${positionUnit(fill.symbol)}`
    emit('filled', result.state)
  } catch (reason) {
    const status = errorStatus(reason)
    reauthenticate.value = [401, 403].includes(status)
    close()
    if (
      status >= 400 &&
      status < 500 &&
      ![401, 403, 408, 429].includes(status)
    ) {
      save(null)
      feedback.value = message(reason)
    } else feedback.value = '注文結果を取得できませんでした。'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section id="order-ticket" class="panel order-card">
    <div class="panel-top">
      <h2>注文</h2>
      <b class="pill">{{ instrument.short_name }}</b>
    </div>
    <dl class="line-items">
      <div v-if="role === 'admin'">
        <dt>現在値</dt>
        <dd>{{ quantity(instrument.price) }} HEWCoin / 株</dd>
      </div>
      <div>
        <dt>買付余力</dt>
        <dd>
          {{ quantity(account.balance) }}
          <small>HEWCoin</small>
        </dd>
      </div>
      <div>
        <dt>保有{{ positionUnit(instrument.symbol) }}数</dt>
        <dd>
          {{ quantity(current?.quantity ?? 0) }}
          {{ positionUnit(instrument.symbol) }}
        </dd>
      </div>
      <div v-if="role === 'admin'">
        <dt>売却可能株数</dt>
        <dd>
          {{ quantity(current?.available_quantity ?? 0) }}
          株
        </dd>
      </div>
    </dl>
    <p v-if="closed" class="notice">
      取引は終了しました。
      <RouterLink v-if="role === 'player'" class="text-button" to="/portfolio">
        最終資産を見る
      </RouterLink>
    </p>
    <p v-else-if="waiting" class="notice">開場前です。</p>
    <form v-else @submit.prevent="review">
      <fieldset>
        <legend>売買区分</legend>
        <div class="choices">
          <label v-for="s in ['buy', 'sell'] as const" :key="s">
            <input v-model="side" type="radio" name="side" :value="s" />
            <span>{{ s === 'buy' ? '買う' : '売る' }}</span>
          </label>
        </div>
      </fieldset>
      <fieldset>
        <legend>
          取引額
          <small>HEWCoin</small>
        </legend>
        <div class="choices">
          <label v-for="v in [100, 300, 500] as const" :key="v">
            <input v-model="size" type="radio" name="amount" :value="v" />
            <span>{{ v }}</span>
          </label>
        </div>
      </fieldset>
      <button class="button primary full" :disabled="busy || !!pending">
        注文内容を確認
      </button>
    </form>
    <button
      v-if="pending"
      class="button full"
      type="button"
      :disabled="busy"
      @click="submit"
    >
      送信済み注文の結果を確認
    </button>
    <p v-if="feedback" class="notice" role="status">
      {{ feedback }}
      <button
        v-if="reauthenticate"
        class="text-button"
        @click="
          login(
            role,
            role === 'admin' ? '/admin' : '/market/' + instrument.symbol,
          )
        "
      >
        再ログイン
      </button>
    </p>
    <dialog
      ref="dialog"
      class="confirm"
      aria-labelledby="quote-title"
      @cancel="busy && $event.preventDefault()"
      @close="draft = null"
    >
      <template v-if="draft">
        <div class="panel-top">
          <h2 id="quote-title">注文の確認</h2>
          <b class="pill">{{ draft.side === 'buy' ? '購入' : '売却' }}</b>
        </div>
        <h3>{{ marketName(draft.symbol) }}</h3>
        <dl class="line-items">
          <div
            v-if="
              draft.settled_amount &&
              Number(draft.settled_amount) !== draft.amount
            "
          >
            <dt>指定金額</dt>
            <dd>{{ amount(draft.amount, 0) }} HEWCoin</dd>
          </div>
          <div>
            <dt>受渡予定額</dt>
            <dd>
              {{ quantity(draft.settled_amount ?? draft.amount) }} HEWCoin
            </dd>
          </div>
          <div>
            <dt>注文前の価格</dt>
            <dd>
              {{ quantity(draft.spot_price) }}
              <small>HEWCoin / {{ positionUnit(draft.symbol) }}</small>
            </dd>
          </div>
          <div>
            <dt>予定平均約定価格</dt>
            <dd>
              {{ quantity(draft.price) }}
              <small>HEWCoin / {{ positionUnit(draft.symbol) }}</small>
            </dd>
          </div>
          <div>
            <dt>予定{{ positionUnit(draft.symbol) }}数</dt>
            <dd>
              {{ quantity(draft.quantity) }} {{ positionUnit(draft.symbol) }}
            </dd>
          </div>
          <div>
            <dt>取引後の残高</dt>
            <dd>{{ quantity(draft.balance_after) }} HEWCoin</dd>
          </div>
        </dl>
        <p v-if="closed" class="notice" role="alert">取引は終了しました。</p>
        <p v-else-if="stale" class="notice" role="alert">
          価格が変わりました。再見積もりが必要です。
        </p>
        <div class="actions">
          <button class="button" :disabled="busy" @click="close">戻る</button>
          <button
            class="button primary"
            :disabled="busy || stale || closed || waiting"
            @click="submit"
          >
            注文を確定
          </button>
        </div>
      </template>
    </dialog>
  </section>
</template>
