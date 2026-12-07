import { onMounted, onScopeDispose, shallowRef, watch } from 'vue'

/** 非表示中は照会を休止し、画面・アカウント切替前の応答は破棄する。 */
export function usePolling<T>(
  key: () => string,
  load: () => Promise<T>,
  interval = 5000,
) {
  const data = shallowRef<T | null>(null)
  const error = shallowRef<unknown>(null)
  const loading = shallowRef(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  let version = 0
  let mounted = false
  function reset() {
    clearTimeout(timer)
    version++
    loading.value = false
  }
  async function refresh() {
    reset()
    if (!mounted || !key() || document.hidden) return
    const current = version
    loading.value = true
    try {
      const result = await load()
      if (current === version) {
        data.value = result
        error.value = null
      }
    } catch (reason) {
      if (current === version) error.value = reason
    } finally {
      if (current === version) {
        loading.value = false
        timer = setTimeout(refresh, interval)
      }
    }
  }
  watch(
    key,
    () => {
      data.value = null
      error.value = null
      void refresh()
    },
    { flush: 'sync' },
  )
  function onVisibility() {
    if (document.hidden) reset()
    else void refresh()
  }
  onMounted(() => {
    mounted = true
    document.addEventListener('visibilitychange', onVisibility)
    void refresh()
  })
  onScopeDispose(() => {
    mounted = false
    reset()
    document.removeEventListener('visibilitychange', onVisibility)
  })
  return { data, error, loading, refresh }
}
