import {
  instruments,
  isInstrument,
  symbols,
  type Instrument,
  type MarketSymbol,
} from '../../../shared/market'
import type {
  MarginDirection,
  MarginFill,
  MarginOrder,
  MarginPosition,
  MarginQuote,
  MarginReason,
} from '../../../shared/margin'
import {
  advanceHead,
  availableAtIssue,
  depths,
  effectiveTime,
  fixed,
  levelsAt,
  marketStatus,
  MarketError,
  maxOperatorSales,
  quoteStep,
  replayMinute,
  requireOpen,
  wallet,
  type Account,
  type Flow,
  type Head,
} from './engine'
import { ceilDiv, creditSettlement, legSettlement, settlementFraction, marginal, scale } from './curve'
import { basePricesAt, replayLength } from './replay'

// Separate committed simulation capital: recoverable advances and non-recourse loss insurance.
export const initialFinanceCash = 100_000n * scale
export const initialRiskCash = 100_000n * scale
const maxLots = 8
const positive = (n: bigint) => (n > 0n ? n : 0n)
export interface MarginBook {
  riskCashAtoms: string
  riskReservedAtoms: string
  financeCashAtoms: string
  borrowed: Partial<Record<Instrument, string>>
}
export interface MarginLot {
  id: string
  symbol: Instrument
  direction: MarginDirection
  leverage: 1 | 2
  collateralAtoms: string
  quantityAtoms: string
  entryAtoms: string
  financeAtoms: string
  riskAtoms: string
  opened: number
}
interface Slice {
  key: string
  shares: bigint
}
const uuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value)
function reject(code: string, msg: string): never {
  throw new MarketError(409, code, msg)
}
export function validateMarginOrder(payload: Record<string, unknown>): MarginOrder {
  const { request_id, action, position_id, symbol, direction, collateral, leverage } = payload
  if (!uuid(request_id)) throw new MarketError(400, 'invalid_order_id', '注文IDが不正です。')
  const id = request_id.toLowerCase()
  if (action === 'close_all') return { request_id: id, action }
  if (action === 'close' && uuid(position_id))
    return { request_id: id, action, position_id: position_id.toLowerCase() }
  if (
    action === 'open' &&
    isInstrument(symbol) &&
    (direction === 'long' || direction === 'short') &&
    (collateral === 100 || collateral === 300 || collateral === 500) &&
    (leverage === 1 || leverage === 2)
  ) {
    return { request_id: id, action, symbol, direction, collateral, leverage }
  }
  throw new MarketError(400, 'invalid_margin_order', '信用注文の入力内容を確認してください。')
}
export function requireMarginOpeningAvailable(order: MarginOrder) {
  if (order.action === 'open' && order.direction === 'short') {
    reject('short_disabled', '現在、信用売りの新規注文は受け付けていません。')
  }
}
let historicalLows: Record<Instrument, bigint> | undefined
function minimumBase(s: Instrument) {
  if (!historicalLows) {
    const lows = { ...basePricesAt(0) }
    for (let i = 1; i < replayLength; i++) {
      const prices = basePricesAt(i)
      for (const symbol of symbols) if (prices[symbol] < lows[symbol]) lows[symbol] = prices[symbol]
    }
    historicalLows = lows
  }
  return historicalLows[s]
}
function fundedHead(head: Head): Head & { margin: MarginBook } {
  if (head.margin) return { ...head, margin: { ...head.margin, borrowed: { ...head.margin.borrowed } } }
  return {
    ...head,
    margin: {
      riskCashAtoms: String(initialRiskCash),
      riskReservedAtoms: '0',
      financeCashAtoms: String(initialFinanceCash),
      borrowed: {},
    },
  }
}
function exposureCash(lot: MarginLot, settlement: bigint) {
  const change =
    lot.direction === 'long' ? settlement - BigInt(lot.entryAtoms) : BigInt(lot.entryAtoms) - settlement
  return BigInt(lot.collateralAtoms) + change
}
export function markedMarginEquity(lot: MarginLot, price: bigint) {
  const notional = (price * BigInt(lot.quantityAtoms)) / scale
  return positive(exposureCash(lot, notional))
}
function settlementAt(
  lot: MarginLot,
  head: Head,
  base: bigint,
  flow = BigInt(head.pools[lot.symbol].netAtoms),
) {
  const qty = BigInt(lot.quantityAtoms)
  return creditSettlement(base, depths[lot.symbol], flow, lot.direction === 'long' ? flow - qty : flow + qty)
}
// Compare the integral before cash-atom rounding: this monotone quantity
// retains the precise loss threshold, including between two adjacent cash atoms.
function riskEquity(lot: MarginLot, base: bigint, flow: bigint) {
  const quantity = BigInt(lot.quantityAtoms),
    long = lot.direction === 'long'
  const { numerator, denominator } = settlementFraction(
    base,
    depths[lot.symbol],
    flow,
    long ? flow - quantity : flow + quantity,
  )
  const cash = BigInt(lot.collateralAtoms) + (long ? -BigInt(lot.entryAtoms) : BigInt(lot.entryAtoms))
  return { n: cash * denominator - numerator, d: denominator }
}
function positionView(lot: MarginLot, head: Head, base: bigint, allocation?: bigint): MarginPosition {
  const qty = BigInt(lot.quantityAtoms),
    col = BigInt(lot.collateralAtoms),
    exit = settlementAt(lot, head, base)
  const raw = exposureCash(lot, exit),
    equity = positive(raw)
  const risk = riskEquity(lot, base, BigInt(head.pools[lot.symbol].netAtoms))
  return {
    position_id: lot.id,
    symbol: lot.symbol,
    direction: lot.direction,
    leverage: lot.leverage,
    quantity: fixed(qty),
    collateral: fixed(col),
    notional: fixed(BigInt(lot.entryAtoms)),
    entry_price: fixed((BigInt(lot.entryAtoms) * scale) / qty),
    current_price: fixed(marginal(base, depths[lot.symbol], BigInt(head.pools[lot.symbol].netAtoms))),
    borrowed_cash: fixed(BigInt(lot.financeAtoms)),
    frozen_proceeds: fixed(lot.direction === 'short' ? BigInt(lot.entryAtoms) : 0n),
    equity: fixed(equity),
    unrealized_pnl: fixed(equity - col),
    liquidation_equity: fixed(positive(exposureCash(lot, allocation ?? exit))),
    risk_ratio: fixed((positive(risk.n) * 100n * scale) / (col * risk.d)),
    risk_status: risk.n * 5n <= col * risk.d ? 'liquidation' : 'normal',
    opened_at: lot.opened,
  }
}
export interface ObservedFlows {
  low: Flow
  high: Flow
}
function breached(p: MarginLot, h: Head, base: bigint, observed?: ObservedFlows) {
  const current = BigInt(h.pools[p.symbol].netAtoms)
  const edge = observed ? BigInt((p.direction === 'long' ? observed.low : observed.high)[p.symbol]) : current
  const worst = p.direction === 'long' ? (current < edge ? current : edge) : current > edge ? current : edge
  const risk = riskEquity(p, base, worst)
  return risk.n * 5n <= BigInt(p.collateralAtoms) * risk.d
}
export function breachedPositions(
  head: Head,
  account: Account,
  now: number,
  observed?: ObservedFlows,
): string[] {
  const bases = basePricesAt(replayMinute(head, now))
  return Object.values(account.marginPositions ?? {})
    .filter((p) => breached(p, head, bases[p.symbol], observed))
    .map((p) => p.id)
    .sort()
}
function splitCash(total: bigint, slices: Slice[], result: Record<string, bigint>) {
  const quantity = slices.reduce((n, h) => n + h.shares, 0n)
  if (!quantity) return
  let allocated = 0n
  const residual = slices
    .map((h) => {
      const product = total * h.shares
      const part = product / quantity
      result[h.key] = (result[h.key] ?? 0n) + part
      allocated += part
      return { key: h.key, r: product % quantity }
    })
    .sort((a, b) => (a.r === b.r ? 0 : a.r > b.r ? -1 : 1))
  for (let i = 0; i < Number(total - allocated); i++) result[residual[i].key]++
}
export function marginViews(
  head: Head,
  account: Account,
  now: number,
  allocations: Record<Instrument, Slice[]>,
) {
  const bases = basePricesAt(replayMinute(head, effectiveTime(head, now))),
    lots = Object.values(account.marginPositions ?? {})
  const credits: Record<string, bigint> = {},
    debits: Record<string, bigint> = {}
  for (const s of symbols) {
    const longs = [...allocations[s]],
      shorts: Slice[] = []
    for (const p of lots)
      if (p.symbol === s)
        (p.direction === 'long' ? longs : shorts).push({ key: p.id, shares: BigInt(p.quantityAtoms) })
    const longQty = longs.reduce((v, h) => v + h.shares, 0n),
      shortQty = shorts.reduce((v, h) => v + h.shares, 0n)
    if (!longQty && !shortQty) continue
    const net = longQty - shortQty,
      flow = BigInt(head.pools[s].netAtoms)
    const { numerator, denominator } = settlementFraction(bases[s], depths[s], flow, flow - net)
    // Clear reversible credit first and conservative cash equities last. The latter
    // reserve endpoint is unchanged by the owner's own new credit trades.
    const spotQty = allocations[s].reduce((n, h) => n + h.shares, 0n)
    const creditNet = net - spotQty
    const pivot = flow - creditNet
    const creditCash = creditSettlement(bases[s], depths[s], flow, pivot)
    const cash =
      (creditNet >= 0n ? creditCash : -creditCash) + legSettlement(bases[s], depths[s], pivot, flow - net)
    // At one fair volume-weighted liquidation price, cross opposing exposures,
    // then trade only the net with the maker. Both groups' totals differ by
    // exactly the cash received/paid for the net quantity.
    let longValue: bigint, shortCost: bigint
    if (net > 0n) {
      shortCost = ceilDiv(-numerator * shortQty, denominator * net)
      longValue = cash + shortCost
    } else if (net < 0n) {
      longValue = (numerator * longQty) / (denominator * -net)
      shortCost = longValue - cash
    } else {
      shortCost = (marginal(bases[s], depths[s], flow) * shortQty) / scale
      longValue = shortCost + cash
    }
    splitCash(longValue, longs, credits)
    splitCash(shortCost, shorts, debits)
  }
  let collateral = 0n,
    equity = 0n
  const profits: Partial<Record<Instrument, bigint>> = {}
  const positions = lots.map((p) => {
    const allocated = (p.direction === 'long' ? credits : debits)[p.id] ?? 0n
    const value = positive(exposureCash(p, allocated)),
      col = BigInt(p.collateralAtoms)
    collateral += col
    equity += value
    profits[p.symbol] = (profits[p.symbol] ?? 0n) + value - col
    return positionView(p, head, bases[p.symbol], allocated)
  })
  for (const s of symbols) profits[s] = (profits[s] ?? 0n) + BigInt(account.marginRealized?.[s] ?? '0')
  return { allocations: credits, positions, collateral, equity, profits }
}

