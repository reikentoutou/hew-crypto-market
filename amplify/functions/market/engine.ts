import { markedMarginEquity, marginViews, type MarginLot, type MarginBook } from './margin'
import type { MarginFill } from '../../../shared/margin'
import {
  indices,
  instruments,
  isInstrument,
  isMarketSymbol,
  symbols,
  indexSymbols,
  type MarketSymbol,
  type Instrument,
  type Order,
  type Quote,
  type MarketSnapshot,
  type MarketRow,
  type Fill,
  type Portfolio,
  type Position,
} from '../../../shared/market'
import { operatorLockedShares, operatorOpeningShares } from '../../../shared/treasury'
import { baskets } from './basket'
import { scale, ceilDiv, legSettlement, marginal, stockAtoms } from './curve'
import { basePricesAt, replaySourceTime, replayLength, replayPositiveIncreases } from './replay'

export { scale } from './curve'
export class MarketError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
  }
}
export const MARKET_HEAD_SK = 'HEAD#ISSUE3' as const
export const ACCOUNTS_PK = 'ACCOUNTS#ISSUE3' as const
export const pricingModel = 'history-flow-v3' as const
export const initialQuoteRevision = 3_000_000_000_000
const revisionStride = 2 ** 28
export const allSymbols: MarketSymbol[] = [...symbols, ...indexSymbols]
export const opening = (s: MarketSymbol) =>
  isInstrument(s) ? stockAtoms(instruments[s].opening_price) : 100n * scale
