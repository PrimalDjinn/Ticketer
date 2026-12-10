/**
 * When a task made from a support ticket moves to a done column, offers to resolve that ticket and close the
 * conversation it came from (ProjectCloseLinkedModal, in the default layout). Call `afterTaskChange` with the task's
 * `completedAt` from before the change and the task the server returned.
 */
export function useTaskDonePrompt() {
  const pending = useState<{ task: TaskDTO; support: TaskSupportDTO } | null>('task-done-prompt', () => null)

  async function afterTaskChange(completedBefore: TaskDTO['completedAt'], task: TaskDTO, support?: TaskSupportDTO | null) {
    if (completedBefore || !task.completedAt || !task.ticketId) return
    const linked = support !== undefined ? support : (await $fetch<TaskDetailDTO>(`/api/tasks/${task.id}`).catch(() => null))?.support
    if (!linked) return
    const ticketOpen = linked.ticket.status !== 'Resolved' && linked.ticket.status !== 'Closed'
    const conversationOpen = linked.conversation?.status === 'open'
    if (ticketOpen || conversationOpen) pending.value = { task, support: linked }
  }

  return { pending, afterTaskChange }
}
