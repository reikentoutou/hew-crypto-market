<script setup lang="ts">
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { logout, signedIn } from './auth'
import { ref } from 'vue'
import { message } from './composables/presentation'
import './assets/market.css'
const route = useRoute()
const feedback = ref('')
async function signOut() {
  try {
    await logout(route.path.startsWith('/admin') ? 'admin' : 'player')
  } catch (reason) {
    feedback.value = message(reason)
  }
}
</script>
<template>
  <a href="#main-content" class="skip">本文へ移動</a>
  <header class="mast">
    <div class="mast-inner">
      <RouterLink class="brand" to="/" aria-label="HEW Crypto Market ホーム">
        <span class="brand-icon" aria-hidden="true">H</span>
        <span>
          HEW
          <b>Crypto Market</b>
        </span>
      </RouterLink>
      <nav aria-label="メインメニュー">
        <RouterLink
          to="/"
          :class="{
            active: route.path === '/' || route.path.startsWith('/market/'),
          }"
        >
          マーケット
        </RouterLink>
        <RouterLink to="/portfolio">資産</RouterLink>
        <RouterLink to="/ranking">ランキング</RouterLink>
      </nav>
    </div>
  </header>
  <main id="main-content" class="page" tabindex="-1">
    <p v-if="feedback" class="notice" role="alert">{{ feedback }}</p>
    <RouterView />
  </main>
  <footer class="foot">
    <span>模擬取引</span>
    <RouterLink to="/admin">運営画面</RouterLink>
    <button
      v-if="signedIn(route.path.startsWith('/admin') ? 'admin' : 'player')"
      class="text-button"
      @click="signOut"
    >
      ログアウト
    </button>
  </footer>
</template>
