import type { Instrument } from './market'

export type MarginDirection = 'long' | 'short'
export type MarginReason = 'manual' | 'forced' | 'exhibition'
export type MarginOrder =
  | {
      action: 'open'
      request_id: string
      symbol: Instrument
      direction: MarginDirection
      collateral: 100 | 300 | 500
      leverage: 1 | 2
    }
  | { action: 'close'; request_id: string; position_id: string }
  | { action: 'close_all'; request_id: string }
export interface MarginPosition {
  position_id: string
  symbol: Instrument
  direction: MarginDirection
  collateral: string
  leverage: 1 | 2
  quantity: string
  entry_price: string
  current_price: string
  notional: string
  borrowed_cash: string
  frozen_proceeds: string
  unrealized_pnl: string
  equity: string
  liquidation_equity: string
  risk_ratio: string
  risk_status: 'normal' | 'liquidation'
  opened_at: number
}
export interface MarginFill {
  request_id: string
  position_id: string
  symbol: Instrument
  action: 'open' | 'close'
  direction: MarginDirection
  leverage: 1 | 2
  collateral: string
  quantity: string
  price: string
  settled_amount: string
  realized_pnl: string
  returned_collateral: string
  reason: MarginReason
  executed_at: number
}
export interface MarginQuote {
  request_id: string
  action: MarginOrder['action']
  step: string
  collateral: string
  notional: string
  balance_after: number
  positions: MarginPosition[]
  fills: MarginFill[]
}
