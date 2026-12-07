import { replayLength } from './replay'
import type { Flow, Head } from './engine'
import { symbols } from '../../../shared/market'

export const marginMembers = 'MARGIN#ISSUE3'
export interface Breach {
  id: string
  position: string
  at: number
  reason: 'forced' | 'exhibition'
}
export interface RiskWork {
  end: number
  cursor?: string
  first?: Breach
}
export interface Risk {
  accounts: number
  through: number
  dirty: boolean
  work?: RiskWork
  observed?: { low: Flow; high: Flow }
}
export type RiskHead = Head & { risk?: Risk }

// A transaction cannot introduce another price change until all earlier prices
// have been inspected. The committed head carries both the watermark and cursor.
export function riskDue(head: RiskHead, now: number) {
  const risk = head.risk
  if (!risk?.accounts) return false
  const last = Math.floor(head.opened / 60) + replayLength - 1
  const minute = Math.min(last, Math.floor(Math.min(head.closesAt ?? Infinity, now) / 60))
  return (
    !!risk.work ||
    risk.dirty ||
    (head.closesAt !== undefined && now >= head.closesAt) ||
    minute > Math.floor(risk.through / 60)
  )
}

export function scanEnd(head: RiskHead, now: number) {
  const start = head.risk!.through
  const end = Math.max(start, Math.min(head.closesAt ?? Infinity, now))
  const finalReplayMinute = (Math.floor(head.opened / 60) + replayLength - 1) * 60
  // Once prices stop replaying, only new fills or the exhibition cutoff can change the result.
  return start >= finalReplayMinute ? end : Math.min(end, (Math.floor(start / 60) + 240) * 60)
}

export function* scanTimes(head: RiskHead, end: number) {
  const { through, dirty } = head.risk!
  if (dirty) yield through
  const last = Math.min(end, (Math.floor(head.opened / 60) + replayLength - 1) * 60)
  for (let at = (Math.floor(through / 60) + 1) * 60; at <= last; at += 60) yield at
  if (head.closesAt !== undefined && end === head.closesAt && end !== through) yield end
}

export function firstBreach(a: Breach | undefined, b: Breach): Breach {
  if (!a || a.at > b.at) return b
  if (a.at < b.at) return a
  if (a.id !== b.id) return a.id < b.id ? a : b
  return a.position < b.position ? a : b
}

// An atomic multi-leg close or a liquidation cascade can touch a price then
// reverse at the same timestamp. Keep its worst actual flow for each direction.
export function observedAt(head: RiskHead, time: number) {
  return head.risk?.dirty && head.risk.through === time ? head.risk.observed : undefined
}

export function flowExtremes(frames: Flow[]) {
  if (frames.length < 2) return undefined
  const low = { ...frames[0] },
    high = { ...frames[0] }
  let changed = false
  for (const frame of frames.slice(1)) {
    for (const symbol of symbols) {
      const value = BigInt(frame[symbol])
      if (value < BigInt(low[symbol])) {
        low[symbol] = frame[symbol]
        changed = true
      }
      if (value > BigInt(high[symbol])) {
        high[symbol] = frame[symbol]
        changed = true
      }
    }
  }
  return changed ? { low, high } : undefined
}
