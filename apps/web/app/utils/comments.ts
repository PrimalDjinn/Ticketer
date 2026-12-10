import type { CommentNode } from '~/components/CommentItem.vue'

/** Builds the reply tree from a flat, chronologically ordered comment list. */
export function commentTree(list: CommentDTO[]): CommentNode[] {
  const nodes = new Map<number, CommentNode>()
  for (const c of list) nodes.set(c.id, { ...c, replies: [] })
  const roots: CommentNode[] = []
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined
    if (parent) parent.replies.push(node)
    else roots.push(node)
  }
  return roots
}

/** Ids of a comment and every reply below it. */
export function commentThreadIds(list: { id: number; parentId: number | null }[], rootId: number) {
  const ids = new Set([rootId])
  for (let grew = true; grew; ) {
    grew = false
    for (const c of list) {
      if (c.parentId && ids.has(c.parentId) && !ids.has(c.id)) {
        ids.add(c.id)
        grew = true
      }
    }
  }
  return ids
}

/**
 * The list after comment `id` was deleted: kept as an empty "removed" placeholder when it still has replies (`kept`),
 * otherwise gone (with anything below it, which the server only deletes along with it).
 */
export function withoutComment<T extends CommentDTO>(list: T[], id: number, kept: boolean): T[] {
  if (kept) return list.map((c) => (c.id === id ? { ...c, body: '', attachments: [] } : c))
  const gone = commentThreadIds(list, id)
  return list.filter((c) => !gone.has(c.id))
}

/** The list with an edited comment swapped in (unknown comments are ignored). */
export function withComment<T extends CommentDTO>(list: T[], comment: CommentDTO): T[] {
  return list.map((c) => (c.id === comment.id ? { ...c, ...comment } : c))
}

/** A comment deleted but kept for its replies: no text and no files. */
export function isRemoved(comment: Pick<CommentDTO, 'body' | 'attachments'>) {
  return !comment.body && !comment.attachments.length
}
