<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { api } from '../api'
import type { MarketSymbol, Candle } from '../../shared/market'
import { isInstrument } from '../../shared/market'
import { usePolling } from '../composables/usePolling'
import { amount, jst, message, quantity } from '../composables/presentation'
const props = defineProps<{
  symbol: MarketSymbol
  revision: number
  replayMinute?: number
}>()
const minutes = ref(1)
const query = usePolling(
  () => `${props.symbol}:${minutes.value}`,
  () =>
    api<{ candles: Candle[] }>(
      `/market/${props.symbol}/candles?minutes=${minutes.value}`,
    ),
  15000,
)
watch(
  [() => props.revision, () => props.replayMinute],
  () => void query.refresh(),
)
const selectedTime = ref<number | null>(null)
watch(
  () => [props.symbol, minutes.value],
  () => (selectedTime.value = null),
)
const rows = computed(() => query.data.value?.candles.slice(-45) ?? [])
const latest = computed(
  () =>
    rows.value.find((row) => row.time === selectedTime.value) ??
    rows.value.at(-1),
)
const plot = computed(() => {
  const items = rows.value
  if (!items.length) return null
  const lo = Math.min(...items.map((r) => Number(r.low))),
    hi = Math.max(...items.map((r) => Number(r.high)))
  const pad = Math.max((hi - lo) * 0.12, hi * 0.0005, 0.00001),
    low = lo - pad,
    high = hi + pad
  const first = items[0]!.time,
    last = items[items.length - 1]!.time,
    span = Math.max(minutes.value * 60, last - first + minutes.value * 60)
  const x = (t: number) => 3 + ((t - first + minutes.value * 30) / span) * 88
  const y = (v: string | number) => 7 + ((high - Number(v)) / (high - low)) * 70
  return {
    bars: items.map((row) => ({
      row,
      x: x(row.time),
      open: y(row.open),
      close: y(row.close),
      hi: y(row.high),
      lo: y(row.low),
      direction:
        Number(row.close) > Number(row.open)
          ? 'up'
          : Number(row.close) < Number(row.open)
            ? 'down'
            : 'flat',
    })),
    labels: [high, (high + low) / 2, low].map((value) => ({
      value,
      y: y(value),
    })),
    width: Math.min(2.1, ((88 * minutes.value * 60) / span) * 0.64),
  }
})
function pick(time: number) {
  selectedTime.value = time === rows.value.at(-1)?.time ? null : time
}
function step(delta: number) {
  if (!latest.value) return
  const i = rows.value.findIndex((r) => r.time === latest.value!.time)
  const row =
    rows.value[Math.max(0, Math.min(rows.value.length - 1, i + delta))]
  if (row) pick(row.time)
}
function pointer(event: PointerEvent) {
  const svg = event.currentTarget as SVGSVGElement,
    rect = svg.getBoundingClientRect(),
    bars = plot.value?.bars
  if (!bars?.length) return
  const at = (100 * (event.clientX - rect.left)) / rect.width
  pick(
    bars.reduce((prev, next) =>
      Math.abs(prev.x - at) < Math.abs(next.x - at) ? prev : next,
    ).row.time,
  )
}
</script>
<template>
  <section class="candles">
    <div class="panel-top">
      <h3>ローソク足</h3>
      <div class="periods" role="group" aria-label="足種">
        <button
          v-for="n in [1, 3, 5]"
          :key="n"
          :aria-pressed="minutes === n"
          @click="minutes = n"
        >
          {{ n }}分足
        </button>
      </div>
    </div>
    <p v-if="query.error.value" class="notice" role="alert">
      {{ message(query.error.value) }}
      <button @click="query.refresh" class="text-button">再読み込み</button>
    </p>
    <div v-if="plot && latest" class="chart-area">
      <svg
        viewBox="0 0 100 90"
        preserveAspectRatio="none"
        tabindex="0"
        role="img"
        :aria-label="
          minutes +
          '分足。左右キーで足を選択。' +
          jst(latest.time) +
          ' 終値 ' +
          quantity(latest.close)
        "
        @keydown.left.prevent="step(-1)"
        @keydown.right.prevent="step(1)"
        @pointerdown="pointer"
      >
        <g v-for="label in plot.labels" :key="label.y">
          <line
            x1="1"
            x2="94"
            :y1="label.y"
            :y2="label.y"
            stroke="#e7e9eb"
            vector-effect="non-scaling-stroke"
          />
        </g>
        <g v-for="bar in plot.bars" :key="bar.row.time" :class="bar.direction">
          <line
            :x1="bar.x"
            :x2="bar.x"
            :y1="bar.hi"
            :y2="bar.lo"
            stroke="currentColor"
            vector-effect="non-scaling-stroke"
          />
          <rect
            :x="bar.x - plot.width / 2"
            :y="Math.min(bar.open, bar.close)"
            :width="plot.width"
            :height="Math.max(0.65, Math.abs(bar.open - bar.close))"
            fill="currentColor"
          />
        </g>
      </svg>
      <div class="axis">
        <span
          v-for="label in plot.labels"
          :key="label.y"
          :style="{ top: (label.y / 90) * 100 + '%' }"
        >
          {{ amount(label.value, 3) }}
        </span>
      </div>
    </div>
    <p v-else-if="!query.error.value" class="chart-empty">
      {{ query.loading.value ? '読み込み中…' : 'ローソク足はまだありません' }}
    </p>
    <template v-if="latest">
      <div class="timestamps">
        <time>{{ jst(rows[0]!.time) }}</time>
        <time v-if="rows.length > 1">{{ jst(rows.at(-1)!.time) }}</time>
      </div>
      <div class="chart-legend">
        <time>展示 {{ jst(latest.time) }} JST</time>
        <span>始 {{ quantity(latest.open) }}</span>
        <span>高 {{ quantity(latest.high) }}</span>
        <span>安 {{ quantity(latest.low) }}</span>
        <span>終 {{ quantity(latest.close) }}</span>
        <span>
          {{ isInstrument(symbol) ? '売買代金' : '構成銘柄の売買代金' }}
          {{ quantity(latest.volume) }} HEWCoin
        </span>
      </div>
    </template>
  </section>
</template>
