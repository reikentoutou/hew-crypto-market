<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { finishLogin } from '../auth'
import type { Role } from '../config'
const props = defineProps<{ role: Role }>()
const router = useRouter()
const error = ref(false)
onMounted(async () => {
  try { await router.replace(await finishLogin(props.role)) }
  catch { error.value = true }
})
</script>
<template>
  <main aria-live="polite">
    <h1>{{ error ? 'ログインできませんでした' : 'ログイン中…' }}</h1>
    <RouterLink v-if="error" :to="role === 'admin' ? '/admin' : '/'">
      {{ role === 'admin' ? '運営ログインに戻る' : 'マーケットに戻る' }}
    </RouterLink>
  </main>
</template>
