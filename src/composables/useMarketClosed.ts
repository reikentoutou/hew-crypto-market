import { ref, watch } from 'vue'
import type { MarketSnapshot } from '../../shared/market'

export function useMarketClosed(snapshot: () => MarketSnapshot | null) {
  const closed = ref(false)
  watch(
    snapshot,
    (market, _, cleanup) => {
      closed.value = Boolean(market?.status === 'closed')
      if (!market?.ends_at || closed.value) return
      const deadline = Date.now() + (market.ends_at - market.server_time) * 1000
      let timer: ReturnType<typeof setTimeout>
      function checkDeadline() {
        const remaining = deadline - Date.now()
        if (remaining <= 0) closed.value = true
        else timer = setTimeout(checkDeadline, Math.min(remaining, 86_400_000))
      }
      checkDeadline()
      cleanup(() => clearTimeout(timer))
    },
    { immediate: true },
  )
  return closed
}