export const fixed = (atoms: bigint) => {
  const value = atoms < 0n ? -atoms : atoms
  return (atoms < 0n ? '-' : '') + value / scale + '.' + (value % scale).toString().padStart(8, '0')
}
export const returns = (value: bigint, base: bigint) => fixed(((value - base) * 100n * scale) / base)
const numeric = (atoms: bigint) => Number(fixed(atoms))
function stockMap<T>(fn: (s: Instrument) => T): Record<Instrument, T> {
  return Object.fromEntries(symbols.map((s) => [s, fn(s)])) as Record<Instrument, T>
}
export const depths = stockMap((s) => stockAtoms(instruments[s].impact_depth_shares))
export const availableAtIssue = stockMap((s) => stockAtoms(instruments[s].pool_shares))
const locked = BigInt(operatorLockedShares) * scale
export const maxOperatorSales = BigInt(operatorOpeningShares - operatorLockedShares) * scale
export type Flow = Record<Instrument, string>
interface Pool {
  cashAtoms: string
  netAtoms: string
  revision: number
}
interface FlowFrame {
  minute: number
  flows: Flow
}
export interface Head {
  pk: 'MARKET'
  sk: typeof MARKET_HEAD_SK
  pricingModel: typeof pricingModel
  version: number
  seq: number
  opened: number
  closesAt?: number
  last: number
  pools: Record<Instrument, Pool>
  margin?: MarginBook
  flowHistory: FlowFrame[]
  revisions: Record<MarketSymbol, number>
}
export interface Holding {
  atoms: string
  boughtAtoms: string
  soldAtoms: string
  costAtoms?: string
}
export interface Account {
  pk: typeof ACCOUNTS_PK
  sk: string
  nickname: string
  kind?: 'operator' | 'player'
  joined: number
  initial: number
  cash: number
  cashAtoms?: string
  benchmark: string
  count: number
  positions: Partial<Record<MarketSymbol, Holding>>
  marginPositions?: Record<string, MarginLot>
  marginHistory?: MarginFill[]
  marginVersion?: number
  marginRealized?: Partial<Record<Instrument, string>>
  recent: Fill[]
}
export const netFlows = (head: Head): Flow => stockMap((s) => head.pools[s].netAtoms)
const emptyFlows = stockMap(() => '0')
export function newHead(opened: number, closesAt?: number): Head {
  if (
    !Number.isFinite(opened) ||
    (closesAt !== undefined && (!Number.isFinite(closesAt) || closesAt <= opened))
  ) {
    throw new Error('Invalid market opening or closing time')
  }
  const increases = replayPositiveIncreases()
  const bases = basePricesAt(0)
  const pools = stockMap((s) => {
    // All outstanding shares (including the separately endowed operator) can
    // redeem. Cover the opening operator inventory and every positive historical
    // change on the maximum outstanding exposure. Repeated rallies are included.
    const liability = maxOperatorSales * bases[s] + (availableAtIssue[s] + maxOperatorSales) * increases[s]
    const cashAtoms = ceilDiv(liability * 105n, scale * 100n)
    return { cashAtoms: String(cashAtoms), netAtoms: '0', revision: 0 }
  })
  return {
    pk: 'MARKET',
    sk: MARKET_HEAD_SK,
    pricingModel,
    opened,
    last: opened,
    ...(closesAt === undefined ? {} : { closesAt }),
    version: 0,
    seq: 0,
    pools,
    flowHistory: [{ minute: 0, flows: emptyFlows }],
    revisions: Object.fromEntries(allSymbols.map((s) => [s, 0])) as Head['revisions'],
  }
}
export function effectiveTime(head: Head, now: number) {
  return Math.min(head.closesAt ?? Infinity, Math.max(head.last, now))
}
function clockMinute(head: Head, now: number) {
  return Math.max(0, Math.floor(effectiveTime(head, now) / 60) - Math.floor(head.opened / 60))
}
export function replayMinute(head: Head, now: number) {
  return Math.min(
    replayLength - 1,
    Math.max(0, Math.floor(Math.min(now, head.closesAt ?? Infinity) / 60) - Math.floor(head.opened / 60)),
  )
}
export function marketStatus(head: Head, now: number): MarketSnapshot['status'] {
  if (head.closesAt !== undefined && Math.max(now, head.last) >= head.closesAt) return 'closed'
  return now < head.opened ? 'waiting' : 'active'
}
export function requireOpen(head: Head, now: number) {
  if (marketStatus(head, now) !== 'active')
    throw new MarketError(409, 'market_closed', '現在は取引時間外です。')
}
export function quoteStep(head: Head, symbol: MarketSymbol, now: number) {
  const revision = head.revisions[symbol]
  const step = initialQuoteRevision + clockMinute(head, now) * revisionStride + revision
  if (revision >= revisionStride || !Number.isSafeInteger(step))
    throw new MarketError(503, 'market_busy', '見積りを更新できません。')
  return step
}
function addIndices(prices: Record<Instrument, bigint>): Record<MarketSymbol, bigint> {
  const result = { ...prices } as Record<MarketSymbol, bigint>
  for (const index of indexSymbols) {
    const { lot, legs } = baskets[index]
    result[index] = legs.reduce((sum, [s, unit]) => sum + prices[s] * unit, 0n) / lot
  }
  return result
}
export function levelsFromFlow(flows: Flow, minute: number) {
  const bases = basePricesAt(Math.max(0, Math.min(replayLength - 1, minute)))
  return addIndices(stockMap((s) => marginal(bases[s], depths[s], BigInt(flows[s]))))
}
export function levelsAt(head: Head, now: number) {
  return levelsFromFlow(netFlows(head), replayMinute(head, effectiveTime(head, now)))
}
export function validateOrder(payload: Record<string, unknown>): Order {
  const { symbol, side, amount, request_id } = payload
  if (
    typeof request_id !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(request_id)
  )
    throw new MarketError(400, 'invalid_order_id', '注文IDが不正です。')
  if (!isMarketSymbol(symbol))
    throw new MarketError(400, 'invalid_symbol', '取引できる銘柄を選んでください。')
  if (side !== 'buy' && side !== 'sell')
    throw new MarketError(400, 'invalid_side', '購入か売却を選択してください。')
  if (amount !== 100 && amount !== 300 && amount !== 500)
    throw new MarketError(400, 'invalid_amount', '金額は100・300・500から選んでください。')
  return { request_id: request_id.toLowerCase(), symbol, side, amount }
}
export const wallet = (account: Account) =>
  account.cashAtoms === undefined ? BigInt(account.cash) * scale : BigInt(account.cashAtoms)
