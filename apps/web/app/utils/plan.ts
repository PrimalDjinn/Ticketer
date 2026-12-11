/** Labels for Settings → Plan (managed mode). */
export const PLAN_LIMIT_LABELS: Record<PlanUsage['name'], string> = {
  seats: 'Seats (admins and members)',
  viewers: 'Viewers',
  monitors: 'Monitors',
  storageBytes: 'File storage',
  aiCredits: 'AI credits this month',
  alertChannels: 'Alert channels',
  automations: 'Automations',
}

export function formatPlanAmount(name: PlanUsage['name'], value: number) {
  return name === 'storageBytes' ? formatPlanBytes(value) : value.toLocaleString()
}

/** The banner shown in Settings: the plan can't be verified, or a limit is reached or nearly (90%). */
export function planBanner(
  plan: PlanView | null | undefined,
): { color: 'warning' | 'error'; title: string; description: string } | null {
  if (!plan?.managed) return null
  if (plan.problem)
    return {
      color: plan.status === 'unverified' ? 'error' : 'warning',
      title: plan.status === 'unverified' ? 'Your plan could not be verified' : 'Your plan needs renewing',
      description: `${plan.problem} Everything you have keeps working; adding more may be limited. Contact ${plan.managedBy} if this lasts.`,
    }
  const full = plan.usage.filter((u) => u.ratio !== null && u.max !== null && u.used >= u.max)
  if (full.length)
    return {
      color: 'error',
      title: 'You’ve reached a limit of your plan',
      description: `${full.map((u) => PLAN_LIMIT_LABELS[u.name]).join(', ')}: nothing more can be added until the plan changes or some is removed.`,
    }
  const near = plan.usage.filter((u) => u.ratio !== null && u.ratio >= 0.9)
  if (near.length)
    return {
      color: 'warning',
      title: 'You’re close to a limit of your plan',
      description: `${near.map((u) => PLAN_LIMIT_LABELS[u.name]).join(', ')}: 90% or more used.`,
    }
  return null
}
