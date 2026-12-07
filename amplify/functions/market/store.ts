import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import {
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactGetCommand,
  TransactWriteCommand,
  type DynamoDBDocumentClient,
  type TransactWriteCommandInput,
} from '@aws-sdk/lib-dynamodb'
import {
  symbols,
  type Instrument,
  type Candle,
  type MarketSymbol,
  type Rank,
  type Fill,
} from '../../../shared/market'
import {
  ACCOUNTS_PK,
  MARKET_HEAD_SK,
  allSymbols,
  applySpotFill,
  type Account,
  type Head,
  calculate,
  execute,
  fixed,
  holdingCost,
  levelsAt,
  levelsFromFlow,
  netFlows,
  replayMinute,
  quoteStep,
  markedValuation,
  MarketError,
  marketStatus,
  pricingModel,
  portfolio,
  snapshot,
  validateOrder,
  valuation,
} from './engine'

import { openingTreasury, operatorId } from './treasury'
import { stockAtoms } from './curve'
import { breachedPositions, calculateMargin, executeMargin, requireMarginOpeningAvailable, validateMarginOrder } from './margin'
import type { MarginFill, MarginOrder } from '../../../shared/margin'
import {
  firstBreach,
  flowExtremes,
  observedAt,
  marginMembers,
  riskDue,
  scanEnd,
  scanTimes,
  type Breach,
  type RiskHead,
  type RiskWork,
} from './risk'

type Flows = Record<Instrument, string>
const zeroFlows = Object.fromEntries(symbols.map((s) => [s, '0'])) as Flows

type Key = { pk: string; sk: string }
type Write = NonNullable<TransactWriteCommandInput['TransactItems']>[number]
type Row = Record<string, any>
interface MarketLeg {
  time: number
  before: Record<MarketSymbol, bigint>
  after: Record<MarketSymbol, bigint>
  affected: MarketSymbol[]
  volumes: Partial<Record<MarketSymbol, bigint>>
  nextHead: Head
}
const receiptKeyFor = (id: string, request: string) => ({ pk: 'PLAYER#ISSUE3#' + id, sk: 'ORDER#' + request })
const fillsKey = (id: string, seq: number) => ({ pk: 'PLAYER#ISSUE3#' + id, sk: 'FILL#' + pad(seq) })
const hasCredit = (account: Account) => Object.keys(account.marginPositions ?? {}).length > 0
const differentOrder = () => new MarketError(409, 'order_conflict', '同じ注文IDに別の注文は指定できません。')
function retryWrite(e: unknown) {
  return conflict(e) || (e as Error).name === 'TimeoutError' || !!(e as { $retryable?: unknown }).$retryable
}
type Bar = Key & {
  time: number
  open: string
  high: string
  low: string
  close: string
  volumeAtoms: string
  flows: Flows
}
const marketKey = { pk: 'MARKET', sk: MARKET_HEAD_SK }
const accountKey = (id: string) => ({ pk: ACCOUNTS_PK, sk: id })
const pad = (n: number) => String(n).padStart(16, '0')
const series = (s: MarketSymbol) => 'SERIES#ISSUE3#' + s
const minuteKey = (s: MarketSymbol, time: number) => ({ pk: series(s), sk: 'MIN#' + pad(time) })
const max = (a: bigint, b: bigint) => (a > b ? a : b)
const min = (a: bigint, b: bigint) => (a < b ? a : b)
// Refuse legacy records before using their old reserves, candles, accounts or cached rankings.
function checkModel(row: Row | undefined) {
  if (row?.pk === 'MARKET' && row.sk === MARKET_HEAD_SK && row.pricingModel !== pricingModel) {
    throw new MarketError(
      503,
      'incompatible_market',
      'この市場の価格設定は現在のバージョンと互換性がありません。',
    )
  }
  return row
}
function busy() {
  return new MarketError(503, 'market_busy', '市場を更新中です。もう一度お試しください。')
}
function requireHead(item?: Row) {
  if (!item) throw busy()
  return item as RiskHead
}
function requireSettledAtClose(head: RiskHead, now: number) {
  if (marketStatus(head, now) === 'closed' && head.risk?.accounts)
    throw new MarketError(503, 'market_settling', '信用建玉の最終決済中です。')
}
function missing() {
  return new MarketError(404, 'not_joined', 'ニックネームを登録してください。')
}
function conflict(e: unknown) {
  const err = e as { name?: string; CancellationReasons?: { Code?: string }[] }
  if (err.name === 'TransactionConflictException' || err.name === 'TransactionInProgressException')
    return true
  if (err.name !== 'TransactionCanceledException') return false
  return (
    !err.CancellationReasons ||
    err.CancellationReasons.every(
      (r) =>
        !r.Code ||
        [
          'None',
          'ConditionalCheckFailed',
          'TransactionConflict',
          'ThrottlingError',
          'ProvisionedThroughputExceeded',
        ].includes(r.Code),
    )
  )
}
const backoff = (attempt: number) =>
  new Promise((r) => setTimeout(r, Math.random() * Math.min(150, 4 * 2 ** attempt)))
