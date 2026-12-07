import { accessToken } from './auth'
import { backend, type Role } from './config'

interface ApiOptions { role?: Role | 'public'; method?: string; body?: unknown; signal?: AbortSignal }
export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) { super(message) }
}

async function request(path: string, options: ApiOptions = {}) {
  if (!backend?.apiUrl) throw new ApiError('開発環境の接続先が設定されていません。', 503, 'not_configured')
  const headers = new Headers({ Accept: 'application/json' })
  if (options.role && options.role !== 'public') {
    const token = await accessToken(options.role)
    if (!token) throw new ApiError('もう一度ログインしてください。', 401, 'sign_in_required')
    headers.set('Authorization', 'Bearer ' + token)
  }
  if (options.body !== undefined) headers.set('Content-Type', 'application/json')
  const response = await fetch(backend.apiUrl.replace(/\/$/, '') + path, {
    method: options.method ?? 'GET', headers, signal: options.signal,
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  })
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new ApiError(data.error ?? data.message ?? '通信に失敗しました。', response.status, data.code ?? 'http_error')
  }
  return response
}

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  return (await request(path, options)).json()
}
export async function downloadAdminCsv() {
  const blob = await (await request('/admin/ranking.csv', { role: 'admin' })).blob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'hew-results.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
