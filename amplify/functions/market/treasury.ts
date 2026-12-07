import { symbols } from '../../../shared/market'
import { operatorOpeningCash, operatorOpeningShares } from '../../../shared/treasury'
import { ACCOUNTS_PK, opening, scale, type Account } from './engine'

export const operatorId = 'OPERATOR#TREASURY'
export function openingTreasury(opened: number): Account {
  const positions: Account['positions'] = {}
  let acquisitionCost = 0n
  for (const symbol of symbols) {
    const shares = BigInt(operatorOpeningShares)
    const cost = shares * opening(symbol)
    positions[symbol] = { atoms: String(shares * scale), boughtAtoms: String(cost), soldAtoms: '0' }
    acquisitionCost += cost
  }
  return {
    pk: ACCOUNTS_PK,
    sk: operatorId,
    kind: 'operator',
    nickname: '運営口座',
    initial: operatorOpeningCash + Number(acquisitionCost / scale),
    cash: operatorOpeningCash,
    benchmark: String(100n * scale),
    joined: opened,
    count: 0,
    positions,
    recent: [],
  }
}