interface Ranked extends Rank {
  coin_profits: Record<MarketSymbol, string>
}
const rankCache = new Map<
  string,
  {
    rankings: Ranked[]
    as_of: number
    version: number
    minute: number
    status: 'waiting' | 'active' | 'closed'
    ends_at: number | null
  }
>()

export class DynamoMarket {
  // Each store is tied to one table. Cache only expensive, verified legacy
  // replays while a player views their portfolio without placing another order.
  private readonly legacyCosts = new Map<string, { count: number; positions: Account['positions'] }>()
  constructor(
    private db: DynamoDBDocumentClient,
    private table: string,
    private clock?: () => number,
    private invokeRisk?: (now: number) => Promise<void>,
  ) {}
  private async get(key: Key) {
    const reply = await this.db.send(
      new GetCommand({ TableName: this.table, Key: key, ConsistentRead: true }),
    )
    return checkModel(reply.Item)
  }
  private async read(keys: Key[]) {
    for (let i = 0; i < 8; i++) {
      try {
        const reply = await this.db.send(
          new TransactGetCommand({
            TransactItems: keys.map((Key) => ({ Get: { TableName: this.table, Key } })),
          }),
        )
        return reply.Responses!.map((row) => checkModel(row.Item))
      } catch (e) {
        if (!conflict(e)) throw e
        await backoff(i)
      }
    }
    throw busy()
  }
  private put(item: Row, condition?: string, values?: Record<string, number>): Write {
    return {
      Put: {
        TableName: this.table,
        Item: item,
        ConditionExpression: condition,
        ExpressionAttributeValues: values,
      },
    }
  }
  private headWrite(head: RiskHead, prior: Head): Write {
    return {
      Put: {
        TableName: this.table,
        Item: head,
        ConditionExpression: '#version = :expected AND pricingModel = :model',
        ExpressionAttributeNames: { '#version': 'version' },
        ExpressionAttributeValues: { ':expected': prior.version, ':model': pricingModel },
      },
    }
  }
  private async commit(writes: Write[]) {
    await this.db.send(new TransactWriteCommand({ TransactItems: writes }))
  }
  private async range(pk: string, low?: string, high?: string, desc = false, limit?: number): Promise<Row[]> {
    const result: Row[] = []
    let cursor: Record<string, any> | undefined
    do {
      const page = await this.db.send(
        new QueryCommand({
          TableName: this.table,
          KeyConditionExpression: low === undefined ? 'pk=:p' : 'pk=:p AND sk BETWEEN :a AND :b',
          ExpressionAttributeValues: low === undefined ? { ':p': pk } : { ':p': pk, ':a': low, ':b': high },
          ConsistentRead: true,
          ScanIndexForward: !desc,
          ExclusiveStartKey: cursor,
          Limit: limit === undefined ? undefined : limit - result.length,
        }),
      )
      result.push(...(page.Items ?? []))
      cursor = page.LastEvaluatedKey
    } while (cursor && (limit === undefined || result.length < limit))
    return result
  }
  private accountWrite(next: Account, prior: Account): Write {
    return {
      Put: {
        TableName: this.table,
        Item: next,
        ConditionExpression: '#count = :expected',
        ExpressionAttributeNames: { '#count': 'count' },
        ExpressionAttributeValues: { ':expected': prior.count },
      },
    }
  }
  private async withHoldingCosts(head: Head, account: Account): Promise<Account> {
    const missing = allSymbols.filter((s) => {
      const h = account.positions[s]
      return h && holdingCost(h) === null
    })
    if (!missing.length) return account
    // Recent spot fills are newest first and capped at 60. Pin a longer ledger
    // read to the market sequence from the same transactional account snapshot.
    const needsLedger = account.recent.length === 60 && account.count > account.recent.length
    const cached = this.legacyCosts.get(account.sk)
    if (needsLedger && cached?.count === account.count)
      return { ...account, positions: cached.positions }
    const fills: Fill[] = needsLedger
      ? (await this.range(fillsKey(account.sk, 0).pk, 'FILL#', fillsKey(account.sk, head.seq).sk))
          .filter((row) => row.kind !== 'margin')
          .map((row) => row.fill as Fill)
      : [...account.recent].reverse()
    const openingPositions = account.kind === 'operator' ? openingTreasury(head.opened).positions : {}
    const positions = { ...account.positions }
    for (const symbol of missing) {
      let rebuilt = openingPositions[symbol]
      for (const fill of fills) {
        if (fill.symbol !== symbol) continue
        if (fill.side === 'sell' && stockAtoms(fill.quantity) > BigInt(rebuilt?.atoms ?? 0)) {
          rebuilt = undefined
          break
        }
        rebuilt = applySpotFill(rebuilt, fill)
      }
      const h = positions[symbol]!
      // An incomplete legacy ledger cannot supply a reliable acquisition cost.
      if (
        rebuilt?.costAtoms !== undefined &&
        rebuilt.atoms === h.atoms &&
        rebuilt.boughtAtoms === h.boughtAtoms &&
        rebuilt.soldAtoms === h.soldAtoms
      ) {
        positions[symbol] = { ...h, costAtoms: rebuilt.costAtoms }
      }
    }
    if (needsLedger && missing.every((symbol) => positions[symbol]!.costAtoms !== undefined)) {
      if (this.legacyCosts.size >= 64) this.legacyCosts.delete(this.legacyCosts.keys().next().value!)
      this.legacyCosts.set(account.sk, { count: account.count, positions })
    }
    return { ...account, positions }
  }

