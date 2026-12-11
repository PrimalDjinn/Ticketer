/**
 * Scrolls to the section the URL's anchor names (`#paging`), and to `fallback` (or nowhere) without one. Pages scroll
 * inside their dashboard panel, which the router's own scrolling doesn't reach, and some sections load after the page:
 * look for the section for up to two seconds. A newer jump cancels an older lookup. Returns `scroll`, for a jump to the
 * section the anchor already names (the anchor doesn't change, so nothing else would scroll).
 */
export function useScrollToHash(fallback?: string) {
  const route = useRoute()
  let jump = 0
  async function scroll() {
    const mine = ++jump
    const id = route.hash.slice(1) || fallback
    if (!id) return
    for (let attempt = 0; attempt < 20; attempt++) {
      // A newer jump started: let it scroll.
      if (mine !== jump) return
      const section = document.getElementById(id)
      if (section) return section.scrollIntoView({ block: 'start' })
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }
  onMounted(() => route.hash && scroll())
  watch(() => route.hash, scroll)
  return { scroll }
}
