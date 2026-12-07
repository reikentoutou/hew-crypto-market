import legacyShort from './fixtures/issue3-legacy-short.json'
import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import {
  ACCOUNTS_PK,
  newHead,
  portfolio,
  valuation,
  calculate,
  execute,
  scale,
  type Account,
  type Head,
} from '../amplify/functions/market/engine'
import {
  breachedPositions,
  calculateMargin,
  executeMargin,
  initialFinanceCash,
  initialRiskCash,
  validateMarginOrder,
} from '../amplify/functions/market/margin'
import { stockAtoms } from '../amplify/functions/market/curve'
import type { Instrument } from '../shared/market'
import type { MarginOrder } from '../shared/margin'
const user = (): Account => ({
  pk: ACCOUNTS_PK,
  sk: 'alice',
  nickname: 'A',
  joined: 0,
  initial: 1000,
  cash: 1000,
  count: 0,
  benchmark: String(100n * scale),
  positions: {},
  recent: [],
})
const open = (
  direction: 'long' | 'short' = 'long',
  symbol: Instrument = 'GAME',
  collateral: 100 | 300 | 500 = 100,
  leverage: 1 | 2 = 2,
): MarginOrder => ({ action: 'open', request_id: randomUUID(), symbol, direction, collateral, leverage })
const close = (id: string): MarginOrder => ({ action: 'close', request_id: randomUUID(), position_id: id })
function trade(h: Head, a: Account, o: MarginOrder, now = 0) {
  const quote = calculateMargin(h, a, o, now)
  return executeMargin(h, a, o, quote.step, now)
}
function existingShort() {
  return structuredClone(legacyShort) as { head: Head; account: Account }
}
test('new short quotes and executions fail before funding, even with an earlier quote or a missing step', () => {
  for (const h of [newHead(0), existingShort().head]) {
    const a = user(),
      before = structuredClone(h),
      order = open('short', 'MUSIC')
    assert.throws(() => calculateMargin(h, a, order, 0), { status: 409, code: 'short_disabled' })
    for (const step of [undefined, 'old-quote']) {
      assert.throws(() => executeMargin(h, a, order, step, 0), { status: 409, code: 'short_disabled' })
    }
    assert.deepEqual(h, before)
    assert.deepEqual(a, user())
  }
})
test('a persisted short can still be repaid manually and its original fill remains visible', () => {
  const { head, account } = existingShort()
  const original = account.marginHistory![0]
  const result = trade(head, account, close(original.position_id))
  assert.equal(result.fills[0].direction, 'short')
  assert.equal(result.fills[0].quantity, original.quantity)
  assert.equal(result.nextHead.margin!.borrowed.MUSIC, '0')
  assert.equal(result.nextAccount.cash, 1000)
  assert.deepEqual(result.nextAccount.marginHistory![1], original)
})
test('one isolated deposit, pre-funded finance and actual-price settlement at both leverages', () => {
  for (const leverage of [1, 2] as const) {
    const h = newHead(0),
      owner = user(),
      order = open('long', 'GAME', 100, leverage)
    const r = trade(h, owner, order),
      s = portfolio(r.nextHead, r.nextAccount, 0),
      lot = r.nextAccount.marginPositions![order.request_id]
    assert.equal(owner.marginPositions, undefined)
    assert.equal(h.margin, undefined)
    assert.equal(s.balance, 900)
    assert.equal(s.margin_collateral, '100.00000000')
    assert.equal(s.total, '1000.00000000')
    assert.ok(s.tokens.every((row) => stockAtoms(row.quantity) === 0n))
    assert.ok(stockAtoms(r.fills[0].settled_amount) <= BigInt(100 * leverage) * scale)
    const debit = BigInt(lot.entryAtoms)
    const q = BigInt(lot.quantityAtoms)
    const price = stockAtoms(s.tokens.find((row) => row.symbol === 'GAME')!.price)
    const markedEquity = 100n * scale + price * q / scale - debit
    assert.equal(stockAtoms(s.mark_margin_equity), markedEquity)
    assert.equal(stockAtoms(s.mark_total), 900n * scale + markedEquity)
    assert.equal(stockAtoms(s.mark_profit), markedEquity - 100n * scale)
    assert.equal(BigInt(r.legs[0].nextHead.pools.GAME.netAtoms), q)
    assert.equal(r.legs[0].volumes.GAME, debit)
    assert.equal(stockAtoms(s.margin_positions[0].frozen_proceeds), 0n)
    assert.equal(stockAtoms(s.margin_positions[0].borrowed_cash), leverage === 2 ? debit - 100n * scale : 0n)
    const exit = trade(r.nextHead, r.nextAccount, close(order.request_id))
    assert.equal(exit.fills[0].quantity, r.fills[0].quantity)
    assert.equal(exit.nextHead.pools.GAME.netAtoms, '0')
    assert.equal(exit.nextHead.margin!.borrowed.GAME ?? '0', '0')
    assert.equal(exit.nextHead.margin!.financeCashAtoms, String(initialFinanceCash))
    assert.equal(exit.nextHead.margin!.riskReservedAtoms, '0')
    assert.equal(exit.nextHead.margin!.riskCashAtoms, String(initialRiskCash))
    assert.equal(exit.nextAccount.cashAtoms, String(1000n * scale + stockAtoms(exit.fills[0].realized_pnl)))
    assert.equal(BigInt(exit.nextAccount.cashAtoms!), 1000n * scale)
  }
})
test('short squeeze is funded from the reserved insurance and can never charge the free wallet', () => {
  const { head, account } = existingShort()
  const original = account.marginHistory![0]
  const triggerTime = 90583 * 60 // 2024 tape MUSIC high, more than doubles from opening
  const initial = portfolio(head, account, 0)
  const lot = account.marginPositions![original.position_id]
  const shortLiability = stockAtoms(initial.tokens.find((row) => row.symbol === 'MUSIC')!.price)
    * BigInt(lot.quantityAtoms) / scale
  const shortEquity = BigInt(lot.collateralAtoms) + BigInt(lot.entryAtoms) - shortLiability
  assert.equal(stockAtoms(initial.mark_margin_equity), shortEquity)
  assert.equal(stockAtoms(initial.mark_total), 900n * scale + shortEquity)
  const squeezed = portfolio(head, account, triggerTime)
  assert.equal(squeezed.mark_margin_equity, '0.00000000')
  assert.equal(squeezed.mark_total, '900.00000000')
  assert.deepEqual(breachedPositions(head, account, triggerTime), [original.position_id])
  const closing = executeMargin(head, account, close(original.position_id), undefined, triggerTime, 'forced')
  const before = head.margin!,
    after = closing.nextHead.margin!,
    fill = closing.fills[0]
  assert.equal(fill.realized_pnl, '-100.00000000')
  assert.equal(fill.returned_collateral, '0.00000000')
  assert.equal(fill.reason, 'forced')
  assert.equal(closing.nextAccount.cash, 900)
  const excess = stockAtoms(fill.settled_amount) - stockAtoms(original.settled_amount) - 100n * scale
  assert.ok(excess > 0n)
  assert.equal(BigInt(before.riskCashAtoms) - BigInt(after.riskCashAtoms), excess)
  assert.ok(BigInt(before.riskReservedAtoms) >= excess)
  assert.equal(after.riskReservedAtoms, '0')
  assert.equal(after.borrowed.MUSIC, '0')
  assert.equal(closing.nextAccount.marginHistory![0].position_id, original.position_id)
})
test('threshold is inclusive and based on executable proceeds, not the screen quote', () => {
  const x = trade(newHead(0), user(), open('long', 'CG'))
  const p = Object.values(x.nextAccount.marginPositions!)[0]
  // The linear part of the curve is symmetric around zero. Liquidating 2 CG shares
  // from +1 to −1 yields exactly 32 HEWCoin at the 16 HEWCoin opening baseline.
  const head = {
    ...x.nextHead,
    pools: { ...x.nextHead.pools, CG: { ...x.nextHead.pools.CG, netAtoms: String(scale) } },
  }
  const boundary = { ...p, entryAtoms: String(112n * scale), quantityAtoms: String(2n * scale) }
  const now = { ...x.nextAccount, marginPositions: { [p.id]: boundary } }
  assert.deepEqual(breachedPositions(head, now, 0), [p.id])
  assert.equal(portfolio(head, now, 0).margin_positions[0].risk_status, 'liquidation')
  // One atom of extra market flow lifts the exact integral by less than one cash atom.
  const recovered = {
    ...head,
    pools: { ...head.pools, CG: { ...head.pools.CG, netAtoms: String(scale + 1n) } },
  }
  assert.deepEqual(breachedPositions(recovered, now, 0), [])
  assert.equal(portfolio(recovered, now, 0).margin_positions[0].risk_status, 'normal')
  const healthy = {
    ...now,
    marginPositions: { [p.id]: { ...boundary, entryAtoms: String(112n * scale - 1n) } },
  }
  assert.deepEqual(breachedPositions(head, healthy, 0), [])
  assert.throws(() => executeMargin(head, healthy, close(p.id), undefined, 0, 'forced'), {
    code: 'margin_not_breached',
  })
})
test('opposing credit legs and overlapping stock/index holdings can coexist without same-price rank gain', () => {
  const existing = existingShort()
  let head = existing.head,
    a = existing.account
  for (const s of ['MUSIC', 'ALL_INDEX'] as const) {
    const order = { symbol: s, side: 'buy', amount: 100, request_id: randomUUID() } as const
    const fill = execute(head, a, order, calculate(head, a, order, 0).quote.step, 0)
    head = fill.nextHead
    a = fill.nextAccount
  }
  for (const o of [open('long', 'MUSIC'), open('long', 'AI'), open('long', 'WEB')]) {
    const prev = valuation(a, head, 0).total,
      fill = trade(head, a, o)
    head = fill.nextHead
    a = fill.nextAccount
    const total = valuation(a, head, 0).total
    assert.ok(total <= prev)
    const state = portfolio(head, a, 0)
    assert.equal(
      stockAtoms(state.total),
      stockAtoms(state.token_value) + stockAtoms(state.margin_equity) + BigInt(a.cashAtoms!),
    )
  }
  const all: MarginOrder = { action: 'close_all', request_id: randomUUID() }
  const q = calculateMargin(head, a, all, 0)
  assert.throws(() => executeMargin(head, a, all, q.step, 60), { code: 'price_changed' })
  const closed = executeMargin(head, a, all, q.step, 0)
  assert.equal(closed.fills.length, 4)
  assert.equal(closed.legs.length, 4)
  assert.equal(Object.keys(closed.nextAccount.marginPositions!).length, 0)
  assert.equal(closed.nextAccount.marginHistory!.length, 8)
  assert.equal(closed.nextAccount.count, a.count + 4)
  assert.ok(closed.legs.every((v, i) => v.nextHead.seq === head.seq + i + 1))
  assert.deepEqual(closed.nextAccount.positions, a.positions)
  assert.ok(valuation(closed.nextAccount, closed.nextHead, 0).total <= 1000n * scale)
})
test('financing limits, legacy short cover reserves and disabled lending preserve the ledger', () => {
  const start = newHead(0),
    a = user()
  const { head: h } = existingShort(),
    base = h.margin!
  const noCash = { ...h, margin: { ...base, financeCashAtoms: '0' } }
  assert.throws(() => calculateMargin(noCash, a, open(), 0), { code: 'insufficient_financing' })
  const noRisk = { ...h, margin: { ...base, riskCashAtoms: base.riskReservedAtoms } }
  // AI's historical high followed by its low leaves the financier exposed at 2×.
  assert.throws(() => calculateMargin(noRisk, a, open('long', 'AI'), 18000 * 60), {
    code: 'insufficient_risk_reserve',
  })
  const fullMarket = {
    ...h,
    pools: {
      ...h.pools,
      MUSIC: { ...h.pools.MUSIC, netAtoms: String(30000n * scale - BigInt(base.borrowed.MUSIC!)) },
    },
  }
  const o = { request_id: randomUUID(), symbol: 'MUSIC', side: 'buy', amount: 100 } as const
  assert.throws(() => calculate(fullMarket, a, o, 0), { code: 'insufficient_liquidity' })
  assert.equal(start.margin, undefined)
  assert.throws(() => validateMarginOrder({ ...open(), symbol: 'IT_INDEX' }), {
    code: 'invalid_margin_order',
  })
  assert.throws(() => calculateMargin(start, { ...a, cash: 99 }, open(), 0), { code: 'insufficient_balance' })
})
test('exhibition settlement releases all funds and repays physical loans exactly once', () => {
  const old = existingShort()
  let head = { ...old.head, closesAt: 95 } as Head,
    a = old.account
  for (const o of [open('long', 'CG'), open('long', 'WEB')]) {
    const r = trade(head, a, o)
    head = r.nextHead
    a = r.nextAccount
  }
  const ids = Object.keys(a.marginPositions!)
  assert.throws(() => calculateMargin(head, a, close(ids[0]), 95), { code: 'market_closed' })
  for (const id of ids) {
    const r = executeMargin(head, a, close(id), undefined, 105, 'exhibition')
    assert.equal(r.fills[0].reason, 'exhibition')
    assert.equal(r.fills[0].executed_at, 95)
    head = r.nextHead
    a = r.nextAccount
  }
  assert.deepEqual(a.marginPositions, {})
  assert.equal(head.margin!.borrowed.MUSIC, '0')
  assert.equal(head.margin!.riskReservedAtoms, '0')
  assert.equal(head.margin!.financeCashAtoms, String(initialFinanceCash))
  assert.throws(() => executeMargin(head, a, close(ids[0]), undefined, 105, 'exhibition'), {
    code: 'margin_position_missing',
  })
})

