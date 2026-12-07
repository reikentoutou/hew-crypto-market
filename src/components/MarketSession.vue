<script setup lang="ts">
import type { MarketSnapshot } from '../../shared/market'
import { jst } from '../composables/presentation'
withDefaults(
  defineProps<{
    market: MarketSnapshot
    closed: boolean
    sourceLink?: boolean
    showReplay?: boolean
  }>(),
  { showReplay: true },
)
</script>
<template>
  <div class="market-session">
    <b class="live" :class="{ ended: closed }">
      <i></i>
      {{ closed ? '取引終了' : market.accepting ? '取引中' : '開場前' }}
    </b>
    <span v-if="market.status === 'waiting'">
      開場 {{ jst(market.market_opened_at) }} JST
    </span>
    <span v-if="showReplay && market.replay_source_time">
      再生元 {{ jst(market.replay_source_time) }} JST
      <a
        v-if="sourceLink"
        class="source-link"
        href="https://huggingface.co/datasets/syncster-data/historical-market-data/tree/eff0dac55d843b3b83caec819efa213021a3e3e5"
        target="_blank"
        rel="noopener noreferrer"
      >
        分足の出典
      </a>
    </span>
    <span v-if="market.ends_at">終了時刻 {{ jst(market.ends_at) }} JST</span>
  </div>
</template>
