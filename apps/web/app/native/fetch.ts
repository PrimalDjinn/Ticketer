/**
 * The apps' `$fetch`. Nuxt creates its client `$fetch` once, when the app loads, and `useFetch`/`useRequestFetch` keep
 * that instance; the server is only known later (app/native/plugin.client.ts). In the apps' build, nuxt.config.ts
 * swaps Nuxt's fetch template for this delegating one, so every caller follows `setServerFetch`.
 */
type Fetch = typeof globalThis.$fetch

let initial: Fetch
let current: Fetch

export function delegatingFetch(base: Fetch): Fetch {
  initial = current = base
  const delegate = ((request: Parameters<Fetch>[0], options?: Parameters<Fetch>[1]) =>
    current(request, options)) as Fetch
  return Object.assign(delegate, {
    raw: ((request: Parameters<Fetch['raw']>[0], options?: Parameters<Fetch['raw']>[1]) =>
      current.raw(request, options)) as Fetch['raw'],
    create: ((defaults: Parameters<Fetch['create']>[0]) => current.create(defaults)) as Fetch['create'],
    // ofetch's plain fetch, which Nitro's type leaves out.
    native: (...args: Parameters<typeof fetch>) => (current as unknown as { native: typeof fetch }).native(...args),
  })
}

/** The instance Nuxt made, before any server was chosen. */
export function baseFetch() {
  return initial
}

export function setServerFetch(next: Fetch) {
  current = next
}
