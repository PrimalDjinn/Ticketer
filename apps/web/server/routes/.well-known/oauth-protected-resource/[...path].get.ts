/** RFC 9728 path-suffixed form: /.well-known/oauth-protected-resource/mcp describes /mcp. */
export default defineEventHandler((event) => {
  setHeader(event, 'access-control-allow-origin', '*')
  const path = `/${getRouterParam(event, 'path') ?? 'mcp'}`
  return protectedResourceMetadata(event, path === '/api/v1' ? '/api/v1' : '/mcp')
})
