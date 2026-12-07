import {
  indices,
  instruments,
  isInstrument,
  type MarketSymbol,
} from '../../shared/market'

export function positionUnit(symbol: MarketSymbol) {
  return isInstrument(symbol) ? '株' : '口'
}

export function marketName(symbol: MarketSymbol) {
  return isInstrument(symbol) ? instruments[symbol].name : indices[symbol].name
}

export function amount(value: number | string, digits = 2) {
  return Number(value).toLocaleString('ja-JP', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
}
export function quantity(value: number | string) {
  return Number(value).toLocaleString('ja-JP', { maximumFractionDigits: 8 })
}
export function percent(value: number | string) {
  const rounded = Number(Number(value).toFixed(2)) || 0
  return `${rounded > 0 ? '+' : ''}${amount(rounded)}%`
}
export function trend(value: number | string) {
  const rounded = Number(Number(value).toFixed(2))
  return rounded > 0 ? 'up' : rounded < 0 ? 'down' : ''
}
const dateTime = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
export function jst(seconds: number) {
  return dateTime.format(seconds * 1000)
}
export function message(reason: unknown) {
  return reason instanceof Error
    ? reason.message
    : '読み込みに失敗しました。もう一度お試しください。'
}
export function errorCode(reason: unknown) {
  return reason && typeof reason === 'object' && 'code' in reason
    ? String(reason.code)
    : ''
}
export function errorStatus(reason: unknown) {
  return reason && typeof reason === 'object' && 'status' in reason
    ? Number(reason.status)
    : 0
}