test('reversible margin cash lies between both legacy spot sides across both caps, zero and sub-share changes', async () => {
  const { creditSettlement, legSettlement } = await import('../amplify/functions/market/curve')
  const b = 1234567893n,
    d = 200n * scale
  for (const start of [-2n * d, -d - 23n, -99n, 0n, 123456789n, d - 10n, d, 2n * d]) {
    for (const qty of [1n, 3n, 29n, scale, 3n * d + 51n]) {
      const end = start + qty,
        paid = legSettlement(b, d, start, end),
        received = legSettlement(b, d, end, start)
      const credit = creditSettlement(b, d, start, end)
      assert.equal(credit, creditSettlement(b, d, end, start))
      assert.ok(received <= credit && credit <= paid)
      // Crossing either direction between the old and new product cannot create a HEWCoin atom.
      assert.ok(received - credit <= 0n && credit - paid <= 0n)
    }
  }
})
test('an earlier threshold touch at the same timestamp remains actionable after recovery', async () => {
  const { netFlows } = await import('../amplify/functions/market/engine')
  const r = trade(newHead(0), user(), open('long', 'GAME')),
    p = Object.values(r.nextAccount.marginPositions!)[0]
  const current = stockAtoms(
    calculateMargin(r.nextHead, r.nextAccount, close(p.id), 0).fills[0].settled_amount,
  )
  const currentFlows = netFlows(r.nextHead)
  const observed = { low: { ...currentFlows, GAME: String(-200n * scale) }, high: currentFlows }
  const adjusted = { ...p, entryAtoms: String(current + 79n * scale) }
  const a = { ...r.nextAccount, marginPositions: { [p.id]: adjusted } }
  assert.deepEqual(breachedPositions(r.nextHead, a, 0), [])
  assert.deepEqual(breachedPositions(r.nextHead, a, 0, observed), [p.id])
  const settled = executeMargin(r.nextHead, a, close(p.id), undefined, 0, 'forced', observed)
  assert.equal(stockAtoms(settled.fills[0].settled_amount), current)
  assert.equal(settled.fills[0].returned_collateral, '21.00000000')
})
test('financing, restricted short proceeds, risk cash, player and all market reserves balance exactly', async () => {
  const { symbols } = await import('../shared/market')
  const orders = [open('long', 'GAME', 100, 1), open('long', 'GAME', 100, 2)]
  const old = existingShort()
  let head = old.head,
    a = old.account
  function cashLedger(h: Head, owner: Account) {
    const margin = h.margin!
    let cash = BigInt(owner.cashAtoms!) + BigInt(margin.financeCashAtoms) + BigInt(margin.riskCashAtoms)
    for (const s of symbols) cash += BigInt(h.pools[s].cashAtoms)
    for (const p of Object.values(owner.marginPositions!)) {
      const col = BigInt(p.collateralAtoms),
        entry = BigInt(p.entryAtoms)
      cash += p.direction === 'short' ? col + entry : col + BigInt(p.financeAtoms) - entry
    }
    return cash
  }
  const total = cashLedger(head, a)
  for (const o of orders) {
    const r = trade(head, a, o)
    a = r.nextAccount
    head = r.nextHead
    const cash = cashLedger(head, a)
    assert.equal(cash, total)
  }
  const forced = executeMargin(
    head,
    a,
    close(old.account.marginHistory![0].position_id),
    undefined,
    90583 * 60,
    'forced',
  )
  assert.equal(cashLedger(forced.nextHead, forced.nextAccount), total)
  const all: MarginOrder = { action: 'close_all', request_id: randomUUID() }
  const r = trade(forced.nextHead, forced.nextAccount, all, 90583 * 60)
  assert.equal(cashLedger(r.nextHead, r.nextAccount), total)
  assert.equal(r.nextHead.margin!.financeCashAtoms, String(initialFinanceCash))
})
