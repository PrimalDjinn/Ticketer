/**
 * The signed-in person's unread notifications: the latest 50 (`items`, for the list) and how many there are in all
 * (`unread`, for the bell's count).
 */
export function useNotifications() {
  const items = useState<NotificationDTO[]>('notifications', () => [])
  const unread = useState<number>('notifications-unread', () => 0)
  const readVersion = useState('notifications-read-version', () => 0)
  const { loggedIn } = useUserSession()
  const request = useRequestFetch()

  async function refreshCount() {
    if (!loggedIn.value) {
      unread.value = 0
      return
    }
    unread.value = (await request<{ count: number }>('/api/notifications/unread-count').catch(() => ({ count: unread.value }))).count
  }

  async function refresh() {
    if (!loggedIn.value) {
      items.value = []
      unread.value = 0
      return
    }
    const [list] = await Promise.all([request<NotificationDTO[]>('/api/notifications').catch(() => items.value), refreshCount()])
    items.value = list
  }

  /** Another account signed in without a reload: forget the last person's. */
  function clear() {
    items.value = []
    unread.value = 0
  }

  async function markRead(id: number) {
    if (items.value.some((n) => n.id === id)) unread.value = Math.max(0, unread.value - 1)
    items.value = items.value.filter((n) => n.id !== id)
    await $fetch(`/api/notifications/${id}/read`, { method: 'POST' })
      .then(() => { readVersion.value++ })
      .catch(() => {})
  }

  async function markAllRead() {
    items.value = []
    unread.value = 0
    await $fetch('/api/notifications/read-all', { method: 'POST' })
      .then(() => { readVersion.value++ })
      .catch(() => {})
  }

  return { items, unread, refresh, refreshCount, clear, markRead, markAllRead }
}

/** Installed once from the default layout: live notifications, toasts, sound and OS notifications when hidden. */
export function useNotificationFeed() {
  const { items, unread, refresh } = useNotifications()
  const toast = useToast()
  const { site } = useSite()

  onRealtime('notification', (notification) => {
    if (items.value.some((n) => n.id === notification.id)) return
    items.value = [notification, ...items.value]
    unread.value++
    toast.add({
      title: notification.message,
      icon: 'i-lucide-bell',
      actions: notification.link ? [{ label: 'Open', to: notification.link, variant: 'outline' }] : undefined,
    })
    if (document.visibilityState === 'hidden') {
      new Audio('/notification.mp3').play().catch(() => {})
      // With push on, the service worker shows it (also when the tab is closed); otherwise show it from the page.
      // The desktop and mobile apps show their own (app/native/plugin.client.ts).
      if (!__NATIVE__ && !usePush().subscribed.value && 'Notification' in window && Notification.permission === 'granted') {
        new Notification(site.value.name, { body: notification.message })
      }
    }
  })
  onRealtimeResync(refresh)
  // The count shows on every page, so load it with the shell, not when the list first opens.
  onMounted(refresh)

  return { items, unread, refresh }
}
