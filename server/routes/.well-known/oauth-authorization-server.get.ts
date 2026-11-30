/** RFC 8414 authorization server metadata. */
export default defineEventHandler((event) => {
  setHeader(event, 'access-control-allow-origin', '*')
  setHeader(event, 'cache-control', 'public, max-age=3600')
  return authorizationServerMetadata(event)
})