  private riskAfterTrade(
    head: RiskHead,
    next: RiskHead,
    account: Account,
    updated: Account,
    at: number,
    earlier: Flows[] = [],
  ) {
    const accounts = (head.risk?.accounts ?? 0) + Number(hasCredit(updated)) - Number(hasCredit(account))
    if (accounts) {
      const observed = flowExtremes([...earlier, netFlows(next)])
      next.risk = { accounts, through: at, dirty: true, ...(observed ? { observed } : {}) }
    } else delete next.risk
    return next
  }

  private memberWrites(prior: Account, next: Account): Write[] {
    if (hasCredit(prior) === hasCredit(next)) return []
    const key = { pk: marginMembers, sk: next.sk }
    return hasCredit(next)
      ? [this.put(key, 'attribute_not_exists(pk)')]
      : [{ Delete: { TableName: this.table, Key: key } }]
  }

  private async marketWrites(legs: MarketLeg[]) {
    const keys = new Map<string, Key>()
    for (const leg of legs) {
      const time = Math.floor(leg.time / 60) * 60
      for (const symbol of leg.affected) keys.set(symbol + time, minuteKey(symbol, time))
    }
    const old = await this.read([...keys.values()])
    const bars = new Map<string, Bar | undefined>(
      [...keys.keys()].map((key, i) => [key, old[i] as Bar | undefined]),
    )
    const ticks: Write[] = []
    for (const leg of legs) {
      const time = Math.floor(leg.time / 60) * 60
      const flows = netFlows(leg.nextHead)
      for (const symbol of leg.affected) {
        const key = symbol + time
        const bar = bars.get(key)
        const price = leg.after[symbol]
        const before = leg.before[symbol]
        const volume = leg.volumes[symbol]!
        bars.set(key, {
          ...keys.get(key)!,
          time,
          flows,
          open: bar?.open ?? String(before),
          high: String(max(max(bar ? BigInt(bar.high) : before, before), price)),
          low: String(min(min(bar ? BigInt(bar.low) : before, before), price)),
          close: String(price),
          volumeAtoms: String(BigInt(bar?.volumeAtoms ?? 0) + volume),
        })
        ticks.push(
          this.put(
            {
              pk: series(symbol),
              sk: 'TICK#' + pad(Math.round(leg.time * 1000)) + '#' + pad(leg.nextHead.seq),
              time: leg.time,
              seq: leg.nextHead.seq,
              price: String(price),
              flows,
              volumeAtoms: String(volume),
            },
            'attribute_not_exists(pk)',
          ),
        )
      }
    }
    return [...ticks, ...[...bars.values()].map((bar) => this.put(bar!))]
  }

