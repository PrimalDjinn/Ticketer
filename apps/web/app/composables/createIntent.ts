/**
 * The sidebar's **New** menu opens a page with `?new=1` (a project, Monitoring, People): that page calls `open` once
 * it's ready and drops the parameter, so Back doesn't open the form again.
 */
export function useCreateIntent(open: () => void, allowed: MaybeRefOrGetter<boolean> = true) {
  const route = useRoute()
  const router = useRouter()
  async function check() {
    if (route.query.new !== '1' || !toValue(allowed)) return
    const { new: _new, ...query } = route.query
    await router.replace({ query, hash: route.hash })
    open()
  }
  onMounted(check)
  watch(() => route.query.new, check)
}
