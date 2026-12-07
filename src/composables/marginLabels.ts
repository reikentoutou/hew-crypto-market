import type { MarginFill, MarginPosition } from '../../shared/margin'

export function directionLabel(direction: MarginPosition['direction']) {
  return direction === 'long' ? '買建' : '売建'
}

export function marginActionLabel(fill: MarginFill) {
  if (fill.action === 'open') return '新規建て'
  if (fill.reason === 'forced') return '強制決済'
  if (fill.reason === 'exhibition') return '展示終了決済'
  return '返済'
}