function sizeOpening(head: Head, order: Extract<MarginOrder, { action: 'open' }>, base: bigint) {
  const s = order.symbol,
    flow = BigInt(head.pools[s].netAtoms)
  const borrowed = BigInt(head.margin!.borrowed[s] ?? '0')
  const limit = availableAtIssue[s] - flow - borrowed
  const error = () => reject('insufficient_liquidity', '取引に必要な株数が不足しています。')
  if (limit <= 0n) error()
  const notional = BigInt(order.collateral * order.leverage) * scale
  const at = (qty: bigint) => creditSettlement(base, depths[s], flow, flow + qty)
  if (at(limit + 1n) < notional) error()
  let low = 0n,
    high = limit + 1n
  while (low + 1n < high) {
    const mid = (low + high) / 2n
    if (at(mid) <= notional) low = mid
    else high = mid
  }
  if (!low || !at(low)) reject('invalid_quantity', 'この金額では取引できません。')
  return { qty: low, entry: at(low) }
}
function lossAllowance(s: Instrument, qty: bigint, col: bigint, entry: bigint) {
  const leastSale = (minimumBase(s) * 95n * qty) / (100n * scale)
  return positive(entry - col - leastSale)
}
function moveMarket(
  head: Head & { margin: MarginBook },
  s: Instrument,
  qty: bigint,
  buy: boolean,
  amount: bigint,
  time: number,
) {
  const old = head.pools[s],
    flow = BigInt(old.netAtoms) + (buy ? qty : -qty)
  const borrowed = BigInt(head.margin.borrowed[s] ?? '0')
  const cash = BigInt(old.cashAtoms) + (buy ? amount : -amount)
  if (cash < 0n || flow > availableAtIssue[s] - borrowed || flow < -maxOperatorSales - borrowed)
    reject('insufficient_liquidity', '市場の在庫または資金が不足しています。')
  const pools = {
    ...head.pools,
    [s]: { ...old, netAtoms: String(flow), cashAtoms: String(cash), revision: old.revision + 1 },
  }
  const volumes: Partial<Record<MarketSymbol, bigint>> = { [s]: amount, ALL_INDEX: amount }
  if (instruments[s].group === 'IT学部') volumes.IT_INDEX = amount
  const before = levelsAt(head, time),
    result = advanceHead(head, pools, volumes, time)
  return { ...result, symbol: s, before, after: levelsAt(result.nextHead, time), volumes, time }
}
export type MarginLeg = ReturnType<typeof moveMarket>
function targets(account: Account, order: MarginOrder) {
  const lots = account.marginPositions ?? {}
  if (order.action === 'open') return []
  const result =
    order.action === 'close'
      ? [lots[order.position_id]].filter(Boolean)
      : Object.values(lots).sort((a, b) => a.id.localeCompare(b.id))
  if (!result.length) reject('margin_position_missing', '決済できる建玉がありません。')
  return result
}
function marginStep(head: Head, account: Account, order: MarginOrder, now: number, closing: MarginLot[]) {
  const involved =
    order.action === 'open' ? [order.symbol] : [...new Set(closing.map((p) => p.symbol))].sort()
  return [
    account.count,
    account.marginVersion ?? 0,
    ...involved.map((s) => s + '=' + quoteStep(head, s, now)),
  ].join('/')
}
function simulate(
  head: Head,
  owner: Account,
  order: MarginOrder,
  now: number,
  reason: MarginReason,
  expectedStep?: unknown,
  observed?: ObservedFlows,
) {
  requireMarginOpeningAvailable(order)
  if (owner.kind === 'operator') reject('invalid_margin_account', '運営口座では信用取引を利用できません。')
  if (reason === 'manual') requireOpen(head, now)
  if (reason !== 'manual' && order.action === 'open')
    reject('invalid_margin_order', '決済注文を確認してください。')
  if (reason === 'exhibition' && marketStatus(head, now) !== 'closed')
    reject('market_open', '取引期間中です。')
  if (order.action === 'open' && owner.marginPositions?.[order.request_id])
    reject('order_conflict', '注文IDはすでに使われています。')
  const closing = targets(owner, order)
  const step = marginStep(head, owner, order, now, closing)
  if (reason === 'manual' && expectedStep !== undefined && step !== expectedStep)
    reject('price_changed', '見積りを更新してください。')
  const time = reason === 'exhibition' ? (head.closesAt ?? now) : Math.max(head.last, now)
  const bases = basePricesAt(replayMinute(head, time))
  const nextAccount: Account = {
    ...owner,
    marginPositions: { ...owner.marginPositions },
    marginRealized: { ...owner.marginRealized },
    marginVersion: (owner.marginVersion ?? 0) + 1,
  }
  let nextHead = head
  const fills: MarginFill[] = [],
    legs: MarginLeg[] = [],
    positions: MarginPosition[] = []
  let notional = 0n,
    collateral = 0n,
    cash = wallet(owner)
  const pending = order.action === 'open' ? [undefined] : closing
  for (const existing of pending) {
    const h = fundedHead(nextHead),
      book = h.margin
    let p: MarginLot,
      settled: bigint,
      refund = 0n,
      pnl = 0n,
      buy: boolean
    if (order.action === 'open') {
      if (Object.keys(nextAccount.marginPositions!).length >= maxLots)
        reject('margin_position_limit', '同時に保有できる建玉は8件までです。')
      const col = BigInt(order.collateral) * scale
      if (cash < col) reject('insufficient_balance', '必要な保証金が不足しています。')
      const { qty, entry } = sizeOpening(h, order, bases[order.symbol])
      const finance = positive(entry - col)
      const risk = lossAllowance(order.symbol, qty, col, entry)
      if (finance > BigInt(book.financeCashAtoms))
        reject('insufficient_financing', '貸付資金が不足しています。')
      if (risk + BigInt(book.riskReservedAtoms) > BigInt(book.riskCashAtoms))
        reject('insufficient_risk_reserve', '保証枠が不足しています。')
      book.financeCashAtoms = String(BigInt(book.financeCashAtoms) - finance)
      book.riskReservedAtoms = String(BigInt(book.riskReservedAtoms) + risk)
      p = {
        id: order.request_id,
        symbol: order.symbol,
        direction: 'long',
        leverage: order.leverage,
        opened: time,
        quantityAtoms: String(qty),
        entryAtoms: String(entry),
        collateralAtoms: String(col),
        financeAtoms: String(finance),
        riskAtoms: String(risk),
      }
      settled = entry
      buy = true
      cash -= col
      nextAccount.marginPositions![p.id] = p
    } else {
      p = existing!
      const col = BigInt(p.collateralAtoms),
        long = p.direction === 'long'
      settled = settlementAt(p, h, bases[p.symbol])
      const raw = exposureCash(p, settled),
        insurance = positive(-raw)
      if (reason === 'forced' && !breached(p, h, bases[p.symbol], observed))
        reject('margin_not_breached', '強制決済の基準に達していません。')
      if (insurance > BigInt(p.riskAtoms) || insurance > BigInt(book.riskCashAtoms))
        throw Error('Unfunded margin settlement')
      refund = positive(raw)
      pnl = refund - col
      cash += refund
      buy = !long
      book.riskReservedAtoms = String(BigInt(book.riskReservedAtoms) - BigInt(p.riskAtoms))
      book.riskCashAtoms = String(BigInt(book.riskCashAtoms) - insurance)
      book.financeCashAtoms = String(BigInt(book.financeCashAtoms) + BigInt(p.financeAtoms))
      if (!long)
        book.borrowed[p.symbol] = String(BigInt(book.borrowed[p.symbol] ?? '0') - BigInt(p.quantityAtoms))
      positions.push(positionView(p, h, bases[p.symbol]))
      delete nextAccount.marginPositions![p.id]
      nextAccount.marginRealized![p.symbol] = String(
        BigInt(nextAccount.marginRealized![p.symbol] ?? '0') + pnl,
      )
    }
    const leg = moveMarket(h, p.symbol, BigInt(p.quantityAtoms), buy, settled, time)
    nextHead = leg.nextHead
    legs.push(leg)
    if (order.action === 'open') positions.push(positionView(p, nextHead, bases[p.symbol]))
    fills.push({
      request_id: order.request_id,
      position_id: p.id,
      symbol: p.symbol,
      action: order.action === 'open' ? 'open' : 'close',
      direction: p.direction,
      leverage: p.leverage,
      collateral: fixed(BigInt(p.collateralAtoms)),
      quantity: fixed(BigInt(p.quantityAtoms)),
      price: fixed((settled * scale) / BigInt(p.quantityAtoms)),
      settled_amount: fixed(settled),
      realized_pnl: fixed(pnl),
      returned_collateral: fixed(refund),
      reason,
      executed_at: time,
    })
    collateral += BigInt(p.collateralAtoms)
    notional += settled
  }
  nextAccount.cashAtoms = String(cash)
  nextAccount.cash = Number(fixed(cash))
  nextAccount.count += fills.length
  nextAccount.marginHistory = [...fills]
    .reverse()
    .concat(owner.marginHistory ?? [])
    .slice(0, 60)
  const quote: MarginQuote = {
    action: order.action,
    request_id: order.request_id,
    step,
    balance_after: nextAccount.cash,
    positions,
    fills,
    notional: fixed(notional),
    collateral: fixed(collateral),
  }
  return { nextAccount, nextHead, quote, legs, fills }
}
export const calculateMargin = (head: Head, account: Account, order: MarginOrder, now: number): MarginQuote =>
  simulate(head, account, order, now, 'manual').quote
export function executeMargin(
  head: Head,
  account: Account,
  order: MarginOrder,
  step: unknown,
  now: number,
  reason: MarginReason = 'manual',
  observed?: ObservedFlows,
) {
  requireMarginOpeningAvailable(order)
  if (reason === 'manual' && typeof step !== 'string') reject('invalid_quote', '見積りを確認してください。')
  return simulate(head, account, order, now, reason, step, observed)
}
