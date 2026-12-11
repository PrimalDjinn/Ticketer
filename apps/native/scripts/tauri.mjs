#!/usr/bin/env node
// Runs the Tauri CLI for Tenzi with signing set up from the environment, without touching tracked files:
// everything build-specific goes into an untracked overlay (.tauri/config.json) passed with `--config`.
//
//   node scripts/tauri.mjs build                 desktop installers for this computer
//   node scripts/tauri.mjs dev                   run the desktop app
//   node scripts/tauri.mjs android build --apk --aab
//   node scripts/tauri.mjs ios build             (macOS only)
//   node scripts/tauri.mjs ios build --target aarch64-sim --debug --no-sign   unsigned simulator .app (what CI builds)
//
// Environment (all optional locally; see apps/docs/guide/apps.md#building-the-apps):
//   TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD  updater signing key (`tauri signer generate`)
//   TAURI_UPDATER_PUBKEY        its public key; else updater.pub next to package.json
//   TENZI_UPDATE_URL            latest.json address (default: the newest GitHub release of ChibaLLC/tenzi)
//   TENZI_VERSION               version to stamp (CI: the tag without the v)
//   ANDROID_KEYSTORE_BASE64, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD   Android release signing
//   TENZI_GOOGLE_SERVICES_JSON  the Firebase project's google-services.json (contents), for FCM pushes on Android;
//                               or TENZI_GOOGLE_SERVICES_FILE, its path. Without it, Android uses UnifiedPush only.
//
// Without an updater key, local release builds get a throwaway one (in .tauri/, never committed) so the updater
// path is exercised; CI builds without the secret ship with updates turned off. Without an Android keystore, a
// throwaway one is made: such APKs install, but can't update an install signed with another key.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeFirebaseResources } from './firebase.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const work = join(root, '.tauri')
const srcTauri = join(root, 'src-tauri')
const isCI = !!process.env.CI
const args = process.argv.slice(2)
const platform = args[0] === 'android' || args[0] === 'ios' ? args[0] : 'desktop'
const command = platform === 'desktop' ? args[0] : args[1]
const releasing = command === 'build'

const DEFAULT_UPDATE_URL = 'https://github.com/ChibaLLC/tenzi/releases/latest/download/latest.json'
const DEV_KEY_PASSWORD = 'tenzi-dev-updater-key'
const DEV_KEYSTORE_PASSWORD = 'tenzi-dev-keystore'

mkdirSync(work, { recursive: true })
const overlay = { bundle: {}, plugins: { updater: {} } }
const env = { ...process.env }

function notice(title, message) {
  if (isCI) console.log(`::notice title=${title}::${message}`)
  else console.log(`ℹ ${title}: ${message}`)
}

// The CLI's own Node entry, run with this Node: no shell and no `pnpm`/`tauri` shims, which on Windows are .cmd files
// that spawn can't start without a shell. The CLI records this command for the Xcode and Gradle build phases.
const require = createRequire(join(root, 'package.json'))
const cliPackage = require.resolve('@tauri-apps/cli/package.json')
const cliEntry = join(dirname(cliPackage), JSON.parse(readFileSync(cliPackage, 'utf8')).bin.tauri)

function tauriCli(cliArgs, options = {}) {
  const result = spawnSync(process.execPath, [cliEntry, ...cliArgs], { cwd: root, stdio: 'inherit', env, ...options })
  if (result.error) console.error(`Couldn't run the Tauri CLI (${cliEntry}): ${result.error.message}`)
  if (result.status !== 0) process.exit(result.status ?? 1)
}

// ---------------------------------------------------------------------------------------------------------------------
// Version
// ---------------------------------------------------------------------------------------------------------------------
if (process.env.TENZI_VERSION) overlay.version = process.env.TENZI_VERSION.replace(/^v/, '')

