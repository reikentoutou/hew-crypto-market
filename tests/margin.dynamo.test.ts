import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import {
  CreateTableCommand,
  DeleteTableCommand,
  DynamoDBClient,
  waitUntilTableExists,
} from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb'
import type { Instrument } from '../shared/market'
import type { MarginFill, MarginOrder } from '../shared/margin'
import {
  newHead,
  netFlows,
  ACCOUNTS_PK,
  MARKET_HEAD_SK,
  type Account,
} from '../amplify/functions/market/engine'
import { breachedPositions } from '../amplify/functions/market/margin'
import { DynamoMarket } from '../amplify/functions/market/store'
import { marginMembers, type RiskHead } from '../amplify/functions/market/risk'
import { stockAtoms } from '../amplify/functions/market/curve'
import { replayLength } from '../amplify/functions/market/replay'

const endpoint = process.env.HEW_TEST_DYNAMODB_ENDPOINT
const start = 1_800_000_000
const headKey = { pk: 'MARKET', sk: MARKET_HEAD_SK }
const open = (
  symbol: Instrument,
  leverage: 1 | 2 = 2,
  collateral: 100 | 300 | 500 = 100,
): Extract<MarginOrder, { action: 'open' }> => ({
  request_id: randomUUID(),
  action: 'open',
  symbol,
  direction: 'long',
  collateral,
  leverage,
})
async function database() {
  if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(endpoint!)) throw Error('Use a local test database')
  const db = new DynamoDBClient({
    endpoint,
    region: 'ap-northeast-1',
    credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
  })
  const doc = DynamoDBDocumentClient.from(db)
  const table = 'hew-margin-' + randomUUID()
  await db.send(
    new CreateTableCommand({
      TableName: table,
      KeySchema: [
        { AttributeName: 'pk', KeyType: 'HASH' },
        { AttributeName: 'sk', KeyType: 'RANGE' },
      ],
      AttributeDefinitions: [
        { AttributeName: 'pk', AttributeType: 'S' },
        { AttributeName: 'sk', AttributeType: 'S' },
      ],
      BillingMode: 'PAY_PER_REQUEST',
    }),
  )
  await waitUntilTableExists({ client: db, maxWaitTime: 25 }, { TableName: table })
  const m = new DynamoMarket(doc, table)
  const put = (Item: object) => doc.send(new PutCommand({ TableName: table, Item }))
  const get = async (key: { pk: string; sk: string }) =>
    (await doc.send(new GetCommand({ TableName: table, Key: key, ConsistentRead: true }))).Item
  const getHead = async () => (await get(headKey)) as RiskHead
  const rows = async (pk: string, prefix: string) =>
    (
      await doc.send(
        new QueryCommand({
          TableName: table,
          KeyConditionExpression: 'pk=:p and begins_with(sk,:s)',
          ExpressionAttributeValues: { ':p': pk, ':s': prefix },
          ConsistentRead: true,
        }),
      )
    ).Items!
  const trade = async (id: string, o: MarginOrder, at: number) =>
    m.marginTrade(id, { ...o, step: (await m.marginQuote(id, o, at)).step }, at)
  const clean = async () => {
    await db.send(new DeleteTableCommand({ TableName: table }))
    db.destroy()
  }
  return { m, put, get, getHead, rows, trade, clean, table, doc }
}

