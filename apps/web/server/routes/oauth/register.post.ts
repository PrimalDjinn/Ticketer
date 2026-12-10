/** RFC 7591 dynamic client registration, for MCP clients without a client ID metadata document. */
export default defineEventHandler((event) =>
  oauthEndpoint(event, async () => {
    const parsed = registrationBody.safeParse(await readBody(event).catch(() => null))
    if (!parsed.success) throw oauthError(400, 'invalid_client_metadata', parsed.error.issues[0]?.message ?? 'Bad registration')
    await limitAttempts(event, [authLimit('oauthRegister', clientAddressKey(event))])
    setResponseStatus(event, 201)
    return registerClient(parsed.data)
  }),
)
