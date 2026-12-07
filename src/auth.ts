import { shallowReactive } from 'vue'
import { UserManager, WebStorageStateStore, type User } from 'oidc-client-ts'
import { backend, type PoolConfig, type Role } from './config'

const users = shallowReactive<Partial<Record<Role, User | null>>>({})
const managers = new Map<Role, UserManager>()
const refreshing = new Map<Role, Promise<User | null>>()
const pool = (role: Role): PoolConfig | undefined => role === 'admin' ? backend?.adminAuth : backend?.playerAuth

function manager(role: Role) {
  const configured = managers.get(role)
  if (configured) return configured
  const settings = pool(role)
  if (!settings) throw new Error('認証の接続先が設定されていません。')
  const domain = settings.domain.replace(/\/$/, '')
  const client = new UserManager({
    authority: settings.issuer, client_id: settings.clientId,
    redirect_uri: location.origin + '/auth/' + role + '/callback', response_type: 'code',
    scope: 'openid email ' + (role === 'player' ? 'hew-player/trade' : 'hew-admin/read hew-admin/trade'),
    automaticSilentRenew: false, loadUserInfo: false,
    userStore: new WebStorageStateStore({ store: sessionStorage, prefix: 'hew.user.' + role + '.' }),
    stateStore: new WebStorageStateStore({ store: sessionStorage, prefix: 'hew.state.' + role + '.' }),
    metadata: {
      issuer: settings.issuer, authorization_endpoint: domain + '/oauth2/authorize',
      token_endpoint: domain + '/oauth2/token', jwks_uri: settings.issuer + '/.well-known/jwks.json',
      userinfo_endpoint: domain + '/oauth2/userInfo'
    }
  })
  client.events.addUserLoaded(user => { users[role] = user })
  client.events.addUserUnloaded(() => { users[role] = null })
  managers.set(role, client)
  return client
}

export const authReady = Promise.all((['player', 'admin'] as const).map(async role => {
  if (pool(role)) users[role] = await manager(role).getUser()
}))
export const signedIn = (role: Role) => Boolean(users[role] && (!users[role]?.expired || users[role]?.refresh_token))

function internalPath(path: unknown, fallback: string): string {
  if (typeof path !== 'string' || !path.startsWith('/')) return fallback
  const url = new URL(path, location.origin)
  if (url.origin !== location.origin || url.pathname.startsWith('/auth/')) return fallback
  return url.pathname + url.search + url.hash
}

export async function login(role: Role, returnTo = location.pathname + location.search) {
  const next = internalPath(returnTo, role === 'admin' ? '/admin' : '/')
  await manager(role).signinRedirect({ state: { next }, ui_locales: 'ja', extraQueryParams: { lang: 'ja' }, ...(role === 'admin' ? { prompt: 'login' } : {}) })
}

export async function finishLogin(role: Role) {
  await authReady
  const user = await manager(role).signinRedirectCallback()
  users[role] = user
  return internalPath((user.state as { next?: string } | undefined)?.next, role === 'admin' ? '/admin' : '/')
}

export async function accessToken(role: Role): Promise<string | null> {
  await authReady
  const current = users[role]
  if (!current) return null
  if (!current.expired && (current.expires_in ?? 60) > 15) return current.access_token
  if (!current.refresh_token) { await manager(role).removeUser(); return null }
  let renewal = refreshing.get(role)
  if (!renewal) {
    renewal = manager(role).signinSilent().catch(async error => {
      if (error?.error === 'invalid_grant' || error?.error === 'login_required') {
        await manager(role).removeUser()
        return null
      }
      throw error
    }).finally(() => refreshing.delete(role))
    refreshing.set(role, renewal)
  }
  return (await renewal)?.access_token ?? null
}

export async function logout(role: Role) {
  const settings = pool(role)
  if (!settings) return
  await manager(role).removeUser()
  const url = new URL('/logout', settings.domain)
  url.searchParams.set('client_id', settings.clientId)
  url.searchParams.set('logout_uri', location.origin + '/')
  location.assign(url.toString())
}
