import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { inflateSync } from 'node:zlib'
import { basePricesAt, replayLength, replayPositiveIncreases, replaySourceTime } from '../amplify/functions/market/replay'
import archive from '../amplify/functions/market/data/replay-2024.json'
import { instruments, symbols } from '../shared/market'
import { scale, stockAtoms } from '../amplify/functions/market/curve'

test('the pinned 2024 archive covers regular minutes, including DST and early closes', () => {
  assert.equal(replayLength, 97740)
  const sourceIso = (index: number) => new Date(replaySourceTime(index) * 1000).toISOString()
  assert.equal(sourceIso(0), '2024-01-02T14:30:00.000Z')
  assert.equal(sourceIso(18329), '2024-03-08T20:59:00.000Z')
  assert.equal(sourceIso(18330), '2024-03-11T13:30:00.000Z')
  assert.equal(sourceIso(49349), '2024-07-03T16:59:00.000Z')
  assert.equal(sourceIso(49350), '2024-07-05T13:30:00.000Z')
  assert.equal(sourceIso(replayLength - 1), '2024-12-31T20:59:00.000Z')
  assert.equal(sourceIso(replayLength + 100), sourceIso(replayLength - 1))
  assert.deepEqual(basePricesAt(-1), basePricesAt(0))
  assert.deepEqual(basePricesAt(replayLength), basePricesAt(replayLength - 1))
  const digest = createHash('sha256').update(inflateSync(Buffer.from(archive.deltaZlibBase64, 'base64'))).digest('hex')
  assert.equal(digest, '42622baa97fb6eebf7f93897d8870d1cdc8fbd74bbaf17608b2c21d94877a42b')
})

test('each educational price starts from its own opening, and a missing trade carries only its own close', () => {
  for (const symbol of symbols) {
    assert.equal(basePricesAt(0)[symbol], stockAtoms(instruments[symbol].opening_price))
  }
  // TTWO の初めの2本と SPOT の欠測前後を固定版 Parquet から照合。
  const normalized = (opening: string, initialCents: bigint, closeCents: bigint) =>
    stockAtoms(opening) * (closeCents * scale / initialCents) / scale
  assert.equal(basePricesAt(1).GAME, normalized(instruments.GAME.opening_price, 15980n, 16022n))
  assert.equal(basePricesAt(49).MUSIC, normalized(instruments.MUSIC.opening_price, 18733n, 18671n))
  assert.equal(basePricesAt(50).MUSIC, basePricesAt(49).MUSIC)
  assert.equal(replaySourceTime(50) - replaySourceTime(49), 60)
  assert.equal(basePricesAt(51).MUSIC, normalized(instruments.MUSIC.opening_price, 18733n, 18695n))
})

test('the reserve input equals the sum of positive advances in actual HEWCoin atoms', () => {
  const expected = Object.fromEntries(symbols.map(symbol => [symbol, 0n]))
  let previous = basePricesAt(0)
  for (let i = 1; i < replayLength; i++) {
    const prices = basePricesAt(i)
    for (const symbol of symbols) {
      if (prices[symbol] > previous[symbol]) expected[symbol] += prices[symbol] - previous[symbol]
    }
    previous = prices
  }
  assert.deepEqual(replayPositiveIncreases(), expected)
})
