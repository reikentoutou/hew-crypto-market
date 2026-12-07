<script setup lang="ts">
import type { Portfolio } from '../../shared/market'
import { amount, percent, trend } from '../composables/presentation'

defineProps<{ account: Portfolio }>()

const signedCoin = new Intl.NumberFormat('ja-JP', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero',
})

function coin(value: string | number | undefined, signed = false) {
  if (value == null) return '—'
  return signed ? signedCoin.format(Number(value)) : amount(value)
}
</script>

<template>
  <section class="panel portfolio-valuation" aria-labelledby="mark-heading">
    <div class="mark-overview">
      <div>
        <h2 id="mark-heading">時価評価総額</h2>
        <div class="spot mark-total">
          <strong>{{ coin(account.mark_total) }}</strong>
          <span>HEWCoin</span>
        </div>
      </div>
      <dl class="mark-result">
        <div class="mark-profit">
          <dt>時価評価損益</dt>
          <dd :class="trend(account.mark_profit ?? 0)">{{ coin(account.mark_profit, true) }}</dd>
        </div>
        <div>
          <dt>時価収益率<span class="return-period">（参加時から）</span></dt>
          <dd :class="trend(account.mark_return_pct ?? 0)">
            {{ account.mark_return_pct == null ? '—' : percent(account.mark_return_pct) }}
          </dd>
        </div>
        <div>
          <dt>同期間の全学部指数</dt>
          <dd :class="trend(account.benchmark_return_pct ?? 0)">
            {{ account.benchmark_return_pct == null ? '—' : percent(account.benchmark_return_pct) }}
          </dd>
        </div>
      </dl>
    </div>
    <dl class="asset-metrics mark-breakdown">
      <div>
        <dt>利用可能現金</dt>
        <dd>{{ coin(account.balance) }}</dd>
      </div>
      <div>
        <dt>現物の時価評価額</dt>
        <dd>{{ coin(account.mark_spot_value) }}</dd>
      </div>
      <div>
        <dt>信用建玉の純額</dt>
        <dd>{{ coin(account.mark_margin_equity) }}</dd>
      </div>
    </dl>
    <section class="liquidation-estimate" aria-labelledby="liquidation-heading">
      <div class="liquidation-heading">
        <h3 id="liquidation-heading">{{ account.status === 'closed' ? '終了時の清算評価' : 'すべて売却・返済した場合' }}</h3>
        <small>順位の基準</small>
      </div>
      <dl>
        <div>
          <dt>{{ account.status === 'closed' ? '最終清算評価額' : '推定清算額' }}</dt>
          <dd>{{ coin(account.total) }} <small>HEWCoin</small></dd>
        </div>
        <div>
          <dt>{{ account.status === 'closed' ? '最終清算損益' : '清算時の推定損益' }}</dt>
          <dd :class="trend(account.profit)">
            {{ coin(account.profit, true) }} <small>({{ percent(account.return_pct) }})</small>
          </dd>
        </div>
      </dl>
    </section>
  </section>
</template>

<style scoped>
.portfolio-valuation {
  font-variant-numeric: tabular-nums;
}
.mark-overview {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  justify-content: space-between;
  gap: 8px 24px;
}
.mark-total {
  margin-top: 6px;
}
.mark-result {
  display: grid;
  grid-template-columns: auto auto auto;
  align-items: baseline;
  gap: 8px clamp(12px, 2vw, 24px);
}
.mark-result dt,
.liquidation-estimate dt {
  color: var(--muted);
  font-size: 0.78rem;
}
.mark-result dd {
  font-weight: 700;
  font-size: 1.05rem;
}
.return-period {
  display: inline-block;
}
.mark-profit dd {
  font-size: clamp(1.35rem, 3vw, 1.8rem);
}
.mark-breakdown {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.liquidation-estimate {
  margin-top: 16px;
  padding: 12px 16px;
  border-radius: 7px;
  background: var(--base);
  border: 1px solid var(--rule);
}
.liquidation-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 3px 10px;
  margin-bottom: 8px;
}
.liquidation-heading h3 {
  font-size: 0.91rem;
}
.liquidation-heading small {
  color: var(--muted);
  font-size: 0.72rem;
}
.liquidation-estimate dl {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 16px;
}
.liquidation-estimate dd {
  margin-top: 2px;
  font-weight: 650;
}
.liquidation-estimate dd small {
  font-size: 0.72rem;
  font-weight: 400;
  white-space: nowrap;
}
@media (max-width: 580px) {
  .mark-overview {
    display: grid;
    justify-content: stretch;
  }
  .mark-result {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .mark-result > div:not(.mark-profit) {
    align-self: stretch;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .mark-profit {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 8px;
  }
  .mark-breakdown dt {
    font-size: 0.72rem;
  }
  .liquidation-estimate {
    padding: 10px 12px;
  }
}
</style>
