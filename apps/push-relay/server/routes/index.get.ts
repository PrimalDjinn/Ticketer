// GET /: the same as /healthz.
import { relayHandler } from '../utils/relay.ts'

export default relayHandler((relay) => relay.health())
