// GET /healthz: which providers and key sources are set up.
import { relayHandler } from '../utils/relay.ts'

export default relayHandler((relay) => relay.health())