test(
  'DynamoDB long orders at both leverages, close-all and immutable receipts survive cut-off',
  { skip: !endpoint },
  async () => {
    const { m, put, get, getHead, rows, trade, clean } = await database()
    const id = 'issuer#margin',
      close = start + 360
    try {
      await put(newHead(start, close))
      await m.join(id, '信用テスト', start)
      const legacy = await get({ pk: ACCOUNTS_PK, sk: id })
      assert.equal(legacy?.marginPositions, undefined)
      const long = open('AI', 2)
      const q = await m.marginQuote(id, long, start + 2)
      const [a, b] = await Promise.all([
        m.marginTrade(id, { ...long, step: q.step }, start + 2),
        m.marginTrade(id, { ...long, step: q.step }, start + 2),
      ])
      assert.deepEqual(a.fills, b.fills)
      assert.equal(a.state.trade_count, 1)
      assert.equal(a.state.margin_positions.length, 1)
      assert.equal(a.state.balance, 900)
      assert.equal(a.state.tokens.find((t) => t.symbol === 'AI')!.quantity, '0.00000000')
      const ranked = (await m.ranks(start + 2)).rankings[0]
      assert.equal(ranked.total, a.state.total)
      assert.equal(ranked.mark_return_pct, a.state.mark_return_pct)
      assert.notEqual(ranked.mark_return_pct, a.state.return_pct)
      assert.ok(await get({ pk: marginMembers, sk: id }))
      const opened = (await getHead()).margin!
      assert.ok(BigInt(opened.financeCashAtoms) > 0n)
      await assert.rejects(m.marginTrade(id, { ...long, direction: 'short', step: q.step }, start + 3), {
        code: 'order_conflict',
      })
      await assert.rejects(
        m.trade(
          id,
          { request_id: long.request_id, symbol: 'AI', side: 'buy', amount: 100, step: 1 },
          start + 3,
        ),
        { code: 'order_conflict' },
      )
      const s = await trade(id, open('AI', 1), start + 5)
      assert.equal(s.state.balance, 800)
      assert.equal(s.state.margin_positions.length, 2)
      assert.equal(BigInt((await getHead()).margin!.borrowed.AI ?? '0'), 0n)
      assert.deepEqual(s.state.margin_positions.map((p) => p.leverage).sort(), [1, 2])
      assert.equal(s.state.margin_positions.find((p) => p.leverage === 1)!.borrowed_cash, '0.00000000')
      assert.ok(Number(s.state.margin_positions.find((p) => p.leverage === 2)!.borrowed_cash) > 0)
      assert.equal(s.state.tokens.find((t) => t.symbol === 'AI')!.quantity, '0.00000000')
      const closeAll: MarginOrder = { action: 'close_all', request_id: randomUUID() }
      const result = await trade(id, closeAll, start + 6)
      assert.equal(result.fills.length, 2)
      assert.equal(result.state.margin_positions.length, 0)
      assert.equal(result.state.trade_count, 4)
      assert.equal(await get({ pk: marginMembers, sk: id }), undefined)
      assert.equal((await getHead()).risk, undefined)
      assert.equal(BigInt((await getHead()).margin!.borrowed.AI ?? '0'), 0n)
      const all = [...a.fills, ...s.fills, ...result.fills]
      const amount = all.reduce((n, f) => n + stockAtoms(f.settled_amount), 0n)
      for (const key of ['AI', 'IT_INDEX', 'ALL_INDEX'] as const) {
        assert.equal(stockAtoms((await m.candles(key, 1, start + 7)).at(-1)!.volume), amount)
        assert.equal((await rows('SERIES#ISSUE3#' + key, 'TICK#')).length, 4)
      }
      assert.equal((await rows('PLAYER#ISSUE3#' + id, 'FILL#')).length, 4)
      assert.deepEqual((await m.marginTrade(id, closeAll, close + 120)).fills, result.fills)
    } finally {
      await clean()
    }
  },
)

test(
  'scheduled risk detects a missed historical breach after recovery and finalizes the exhibition exactly once',
  { skip: !endpoint },
  async () => {
    const { m, put, get, getHead, rows, trade, clean, table, doc } = await database()
    const owner = 'issuer#long-risk',
      other = 'issuer#long'
    try {
      await put(newHead(start))
      await m.join(owner, '信用買い・急落', start)
      await m.join(other, '信用買い', start)
      // AMD reached a first-quarter high on March 8. Its July selloff and recovery
      // provide real observations on both sides of the long maintenance threshold.
      const openingMinute = 18000
      const order = open('AI', 2, 500)
      await trade(owner, order, start + openingMinute * 60)
      const head = await getHead(),
        account = (await get({ pk: ACCOUNTS_PK, sk: owner })) as Account
      let hit = 0,
        recovered = 0
      for (let i = openingMinute + 1; i < replayLength; i++) {
        const breach = breachedPositions(head, account, start + i * 60).length > 0
        if (!hit && breach) hit = i
        if (hit && !breach) {
          recovered = i
          break
        }
      }
      assert.ok(
        hit > 0 && recovered > hit,
        'pinned AMD history must cross the long liquidation threshold and rebound',
      )
      // The preceding loop proves every minute up through hit−1 was safe. Resume
      // immediately before that point as if the worker went offline at that time.
      const cutoff = start + (recovered + 5) * 60
      await put({
        ...head,
        closesAt: cutoff,
        risk: { accounts: 1, through: start + (hit - 1) * 60, dirty: false },
      })
      const late = start + recovered * 60
      const manual: MarginOrder = { request_id: randomUUID(), action: 'close', position_id: order.request_id }
      const step = (await m.marginQuote(owner, manual, late)).step
      const race = await Promise.allSettled([
        m.processRisk(late, 10000),
        m.marginTrade(owner, { ...manual, step }, late),
        m.processRisk(late, 10000),
      ])
      assert.equal(race[1].status, 'rejected')
      const cleared = await m.state(owner, late)
      assert.equal(cleared.margin_positions.length, 0)
      const forced = cleared.margin_history.filter((f) => f.reason === 'forced')
      assert.equal(forced.length, 1)
      assert.equal(forced[0].executed_at, start + hit * 60)
      assert.equal((await rows('PLAYER#ISSUE3#' + owner, 'RISK#')).length, 1)
      assert.equal((await rows('SERIES#ISSUE3#AI', 'TICK#')).length, 2)
      // Simulate a lost synchronous notification after opening: the order's
      // durable dirty checkpoint lets the scheduled worker recover independently.
      const deferred = new DynamoMarket(doc, table, undefined, async () => {
        throw Error('worker unavailable')
      })
      const lateOrder = open('CG', 1)
      const q = await deferred.marginQuote(other, lateOrder, late + 3)
      await deferred.marginTrade(other, { ...lateOrder, step: q.step }, late + 3)
      assert.ok((await getHead()).risk?.dirty)
      await assert.rejects(m.ranks(cutoff + 1), { code: 'market_settling' })
      await assert.rejects(m.state(other, cutoff + 1), { code: 'market_settling' })
      await assert.rejects(m.join(other, '信用買い', cutoff + 1), { code: 'market_settling' })
      assert.deepEqual((await m.marginTrade(other, lateOrder, cutoff + 1)).fills[0].action, 'open')
      await Promise.all([m.processRisk(cutoff + 1, 10000), m.processRisk(cutoff + 1, 10000)])
      const final = await m.state(other, cutoff + 3)
      assert.equal(final.margin_positions.length, 0)
      const end = final.margin_history.filter((f) => f.reason === 'exhibition')
      assert.equal(end.length, 1)
      assert.equal(end[0].executed_at, cutoff)
      assert.equal(
        (await m.ranks(cutoff + 5)).rankings.find((r) => r.nickname === '信用買い')!.total,
        final.total,
      )
      assert.deepEqual(await m.processRisk(cutoff + 9), { pending: false, liquidated: 0 })
      assert.equal((await rows('PLAYER#ISSUE3#' + other, 'RISK#')).length, 1)
    } finally {
      await clean()
    }
  },
)

