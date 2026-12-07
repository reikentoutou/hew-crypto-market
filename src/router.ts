import { createRouter, createWebHistory } from 'vue-router'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: () => import('./views/HomeView.vue') },
    { path: '/market/:symbol', component: () => import('./views/MarketView.vue') },
    { path: '/portfolio', component: () => import('./views/PortfolioView.vue') },
    { path: '/ranking', component: () => import('./views/RankingView.vue') },
    { path: '/admin', component: () => import('./views/AdminView.vue') },
    { path: '/auth/player/callback', component: () => import('./views/AuthCallback.vue'), props: { role: 'player' } },
    { path: '/auth/admin/callback', component: () => import('./views/AuthCallback.vue'), props: { role: 'admin' } },
    { path: '/:pathMatch(.*)*', redirect: '/' }
  ],
  scrollBehavior: (to, from, previous) => previous ?? (to.path === from.path ? false : { top: 0 })
})
