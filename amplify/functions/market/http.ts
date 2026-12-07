import {
  AdminGetUserCommand,
  AdminGetUserAuthFactorsCommand,
  CognitoIdentityProviderClient,
  UserNotFoundException,
} from '@aws-sdk/client-cognito-identity-provider'
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda'
import { isInstrument, isMarketSymbol } from '../../../shared/market'
import { allSymbols, MarketError } from './engine'
import type { DynamoMarket } from './store'
import { operatorId } from './treasury'

const cognito = new CognitoIdentityProviderClient({})
type Event = APIGatewayProxyEventV2WithJWTAuthorizer
type Env = Record<string, string | undefined>
type Claims = Record<string, unknown>
const authError = () => new MarketError(403, 'forbidden', 'この操作を行う権限がありません。')
export function principal(claims: Claims | undefined, env: Env, admin: boolean) {
  if (!claims) throw new MarketError(401, 'unauthorized', 'ログインしてください。')
  const pool = admin ? env.ADMIN_POOL_ID : env.PLAYER_POOL_ID
  const client = admin ? env.ADMIN_CLIENT_ID : env.PLAYER_CLIENT_ID
  if (!pool || !client) throw new Error('Authentication is not configured')
  const issuer = 'https://cognito-idp.' + pool.split('_')[0] + '.amazonaws.com/' + pool
  const scope = admin ? 'hew-admin/read' : 'hew-player/trade'
  if (
    claims.token_use !== 'access' ||
    claims.iss !== issuer ||
    claims.client_id !== client ||
    typeof claims.sub !== 'string' ||
    !claims.sub ||
    !String(claims.scope ?? '')
      .split(' ')
      .includes(scope)
  )
    throw authError()
  if (admin) {
    const raw = claims['cognito:groups']
    const groups = Array.isArray(raw)
      ? raw
      : typeof raw === 'string'
        ? raw
            .replace(/^\[|\]$/g, '')
            .split(/[\s,]+/)
            .map((s) => s.replace(/^"|"$/g, ''))
        : []
    if (!groups.includes('operators')) throw authError()
  }
  return { id: issuer + '#' + claims.sub, sub: claims.sub }
}
async function verifyOperator(claims: Claims | undefined, env: Env, market: DynamoMarket, now: number) {
  const user = principal(claims, env, true)
  const username = claims!.username
  const authTime = Number(claims!.auth_time)
  if (typeof username !== 'string' || !Number.isSafeInteger(authTime) || authTime <= 0) throw authError()
  const record = await cognito
    .send(new AdminGetUserCommand({ UserPoolId: env.ADMIN_POOL_ID, Username: username }))
    .catch((error: unknown) => {
      if (error instanceof UserNotFoundException) throw authError()
      throw error
    })
  if (
    record.Enabled !== true ||
    record.UserStatus !== 'CONFIRMED' ||
    record.UserAttributes?.find((attr) => attr.Name === 'sub')?.Value !== user.sub
  )
    throw authError()
  // 必須TOTPが登録済みでも、優先する認証方法を選んでいない場合がある。
  if (!record.UserMFASettingList?.includes('SOFTWARE_TOKEN_MFA')) {
    const factors = await cognito.send(
      new AdminGetUserAuthFactorsCommand({
        UserPoolId: env.ADMIN_POOL_ID,
        Username: username,
      }),
    )
    if (!factors.ConfiguredUserAuthFactors?.includes('SOFTWARE_TOKEN')) throw authError()
  }
  const activatedAt = await market.activate(user.sub, now)
  if (authTime <= activatedAt)
    throw new MarketError(
      403,
      'admin_reauth_required',
      '認証アプリの設定を確認しました。運営アカウントで再ログインしてください。',
    )
  return user.sub
}
function body(event: Event): Record<string, unknown> {
  try {
    const text = event.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString() : event.body
    const value = JSON.parse(text ?? '')
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error()
    return value
  } catch {
    throw new MarketError(400, 'invalid_request', '注文内容を確認してください。')
  }
}
function csvCell(value: string | number) {
  return '"' + String(value).replaceAll('"', '""') + '"'
}
const response = (statusCode: number, data: unknown) => ({
  statusCode,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  body: JSON.stringify(data),
})
export async function serve(event: Event, market: DynamoMarket, env: Env) {
  const now = Date.now() / 1000
  const claims = event.requestContext.authorizer?.jwt?.claims
  const route = event.routeKey
  try {
    if (route === 'GET /market') return response(200, await market.market(now))
    if (route === 'GET /ranking') return response(200, await market.ranks(now))
    if (route === 'GET /market/{symbol}/candles') {
      const symbol = event.pathParameters?.symbol
      const interval = event.queryStringParameters?.minutes ?? '1'
      if (!isMarketSymbol(symbol)) throw new MarketError(404, 'invalid_symbol', '銘柄が見つかりません。')
      if (!['1', '3', '5'].includes(interval))
        throw new MarketError(400, 'invalid_interval', '1分・3分・5分から選んでください。')
      return response(200, {
        symbol,
        minutes: Number(interval),
        candles: await market.candles(symbol, Number(interval), now),
      })
    }
    if (
      [
        'GET /admin/market',
        'GET /admin/ranking.csv',
        'GET /admin/portfolio',
        'POST /admin/quotes',
        'POST /admin/trades',
      ].includes(route)
    ) {
      const actor = await verifyOperator(claims, env, market, now)
      if (route === 'GET /admin/portfolio') return response(200, await market.state(operatorId, now))
      if (route === 'POST /admin/quotes' || route === 'POST /admin/trades') {
        if (
          !String(claims?.scope ?? '')
            .split(/\s+/)
            .includes('hew-admin/trade')
        )
          throw authError()
        const order = body(event)
        if (!isInstrument(order.symbol))
          throw new MarketError(400, 'invalid_symbol', '運営取引は個別銘柄を選んでください。')
        return response(
          200,
          route === 'POST /admin/quotes'
            ? { quote: await market.quote(operatorId, order, now) }
            : await market.trade(operatorId, order, now, actor),
        )
      }
      if (route === 'GET /admin/market') {
        const [snapshot, board] = await Promise.all([market.market(now), market.ranks(now)])
        return response(200, { market: snapshot, ...board })
      }
      const board = await market.ranks(now, true)
      const columns = ['rank', 'nickname', 'total_HEWCoin', ...allSymbols.map((s) => s + '_profit')]
      const records = board.rankings.map((row) => {
        const nickname = /^\s*[=+@-]|^[\t\r\n]/.test(row.nickname) ? "'" + row.nickname : row.nickname
        if (!('coin_profits' in row)) throw new Error('Missing instrument results')
        return [
          row.rank,
          nickname,
          row.total,
          ...allSymbols.map((s) => (row.coin_profits as Record<string, string>)[s]),
        ]
      })
      return {
        statusCode: 200,
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'cache-control': 'no-store',
          'content-disposition': 'attachment; filename="hew-results.csv"',
        },
        body: '\ufeff' + [columns, ...records].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n',
      }
    }
    const { id } = principal(claims, env, false)
    if (route === 'PUT /me/profile') return response(200, await market.join(id, body(event).nickname, now))
    if (route === 'GET /me/portfolio') return response(200, await market.state(id, now))
    if (route === 'POST /margin/quotes') return response(200, { quote: await market.marginQuote(id, body(event), now) })
    if (route === 'POST /margin/trades') return response(200, await market.marginTrade(id, body(event), now))
    if (route === 'POST /quotes') return response(200, { quote: await market.quote(id, body(event), now) })
    if (route === 'POST /trades') return response(200, await market.trade(id, body(event), now))
    return response(404, { error: 'ページが見つかりません。', code: 'not_found' })
  } catch (error) {
    if (error instanceof MarketError)
      return response(error.status, { code: error.code, error: error.message })
    console.error('market request failed', {
      route,
      name: (error as Error)?.name,
      requestId: event.requestContext.requestId,
    })
    return response(503, {
      code: 'unavailable',
      error: '市場に接続できません。もう一度お試しください。',
    })
  }
}