test(
  'new sell-to-open quotes and submissions never borrow shares, even with a real quote step',
  { skip: !endpoint },
  async () => {
    const { m, put, get, getHead, rows, trade, table, doc, clean } = await database()
    try {
      const id = 'issuer#new-player'
      await put(newHead(start))
      await m.join(id, '参加者', start)
      const eligible = open('GAME', 2)
      const q = await m.marginQuote(id, eligible, start + 1)
      const original = await getHead()
      const account = await m.state(id, start + 1)
      for (const leverage of [1, 2] as const) {
        const request = { ...open('GAME', leverage), direction: 'short' }
        await assert.rejects(m.marginQuote(id, request, start + 1), { code: 'short_disabled', status: 409 })
        await assert.rejects(m.marginTrade(id, { ...request, step: q.step }, start + 1), {
          code: 'short_disabled',
          status: 409,
        })
      }
      assert.deepEqual(await getHead(), original)
      assert.deepEqual(await m.state(id, start + 1), account)
      assert.equal(await get({ pk: marginMembers, sk: id }), undefined)
      assert.deepEqual(await rows('PLAYER#ISSUE3#' + id, 'ORDER#'), [])
      assert.deepEqual(await rows('SERIES#ISSUE3#GAME', 'TICK#'), [])
      await assert.rejects(
        m.quote(id, { symbol: 'GAME', side: 'sell', amount: 100, request_id: randomUUID() }, start + 1),
        { code: 'insufficient_holdings' },
      )
      await trade(id, eligible, start + 2)
      let attemptedWorkerCalls = 0
      const mustNotCall = new DynamoMarket(doc, table, undefined, async () => {
        attemptedWorkerCalls++
        throw Error('unexpected risk call')
      })
      const before = await getHead()
      await assert.rejects(
        mustNotCall.marginTrade(id, { ...open('GAME'), direction: 'short', step: q.step }, start + 61),
        { code: 'short_disabled', status: 409 },
      )
      assert.equal(attemptedWorkerCalls, 0)
      assert.deepEqual(await getHead(), before)
    } finally {
      await clean()
    }
  },
)

test(
  'DynamoDB checkpoints nine long-only accounts across pages without changing their loan balances',
  { skip: !endpoint },
  async () => {
    const { m, put, getHead, trade, clean } = await database()
    try {
      await put(newHead(start))
      for (let i = 0; i < 9; i++) {
        const id = 'issuer#financed-' + i
        await m.join(id, '信用買い' + i, start)
        await trade(id, open('MUSIC', 2, 100), start + 1)
      }
      const booked = await getHead()
      assert.equal(booked.risk?.accounts, 9)
      assert.deepEqual(booked.margin!.borrowed, {})
      assert.deepEqual(await m.processRisk(start + 60, 0), { pending: true, liquidated: 0 })
      assert.ok((await getHead()).risk?.work?.cursor)
      assert.deepEqual(await m.processRisk(start + 60), { pending: false, liquidated: 0 })
      const checked = await getHead()
      assert.equal(checked.risk?.work, undefined)
      assert.equal(checked.risk?.accounts, 9)
      assert.equal(checked.margin!.financeCashAtoms, booked.margin!.financeCashAtoms)
      assert.equal(checked.seq, booked.seq)
    } finally {
      await clean()
    }
  },
)

