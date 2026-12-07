import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { principal } from '../amplify/functions/market/http'
import {
  ACCOUNTS_PK,
  MARKET_HEAD_SK,
  applySpotFill,
  type Account,
  type Head,
  calculate,
  execute,
  fixed,
  levelsAt,
  levelsFromFlow,
  netFlows,
  newHead,
  opening,
  portfolio,
  quoteStep,
  replayMinute,
  scale,
  snapshot,
  validateOrder,
  valuation,
} from '../amplify/functions/market/engine'
import { baskets } from '../amplify/functions/market/basket'
import { legSettlement, marginal, stockAtoms } from '../amplify/functions/market/curve'
import { basePricesAt, replayLength, replaySourceTime } from '../amplify/functions/market/replay'
import { symbols, indexSymbols, type Fill, type MarketSymbol, instruments } from '../shared/market'
import { operatorOpeningShares, operatorLockedShares } from '../shared/treasury'
const account = (): Account => ({
  pk: ACCOUNTS_PK,
  sk: 'alice',
  nickname: 'アリス',
  initial: 1000,
  cash: 1000,
  joined: 0,
  benchmark: String(100n * scale),
  count: 0,
  positions: {},
  recent: [],
})
function order(symbol: MarketSymbol = 'GAME', side = 'buy', amount = 100) {
  return validateOrder({ symbol, side, amount, request_id: randomUUID() })
}
function submit(
  head: Head,
  owner: Account,
  symbol: MarketSymbol,
  side = 'buy',
  amount = 100,
  now = head.last,
) {
  return execute(head, owner, order(symbol, side, amount), quoteStep(head, symbol, now), now)
}
test('500,000 opening capitalization per stock and disjoint operator, market and locked inventory', () => {
  const head = newHead(0),
    snap = snapshot(head, 0)
  assert.equal(head.sk, MARKET_HEAD_SK)
  assert.deepEqual(
    snap.tokens.map((s) => s.issued_shares),
    [25000, 31250, 100000, 20000, 40000, 62500, 50000],
  )
  for (const s of symbols) {
    const i = instruments[s]
    assert.equal(i.issued_shares * Number(i.opening_price), 500000)
    assert.ok(i.pool_shares + operatorOpeningShares <= i.issued_shares)
    assert.equal(stockAtoms(i.impact_depth_shares) * 10n, stockAtoms(i.pool_shares))
    assert.equal(head.pools[s].netAtoms, '0')
    assert.ok(
      BigInt(head.pools[s].cashAtoms) >= BigInt(operatorOpeningShares - operatorLockedShares) * opening(s),
    )
    assert.equal(levelsAt(head, 0)[s], opening(s))
  }
  assert.ok(snap.indices.every((s) => s.price === '100.00000000'))
  assert.equal(snap.replay_source_time, replaySourceTime(0))
})
test('bounded signed curves integrate exactly at both caps and across zero', () => {
  const base = 20n * scale,
    depth = 100n * scale
  assert.equal(marginal(base, depth, -2n * depth), 19n * scale)
  assert.ok(marginal(base + 1n, depth, -2n * depth) * 100n >= (base + 1n) * 95n)
  assert.equal(marginal(base, depth, depth / 2n), stockAtoms('20.5'))
  assert.equal(marginal(base, depth, 2n * depth), 21n * scale)
  assert.equal(legSettlement(base, depth, -2n * depth, 2n * depth), 8000n * scale)
  assert.equal(legSettlement(base, depth, 0n, depth), 2050n * scale)
  assert.equal(legSettlement(base, depth, depth, 2n * depth), 2100n * scale)
  assert.equal(legSettlement(base, depth, -2n * depth, -depth), 1900n * scale)
  const buy = legSettlement(base, depth, -10001n, 465537n),
    sell = legSettlement(base, depth, 465537n, -10001n)
  assert.ok(buy >= sell && buy - sell <= 1n)
})
test('physical stock or exact index lot settles under budget, fully reverses and cannot raise ranking by self-trading', () => {
  const start = newHead(0)
  for (const s of [...symbols, ...indexSymbols])
    for (const amount of [100, 300, 500]) {
      const buy = submit(start, account(), s, 'buy', amount)
      const shares = stockAtoms(buy.fill.quantity),
        paid = stockAtoms(buy.fill.settled_amount)
      assert.ok(paid <= BigInt(amount) * scale && paid > BigInt(amount) * scale - 7000n)
      assert.equal(valuation(buy.nextAccount, buy.nextHead, 0).total <= 1000n * scale, true)
      const basket =
        s === 'IT_INDEX' || s === 'ALL_INDEX' ? baskets[s] : { lot: 1n, legs: [[s, 1n]] as const }
      for (const [stock, units] of basket.legs) {
        assert.equal(BigInt(buy.nextHead.pools[stock].netAtoms), (shares / basket.lot) * units)
        assert.equal(
          BigInt(buy.nextHead.pools[stock].cashAtoms) - BigInt(start.pools[stock].cashAtoms),
          buy.volumes[stock],
        )
      }
      assert.equal(buy.volumes.ALL_INDEX, paid)
      assert.equal(Object.keys(buy.nextAccount.positions).length, 1)
      const sell = submit(buy.nextHead, buy.nextAccount, s, 'sell', amount)
      const received = stockAtoms(sell.fill.settled_amount)
      assert.equal(sell.fill.quantity, buy.fill.quantity)
      assert.ok(paid - received >= 0n && paid - received <= BigInt(basket.legs.length))
      assert.equal(sell.nextAccount.positions[s]!.atoms, '0')
      assert.equal(sell.nextAccount.cashAtoms, String(1000n * scale - paid + received))
      assert.deepEqual(netFlows(sell.nextHead), netFlows(start))
    }
})
test('portfolio liquidates overlapping index and direct exposures on each component once', () => {
  let h = newHead(0),
    a = account()
  for (const s of ['AI', 'IT_INDEX', 'ALL_INDEX', 'AI'] as const) {
    const buy = submit(h, a, s)
    a = buy.nextAccount
    h = buy.nextHead
  }
  const v = valuation(a, h, 0)
  let shouldReceive = 0n,
    spotValue = 0n
  for (const s of symbols) {
    const q = BigInt(h.pools[s].netAtoms)
    shouldReceive += legSettlement(opening(s), stockAtoms(instruments[s].impact_depth_shares), q, 0n)
    spotValue += (q * levelsAt(h, 0)[s]) / scale
  }
  assert.ok(shouldReceive < spotValue)
  assert.equal(v.invested, shouldReceive)
  assert.ok(v.total <= 1000n * scale)
  const state = portfolio(h, a, 0)
  assert.equal(
    [...state.tokens, ...state.indices].reduce((sum, r) => sum + stockAtoms(r.value), 0n),
    shouldReceive,
  )
  assert.equal(state.total, fixed(v.total))
  const marked = [...state.tokens, ...state.indices].reduce(
    (sum, row) => sum + (stockAtoms(row.quantity) * stockAtoms(row.price)) / scale,
    0n,
  )
  const markedTotal = BigInt(a.cashAtoms!) + marked
  assert.equal(state.mark_spot_value, fixed(marked))
  assert.equal(state.mark_margin_equity, '0.00000000')
  assert.equal(state.mark_total, fixed(markedTotal))
  assert.equal(state.mark_profit, fixed(markedTotal - 1000n * scale))
  assert.equal(state.mark_return_pct, fixed((markedTotal - 1000n * scale) * 100n / 1000n))
  assert.ok(stockAtoms(state.mark_total) > stockAtoms(state.total))
  assert.ok(state.indices.every((i) => stockAtoms(i.quantity) > 0n))
  // Cash and quantities stay unchanged as all current marked legs reprice at another minute.
  const before = JSON.stringify(a)
  valuation(a, h, 120)
  assert.equal(JSON.stringify(a), before)
})
test('mark P&L includes realized cash gains and uses contributed principal', () => {
  const a = { ...account(), initial: 11_000, cash: 11_125 }
  const p = portfolio(newHead(0), a, 0)
  assert.equal(p.mark_total, '11125.00000000')
  assert.equal(p.mark_total, p.total)
  assert.equal(p.mark_spot_value, '0.00000000')
  assert.equal(p.mark_profit, '125.00000000')
  assert.equal(p.mark_return_pct, '1.13636363')
})
test('spot cost follows moving-average fills, survives partial sales, and resets after closing', () => {
  const fill = (side: 'buy' | 'sell', quantity: string, settled_amount: string): Fill => ({
    ...order('GAME', side), quantity, settled_amount, price: '0', step: 0, executed_at: 0,
  })
  const first = applySpotFill(undefined, fill('buy', '10', '120'))
  const second = applySpotFill(first, fill('buy', '5', '90'))
  const partial = applySpotFill(second, fill('sell', '6', '120'))
  assert.equal(partial.costAtoms, String(126n * scale))
  const a = account()
  a.positions.GAME = partial
  const row = portfolio(newHead(0), a, 0).tokens.find((r) => r.symbol === 'GAME')!
  assert.equal(row.average_cost, '14.00000000')
  assert.equal(row.unrealized_profit, '54.00000000')
  assert.equal(row.unrealized_return_pct, '42.85714285')
  assert.equal(row.change_amount, '0.00000000')
  const flat = applySpotFill(partial, fill('sell', '9', '270'))
  assert.equal(flat.costAtoms, '0')
  a.positions.GAME = flat
  const empty = portfolio(newHead(0), a, 0).tokens[0]
  assert.equal(empty.average_cost, null)
  assert.equal(empty.unrealized_return_pct, null)
  const rebought = applySpotFill(flat, fill('buy', '2.5', '65'))
  a.positions.GAME = rebought
  const reopened = portfolio(newHead(0), a, 0).tokens[0]
  assert.equal(reopened.average_cost, '26.00000000')
  assert.equal(reopened.unrealized_profit, '-15.00000000')
  assert.equal(reopened.unrealized_return_pct, '-23.07692307')
})
test('index units have a marked return, independent of the basket liquidation and market change', () => {
  const buy = submit(newHead(0), account(), 'IT_INDEX', 'buy', 500)
  for (const at of [0, 360]) {
    const p = portfolio(buy.nextHead, buy.nextAccount, at)
    const row = p.indices.find((s) => s.symbol === 'IT_INDEX')!
    const price = levelsAt(buy.nextHead, at).IT_INDEX
    const cost = stockAtoms(buy.fill.settled_amount)
    const marked = price * stockAtoms(buy.fill.quantity) / scale
    assert.equal(row.average_cost, buy.fill.price)
    assert.equal(row.change_amount, fixed(price - 100n * scale))
    assert.equal(row.unrealized_profit, fixed(marked - cost))
    assert.equal(row.unrealized_return_pct, fixed((marked - cost) * 100n * scale / cost))
    assert.ok(stockAtoms(row.value) < marked)
  }
})
test('historical source minute, constituent revisions and closing freeze are enforced', () => {
  const h = newHead(37, 155),
    a = account()
  assert.equal(snapshot(h, 20).status, 'waiting')
  assert.equal(replayMinute(h, 59), 0)
  assert.equal(replayMinute(h, 60), 1)
  const step = calculate(h, a, order('IT_INDEX'), 59).quote.step
  assert.throws(() => execute(h, a, order('IT_INDEX'), step, 60), { code: 'price_changed' })
  const buy = submit(h, a, 'GAME', 'buy', 100, 59)
  assert.equal(quoteStep(buy.nextHead, 'IT_INDEX', 59), step)
  const it = execute(buy.nextHead, buy.nextAccount, order('IT_INDEX'), step, 59)
  assert.throws(() => execute(it.nextHead, a, order('AI'), quoteStep(h, 'AI', 59), 59), {
    code: 'price_changed',
  })
  const s = snapshot(it.nextHead, 154)
  assert.equal(s.replay_minute, 2)
  assert.equal(s.replay_source_time, replaySourceTime(2))
  assert.equal(s.tokens[0].history.length, 3)
  assert.equal(s.tokens[0].history[0], fixed(it.after.GAME))
  assert.equal(s.tokens[0].base_price, fixed(basePricesAt(2).GAME))
  assert.equal(s.tokens[0].history[1], fixed(levelsFromFlow(netFlows(it.nextHead), 1).GAME))
  assert.equal(snapshot(it.nextHead, 155).status, 'closed')
  assert.equal(snapshot(it.nextHead, 20000).accepting, false)
  assert.deepEqual(snapshot(it.nextHead, 155).tokens, snapshot(it.nextHead, 20000).tokens)
  assert.equal(
    valuation(it.nextAccount, it.nextHead, 155).total,
    valuation(it.nextAccount, it.nextHead, 20000).total,
  )
  assert.throws(() => calculate(h, a, order(), 155), { code: 'market_closed' })
  assert.throws(() => execute(h, a, order(), quoteStep(h, 'GAME', 154), 155), { code: 'market_closed' })
  assert.equal(snapshot({ ...h, last: 156 }, 140).status, 'closed')
  assert.equal(replayMinute(newHead(0), 60 * (replayLength + 99)), replayLength - 1)
})
test('operator spot sales create negative net flow and never sell lending-reserved stock', () => {
  const h = newHead(0),
    a = account()
  a.kind = 'operator'
  a.positions.GAME = {
    atoms: String(BigInt(operatorOpeningShares) * scale),
    boughtAtoms: '0',
    soldAtoms: '0',
  }
  const sell = submit(h, a, 'GAME', 'sell', 500)
  assert.ok(BigInt(sell.nextHead.pools.GAME.netAtoms) < 0n)
  assert.ok(sell.after.GAME < opening('GAME'))
  const b = {
    ...a,
    positions: { GAME: { ...a.positions.GAME, atoms: String(BigInt(operatorLockedShares) * scale) } },
  } as Account
  assert.throws(() => calculate(h, b, order('GAME', 'sell'), 0), { code: 'insufficient_holdings' })
  assert.throws(() => calculate(h, a, order('IT_INDEX'), 0), { code: 'invalid_symbol' })
  const p = portfolio(h, a, 0)
  assert.equal(
    p.tokens[0].available_quantity,
    fixed(BigInt(operatorOpeningShares - operatorLockedShares) * scale),
  )
  const out = {
    ...h,
    pools: {
      ...h.pools,
      GAME: { ...h.pools.GAME, netAtoms: String(stockAtoms(instruments.GAME.pool_shares)) },
    },
  }
  assert.throws(() => calculate(out, a, order('GAME'), 0), { code: 'insufficient_liquidity' })
  assert.throws(() => calculate(h, { ...a, cash: 0 }, order('GAME'), 0), { code: 'insufficient_balance' })
})
test('access-token pool, audience, scope and operators role checks', () => {
  const env = {
    PLAYER_POOL_ID: 'ap-northeast-1_p',
    PLAYER_CLIENT_ID: 'player',
    ADMIN_POOL_ID: 'ap-northeast-1_a',
    ADMIN_CLIENT_ID: 'admin',
  }
  const base = {
    sub: 'sub',
    client_id: 'player',
    token_use: 'access',
    iss: 'https://cognito-idp.ap-northeast-1.amazonaws.com/ap-northeast-1_p',
    scope: 'openid hew-player/trade',
  }
  assert.equal(principal(base, env, false).sub, 'sub')
  assert.throws(() => principal({ ...base, token_use: 'id' }, env, false), { status: 403 })
  assert.throws(() => principal(base, env, true), { status: 403 })
  const admin = {
    ...base,
    iss: base.iss.replace('_p', '_a'),
    client_id: 'admin',
    scope: 'hew-admin/read',
    'cognito:groups': '[operators]',
  }
  assert.equal(principal(admin, env, true).sub, 'sub')
  assert.throws(() => principal({ ...admin, 'cognito:groups': 'otheroperators' }, env, true), {
    status: 403,
  })
})