const emptyHolding: Holding = { atoms: '0', boughtAtoms: '0', soldAtoms: '0' }
export function holdingCost(h: Holding): bigint | null {
  if (h.atoms === '0') return 0n
  if (h.costAtoms !== undefined) return BigInt(h.costAtoms)
  // Older accounts persisted lifetime purchases, which are exact until the first sale.
  return h.soldAtoms === '0' ? BigInt(h.boughtAtoms) : null
}

export function applySpotFill(h: Holding = emptyHolding, fill: Fill): Holding {
  const held = BigInt(h.atoms)
  const quantity = stockAtoms(fill.quantity)
  const settled = stockAtoms(fill.settled_amount)
  const buying = fill.side === 'buy'
  const remaining = held + (buying ? quantity : -quantity)
  const prior = holdingCost(h)
  let cost = prior
  if (remaining === 0n) cost = 0n
  else if (prior !== null) {
    // Allocate the original cost proportionally; sale proceeds are realized separately.
    cost = buying ? prior + settled : (prior * remaining + held / 2n) / held
  }
  return {
    atoms: String(remaining),
    boughtAtoms: String(BigInt(h.boughtAtoms) + (buying ? settled : 0n)),
    soldAtoms: String(BigInt(h.soldAtoms) + (buying ? 0n : settled)),
    ...(cost === null ? {} : { costAtoms: String(cost) }),
  }
}
function availableToSell(account: Account, symbol: MarketSymbol) {
  const held = BigInt(account.positions[symbol]?.atoms ?? '0')
  const unlocked = account.kind === 'operator' && isInstrument(symbol) ? held - locked : held
  return unlocked > 0n ? unlocked : 0n
}
function components(symbol: MarketSymbol): { lot: bigint; legs: readonly (readonly [Instrument, bigint])[] } {
  return isInstrument(symbol) ? { lot: 1n, legs: [[symbol, 1n]] } : baskets[symbol]
}
const liquidityError = () =>
  new MarketError(409, 'insufficient_liquidity', '市場の在庫または資金が不足しています。')
const holdingsError = () =>
  new MarketError(400, 'insufficient_holdings', '売却できる保有量が不足しています。')
