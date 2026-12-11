/** Every minute: carries on with a workspace export that is queued or in progress (utils/exports.ts). See utils/jobs.ts. */
export default defineTask({
  meta: { name: 'exports:run', description: 'Continue workspace exports in progress' },
  async run({ context }) {
    return { result: await runJobRoute(context, '/_jobs/exports', await knownSiteOrigin()) }
  },
})
