import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { test } from 'vitest'
import { NATIVE_APP, isNativeAppOrigin } from '../shared/utils/native-app.ts'

test('only the apps’ own origins count as the apps', () => {
  assert.equal(isNativeAppOrigin('tauri://localhost'), true)
  assert.equal(isNativeAppOrigin('http://tauri.localhost'), true)
  assert.equal(isNativeAppOrigin('https://tauri.localhost'), true)
  assert.equal(isNativeAppOrigin('https://tauri.localhost.example.com'), false)
  assert.equal(isNativeAppOrigin('http://localhost:3000'), false)
  assert.equal(isNativeAppOrigin('null'), false)
  assert.equal(isNativeAppOrigin(undefined), false)
})

test('the server’s app client matches the one the apps use', () => {
  // apps/native/src-tauri/src/core.rs signs in with these; a mismatch breaks sign-in on every platform.
  const core = readFileSync(fileURLToPath(new URL('../../native/src-tauri/src/core.rs', import.meta.url)), 'utf8')
  const constant = (name: string) => core.match(new RegExp(`pub const ${name}: &str = "([^"]+)"`))?.[1]
  assert.equal(constant('CLIENT_ID'), NATIVE_APP.clientId)
  assert.ok((NATIVE_APP.redirectUris as readonly string[]).includes(constant('REDIRECT_URI') ?? ''))
  assert.equal(constant('SCOPE'), NATIVE_APP.scope)
  // The redirect's scheme is the app's identifier reversed (RFC 8252), as the deep-link configuration registers it.
  const config = JSON.parse(
    readFileSync(fileURLToPath(new URL('../../native/src-tauri/tauri.conf.json', import.meta.url)), 'utf8'),
  )
  const scheme = new URL(NATIVE_APP.redirectUris[0]).protocol.slice(0, -1)
  assert.ok(config.plugins['deep-link'].desktop.schemes.includes(scheme))
  assert.equal(scheme, config.identifier)
})
