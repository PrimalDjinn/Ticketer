import assert from 'node:assert/strict'
import { test } from 'node:test'
import { firebaseResources } from './firebase.mjs'

// The shape Firebase downloads, with made-up values.
const config = {
  project_info: {
    project_number: '123456789012',
    project_id: 'tenzi-example',
    storage_bucket: 'tenzi-example.appspot.com',
  },
  client: [
    {
      client_info: {
        mobilesdk_app_id: '1:123:android:other',
        android_client_info: { package_name: 'com.example.other' },
      },
      api_key: [{ current_key: 'other' }],
    },
    {
      client_info: {
        mobilesdk_app_id: '1:123456789012:android:abc',
        android_client_info: { package_name: 'llc.chiba.tenzi' },
      },
      api_key: [{ current_key: 'AIzaExample' }],
    },
  ],
}

test('writes the values the Google Services plugin would, for the app', () => {
  const xml = firebaseResources(JSON.stringify(config))
  assert.match(xml, /<string name="google_app_id" translatable="false">1:123456789012:android:abc<\/string>/)
  assert.match(xml, /<string name="gcm_defaultSenderId" translatable="false">123456789012<\/string>/)
  assert.match(xml, /<string name="google_api_key" translatable="false">AIzaExample<\/string>/)
  assert.match(xml, /<string name="project_id" translatable="false">tenzi-example<\/string>/)
  assert.doesNotMatch(xml, /other/)
})

test('refuses a configuration for another app', () => {
  assert.throws(() => firebaseResources({ ...config, client: [config.client[0]] }), /llc\.chiba\.tenzi/)
})