test('operator activation requires registered TOTP and a genuinely newer authentication time', async (t) => {
  const { CognitoIdentityProviderClient, AdminGetUserAuthFactorsCommand } =
    await import('@aws-sdk/client-cognito-identity-provider')
  const { serve } = await import('../amplify/functions/market/http')
  const env = { ADMIN_POOL_ID: 'ap-northeast-1_adm', ADMIN_CLIENT_ID: 'client' }
  let activeMfa: string[] = []
  let factors = ['PASSWORD', 'EMAIL_OTP']
  t.mock.method(CognitoIdentityProviderClient.prototype, 'send', async (command: unknown) =>
    command instanceof AdminGetUserAuthFactorsCommand
      ? { ConfiguredUserAuthFactors: factors }
      : {
          Enabled: true,
          UserStatus: 'CONFIRMED',
          UserMFASettingList: activeMfa,
          UserAttributes: [{ Name: 'sub', Value: 's1' }],
        },
  )
  let activatedAt = 0
  const store = {
    activate: async (_id: string, now: number) => (activatedAt ||= Math.floor(now)),
    market: async () => ({ tokens: [] }),
    ranks: async () => ({ rankings: [] }),
  } as unknown as import('../amplify/functions/market/store').DynamoMarket
  const claims = {
    token_use: 'access',
    sub: 's1',
    username: 'u',
    iss: 'https://cognito-idp.ap-northeast-1.amazonaws.com/ap-northeast-1_adm',
    client_id: 'client',
    scope: 'hew-admin/read',
    'cognito:groups': ['operators'],
    auth_time: 1000,
  }
  const event = {
    routeKey: 'GET /admin/market',
    requestContext: { authorizer: { jwt: { claims } } },
  } as unknown as Parameters<typeof serve>[0]
  t.mock.method(Date, 'now', () => 1001000)
  assert.equal((await serve(event, store, env)).statusCode, 403)
  assert.equal(activatedAt, 0)
  factors = [...factors, 'SOFTWARE_TOKEN']
  assert.equal(JSON.parse((await serve(event, store, env)).body).code, 'admin_reauth_required')
  assert.equal(activatedAt, 1001)
  claims.auth_time = 1001
  assert.equal((await serve(event, store, env)).statusCode, 403)
  claims.auth_time = 1002
  assert.equal((await serve(event, store, env)).statusCode, 200)
  activeMfa = ['SOFTWARE_TOKEN_MFA']
  factors = []
  assert.equal((await serve(event, store, env)).statusCode, 200)
})

