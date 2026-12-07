// Stock quantity, price and HEWCoin all use 10^-8 fixed-point atoms.
export const scale = 100_000_000n
export const ceilDiv = (amount: bigint, divisor: bigint) => (amount + divisor - 1n) / divisor
export const stockAtoms = (n: string | number) => {
  const value = String(n)
  const negative = value.startsWith('-')
  const [whole, fraction = ''] = (negative ? value.slice(1) : value).split('.')
  const atoms = BigInt(whole) * scale + BigInt(fraction.padEnd(8, '0'))
  return negative ? -atoms : atoms
}
export function marginal(base: bigint, depth: bigint, flow: bigint) {
  const capped = flow < -depth ? -depth : flow > depth ? depth : flow
  const price = (base * (20n * depth + capped)) / (20n * depth)
  // Quantizing the lower boundary downward would publish a price below 95%.
  const floor = ceilDiv(base * 95n, 100n)
  return price < floor ? floor : price
}
// Primitive of 1 + clamp(q / D, -1, 1) / 20, with common denominator
// 40D. Adjacent trades integrate exactly across both kinks and through zero.
function primitive(flow: bigint, depth: bigint) {
  const distance = flow < 0n ? -flow : flow
  const impact = distance <= depth ? distance * distance : depth * (2n * distance - depth)
  return 40n * depth * flow + impact
}
export function settlementFraction(base: bigint, depth: bigint, from: bigint, to: bigint) {
  return {
    numerator: base * (primitive(to, depth) - primitive(from, depth)),
    denominator: 40n * depth * scale,
  }
}
export function legSettlement(base: bigint, depth: bigint, from: bigint, to: bigint) {
  const { numerator, denominator } = settlementFraction(base, depth, from, to)
  return numerator >= 0n ? ceilDiv(numerator, denominator) : -numerator / denominator
}

// Financing uses a reversible discrete primitive. Keep the signed floor for
// negative flow as well: successive operations at one baseline telescope.
function cashPotential(base: bigint, depth: bigint, flow: bigint) {
  const n = base * primitive(flow, depth)
  const d = 40n * depth * scale
  return n >= 0n ? n / d : -ceilDiv(-n, d)
}
export function creditSettlement(base: bigint, depth: bigint, from: bigint, to: bigint) {
  const delta = cashPotential(base, depth, to) - cashPotential(base, depth, from)
  return delta < 0n ? -delta : delta
}
