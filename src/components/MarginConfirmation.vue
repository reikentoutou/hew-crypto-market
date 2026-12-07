<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { MarginQuote } from '../../shared/margin'
import { marketName, quantity } from '../composables/presentation'
import { directionLabel } from '../composables/marginLabels'
const props = defineProps<{
  quote: MarginQuote
  busy: boolean
  stale: boolean
  closed: boolean
}>()
const emit = defineEmits<{ cancel: []; confirm: [] }>()
const dialog = ref<HTMLDialogElement | null>(null)
onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => dialog.value?.close())
function cancel() {
  if (!props.busy) emit('cancel')
}
</script>
<template>
  <dialog
    ref="dialog"
    class="confirm margin-confirm"
    aria-labelledby="margin-confirm-title"
    @cancel.prevent="cancel"
  >
    <div class="panel-top">
      <h2 id="margin-confirm-title">
        {{
          quote.action === 'open'
            ? '信用新規注文の確認'
            : quote.action === 'close_all'
              ? '全建玉の返済確認'
              : '建玉の返済確認'
        }}
      </h2>
    </div>
    <article
      v-for="fill in quote.fills"
      :key="fill.position_id"
      class="margin-quote-leg"
    >
      <h3>
        {{ marketName(fill.symbol) }}
        <small>
          {{ directionLabel(fill.direction) }}・{{ fill.leverage }}倍
        </small>
      </h3>
      <dl class="line-items">
        <div>
          <dt>保証金</dt>
          <dd>{{ quantity(fill.collateral) }} HEWCoin</dd>
        </div>
        <div>
          <dt>予定株数</dt>
          <dd>{{ quantity(fill.quantity) }} 株</dd>
        </div>
        <div>
          <dt>予定平均約定価格</dt>
          <dd>{{ quantity(fill.price) }} HEWCoin / 株</dd>
        </div>
        <div>
          <dt>約定代金</dt>
          <dd>{{ quantity(fill.settled_amount) }} HEWCoin</dd>
        </div>
        <template v-if="quote.action !== 'open'">
          <div>
            <dt>予定決済損益</dt>
            <dd>{{ quantity(fill.realized_pnl) }} HEWCoin</dd>
          </div>
          <div>
            <dt>受取予定額</dt>
            <dd>{{ quantity(fill.returned_collateral) }} HEWCoin</dd>
          </div>
        </template>
      </dl>
    </article>
    <template v-if="quote.action === 'open'">
      <dl
        v-for="pos in quote.positions"
        :key="pos.position_id"
        class="line-items"
      >
        <div v-if="pos.direction === 'long'">
          <dt>借入額</dt>
          <dd>{{ quantity(pos.borrowed_cash) }} HEWCoin</dd>
        </div>
      </dl>
    </template>
    <dl class="line-items">
      <div>
        <dt>注文後の利用可能現金</dt>
        <dd>{{ quantity(quote.balance_after) }} HEWCoin</dd>
      </div>
    </dl>
    <p v-if="closed || stale" class="notice" role="alert">
      {{
        closed
          ? '受付時間外です。'
          : '価格または口座が変わりました。再見積もりが必要です。'
      }}
    </p>
    <div class="actions">
      <button class="button" :disabled="busy" @click="cancel">戻る</button>
      <button
        class="button primary"
        :disabled="busy || stale || closed"
        @click="emit('confirm')"
      >
        {{ quote.action === 'open' ? '信用注文を確定' : '返済を確定' }}
      </button>
    </div>
  </dialog>
</template>
