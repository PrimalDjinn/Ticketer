/**
 * The desktop and mobile apps (apps/native, a Tauri shell around this web app). They sign in through the system
 * browser as a built-in public OAuth client (authorization code + PKCE, no secret) and then call this server with
 * bearer tokens, like a browser session but without cookies. See server/utils/native-app.ts.
 */
export const NATIVE_APP = {
  clientId: 'tenzi-app',
  name: 'Tenzi app',
  /** RFC 8252 private-use scheme, the reverse of the app's identifier (apps/native/src-tauri/tauri.conf.json). */
  redirectUris: ['llc.chiba.tenzi://oauth'],
  /** The one scope the app's grants carry: everything the person can do, as in the browser. Not an API scope. */
  scope: 'session',
  /** Where the app's pages come from: tauri://localhost on macOS, iOS and Linux, http://tauri.localhost on Windows and Android. */
  origins: ['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost'],
} as const

export function isNativeAppOrigin(origin: string | null | undefined) {
  return !!origin && (NATIVE_APP.origins as readonly string[]).includes(origin)
}
