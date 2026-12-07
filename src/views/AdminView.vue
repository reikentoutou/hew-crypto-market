<script setup lang="ts">
import { computed, ref } from 'vue'
import { api, downloadAdminCsv } from '../api'
import { signedIn, login } from '../auth'
import type { MarketSnapshot, Rank } from '../../shared/market'
import { usePolling } from '../composables/usePolling'
import {
  errorCode,
  errorStatus,
  jst,
  message,
} from '../composables/presentation'
import AdminDesk from '../components/AdminDesk.vue'
import MarketSession from '../components/MarketSession.vue'
import { useMarketClosed } from '../composables/useMarketClosed'
import MarketList from '../components/MarketList.vue'
import RankingTable from '../components/RankingTable.vue'
const query = usePolling(
  () => (signedIn('admin') ? 'admin' : ''),
  () =>
    api<{ market: MarketSnapshot; rankings: Rank[]; as_of: number }>(
      '/admin/market',
      { role: 'admin' },
    ),
  15000,
)
const closed = useMarketClosed(() => query.data.value?.market ?? null)
const busy = ref(false)
const actionError = ref<unknown>(null)
const denied = computed(
  () =>
    [401, 403].includes(errorStatus(query.error.value)) ||
    [401, 403].includes(errorStatus(actionError.value)),
)
const error = computed(() => actionError.value || query.error.value)
function retry() {
  actionError.value = null
  void query.refresh()
}
async function authenticate() {
  busy.value = true
  actionError.value = null
  try {
    await login('admin', '/admin')
  } catch (reason) {
    actionError.value = reason
  } finally {
    busy.value = false
  }
}
async function download() {
  busy.value = true
  actionError.value = null
  try {
    await downloadAdminCsv()
  } catch (reason) {
    actionError.value = reason
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <header class="page-heading">
    <h1>{{ signedIn('admin') && !denied ? '運営画面' : '運営ログイン' }}</h1>
    <button
      v-if="signedIn('admin') && query.data.value && !denied"
      class="button"
      :disabled="busy"
      @click="download"
    >
      ランキングCSVを保存
    </button>
  </header>
  <p v-if="error" class="notice" role="alert">
    {{ message(error) }}
    <button
      v-if="signedIn('admin') && !denied"
      class="text-button"
      @click="retry"
    >
      再読み込み
    </button>
  </p>
  <section v-if="!signedIn('admin') || denied" class="panel gate">
    <p>招待済みのアカウントと認証アプリが必要です。</p>
    <button class="button primary" :disabled="busy" @click="authenticate">
      {{
        errorCode(error) === 'admin_reauth_required' || denied
          ? '再ログイン'
          : 'ログイン'
      }}
    </button>
  </section>
  <template v-else-if="query.data.value">
    <MarketSession :market="query.data.value.market" :closed="closed" />
    <AdminDesk @filled="query.refresh" />
    <section class="panel">
      <div class="panel-top">
        <h2>市場概況</h2>
        <span class="subtle">HEWCoin</span>
      </div>
      <MarketList :rows="query.data.value.market.tokens" />
    </section>
    <section class="panel">
      <div class="panel-top">
        <h2>ランキング</h2>
      </div>
      <RankingTable :rows="query.data.value.rankings" />
    </section>
    <p class="timestamp">更新 {{ jst(query.data.value.as_of) }} JST</p>
  </template>
  <p v-else-if="!error" class="notice">読み込み中…</p>
</template>
