// @ts-check
/**
 * FCM for the Android app without the Google Services Gradle plugin and without a committed google-services.json:
 * the values that plugin would generate are written as Android string resources, from which Firebase starts by
 * itself. Read from TENZI_GOOGLE_SERVICES_JSON (the file's contents) or TENZI_GOOGLE_SERVICES_FILE (its path).
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export const PACKAGE = 'llc.chiba.tenzi'

const escape = (value) =>
  String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/'/g, "\\'").replace(/"/g, '\\"')

/** The resources for one google-services.json, for the app's package. */
export function firebaseResources(json, packageName = PACKAGE) {
  const config = typeof json === 'string' ? JSON.parse(json) : json
  const clients = Array.isArray(config?.client) ? config.client : []
  const client = clients.find((c) => c?.client_info?.android_client_info?.package_name === packageName)
  if (!client) throw new Error(`google-services.json has no Android app with the package name ${packageName}`)
  const values = {
    google_app_id: client.client_info.mobilesdk_app_id,
    gcm_defaultSenderId: config.project_info?.project_number,
    google_api_key: client.api_key?.[0]?.current_key,
    google_crash_reporting_api_key: client.api_key?.[0]?.current_key,
    project_id: config.project_info?.project_id,
    google_storage_bucket: config.project_info?.storage_bucket,
  }
  for (const key of ['google_app_id', 'gcm_defaultSenderId', 'google_api_key', 'project_id']) {
    if (!values[key]) throw new Error(`google-services.json is missing ${key}`)
  }
  const lines = Object.entries(values)
    .filter(([, value]) => value)
    .map(([name, value]) => `    <string name="${name}" translatable="false">${escape(value)}</string>`)
  return `<?xml version="1.0" encoding="utf-8"?>\n<!-- Written by scripts/firebase.mjs from TENZI_GOOGLE_SERVICES_JSON. Not committed. -->\n<resources>\n${lines.join('\n')}\n</resources>\n`
}

/** Writes (or, without a configuration, removes) the resources in the generated Android project. Returns whether FCM is on. */
export function writeFirebaseResources(file, env = process.env) {
  const raw =
    env.TENZI_GOOGLE_SERVICES_JSON ||
    (env.TENZI_GOOGLE_SERVICES_FILE && readFileSync(env.TENZI_GOOGLE_SERVICES_FILE, 'utf8'))
  if (!raw) {
    if (existsSync(file)) rmSync(file)
    return false
  }
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, firebaseResources(raw))
  return true
}
