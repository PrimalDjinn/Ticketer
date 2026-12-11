// Every other path and method: `404` with `not_found`, and `405` with `Allow: POST` for anything but POST /v1/send.
import { relayHandler } from '../utils/relay.ts'

export default relayHandler((relay, request) => relay(request))