  private async catchUp(now: number) {
    if (this.invokeRisk) return this.invokeRisk(now)
    if ((await this.processRisk(now)).pending) throw busy()
  }

  private async afterFill(head: RiskHead, now: number) {
    if (!head.risk?.accounts) return
    try {
      await this.catchUp(now)
    } catch {
      // The fill and risk watermark are durable. The next order and scheduled worker
      // must finish the risk work before another market price change is allowed.
      console.warn('Margin risk processing deferred to the next invocation')
    }
  }

  async marginQuote(id: string, payload: Row, now: number) {
    const [head, account] = await this.read([marketKey, accountKey(id)])
    if (!account || !head) throw missing()
    return calculateMargin(head as Head, account as Account, validateMarginOrder(payload), now)
  }

  private async creditWrites(
    head: RiskHead,
    account: Account,
    order: MarginOrder,
    step: unknown,
    now: number,
    reason: 'manual' | 'forced' | 'exhibition',
  ) {
    const observed = observedAt(head, now)
    const result = executeMargin(head, account, order, step, now, reason, observed)
    const { nextAccount, legs, fills } = result
    const earlier = legs.slice(0, -1).map((leg) => netFlows(leg.nextHead))
    if (reason === 'forced') earlier.push(...(observed ? [observed.low, observed.high] : [netFlows(head)]))
    const nextHead = this.riskAfterTrade(
      head,
      result.nextHead,
      account,
      nextAccount,
      legs.at(-1)!.time,
      earlier,
    )
    const receipt = receiptKeyFor(account.sk, order.request_id)
    // Internal receipts are disjoint from caller-chosen UUIDs.
    if (reason !== 'manual') receipt.sk = 'RISK#' + order.request_id
    const writes: Write[] = [
      this.headWrite(nextHead, head),
      this.accountWrite(nextAccount, account),
      this.put({ ...receipt, kind: 'margin', order, fills }, 'attribute_not_exists(pk)'),
      ...fills.map((fill, i) =>
        this.put(
          { ...fillsKey(account.sk, legs[i].nextHead.seq), kind: 'margin', fill },
          'attribute_not_exists(pk)',
        ),
      ),
      ...this.memberWrites(account, nextAccount),
      ...(await this.marketWrites(legs)),
    ]
    return { nextHead, nextAccount, writes, fills }
  }