// ---------------------------------------------------------------------------------------------------------------------
// Updater (desktop): public key in the app, private key signs the update bundles.
// ---------------------------------------------------------------------------------------------------------------------
if (platform === 'desktop') {
  let privateKey = process.env.TAURI_SIGNING_PRIVATE_KEY
  let password = process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD
  let publicKey =
    process.env.TAURI_UPDATER_PUBKEY ||
    (existsSync(join(root, 'updater.pub')) ? readFileSync(join(root, 'updater.pub'), 'utf8').trim() : '')

  if (!privateKey && !isCI && releasing) {
    const keyFile = join(work, 'dev-updater.key')
    if (!existsSync(keyFile)) {
      console.log('🔐 No updater key in the environment: making a throwaway one in .tauri/ for this computer.')
      tauriCli(['signer', 'generate', '--ci', '-p', DEV_KEY_PASSWORD, '-w', keyFile, '-f'])
    }
    privateKey = readFileSync(keyFile, 'utf8').trim()
    password = DEV_KEY_PASSWORD
    publicKey = readFileSync(`${keyFile}.pub`, 'utf8').trim()
  }

  if (publicKey) {
    overlay.plugins.updater = { pubkey: publicKey, endpoints: [process.env.TENZI_UPDATE_URL || DEFAULT_UPDATE_URL] }
  } else {
    notice(
      'Updates off',
      'No updater public key (TAURI_UPDATER_PUBKEY or updater.pub): this build will not look for updates.',
    )
  }
  if (privateKey && publicKey && releasing) {
    overlay.bundle.createUpdaterArtifacts = true
    env.TAURI_SIGNING_PRIVATE_KEY = privateKey
    env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD = password ?? ''
  } else {
    delete env.TAURI_SIGNING_PRIVATE_KEY
    delete env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD
    if (releasing) notice('Unsigned updates', 'No TAURI_SIGNING_PRIVATE_KEY: no update bundles are made.')
  }
}
if (process.env.TENZI_UPDATE_URL) env.TENZI_UPDATE_URL = process.env.TENZI_UPDATE_URL

// ---------------------------------------------------------------------------------------------------------------------
// Android: generated project, release signing.
// ---------------------------------------------------------------------------------------------------------------------
const androidDir = join(srcTauri, 'gen', 'android')

// keytool is a real executable (keytool.exe on Windows), so spawn needs no shell for it.
function findKeytool() {
  const keytool = process.platform === 'win32' ? 'keytool.exe' : 'keytool'
  for (const candidate of [process.env.JAVA_HOME && join(process.env.JAVA_HOME, 'bin', keytool), keytool].filter(
    Boolean,
  )) {
    if (spawnSync(candidate, ['-help'], { stdio: 'ignore' }).status === 0) return candidate
  }
  throw new Error('keytool not found: install a JDK (17 or later) or set JAVA_HOME.')
}

function androidSigning() {
  const alias = process.env.ANDROID_KEY_ALIAS || 'tenzi'
  let password = process.env.ANDROID_KEY_PASSWORD
  let keystore
  if (process.env.ANDROID_KEYSTORE_BASE64) {
    if (!password) throw new Error('ANDROID_KEY_PASSWORD is required with ANDROID_KEYSTORE_BASE64.')
    keystore = join(work, 'release.jks')
    writeFileSync(keystore, Buffer.from(process.env.ANDROID_KEYSTORE_BASE64.replace(/\s/g, ''), 'base64'), {
      mode: 0o600,
    })
  } else {
    keystore = join(work, 'throwaway.jks')
    password = DEV_KEYSTORE_PASSWORD
    if (!existsSync(keystore)) {
      notice(
        'Throwaway Android key',
        'No ANDROID_KEYSTORE_BASE64: signing with a new local key. These APKs cannot update installs signed with another key.',
      )
      execFileSync(
        findKeytool(),
        [
          '-genkeypair',
          '-keystore',
          keystore,
          '-alias',
          alias,
          '-keyalg',
          'RSA',
          '-keysize',
          '2048',
          '-validity',
          '10000',
          '-storepass',
          password,
          '-keypass',
          password,
          '-dname',
          'CN=Tenzi development, O=Tenzi, C=US',
        ],
        { stdio: 'inherit' },
      )
    }
  }
  // Read by the signing block below; ignored by git with the rest of gen/android.
  writeFileSync(
    join(androidDir, 'keystore.properties'),
    `storeFile=${keystore}\npassword=${password}\nkeyAlias=${alias}\n`,
    { mode: 0o600 },
  )
}

