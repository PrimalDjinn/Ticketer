/** Settings → Plan (managed mode): the plan, usage against its limits, and where to change it. Self-hosted: `{ managed: false }`. */
export default defineEventHandler(async (event): Promise<PlanView> => {
  await requireAdmin(event)
  return planView(event)
})
