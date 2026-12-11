// POST /v1/send: a Tenzi server's pushes, signed with its relay key (protocol: packages/push/src/relay.ts).
import { relayHandler } from '../../utils/relay.ts'

export default relayHandler((relay, request, ctx) => relay.send(request, ctx))
