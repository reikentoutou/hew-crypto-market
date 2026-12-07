import { existsSync, readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig(({ command }) => {
  const file = new URL('./amplify_outputs.json', import.meta.url)
  const custom = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).custom : null
  if (command === 'build' && !(custom?.apiUrl && custom?.playerAuth?.issuer && custom?.adminAuth?.issuer)) {
    throw new Error('この環境の amplify_outputs.json を生成してからビルドしてください。')
  }
  const settings = custom && { apiUrl: custom.apiUrl, playerAuth: custom.playerAuth, adminAuth: custom.adminAuth }
  return { plugins: [vue()], define: { __HEW_BACKEND__: JSON.stringify(settings ?? null) } }
})
