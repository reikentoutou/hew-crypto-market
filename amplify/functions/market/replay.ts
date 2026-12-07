import { inflateSync } from 'node:zlib'
import { instruments, isInstrument, symbols, type Instrument } from '../../../shared/market'
import { scale, stockAtoms } from './curve'
import archive from './data/replay-2024.json'

export const replayLength = archive.length
const formatSymbols = archive.symbols.filter(isInstrument)
if (formatSymbols.length !== symbols.length || symbols.some(symbol => !formatSymbols.includes(symbol))) {
  throw new Error('Unexpected instruments in the historical replay')
}

const offsets = new Map(formatSymbols.map((symbol, i) => [symbol, (i + 1) * replayLength]))
const openings = Object.fromEntries(symbols.map(symbol => [symbol, stockAtoms(instruments[symbol].opening_price)])) as Record<Instrument, bigint>

let columns: Buffer | undefined
let increases: Record<Instrument, bigint> | undefined

function decodedColumns(): Buffer {
  if (columns) return columns
  const bytes = inflateSync(Buffer.from(archive.deltaZlibBase64, 'base64'))
  const columnBytes = replayLength * 4
  if (replayLength < 1 || bytes.length !== columnBytes * (symbols.length + 1)) {
    throw new Error('Invalid historical replay dimensions')
  }
  for (let start = 0; start < bytes.length; start += columnBytes) {
    let value = 0
    for (let i = start; i < start + columnBytes; i += 4) {
      value += bytes.readInt32LE(i)
      bytes.writeInt32LE(value, i)
    }
  }
  columns = bytes
  return bytes
}

function replayIndex(minute: number) {
  if (Number.isNaN(minute)) throw new RangeError('Invalid replay minute')
  return Math.min(replayLength - 1, Math.max(0, Math.floor(minute)))
}

function baseAt(bytes: Buffer, symbol: Instrument, offset: number): bigint {
  return openings[symbol] * BigInt(bytes.readInt32LE(offset * 4)) / scale
}

export function basePricesAt(minute: number): Record<Instrument, bigint> {
  const index = replayIndex(minute)
  const bytes = decodedColumns()
  const prices = {} as Record<Instrument, bigint>
  for (const [symbol, offset] of offsets) prices[symbol] = baseAt(bytes, symbol, offset + index)
  return prices
}

export function replaySourceTime(minute: number): number {
  return decodedColumns().readInt32LE(replayIndex(minute) * 4) * 60
}

// 準備金の計算には、ゲーム単位に丸めた価格同士の正の差だけを積算する。
export function replayPositiveIncreases(): Record<Instrument, bigint> {
  if (increases) return { ...increases }
  const bytes = decodedColumns()
  const totals = {} as Record<Instrument, bigint>
  for (const [symbol, offset] of offsets) {
    let total = 0n
    let previous = baseAt(bytes, symbol, offset)
    for (let i = 1; i < replayLength; i++) {
      const price = baseAt(bytes, symbol, offset + i)
      if (price > previous) total += price - previous
      previous = price
    }
    totals[symbol] = total
  }
  increases = totals
  return { ...totals }
}
