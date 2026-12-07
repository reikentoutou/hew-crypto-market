import { computed } from 'vue'
import { api } from '../api'
import { signedIn } from '../auth'
import type { Portfolio } from '../../shared/market'
import { usePolling } from './usePolling'
import { errorCode } from './presentation'

export function usePortfolio(enabled: () => boolean = () => true) {
  const query = usePolling(
    () => (enabled() && signedIn('player') ? 'portfolio' : ''),
    () => api<Portfolio>('/me/portfolio', { role: 'player' }),
  )
  const needsProfile = computed(
    () => errorCode(query.error.value) === 'not_joined',
  )
  return { ...query, needsProfile }
}
