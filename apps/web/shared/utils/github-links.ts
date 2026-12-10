export interface SyncedLink {
  taskId: number
  projectKey: string
  taskNumber: number
  githubUrl: string
  comments: { id: number; githubId: number }[]
}

/** Translate destinations only; code samples and unknown mappings remain untouched. */
export function translateSyncedLinks(text: string, siteUrl: string, mappings: SyncedLink[], direction: 'github' | 'ticketer') {
  // The site's address: an origin, or an origin with the base path Ticketer is served at (`https://x.example/acme/`).
  const site = new URL(siteUrl)
  if (!site.pathname.endsWith('/')) site.pathname += '/'
  function destination(raw: string) {
    let url: URL
    try { url = new URL(raw) } catch { return raw }
    for (const mapping of mappings) {
      const github = new URL(mapping.githubUrl)
      const local = new URL(`projects/${mapping.projectKey}/${mapping.taskNumber}`, site)
      if (direction === 'github') {
        if (url.origin !== site.origin) continue
        const canonical = url.pathname === local.pathname
        const query = url.pathname === new URL(`projects/${mapping.projectKey}`, site).pathname && url.searchParams.get('task') === String(mapping.taskId)
        if (!canonical && !query) continue
        if (url.hash) {
          const comment = mapping.comments.find(c => url.hash === `#comment-${c.id}`)
          if (!comment) return raw
          github.hash = `issuecomment-${comment.githubId}`
        }
        return github.href
      }
      if (url.origin !== github.origin || url.pathname !== github.pathname) continue
      if (url.hash) {
        const comment = mapping.comments.find(c => url.hash === `#issuecomment-${c.githubId}`)
        if (!comment) return raw
        local.hash = `comment-${comment.id}`
      }
      return local.href
    }
    return raw
  }
  let fence: string | undefined
  return text.split(/(\r?\n)/).map(line => {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (marker) {
      if (!fence) fence = marker
      else if (marker[0] === fence[0] && marker.length >= fence.length && /^ {0,3}(`+|~+)\s*$/.test(line)) fence = undefined
      return line
    }
    if (fence || /^(?: {4}|\t)/.test(line)) return line
    return line.split(/(`+[^`]*(?:`(?!`)[^`]*)*?`+)/g).map((part, index) => {
      if (index % 2) return part
      return part.replace(/https?:\/\/[^\s<>"'`\[\]()]+/g, raw => {
        const suffix = /[.,;!?]+$/.exec(raw)?.[0] ?? ''
        return destination(suffix ? raw.slice(0, -suffix.length) : raw) + suffix
      })
    }).join('')
  }).join('')
}
