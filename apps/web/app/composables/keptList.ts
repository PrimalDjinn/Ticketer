import type { AsyncDataRequestStatus } from '#app'

/**
 * The states of a list loaded with useFetch, told apart: loading (nothing yet), failed (nothing ever loaded), stale
 * (a refresh failed: the last good results stay, with a note), and ready. Empty means a successful, empty answer,
 * never a failure. See DESIGN.md (loading, empty and error states).
 */
export function useKeptList<T>(result: { data: Ref<T[] | null | undefined>; status: Ref<AsyncDataRequestStatus> }) {
  const kept = shallowRef<T[] | null>(result.status.value === 'success' ? (result.data.value ?? []) : null)
  watch(
    [result.data, result.status],
    ([data, status]) => {
      if (status === 'success') kept.value = data ?? []
    },
    { immediate: true },
  )
  const loading = computed(
    () => kept.value === null && (result.status.value === 'pending' || result.status.value === 'idle'),
  )
  const failed = computed(() => kept.value === null && result.status.value === 'error')
  const stale = computed(() => kept.value !== null && result.status.value === 'error')
  const items = computed(() => kept.value ?? [])
  const empty = computed(() => kept.value !== null && kept.value.length === 0)
  /** Forget the last results (the question changed, so they no longer answer it): back to loading. */
  const reset = () => (kept.value = null)
  return { items, loading, failed, stale, empty, reset }
}

/**
 * The same states for one answer that isn't a list (Home's queue): `value` is the last good answer, or null while
 * loading or when nothing ever loaded.
 */
export function useKeptData<T>(result: {
  data: Ref<T | null | undefined>
  status: Ref<AsyncDataRequestStatus>
  error: Ref<{ status?: number; statusCode?: number } | null | undefined>
}) {
  const kept = shallowRef<T | null>(null)
  watch(
    [result.data, result.status, result.error],
    ([data, status, error]) => {
      if (error && [401, 403, 404].includes(error.status ?? error.statusCode ?? 0)) kept.value = null
      else if (status === 'success' && data != null) kept.value = data
    },
    { immediate: true, flush: 'sync' },
  )
  const loading = computed(() => kept.value === null && result.status.value !== 'error')
  const failed = computed(() => kept.value === null && result.status.value === 'error')
  const stale = computed(() => kept.value !== null && result.status.value === 'error')
  return { value: kept, loading, failed, stale, reset: () => (kept.value = null) }
}