const SIGNING_MARKER = '// Tenzi release signing (scripts/tauri.mjs)'
function patchGradle() {
  const file = join(androidDir, 'app', 'build.gradle.kts')
  let gradle = readFileSync(file, 'utf8')
  if (gradle.includes(SIGNING_MARKER)) return
  if (!gradle.includes('import java.util.Properties')) gradle = `import java.util.Properties\n${gradle}`
  if (!gradle.includes('import java.io.FileInputStream')) gradle = `import java.io.FileInputStream\n${gradle}`
  const signing = `
    ${SIGNING_MARKER}
    signingConfigs {
        create("release") {
            val properties = Properties()
            val file = rootProject.file("keystore.properties")
            if (file.exists()) properties.load(FileInputStream(file))
            storeFile = properties.getProperty("storeFile")?.let { file(it) }
            storePassword = properties.getProperty("password")
            keyAlias = properties.getProperty("keyAlias")
            keyPassword = properties.getProperty("password")
        }
    }
`
  gradle = gradle.replace(/android\s*\{\n/, (match) => `${match}${signing}`)
  gradle = gradle.replace(
    /getByName\("release"\)\s*\{\n/,
    (match) => `${match}            signingConfig = signingConfigs.getByName("release")\n`,
  )
  if (!gradle.includes('signingConfig = signingConfigs.getByName("release")'))
    throw new Error(`Couldn't add release signing to ${file}; the Tauri template changed.`)
  writeFileSync(file, gradle)
}

if (platform === 'android' && command !== 'init') {
  if (!existsSync(androidDir)) tauriCli(['android', 'init', '--ci'])
  if (releasing) {
    androidSigning()
    patchGradle()
  }
  const fcm = writeFirebaseResources(join(androidDir, 'app', 'src', 'main', 'res', 'values', 'tenzi-firebase.xml'))
  if (!fcm)
    notice(
      'No FCM',
      'No TENZI_GOOGLE_SERVICES_JSON: this Android build gets pushes through UnifiedPush (e.g. ntfy) only.',
    )
}

// iOS: APNs needs the aps-environment entitlement in the generated Xcode project.
function patchEntitlements(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'build') patchEntitlements(path)
    else if (entry.name.endsWith('.entitlements')) {
      const plist = readFileSync(path, 'utf8')
      if (plist.includes('aps-environment')) continue
      const apsEntry = `\n\t<key>aps-environment</key>\n\t<string>${releasing ? 'production' : 'development'}</string>`
      writeFileSync(
        path,
        /<dict\s*\/>/.test(plist)
          ? plist.replace(/<dict\s*\/>/, `<dict>${apsEntry}\n</dict>`)
          : plist.replace('<dict>', `<dict>${apsEntry}`),
      )
    }
  }
}
if (platform === 'ios' && command !== 'init') {
  if (!existsSync(join(srcTauri, 'gen', 'apple'))) {
    if (process.platform !== 'darwin') throw new Error('iOS builds need macOS with Xcode.')
    tauriCli(['ios', 'init', '--ci'])
  }
  patchEntitlements(join(srcTauri, 'gen', 'apple'))
}

// ---------------------------------------------------------------------------------------------------------------------
// Run the CLI with the overlay.
// ---------------------------------------------------------------------------------------------------------------------
const overlayFile = join(work, 'config.json')
writeFileSync(overlayFile, `${JSON.stringify(overlay, null, 2)}\n`)
const takesConfig = ['dev', 'build'].includes(command)
const cliArgs = takesConfig
  ? [
      ...args.slice(0, platform === 'desktop' ? 1 : 2),
      '--config',
      overlayFile,
      ...args.slice(platform === 'desktop' ? 1 : 2),
    ]
  : args
tauriCli(cliArgs)
