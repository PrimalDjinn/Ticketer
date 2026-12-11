/**
 * The app's side of the desktop and mobile shell (apps/native/src-tauri/src): typed wrappers around its commands.
 * Tokens stay in Rust: the refresh token lives in the OS keychain, and pages only ever see a short-lived access
 * token, kept in memory.
 */
import { convertFileSrc, invoke } from '@tauri-apps/api/core'

export interface SavedServer {
  id: string
  /** The server's address with a trailing slash, including any path: `https://tenzi-app.chiba.llc/acme/`. */
  base: string
  name: string
  kind: 'hosted' | 'self-hosted'
  signedIn: boolean
  account: { name: string; email: string | null } | null
}

export interface ServerList {
  servers: SavedServer[]
  active: string | null
}

export interface CheckedServer {
  base: string
  name: string
  logoUrl: string | null
}

export interface AccessToken {
  token: string
  /** Milliseconds since the epoch. */
  expiresAt: number
}

export interface AppInfo {
  version: string
  platform: 'linux' | 'macos' | 'windows' | 'android' | 'ios'
  hostedAddress: string
}

export interface UpdateInfo {
  version: string
  notes: string | null
  /** Desktop installs it in place; Android opens this download in the browser. */
  url: string | null
  installable: boolean
}

export interface PushRegistration {
  provider: 'fcm' | 'apns' | 'unifiedpush'
  /** The FCM or APNs token, or the UnifiedPush endpoint; null while the distributor hasn't answered. */
  token: string | null
  p256dh?: string | null
  auth?: string | null
}

export interface TappedPush {
  /** A path on the server, such as `/tickets/12#comment-40`. */
  link: string
  /** The server's address (with any base path), so the app can switch to it first. */
  server: string | null
}

export const native = {
  info: () => invoke<AppInfo>('app_info'),
  servers: () => invoke<ServerList>('servers_list'),
  checkServer: (address: string) => invoke<CheckedServer>('server_check', { address }),
  addServer: (server: CheckedServer, kind: SavedServer['kind']) =>
    invoke<SavedServer>('server_add', { base: server.base, name: server.name, kind }),
  removeServer: (id: string) => invoke<void>('server_remove', { id }),
  activate: (id: string) => invoke<void>('server_activate', { id }),
  /** Opens the server's sign-in page in the system browser and resolves once the app has its tokens. */
  signIn: (id: string) => invoke<void>('auth_sign_in', { id }),
  cancelSignIn: () => invoke<void>('auth_cancel'),
  token: (id: string, force = false) => invoke<AccessToken>('auth_token', { id, force }),
  /** Forgets the tokens on this device and revokes them on the server. */
  signOut: (id: string) => invoke<void>('auth_sign_out', { id }),
  setAccount: (id: string, account: SavedServer['account']) => invoke<void>('server_set_account', { id, account }),
  notify: (title: string, body: string) => invoke<void>('notify', { title, body }),
  openExternal: (url: string) => invoke<void>('open_external', { url }),
  /** Downloads a server file (`/files/…`) with the app's token and opens it with the system. */
  openFile: (path: string) => invoke<void>('file_open', { path }),
  /** The phone's push registration (null on computers, or without Firebase and UnifiedPush). */
  pushRegister: (vapid: string | null) => invoke<PushRegistration | null>('push_register', { vapid }),
  pushUnregister: () => invoke<void>('push_unregister'),
  /** The push notification the person tapped since the last call. */
  pushTakeOpened: () => invoke<TappedPush | null>('push_take_opened'),
  checkUpdate: () => invoke<UpdateInfo | null>('update_check'),
  installUpdate: () => invoke<void>('update_install'),
}

/**
 * Server files (`/files/…`) need the app's token, which pages can't attach to `<img src>`: they load through the
 * shell's `server` protocol, which adds it (apps/native/src-tauri/src/proxy.rs).
 */
export function proxiedUrl(path: string) {
  return convertFileSrc(path, 'server')
}
