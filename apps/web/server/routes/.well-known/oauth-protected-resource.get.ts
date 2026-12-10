/** RFC 9728 protected resource metadata for the MCP server (and the API, which accepts the same tokens). */
export default defineEventHandler((event) => {
  setHeader(event, 'access-control-allow-origin', '*')
  return protectedResourceMetadata(event)
})
