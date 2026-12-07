import type { MarginFill, MarginPosition } from './margin'
export const instruments = {
  GAME: {
    name: 'ゲーム学部',
    short_name: 'ゲーム学部',
    group: '学部銘柄',
    opening_price: '20',
    issued_shares: 25000,
    pool_shares: 2000,
    impact_depth_shares: 200,
    profile: '売買の影響が出やすく、短時間でも値動きが大きくなりやすい銘柄です。',
  },
  CG: {
    name: 'CG学部',
    short_name: 'CG学部',
    group: '学部銘柄',
    opening_price: '16',
    issued_shares: 31250,
    pool_shares: 4687.5,
    impact_depth_shares: 468.75,
    profile: '値動きは中程度で、同じ方向の注文が続くと価格にもその流れが表れます。',
  },
  MUSIC: {
    name: 'ミュージック学部',
    short_name: 'ミュージック学部',
    group: '学部銘柄',
    opening_price: '5',
    issued_shares: 100000,
    pool_shares: 30000,
    impact_depth_shares: 3000,
    profile: '開場時の株価は低めで、同じ金額の注文でも値動きは比較的穏やかです。',
  },
  CAR: {
    name: 'カーデザイン学部',
    short_name: 'カーデザイン学部',
    group: '学部銘柄',
    opening_price: '25',
    issued_shares: 20000,
    pool_shares: 8000,
    impact_depth_shares: 800,
    profile: '開場時の株価が最も高く、同じ金額の注文による変動率は小さめです。',
  },
  AI: {
    name: 'AIシステム開発専攻',
    short_name: 'AIシステム開発',
    group: 'IT学部',
    opening_price: '12.5',
    issued_shares: 40000,
    pool_shares: 2000,
    impact_depth_shares: 200,
    profile: '同じ金額を売買したときの価格への影響が最も大きい銘柄です。',
  },
  WEB: {
    name: 'WEB開発専攻',
    short_name: 'WEB開発',
    group: 'IT学部',
    opening_price: '8',
    issued_shares: 62500,
    pool_shares: 12500,
    impact_depth_shares: 1250,
    profile: '少額の注文では値動きが小さく、買いや売りが集中すると動きが大きくなります。',
  },
  IT_ADV: {
    name: '高度IT専攻',
    short_name: '高度IT',
    group: 'IT学部',
    opening_price: '10',
    issued_shares: 50000,
    pool_shares: 25000,
    impact_depth_shares: 2500,
    profile: '同じ金額の売買による値動きが最も小さく、ほかの銘柄との比較に向いています。',
  },
} as const
export const indices = {
  ALL_INDEX: { name: '全学部指数', short_name: '全学部指数', group: '指数' },
  IT_INDEX: { name: 'IT学部指数', short_name: 'IT学部指数', group: '指数' },
} as const
export type Instrument = keyof typeof instruments
export type Index = keyof typeof indices
export type MarketSymbol = Instrument | Index
export const symbols = Object.keys(instruments) as Instrument[]
export const indexSymbols = Object.keys(indices) as Index[]
export const isInstrument = (value: unknown): value is Instrument =>
  typeof value === 'string' && Object.hasOwn(instruments, value)
export const isMarketSymbol = (value: unknown): value is MarketSymbol =>
  isInstrument(value) || (typeof value === 'string' && Object.hasOwn(indices, value))
export interface MarketRow {
  symbol: MarketSymbol
  name: string
  short_name: string
  group: string
  price: string
  opening_price?: string
  issued_shares?: number
  impact_depth_shares?: number
  base_price: string
  impact_pct: string
  pool_shares?: number
  profile?: string
  history: string[]
  start_change: string
  change: string
  step: number
}
export interface MarketSnapshot {
  round_id: 'live'
  accepting: boolean
  status: 'active' | 'waiting' | 'closed'
  replay_minute: number
  replay_source_time: number
  market_opened_at: number
  step: number
  server_time: number
  ends_at: number | null
  remaining: number | null
  duration: number | null
  interval: 60
  elapsed: number
  tokens: MarketRow[]
  indices: MarketRow[]
}
export interface Candle {
  time: number
  open: string
  high: string
  low: string
  close: string
  volume: number
}
export interface Order {
  request_id: string
  symbol: MarketSymbol
  side: 'buy' | 'sell'
  amount: 100 | 300 | 500
}
export interface Fill extends Order {
  settled_amount: string
  quantity: string
  price: string
  step: number
  executed_at: number
}
export interface Quote extends Order {
  settled_amount: string
  quantity: string
  price: string
  step: number
  spot_price: string
  spot_after: string
  balance_after: number
}
export interface Position extends MarketRow {
  available_quantity: string
  quantity: string
  value: string
  change_amount: string
  average_cost: string | null
  unrealized_profit: string | null
  unrealized_return_pct: string | null
  bought: number
  sold: number
  profit: string
}
export interface Portfolio extends MarketSnapshot {
  margin_positions: MarginPosition[]
  margin_history: MarginFill[]
  margin_collateral: string
  margin_equity: string
  margin_unrealized_pnl: string
  player_id: string
  entry_id: string
  nickname: string
  joined_at: number
  initial_balance: number
  balance: number
  mark_total: string
  mark_profit: string
  mark_return_pct: string
  mark_spot_value: string
  mark_margin_equity: string
  total: string
  token_value: string
  profit: string
  return_pct: string
  benchmark_return_pct: string
  trade_count: number
  trades: Fill[]
  tokens: Position[]
  indices: Position[]
}
export interface Rank {
  rank: number
  nickname: string
  total: string
  profit: string
  return_pct: string
  mark_return_pct: string
}
