import { defineFunction } from '@aws-amplify/backend'

// 入口は共通でも、公開照会・参加者・運営の IAM ロールを分ける。
const options = { entry: './handler.ts', runtime: 22, timeoutSeconds: 20 } as const
export const publicMarket = defineFunction({ ...options, name: 'public-market' })
export const playerMarket = defineFunction({ ...options, name: 'player-market' })
export const adminMarket = defineFunction({ ...options, name: 'admin-market' })
export const marginRisk = defineFunction({
  name: 'margin-risk', entry: './risk-handler.ts', runtime: 22, timeoutSeconds: 55,
})