  async marginTrade(id: string, payload: Row, now: number) {
    const order = validateMarginOrder(payload)
    const receiptKey = receiptKeyFor(id, order.request_id)
    for (let i = 0; i < 12; i++) {
      const [headItem, player, receipt] = await this.read([marketKey, accountKey(id), receiptKey])
      if (!headItem || !player) throw missing()
      const head = headItem as RiskHead
      const account = player as Account
      if (receipt) {
        if (receipt.kind !== 'margin' || !isDeepStrictEqual(receipt.order, order)) throw differentOrder()
        const restored = await this.withHoldingCosts(head, account)
        return { fills: receipt.fills as MarginFill[], state: portfolio(head, restored, now) }
      }
      requireMarginOpeningAvailable(order)
      const acceptedAt = Math.max(this.clock?.() ?? now, head.risk?.through ?? head.last)
      if (riskDue(head, acceptedAt)) {
        await this.catchUp(acceptedAt)
        continue
      }
      const result = await this.creditWrites(head, account, order, payload.step, acceptedAt, 'manual')
      if (this.clock) {
        const wall = this.clock()
        if (head.closesAt !== undefined && wall >= head.closesAt)
          throw new MarketError(409, 'market_closed', '取引期間は終了しました。')
        if (Math.floor(acceptedAt / 60) !== Math.floor(wall / 60))
          throw new MarketError(409, 'price_changed', '基準値が更新されました。再度見積りしてください。')
      }
      try {
        await this.commit(result.writes)
        await this.afterFill(result.nextHead, acceptedAt)
        return { fills: result.fills, state: await this.state(id, now) }
      } catch (e) {
        if (!retryWrite(e)) throw e
        await backoff(i)
      }
    }
    throw busy()
  }

  async processRisk(now: number, budgetMs = 3000): Promise<{ pending: boolean; liquidated: number }> {
    let liquidated = 0
    const deadline = Date.now() + budgetMs
    // Bound each invocation; checkpoint every page so retries can resume it.
    do {
      const head = requireHead(await this.get(marketKey))
      if (!riskDue(head, now)) return { pending: false, liquidated }
      try {
        liquidated += await this.scanRiskPage(head, now)
      } catch (e) {
        if (!retryWrite(e)) throw e
        await backoff(2)
      }
    } while (Date.now() < deadline)
    return { pending: riskDue(requireHead(await this.get(marketKey)), now), liquidated }
  }

  private async scanRiskPage(head: RiskHead, now: number) {
    const risk = head.risk!
    const work: RiskWork = risk.work ?? { end: scanEnd(head, now) }
    const page = await this.db.send(
      new QueryCommand({
        TableName: this.table,
        KeyConditionExpression: 'pk = :pk',
        ExpressionAttributeValues: { ':pk': marginMembers },
        ConsistentRead: true,
        Limit: 8,
        ...(work.cursor ? { ExclusiveStartKey: { pk: marginMembers, sk: work.cursor } } : {}),
      }),
    )
    const keys = (page.Items ?? []).map((row) => accountKey(row.sk))
    const accounts = keys.length ? await this.read(keys) : []
    let first = work.first
    for (const row of accounts) {
      if (!row) continue // A concurrent close is caught by the conditional head write.
      const account = row as Account
      for (const at of scanTimes(head, work.end)) {
        if (first && at > first.at) break
        const ending = at === head.closesAt
        const positions = ending
          ? Object.keys(account.marginPositions ?? {})
          : breachedPositions(head, account, at, observedAt(head, at))
        if (positions.length) {
          first = firstBreach(first, {
            id: account.sk,
            position: [...positions].sort()[0],
            at,
            reason: ending ? 'exhibition' : 'forced',
          })
          break
        }
      }
    }
    const more = page.LastEvaluatedKey
    if (more) {
      const nextWork: RiskWork = { end: work.end, cursor: more.sk, ...(first ? { first } : {}) }
      await this.commit([
        this.headWrite({ ...head, version: head.version + 1, risk: { ...risk, work: nextWork } }, head),
      ])
      return 0
    }
    if (!first) {
      await this.commit([
        this.headWrite(
          {
            ...head,
            version: head.version + 1,
            risk: { accounts: risk.accounts, through: work.end, dirty: false },
          },
          head,
        ),
      ])
      return 0
    }
    return this.settleBreach(head, first)
  }