test('mixed direct and basket orders preserve cash and issued shares across historical ticks', () => {
  const start = newHead(0)
  let head = start
  const players = [account(), { ...account(), sk: 'second' }]
  const desk = { ...account(), sk: 'operator', kind: 'operator' as const, cash: 10000 }
  for (const s of symbols)
    desk.positions[s] = {
      atoms: String(BigInt(operatorOpeningShares) * scale),
      boughtAtoms: '0',
      soldAtoms: '0',
    }
  players.push(desk)
  const supply = symbols.reduce((sum, s) => sum + BigInt(start.pools[s].cashAtoms), 0n) + 12000n * scale
  const names = [...symbols, ...indexSymbols]
  let seed = 42
  function choose(max: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed * max) / 0x100000000)
  }
  let fills = 0
  for (let i = 0; i < 360; i++) {
    const n = choose(players.length),
      owner = players[n]
    const s = owner.kind === 'operator' ? symbols[choose(symbols.length)] : names[choose(names.length)]
    const now = Math.floor(i / 9) * 60
    const before = valuation(owner, head, now)
    let trade
    try {
      trade = submit(head, owner, s, choose(2) ? 'buy' : 'sell', [100, 300, 500][choose(3)], now)
    } catch (e) {
      assert.ok(['insufficient_holdings', 'insufficient_balance'].includes((e as { code: string }).code))
      continue
    }
    assert.ok(valuation(trade.nextAccount, trade.nextHead, now).total <= before.total)
    head = trade.nextHead
    players[n] = trade.nextAccount
    fills++
    const cash =
      symbols.reduce((v, s) => v + BigInt(head.pools[s].cashAtoms), 0n) +
      players.reduce((v, a) => v + BigInt(a.cashAtoms ?? BigInt(a.cash) * scale), 0n)
    assert.equal(cash, supply)
    for (const stock of symbols) {
      let held = 0n
      for (const a of players) {
        held += BigInt(a.positions[stock]?.atoms ?? '0')
        for (const index of indexSymbols) {
          const leg = baskets[index].legs.find(([s]) => s === stock)
          if (leg) held += (BigInt(a.positions[index]?.atoms ?? '0') / baskets[index].lot) * leg[1]
        }
      }
      assert.equal(held - BigInt(operatorOpeningShares) * scale, BigInt(head.pools[stock].netAtoms))
      assert.ok(BigInt(head.pools[stock].netAtoms) <= stockAtoms(instruments[stock].pool_shares))
    }
  }
  assert.ok(fills > 100)
})

test('sell immediately after buying leaves older holdings intact at integer rounding boundaries', () => {
  const owned = account()
  owned.positions.GAME = { atoms: String(10n * scale), boughtAtoms: String(200n * scale), soldAtoms: '0' }
  for (let i = 0n; i < 100n; i++) {
    const head = newHead(0)
    head.pools.GAME.netAtoms = String(10n * scale + 989796n * i)
    const b = submit(head, owned, 'GAME')
    const s = submit(b.nextHead, b.nextAccount, 'GAME', 'sell')
    assert.equal(s.fill.quantity, b.fill.quantity)
    assert.equal(s.nextAccount.positions.GAME!.atoms, owned.positions.GAME!.atoms)
    assert.ok(stockAtoms(s.fill.settled_amount) <= stockAtoms(b.fill.settled_amount))
  }
})
