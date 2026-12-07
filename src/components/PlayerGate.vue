<script setup lang="ts">
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import { login, signedIn } from '../auth'
import { api } from '../api'
import type { Portfolio } from '../../shared/market'
import { message } from '../composables/presentation'
const props = defineProps<{
  needsProfile: boolean
  closed?: boolean
  waiting?: boolean
}>()
const emit = defineEmits<{ joined: [portfolio: Portfolio] }>()
const route = useRoute(),
  nickname = ref(''),
  busy = ref(false),
  error = ref('')
async function authenticate() {
  busy.value = true
  error.value = ''
  try {
    await login('player', route.fullPath)
  } catch (reason) {
    error.value = message(reason)
  } finally {
    busy.value = false
  }
}
async function join() {
  if (props.closed || props.waiting || !nickname.value.trim() || busy.value)
    return
  busy.value = true
  error.value = ''
  try {
    const state = await api<Portfolio>('/me/profile', {
      role: 'player',
      method: 'PUT',
      body: { nickname: nickname.value.trim() },
    })
    emit('joined', state)
  } catch (reason) {
    error.value = message(reason)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section class="panel gate">
    <template v-if="!signedIn('player')">
      <h2>{{ closed ? '最終資産' : '参加者アカウント' }}</h2>
      <p v-if="waiting">参加受付は開場後です。</p>
      <p v-else-if="!closed">初期資金　1,000 HEWCoin</p>
      <button class="button primary" :disabled="busy" @click="authenticate">
        {{ closed ? 'ログインして確認' : 'メールで登録・ログイン' }}
      </button>
    </template>
    <p v-else-if="closed && needsProfile">
      受付終了
      <RouterLink class="text-button" to="/ranking">
        最終ランキング
      </RouterLink>
    </p>
    <p v-else-if="waiting && needsProfile">参加受付は開場後です。</p>
    <form v-else-if="needsProfile" @submit.prevent="join">
      <h2>参加登録</h2>
      <label>
        ニックネーム（ランキングに表示）
        <input
          v-model="nickname"
          required
          maxlength="20"
          autocomplete="nickname"
        />
      </label>
      <button class="button primary" :disabled="busy || !nickname.trim()">
        {{ busy ? '登録中…' : '登録する' }}
      </button>
    </form>
    <p v-if="error" class="notice" role="alert">{{ error }}</p>
  </section>
</template>
