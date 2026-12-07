import { createApp } from 'vue'
import App from './App.vue'
import { router } from './router'
import { authReady } from './auth'
await authReady
createApp(App).use(router).mount('#app')