test(
  'a persisted former short can be viewed and repaid, and only its original opening receipt can be replayed',
  { skip: !endpoint },
  async () => {
    const { m, put, getHead, get, rows, trade, clean } = await database()
    const id = 'issuer#legacy',
      position = '9a98c800-9716-4c20-bece-5f3cc354d907'
    const original = {
      action: 'open',
      direction: 'short',
      symbol: 'AI',
      request_id: position,
      collateral: 100,
      leverage: 2,
    } as const
    // Fixed rows from an actual ISSUE3 short opened by the previous engine. This
    // fixture exercises old storage without introducing a sell-to-open test bypass.
    const lot = {
      id: position,
      symbol: 'AI',
      direction: 'short',
      leverage: 2,
      opened: start + 1,
      quantityAtoms: '1603212864',
      entryAtoms: '19999999996',
      collateralAtoms: '10000000000',
      financeAtoms: '0',
      riskAtoms: '3171860781',
    } as const
    const historical: MarginFill = {
      ...original,
      position_id: position,
      collateral: '100.00000000',
      quantity: '16.03212864',
      price: '12.47494979',
      settled_amount: '199.99999996',
      realized_pnl: '0.00000000',
      returned_collateral: '0.00000000',
      reason: 'manual',
      executed_at: start + 1,
    }
    try {
      const initial = newHead(start, start + 360)
      await put(initial)
      await m.join(id, '旧版', start)
      const account = await get({ pk: ACCOUNTS_PK, sk: id })
      const head: RiskHead = {
        ...initial,
        version: 2,
        seq: 1,
        last: start + 1,
        pools: {
          ...initial.pools,
          AI: { cashAtoms: '739259315727404', netAtoms: '-1603212864', revision: 1 },
        },
        revisions: { ...initial.revisions, AI: 1, IT_INDEX: 1, ALL_INDEX: 1 },
        margin: {
          riskCashAtoms: '10000000000000',
          riskReservedAtoms: lot.riskAtoms,
          financeCashAtoms: '10000000000000',
          borrowed: { AI: lot.quantityAtoms },
        },
        risk: { accounts: 1, through: start + 1, dirty: false },
      }
      head.flowHistory = [{ minute: 0, flows: netFlows(head) }]
      await put(head)
      await put({
        ...account,
        count: 1,
        cash: 900,
        cashAtoms: '90000000000',
        marginVersion: 1,
        marginRealized: {},
        marginPositions: { [position]: lot },
        marginHistory: [historical],
      })
      await put({ pk: marginMembers, sk: id })
      await put({
        pk: 'PLAYER#ISSUE3#' + id,
        sk: 'ORDER#' + position,
        kind: 'margin',
        order: original,
        fills: [historical],
      })
      await put({ pk: 'PLAYER#ISSUE3#' + id, sk: 'FILL#0000000000000001', kind: 'margin', fill: historical })
      assert.equal((await m.state(id, start + 2)).margin_positions[0].direction, 'short')
      await assert.rejects(m.marginQuote(id, original, start + 2), { code: 'short_disabled' })
      await assert.rejects(m.marginTrade(id, { ...original, request_id: randomUUID() }, start + 2), {
        code: 'short_disabled',
      })
      assert.deepEqual((await m.marginTrade(id, original, start + 2)).fills, [historical])
      assert.equal((await getHead()).margin!.borrowed.AI, lot.quantityAtoms)
      const close: MarginOrder = { action: 'close', request_id: randomUUID(), position_id: position }
      const repayment = await trade(id, close, start + 3)
      assert.equal(repayment.fills[0].direction, 'short')
      assert.equal(repayment.fills[0].action, 'close')
      assert.equal(repayment.fills[0].quantity, historical.quantity)
      assert.equal(repayment.state.margin_positions.length, 0)
      assert.equal(BigInt((await getHead()).margin!.borrowed.AI ?? '0'), 0n)
      assert.equal((await getHead()).margin!.riskReservedAtoms, '0')
      assert.equal(await get({ pk: marginMembers, sk: id }), undefined)
      assert.equal((await rows('PLAYER#ISSUE3#' + id, 'FILL#')).length, 2)
      assert.deepEqual((await m.marginTrade(id, original, start + 400)).fills, [historical])
      assert.deepEqual((await m.marginTrade(id, close, start + 400)).fills, repayment.fills)
      assert.equal((await m.state(id, start + 400)).trade_count, 2)
    } finally {
      await clean()
    }
  },
)