const quantityError = () => new MarketError(409, 'invalid_quantity', 'この金額では取引できません。')
function priceOrder(
  head: Head,
  account: Account,
  order: Order,
  now: number,
  bases: Record<Instrument, bigint>,
) {
  const buying = order.side === 'buy'
  const budget = BigInt(order.amount) * scale
  const { lot, legs } = components(order.symbol)
  const source = legs.map(([symbol, perLot]) => ({
    symbol,
    perLot,
    base: bases[symbol],
    depth: depths[symbol],
    flow: BigInt(head.pools[symbol].netAtoms),
  }))
  function movement(n: bigint, buy = buying) {
    const signed = buy ? n : -n
    const movements = source.map(({ symbol, perLot, base, depth, flow }) => {
      const next = flow + signed * perLot
      return { symbol, next, amount: legSettlement(base, depth, flow, next) }
    })
    return { movements, settled: movements.reduce((sum, leg) => sum + leg.amount, 0n) }
  }
  let limit: bigint | undefined
  for (const { symbol, flow, perLot } of source) {
    const borrowed = BigInt(head.margin?.borrowed[symbol] ?? '0')
    const legLimit =
      (buying ? availableAtIssue[symbol] - flow - borrowed : flow + maxOperatorSales + borrowed) / perLot
    if (limit === undefined || legLimit < limit) limit = legLimit
  }
  let insufficient = liquidityError
  if (!buying) {
    const lotsHeld = availableToSell(account, order.symbol) / lot
    if (lotsHeld <= limit!) {
      limit = lotsHeld
      insufficient = holdingsError
    }
  }
  if (limit! <= 0n) throw insufficient()
  // When an owner already held stock, an atom of buy-side rounding could
  // otherwise redeem a tiny piece of an older position as well. An immediate
  // reversal of the same quote amount returns just the most recent purchase.
  const prior = account.recent[0]
  if (
    !buying &&
    prior?.side === 'buy' &&
    prior.symbol === order.symbol &&
    prior.amount === order.amount &&
    prior.step + 1 === quoteStep(head, order.symbol, now)
  ) {
    const atoms = stockAtoms(prior.quantity)
    const lots = atoms / lot
    if (lots <= limit!) {
      const reversal = movement(lots)
      if (reversal.settled > 0n && reversal.settled <= budget) return { ...reversal, atoms }
    }
  }
  // Find the greatest whole quantity whose conservative cash settlement fits
  // the requested amount. Refuse material partial fills at the inventory limit.
  let low = 0n,
    high = limit! + 1n
  while (low + 1n < high) {
    const middle = (low + high) / 2n
    if (movement(middle).settled <= budget) low = middle
    else high = middle
  }
  if (!low) throw quantityError()
  const result = movement(low)
  if (low === limit && result.settled < budget) {
    const extraLot = movement(1n, true).settled
    if (result.settled + extraLot + 2n * BigInt(legs.length) < budget) throw insufficient()
  }
  if (result.settled <= 0n) throw quantityError()
  return { ...result, atoms: low * lot }
}
export function calculate(head: Head, account: Account, order: Order, now: number) {
  requireOpen(head, now)
  if (account.kind === 'operator' && !isInstrument(order.symbol))
    throw new MarketError(400, 'invalid_symbol', '運営口座で取引できるのは個別銘柄です。')
  const minute = replayMinute(head, effectiveTime(head, now))
  const { settled, atoms, movements } = priceOrder(head, account, order, now, basePricesAt(minute))
  const buying = order.side === 'buy'
  const remaining = wallet(account) + (buying ? -settled : settled)
  if (remaining < 0n) throw new MarketError(400, 'insufficient_balance', 'HEWCoin残高が不足しています。')
  const pools = { ...head.pools }
  const volumes: Partial<Record<MarketSymbol, bigint>> = {}
  for (const { symbol, next, amount } of movements) {
    const old = head.pools[symbol]
    const cash = BigInt(old.cashAtoms) + (buying ? amount : -amount)
    if (cash < 0n) throw liquidityError()
    pools[symbol] = { netAtoms: String(next), cashAtoms: String(cash), revision: old.revision + 1 }
    volumes[symbol] = amount
    volumes.ALL_INDEX = (volumes.ALL_INDEX ?? 0n) + amount
    if (instruments[symbol].group === 'IT学部') volumes.IT_INDEX = (volumes.IT_INDEX ?? 0n) + amount
  }
  const before = levelsAt(head, now)
  const after = levelsFromFlow(
    stockMap((s) => pools[s].netAtoms),
    minute,
  )
  const quote: Quote = {
    ...order,
    settled_amount: fixed(settled),
    quantity: fixed(atoms),
    price: fixed((settled * scale) / atoms),
    step: quoteStep(head, order.symbol, now),
    spot_price: fixed(before[order.symbol]),
    spot_after: fixed(after[order.symbol]),
    balance_after: numeric(remaining),
  }
  return { quote, pools, atoms, settled, remaining, volumes, before, after }
}
export function execute(head: Head, account: Account, order: Order, step: unknown, now: number) {
  requireOpen(head, now)
  if (!Number.isSafeInteger(step) || Number(step) < 0)
    throw new MarketError(400, 'invalid_quote', '見積りを確認してください。')
  if (quoteStep(head, order.symbol, now) !== step)
    throw new MarketError(409, 'price_changed', '価格が更新されました。もう一度見積りを確認してください。')
  const { quote, pools, remaining, volumes, before, after } = calculate(
    head,
    account,
    order,
    now,
  )
  const time = Math.max(head.last, now)
  const fill: Fill = {
    ...order,
    settled_amount: quote.settled_amount,
    quantity: quote.quantity,
    price: quote.price,
    step: quote.step,
    executed_at: time,
  }
  const nextAccount: Account = {
    ...account,
    cash: quote.balance_after,
    cashAtoms: String(remaining),
    count: account.count + 1,
    positions: {
      ...account.positions,
      [order.symbol]: applySpotFill(account.positions[order.symbol], fill),
    },
    recent: [fill, ...account.recent].slice(0, 60),
  }
  return { ...advanceHead(head, pools, volumes, time), nextAccount, before, after, fill, volumes }
}
export function advanceHead(
  head: Head,
  pools: Head['pools'],
  volumes: Partial<Record<MarketSymbol, bigint>>,
  time: number,
) {
  const minute = clockMinute(head, time)
  const flowHistory = head.flowHistory.filter((f) => f.minute !== minute)
  flowHistory.push({ minute, flows: stockMap((s) => pools[s].netAtoms) })
  const nextHead: Head = {
    ...head,
    seq: head.seq + 1,
    version: head.version + 1,
    last: time,
    pools,
    flowHistory: flowHistory.slice(-61),
    revisions: { ...head.revisions },
  }
  const affected = allSymbols.filter((s) => volumes[s] !== undefined)
  for (const s of affected) nextHead.revisions[s]++
  return { nextHead, affected }
}
export function snapshot(head: Head, now: number): MarketSnapshot {
  const time = effectiveTime(head, now),
    current = clockMinute(head, now),
    minute = replayMinute(head, time)
  const status = marketStatus(head, now)
  const basePrices = addIndices(basePricesAt(minute))
  const history: Record<MarketSymbol, bigint>[] = []
  let flows = emptyFlows,
    next = 0
  for (let at = Math.max(0, current - 59); at <= current; at++) {
    while (next < head.flowHistory.length && head.flowHistory[next].minute <= at)
      flows = head.flowHistory[next++].flows
    history.push(levelsFromFlow(flows, at))
  }
  const prices = history.at(-1)!
  function row(symbol: MarketSymbol): MarketRow {
    return {
      symbol,
      ...(isInstrument(symbol) ? instruments[symbol] : indices[symbol]),
      price: fixed(prices[symbol]),
      base_price: fixed(basePrices[symbol]),
      impact_pct: returns(prices[symbol], basePrices[symbol]),
      history: history.map((frame) => fixed(frame[symbol])),
      start_change: returns(prices[symbol], opening(symbol)),
      change: returns(prices[symbol], history.at(-2)?.[symbol] ?? opening(symbol)),
      step: quoteStep(head, symbol, now),
    }
  }
  return {
    round_id: 'live',
    accepting: status === 'active',
    status,
    market_opened_at: head.opened,
    step: head.seq,
    replay_minute: minute,
    replay_source_time: replaySourceTime(minute),
    duration: head.closesAt === undefined ? null : head.closesAt - head.opened,
    interval: 60,
    ends_at: head.closesAt ?? null,
    remaining: head.closesAt === undefined ? null : Math.max(0, head.closesAt - time),
    elapsed: Math.max(0, time - head.opened),
    server_time: now,
    tokens: symbols.map(row),
    indices: indexSymbols.map(row),
  }
}
export function valuation(account: Account, head: Head, now: number) {
  const allocations = stockMap(() => [] as { key: string; shares: bigint }[])
  for (const symbol of allSymbols) {
    const held = BigInt(account.positions[symbol]?.atoms ?? '0')
    if (!held) continue
    const { lot, legs } = components(symbol)
    for (const [s, unit] of legs) allocations[s].push({ key: symbol, shares: (held / lot) * unit })
  }
  const margin = marginViews(head, account, now, allocations)
  const values = Object.fromEntries(allSymbols.map((s) => [s, margin.allocations[s] ?? 0n])) as Record<
    MarketSymbol,
    bigint
  >
  const invested = allSymbols.reduce((sum, s) => sum + values[s], 0n)
  type Details = Pick<Position, 'quantity' | 'available_quantity' | 'value' | 'profit' | 'bought' | 'sold'>
  const positions = Object.fromEntries(
    allSymbols.map((s) => {
      const h = account.positions[s] ?? emptyHolding
      return [
        s,
        {
          quantity: fixed(BigInt(h.atoms)),
          available_quantity: fixed(availableToSell(account, s)),
          value: fixed(values[s]),
          bought: numeric(BigInt(h.boughtAtoms)),
          sold: numeric(BigInt(h.soldAtoms)),
          profit: fixed(values[s] + BigInt(h.soldAtoms) - BigInt(h.boughtAtoms)),
        },
      ]
    }),
  ) as Record<MarketSymbol, Details>
  const total = invested + wallet(account) + margin.equity,
    initial = BigInt(account.initial) * scale
  const coinProfits = Object.fromEntries(
    allSymbols.map((s) => [
      s,
      fixed(
        values[s] +
          BigInt(account.positions[s]?.soldAtoms ?? '0') -
          BigInt(account.positions[s]?.boughtAtoms ?? '0') +
          (isInstrument(s) ? (margin.profits[s] ?? 0n) : 0n),
      ),
    ]),
  ) as Record<MarketSymbol, string>
  return {
    invested,
    total,
    positions,
    margin,
    coinProfits,
    profit: fixed(total - initial),
    pct: returns(total, initial),
  }
}
export function markedValuation(account: Account, prices: Record<MarketSymbol, bigint>) {
  const positionValue = (symbol: MarketSymbol) =>
    (prices[symbol] * BigInt(account.positions[symbol]?.atoms ?? '0')) / scale
  const spot = allSymbols.reduce((sum, symbol) => sum + positionValue(symbol), 0n)
  const marginEquity = Object.values(account.marginPositions ?? {}).reduce(
    (sum, lot) => sum + markedMarginEquity(lot, prices[lot.symbol]),
    0n,
  )
  const cash = wallet(account)
  const total = cash + spot + marginEquity
  const initial = BigInt(account.initial) * scale
  return {
    cash,
    positionValue,
    spot,
    marginEquity,
    total,
    profit: total - initial,
    pct: returns(total, initial),
  }
}
export function portfolio(head: Head, account: Account, now: number): Portfolio {
  const market = snapshot(head, now),
    v = valuation(account, head, now)
  const prices = levelsAt(head, now)
  const marked = markedValuation(account, prices)
  function position(row: MarketRow): Position {
    const holding = account.positions[row.symbol] ?? emptyHolding
    const quantity = BigInt(holding.atoms)
    const mark = marked.positionValue(row.symbol)
    const cost = quantity ? holdingCost(holding) : null
    return {
      ...row,
      ...v.positions[row.symbol],
      change_amount: fixed(prices[row.symbol] - opening(row.symbol)),
      average_cost: cost === null ? null : fixed((cost * scale) / quantity),
      unrealized_profit: cost === null ? null : fixed(mark - cost),
      unrealized_return_pct: cost ? returns(mark, cost) : null,
    }
  }
  return {
    ...market,
    tokens: market.tokens.map(position),
    indices: market.indices.map(position),
    player_id: account.sk,
    entry_id: account.sk,
    nickname: account.nickname,
    joined_at: account.joined,
    balance: numeric(marked.cash),
    initial_balance: account.initial,
    mark_total: fixed(marked.total),
    mark_profit: fixed(marked.profit),
    mark_return_pct: marked.pct,
    mark_spot_value: fixed(marked.spot),
    mark_margin_equity: fixed(marked.marginEquity),
    token_value: fixed(v.invested),
    total: fixed(v.total),
    profit: v.profit,
    return_pct: v.pct,
    benchmark_return_pct: returns(prices.ALL_INDEX, BigInt(account.benchmark)),
    margin_positions: v.margin.positions,
    margin_history: account.marginHistory ?? [],
    margin_collateral: fixed(v.margin.collateral),
    margin_equity: fixed(v.margin.equity),
    margin_unrealized_pnl: fixed(v.margin.equity - v.margin.collateral),
    trade_count: account.count,
    trades: account.recent,
  }
}
