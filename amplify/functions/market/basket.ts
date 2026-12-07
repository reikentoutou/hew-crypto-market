import { type Index, type Instrument } from '../../../shared/market'

// One leg atom is 10^-8 shares. One index unit owns 100 × opening weight / opening
// stock price shares. These are the smallest index lots with integral leg atoms.
export const baskets = {
  ALL_INDEX: {
    lot: 60n,
    legs: [
      ['GAME', 60n],
      ['CG', 75n],
      ['MUSIC', 240n],
      ['CAR', 48n],
      ['AI', 32n],
      ['WEB', 50n],
      ['IT_ADV', 40n],
    ],
  },
  IT_INDEX: {
    lot: 6n,
    legs: [
      ['AI', 16n],
      ['WEB', 25n],
      ['IT_ADV', 20n],
    ],
  },
} as const satisfies Record<Index, { lot: bigint; legs: readonly (readonly [Instrument, bigint])[] }>