  private async settleBreach(expected: RiskHead, breach: Breach) {
    const [stored, player] = await this.read([marketKey, accountKey(breach.id)])
    if (stored?.version !== expected.version || !player) return 0
    const bytes = createHash('sha256')
      .update([expected.sk, breach.id, breach.position, breach.reason].join('|'))
      .digest('hex')
    const request_id = [
      bytes.slice(0, 8),
      bytes.slice(8, 12),
      bytes.slice(12, 16),
      bytes.slice(16, 20),
      bytes.slice(20, 32),
    ].join('-')
    const order: MarginOrder = { action: 'close', position_id: breach.position, request_id }
    const { writes } = await this.creditWrites(
      expected,
      player as Account,
      order,
      undefined,
      breach.at,
      breach.reason,
    )
    await this.commit(writes)
    return 1
  }

  async market(now: number) {
    return snapshot(requireHead(await this.get(marketKey)), now)
  }
  async join(id: string, nickname: unknown, now: number) {
    for (let i = 0; i < 10; i++) {
      const [headItem, playerItem] = await this.read([marketKey, accountKey(id)])
      const head = requireHead(headItem)
      if (playerItem) {
        requireSettledAtClose(head, now)
        return portfolio(head, await this.withHoldingCosts(head, playerItem as Account), now)
      }
      if (marketStatus(head, this.clock?.() ?? now) !== 'active')
        throw new MarketError(409, 'market_closed', '現在は取引期間外です。')
      const name = typeof nickname === 'string' ? nickname.trim() : ''
      if (!name || [...name].length > 20 || /[\u0000-\u001f\u007f]/u.test(name))
        throw new MarketError(400, 'invalid_nickname', 'ニックネームは1〜20文字で入力してください。')
      const account: Account = {
        pk: ACCOUNTS_PK,
        sk: id,
        nickname: name,
        joined: now,
        initial: 1000,
        cash: 1000,
        benchmark: String(levelsAt(head, now).ALL_INDEX),
        count: 0,
        positions: {},
        recent: [],
      }
      try {
        await this.commit([
          this.headWrite({ ...head, version: head.version + 1 }, head),
          this.put(account, 'attribute_not_exists(pk)'),
        ])
        return portfolio(head, account, now)
      } catch (e) {
        if (!conflict(e)) throw e
        await backoff(i)
      }
    }
    throw busy()
  }
  async state(id: string, now: number) {
    const [head, account] = await this.read([marketKey, accountKey(id)])
    if (!account || !head) throw missing()
    requireSettledAtClose(head as RiskHead, now)
    return portfolio(head as Head, await this.withHoldingCosts(head as Head, account as Account), now)
  }
  async quote(id: string, payload: Row, now: number) {
    const [head, account] = await this.read([marketKey, accountKey(id)])
    if (!account || !head) throw missing()
    return calculate(head as Head, account as Account, validateOrder(payload), now).quote
  }
  async trade(id: string, payload: Row, now: number, operatorSub?: string) {
    const order = validateOrder(payload)
    const receiptKey = receiptKeyFor(id, order.request_id)
    for (let i = 0; i < 12; i++) {
      const [headItem, playerItem, receipt] = await this.read([marketKey, accountKey(id), receiptKey])
      if (!headItem || !playerItem) throw missing()
      const head = headItem as RiskHead,
        account = await this.withHoldingCosts(head, playerItem as Account)
      if (receipt) {
        const fill = receipt.fill as Fill
        if (!fill || fill.symbol !== order.symbol || fill.side !== order.side || fill.amount !== order.amount)
          throw new MarketError(409, 'order_conflict', '同じ注文IDに別の注文は指定できません。')
        return { trade: fill, state: portfolio(head, account, now) }
      }
      const acceptedAt = Math.max(this.clock?.() ?? now, head.risk?.through ?? head.last)
      if (riskDue(head, acceptedAt)) {
        await this.catchUp(acceptedAt)
        continue
      }
      const { nextHead, nextAccount, fill, affected, volumes, before, after } = execute(
        head,
        account,
        order,
        payload.step,
        acceptedAt,
      )
      const actor = operatorSub ? { operator_sub: operatorSub } : {}
      const writes: Write[] = [
        this.headWrite(this.riskAfterTrade(head, nextHead, account, nextAccount, fill.executed_at), head),
        this.accountWrite(nextAccount, account),
        this.put({ ...receiptKey, fill, ...actor }, 'attribute_not_exists(pk)'),
        this.put({ ...fillsKey(id, nextHead.seq), fill, ...actor }, 'attribute_not_exists(pk)'),
        ...(await this.marketWrites([
          { time: fill.executed_at, nextHead, affected, before, after, volumes },
        ])),
      ]
      if (this.clock) {
        const wallTime = this.clock()
        if (head.closesAt !== undefined && wallTime >= head.closesAt)
          throw new MarketError(409, 'market_closed', '取引期間は終了しました。')
        if (quoteStep(head, order.symbol, acceptedAt) !== quoteStep(head, order.symbol, wallTime))
          throw new MarketError(409, 'price_changed', '基準値が更新されました。再度見積りしてください。')
      }
      try {
        await this.commit(writes)
        await this.afterFill(nextHead, acceptedAt)
        return { trade: fill, state: await this.state(id, now) }
      } catch (e) {
        // A lost write response can still mean a committed fill; always check the immutable receipt on retry.
        if (!retryWrite(e)) throw e
        await backoff(i)
      }
    }
    throw busy()
  }
  async candles(symbol: MarketSymbol, minutes: number, now: number): Promise<Candle[]> {
    if (![1, 3, 5].includes(minutes))
      throw new MarketError(400, 'invalid_interval', '1分・3分・5分から選んでください。')
    const width = minutes * 60
    for (let i = 0; i < 4; i++) {
      const head = requireHead(await this.get(marketKey))
      if (now < head.opened) return []
      const asOf = Math.min(now, head.closesAt ?? now)
      const end = Math.floor(asOf / width) * width
      const current = Math.floor(asOf / 60) * 60
      const start = Math.max(Math.floor(head.opened / width) * width, end - 59 * width)
      const pk = series(symbol)
      const [earlier, readBars] = await Promise.all([
        this.range(pk, 'MIN#', 'MIN#' + pad(start - 1), true, 1),
        this.range(pk, 'MIN#' + pad(start), 'MIN#' + pad(current)),
      ])
      const bars = readBars as Bar[]
      // A request's clock may precede a concurrently committed fill within the same minute.
      if (head.last > asOf && bars.at(-1)?.time === current) {
        const old = bars.pop()!
        const ticks = await this.range(
          pk,
          'TICK#' + pad(current * 1000) + '#',
          'TICK#' + pad(Math.floor(asOf * 1000)) + '#~',
        )
        let high = BigInt(old.open),
          low = high,
          close = high,
          volumeAtoms = 0n
        for (const t of ticks) {
          close = BigInt(t.price)
          high = max(high, close)
          low = min(low, close)
          volumeAtoms += BigInt(t.volumeAtoms)
        }
        if (ticks.length)
          bars.push({
            ...old,
            flows: ticks.at(-1)!.flows as Flows,
            high: String(high),
            low: String(low),
            close: String(close),
            volumeAtoms: String(volumeAtoms),
          })
      }
      const check = (await this.get(marketKey)) as Head | undefined
      if (check && check.seq !== head.seq) continue
      let flows = (earlier[0]?.flows as Flows | undefined) ?? zeroFlows
      const byMinute = new Map(bars.map((bar) => [bar.time, bar]))
      const result: Candle[] = []
      const firstMinute = Math.floor(head.opened / 60) * 60
      for (let time = start; time <= end; time += width) {
        const first = Math.max(time, firstMinute)
        const open = levelsFromFlow(flows, replayMinute(head, first))[symbol]
        let close = open,
          high = open,
          low = open,
          volume = 0n
        for (let m = first; m < time + width && m <= current; m += 60) {
          const baseline = levelsFromFlow(flows, replayMinute(head, m))[symbol]
          high = max(high, baseline)
          low = min(low, baseline)
          const bar = byMinute.get(m)
          close = baseline
          if (bar) {
            high = max(high, BigInt(bar.high))
            low = min(low, BigInt(bar.low))
            close = BigInt(bar.close)
            volume += BigInt(bar.volumeAtoms)
            flows = bar.flows
          }
        }
        result.push({
          time,
          open: fixed(open),
          high: fixed(high),
          low: fixed(low),
          close: fixed(close),
          volume: Number(fixed(volume)),
        })
      }
      return result
    }
    throw busy()
  }
  async ranks(now: number, privateRows = false) {
    let stable: ReturnType<typeof rankCache.get>
    for (let i = 0; i < 3; i++) {
      const head = requireHead(await this.get(marketKey))
      const at = now < head.opened ? now : Math.min(head.closesAt ?? Infinity, Math.max(now, head.last))
      const minute = replayMinute(head, at)
      const status = marketStatus(head, now)
      requireSettledAtClose(head, now)
      const cached = rankCache.get(this.table)
      if (cached?.version === head.version && cached.minute === minute && cached.status === status) {
        stable = cached
        break
      }
      const rows = await this.range(ACCOUNTS_PK)
      const check = await this.get(marketKey)
      if (check?.version !== head.version) continue
      const prices = levelsAt(head, now)
      const valued = (rows as Account[])
        .filter((a) => a.sk !== operatorId)
        .map((a) => ({ a, v: valuation(a, head, now) }))
      valued.sort((x, y) =>
        x.v.total !== y.v.total
          ? x.v.total > y.v.total
            ? -1
            : 1
          : x.a.joined - y.a.joined || (x.a.sk < y.a.sk ? -1 : x.a.sk > y.a.sk ? 1 : 0),
      )
      let prev: bigint | undefined,
        rank = 0
      const rankings = valued.map(({ a, v }, i) => {
        if (v.total !== prev) {
          rank = i + 1
          prev = v.total
        }
        return {
          rank,
          nickname: a.nickname,
          total: fixed(v.total),
          profit: v.profit,
          return_pct: v.pct,
          mark_return_pct: markedValuation(a, prices).pct,
          coin_profits: v.coinProfits,
        }
      })
      stable = {
        rankings,
        as_of: at,
        version: head.version,
        minute,
        status,
        ends_at: head.closesAt ?? null,
      }
      rankCache.set(this.table, stable)
      break
    }
    if (!stable) throw busy()
    return {
      as_of: stable.as_of,
      status: stable.status,
      ends_at: stable.ends_at,
      rankings: privateRows ? stable.rankings : stable.rankings.map(({ coin_profits: _, ...r }) => r),
    }
  }
  async activate(sub: string, now: number): Promise<number> {
    const key = { pk: 'STAFF', sk: sub }
    const current = await this.get(key)
    if (current) {
      if (current.role !== 'operators' || !Number.isSafeInteger(current.activatedAt))
        throw new MarketError(403, 'forbidden', '運営権限がありません。')
      return current.activatedAt
    }
    const activatedAt = Math.floor(now)
    try {
      await this.db.send(
        new PutCommand({
          TableName: this.table,
          Item: { ...key, role: 'operators', activatedAt },
          ConditionExpression: 'attribute_not_exists(pk)',
        }),
      )
      return activatedAt
    } catch (e) {
      if ((e as Error).name !== 'ConditionalCheckFailedException') throw e
      const record = await this.get(key)
      if (!record || record.role !== 'operators' || !Number.isSafeInteger(record.activatedAt))
        throw new MarketError(403, 'forbidden', '運営権限がありません。')
      return record.activatedAt
    }
  }
}
