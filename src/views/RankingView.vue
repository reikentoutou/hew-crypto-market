<script setup lang="ts">
import { api } from '../api'
import type { Rank } from '../../shared/market'
import { usePolling } from '../composables/usePolling'
import { jst, message } from '../composables/presentation'
import RankingTable from '../components/RankingTable.vue'
const query = usePolling(
  () => 'ranking',
  () =>
    api<{
      rankings: Rank[]
      as_of: number
      status: 'active' | 'waiting' | 'closed'
      ends_at: number | null
    }>('/ranking'),
  15000,
)
</script>
<template>
  <header class="page-heading">
    <h1>
      {{ query.data.value?.status === 'closed' ? '最終ランキング' : 'ランキング' }}
    </h1>
    <RouterLink to="/portfolio" class="button">自分の資産</RouterLink>
  </header>
  <p v-if="query.error.value" class="notice" role="alert">
    {{ message(query.error.value) }}
    <button class="text-button" @click="query.refresh">再読み込み</button>
  </p>
  <section v-if="query.data.value" class="panel">
    <RankingTable :rows="query.data.value.rankings" />
  </section>
  <p v-if="query.data.value" class="timestamp">
    {{ query.data.value.status === 'closed' ? '確定' : '更新' }}
    {{ jst(query.data.value.as_of) }} JST
  </p>
  <p v-else-if="!query.error.value" class="notice" role="status">読み込み中…</p>
</template>
