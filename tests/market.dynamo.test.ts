import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  DynamoDBClient,
  CreateTableCommand,
  DeleteTableCommand,
  waitUntilTableExists,
} from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb'
import { newHead, ACCOUNTS_PK, MARKET_HEAD_SK, levelsAt, replayMinute, fixed } from '../amplify/functions/market/engine'
import { stockAtoms } from '../amplify/functions/market/curve'
import { DynamoMarket } from '../amplify/functions/market/store'
import { openingTreasury, operatorId } from '../amplify/functions/market/treasury'
import { symbols, type Fill, type MarketSymbol, type Order } from '../shared/market'

const endpoint = process.env.HEW_TEST_DYNAMODB_ENDPOINT
const order = (symbol: MarketSymbol, side: 'buy' | 'sell' = 'buy', amount: 100 | 300 | 500 = 100): Order => ({
  symbol,
  side,
  amount,
  request_id: randomUUID(),
})

test(
  'DynamoDB exhibition: clock, atomic baskets, permanent receipts, treasury, close and archival isolation',
  { skip: !endpoint },
  async () => {
    if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(endpoint!)) throw Error('Use a local test database')
    const db = new DynamoDBClient({
      endpoint,
      region: 'ap-northeast-1',
      credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
    })
    const table = 'hew-test-' + randomUUID()
    const doc = DynamoDBDocumentClient.from(db)
    const market = new DynamoMarket(doc, table)
    const start = 1_800_000_000,
      close = start + 660,
      id = 'issuer#alice',
      other = 'issuer#bob'
    const head = newHead(start, close)
    const put = (Item: object) => doc.send(new PutCommand({ TableName: table, Item }))
    const get = async (pk: string, sk: string) =>
      (await doc.send(new GetCommand({ TableName: table, Key: { pk, sk } }))).Item
    const trade = async (player: string, o: Order, at: number) => {
      const q = await market.quote(player, o, at)
      return market.trade(player, { ...o, step: q.step }, at)
    }
    const lastBar = async (symbol: MarketSymbol, at: number) => (await market.candles(symbol, 1, at)).at(-1)!
    await db.send(
      new CreateTableCommand({
        TableName: table,
        BillingMode: 'PAY_PER_REQUEST',
        KeySchema: [
          { AttributeName: 'pk', KeyType: 'HASH' },
          { AttributeName: 'sk', KeyType: 'RANGE' },
        ],
        AttributeDefinitions: [
          { AttributeName: 'pk', AttributeType: 'S' },
          { AttributeName: 'sk', AttributeType: 'S' },
        ],
      }),
    )
    try {
      await waitUntilTableExists(
        { client: db, maxWaitTime: 30, minDelay: 1, maxDelay: 2 },
        { TableName: table },
      )
      const old = { pk: 'MARKET', sk: 'HEAD#ISSUE2', version: 6, seq: 4 }
      await put(old)
      await assert.rejects(market.market(start), { code: 'market_busy' })
      await put(head)
      await put(openingTreasury(start))
      assert.equal((await market.market(start - 1)).status, 'waiting')
      await assert.rejects(market.join(id, 'アリス', start - 1))
      await Promise.all([market.join(id, 'アリス', start), market.join(id, 'アリス', start)])
      await market.join(other, 'ボブ', start)
      assert.equal((await market.state(id, start)).balance, 1000)
      assert.equal((await market.ranks(start)).rankings.length, 2)
      const treasury = await market.state(operatorId, start)
      assert.equal(treasury.balance, 10000)
      assert.ok(treasury.tokens.every((row) => Number(row.quantity) === 10000))

      const buy = order('IT_INDEX'),
        quote = await market.quote(id, buy, start + 1)
      const same = { ...buy, step: quote.step }
      await assert.rejects(market.trade(id, { ...same, step: 2_000_000_000 }, start + 1), {
        code: 'price_changed',
      })
      const [a, b] = await Promise.all([market.trade(id, same, start + 3), market.trade(id, same, start + 3)])
      assert.deepEqual(a.trade, b.trade)
      assert.equal(a.state.trade_count, 1)
      assert.equal(a.state.balance, quote.balance_after)
      assert.ok(a.state.tokens.every((row) => Number(row.quantity) === 0))
      assert.equal(a.state.indices.find((row) => row.symbol === 'IT_INDEX')!.quantity, quote.quantity)
      const indexed = a.state.indices.find((row) => row.symbol === 'IT_INDEX')!
      assert.equal(indexed.value, a.state.token_value)
      assert.ok(Number(a.state.total) <= 1000)
      await assert.rejects(market.quote(id, order('AI', 'sell'), start + 5), {
        code: 'insufficient_holdings',
      })
      await assert.rejects(market.trade(id, { ...same, symbol: 'ALL_INDEX' }, start + 5), {
        code: 'order_conflict',
      })
      let legs = 0
      for (const s of ['AI', 'WEB', 'IT_ADV'] as const) legs += (await lastBar(s, start + 4)).volume
      assert.ok(Math.abs(legs - Number(a.trade.settled_amount)) < 1e-7)
      assert.equal((await lastBar('IT_INDEX', start + 1)).volume, 0)
      assert.equal((await lastBar('IT_INDEX', start + 4)).volume, Number(a.trade.settled_amount))
      assert.equal((await lastBar('GAME', start + 4)).volume, 0)

      const early = await market.ranks(start + 4, true)
      // Alice's buy raises the quoted index. Bob's cash still has the higher liquidation value.
      const [bob, alice] = early.rankings
      assert.deepEqual(early.rankings.map((r) => [r.rank, r.nickname]), [[1, 'ボブ'], [2, 'アリス']])
      assert.ok(stockAtoms(bob.total) > stockAtoms(alice.total))
      assert.equal(alice.total, a.state.total)
      assert.equal(alice.return_pct, a.state.return_pct)
      assert.equal(alice.mark_return_pct, a.state.mark_return_pct)
      assert.ok(stockAtoms(alice.mark_return_pct) > stockAtoms(bob.mark_return_pct))
      const stale = order('ALL_INDEX'),
        staleQ = await market.quote(id, stale, start + 55)
      await assert.rejects(market.trade(id, { ...stale, step: staleQ.step }, start + 61), {
        code: 'price_changed',
      })
      const late = await market.ranks(start + 121)
      assert.equal(late.as_of, start + 121)
      const lateAlice = late.rankings.find((r) => r.nickname === 'アリス')!
      const latePortfolio = await market.state(id, start + 121)
      assert.equal(lateAlice.total, latePortfolio.total)
      assert.equal(lateAlice.mark_return_pct, latePortfolio.mark_return_pct)
      assert.ok(stockAtoms(lateAlice.mark_return_pct) < 0n)
      for (const interval of [1, 3, 5]) {
        const bars = await market.candles('IT_INDEX', interval, start + 121)
        assert.equal(
          bars.at(-1)!.close,
          (await market.market(start + 121)).indices.find((p) => p.symbol === 'IT_INDEX')!.price,
        )
        assert.equal(
          bars.reduce((v, bar) => v + bar.volume, 0),
          Number(a.trade.settled_amount),
        )
      }
      for (let m = 0; m < 6; m++) {
        const at = start + m * 60 + 3
        assert.equal((await lastBar('GAME', at)).close, fixed(levelsAt(head, at).GAME))
        assert.equal((await lastBar('GAME', at)).volume, 0)
      }

      const fund = order('ALL_INDEX', 'buy', 300)
      const result = await trade(other, fund, start + 320)
      const paid = Number(result.trade.settled_amount)
      let v = 0
      for (const s of symbols) v += (await lastBar(s, start + 320)).volume
      assert.ok(Math.abs(v - paid) < 1e-7)
      assert.equal((await lastBar('ALL_INDEX', start + 320)).volume, paid)
      const reversed = await trade(other, order('ALL_INDEX', 'sell', 300), start + 321)
      assert.equal(Number(reversed.state.indices.find((r) => r.symbol === 'ALL_INDEX')!.quantity), 0)
      assert.ok(reversed.state.balance <= 1000)

      const opSell = order('CG', 'sell'),
        opQ = await market.quote(operatorId, opSell, start + 399)
      const opTrade = await market.trade(
        operatorId,
        { ...opSell, step: opQ.step },
        start + 399,
        'auth-subject',
      )
      assert.ok(opTrade.state.balance > 10000)
      assert.ok(Number(opTrade.state.tokens.find((r) => r.symbol === 'CG')!.price) < Number(opQ.spot_price))
      assert.equal(
        (await get('PLAYER#ISSUE3#' + operatorId, 'ORDER#' + opSell.request_id))?.operator_sub,
        'auth-subject',
      )
      assert.ok(!(await market.ranks(start + 400, true)).rankings.some((r) => r.nickname === '運営口座'))
      const race = await Promise.all([
        market.quote(id, order('GAME'), start + 420),
        market.quote(other, order('GAME'), start + 420),
      ])
      const fills = await Promise.allSettled([
        market.trade(id, { ...race[0] }, start + 422),
        market.trade(other, { ...race[1] }, start + 422),
      ])
      assert.equal(fills.filter((x) => x.status === 'fulfilled').length, 1)
      assert.equal(
        (fills.find((x) => x.status === 'rejected') as PromiseRejectedResult).reason.code,
        'price_changed',
      )

      const lastOrder = order('GAME'),
        lastQuote = await market.quote(id, lastOrder, close - 2)
      await assert.rejects(market.trade(id, { ...lastOrder, step: lastQuote.step }, close), {
        code: 'market_closed',
      })
      await assert.rejects(market.join('issuer#new', '新人', close))
      assert.equal((await market.market(close + 600)).status, 'closed')
      assert.equal((await market.ranks(close + 600)).as_of, close)
      assert.deepEqual((await market.ranks(close)).rankings, (await market.ranks(close + 600)).rankings)
      assert.deepEqual(
        await market.candles('ALL_INDEX', 1, close),
        await market.candles('ALL_INDEX', 1, close + 600),
      )
      assert.deepEqual((await market.trade(id, same, close + 600)).trade, a.trade)
      assert.equal(replayMinute(head, close), replayMinute(head, close + 600))
      assert.deepEqual(await get('MARKET', 'HEAD#ISSUE2'), old)

      // An old account's first purchase can predate its 60 displayed fills.
      // Margin fills and spot fills newer than the account/head snapshot must be excluded.
      const legacyId = 'issuer#legacy'
      const fill = (side: 'buy' | 'sell', quantity: string, settled_amount: string): Fill => ({
        ...order('GAME', side), quantity, settled_amount, price: '14', step: 0, executed_at: start,
      })
      const ledger = [fill('buy', '10', '120'), fill('buy', '5', '90'), fill('sell', '6', '120'),
        ...Array.from({ length: 58 }, () => fill('buy', '1', '14'))]
      const fillRecord = (seq: number) => ({
        pk: 'PLAYER#ISSUE3#' + legacyId,
        sk: 'FILL#' + String(seq).padStart(16, '0'),
      })
      await Promise.all(ledger.map((fill, i) => put({ ...fillRecord(i + 1), fill })))
      await put({ ...fillRecord(62), kind: 'margin', fill: { symbol: 'GAME' } })
      await put({ ...fillRecord(63), fill: fill('buy', '1', '22') })
      await put({ ...head, seq: 62 })
      const legacy = {
        pk: ACCOUNTS_PK, sk: legacyId, nickname: '移行テスト', joined: start,
        initial: 1000, cash: 500, benchmark: String(stockAtoms(100)), count: 62,
        positions: { GAME: { atoms: String(stockAtoms(67)), boughtAtoms: String(stockAtoms(1022)), soldAtoms: String(stockAtoms(120)) } },
        recent: ledger.slice(-60).reverse(),
      }
      await put(legacy)
      const recovered = (await market.state(legacyId, start)).tokens[0]
      assert.equal(recovered.average_cost, '14.00000000')
      assert.equal(recovered.unrealized_profit, '402.00000000')
      await put({ ...head, seq: 63 })
      const nextBuy = await trade(legacyId, order('GAME'), start)
      const saved = (await get(ACCOUNTS_PK, legacyId))!.positions.GAME
      assert.equal(saved.costAtoms, String(stockAtoms(938) + stockAtoms(nextBuy.trade.settled_amount)))
      assert.equal(nextBuy.state.tokens[0].average_cost, fixed(BigInt(saved.costAtoms) * 100000000n / BigInt(saved.atoms)))

      await put({ ...head, sk: MARKET_HEAD_SK, pricingModel: 'incompatible' })
      await assert.rejects(market.market(start), { code: 'incompatible_market' })
      await assert.rejects(market.ranks(start), { code: 'incompatible_market' })
    } finally {
      await db.send(new DeleteTableCommand({ TableName: table }))
      db.destroy()
    }
  },
)
