/** Every minute: checks the monitors that are due, and once an hour rolls up history (utils/monitoring.ts). */
export default defineTask({
  meta: { name: 'monitors:check', description: 'Check uptime monitors that are due' },
  async run({ context }) {
    return { result: await runJobRoute(context, '/_jobs/monitors', await knownSiteOrigin()) }
  },
})
