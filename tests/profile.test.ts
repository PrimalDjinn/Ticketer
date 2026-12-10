import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanDisplayName, deviceLabel, displayNameProblem, isTimeZone, parseUserAgent, USERNAME_PATTERN } from '../shared/utils/profile.ts'

const UA = {
  chromeWindows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  edgeWindows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  firefoxLinux: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  safariMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  safariIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  chromeIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
  operaMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0',
  chromeOs: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
}

test('tells common browsers and systems apart', () => {
  assert.deepEqual(parseUserAgent(UA.chromeWindows), { browser: 'Chrome', os: 'Windows', mobile: false })
  assert.equal(deviceLabel(UA.edgeWindows), 'Edge on Windows')
  assert.equal(deviceLabel(UA.firefoxLinux), 'Firefox on Linux')
  assert.equal(deviceLabel(UA.safariMac), 'Safari on macOS')
  assert.deepEqual(parseUserAgent(UA.safariIphone), { browser: 'Safari', os: 'iOS', mobile: true })
  assert.equal(deviceLabel(UA.chromeIphone), 'Chrome on iOS')
  assert.deepEqual(parseUserAgent(UA.chromeAndroid), { browser: 'Chrome', os: 'Android', mobile: true })
  assert.equal(deviceLabel(UA.samsung), 'Samsung Internet on Android')
  assert.equal(deviceLabel(UA.operaMac), 'Opera on macOS')
  assert.equal(deviceLabel(UA.chromeOs), 'Chrome on ChromeOS')
})

test('falls back for missing or unusual user agents', () => {
  assert.equal(deviceLabel(null), 'Unknown browser')
  assert.equal(deviceLabel(''), 'Unknown browser')
  assert.equal(deviceLabel('curl/8.5.0'), 'curl')
})

test('accepts IANA time zones and refuses anything else', () => {
  for (const zone of ['UTC', 'Africa/Nairobi', 'America/Argentina/Buenos_Aires', 'Europe/London', 'Asia/Kolkata']) assert.equal(isTimeZone(zone), true, zone)
  for (const zone of ['', 'Mars/Olympus', 'nairobi', 'Africa/Nairobi; DROP', '../etc/passwd', 'x'.repeat(80)]) assert.equal(isTimeZone(zone), false, zone)
})

test('cleans display names and explains what is refused', () => {
  assert.equal(cleanDisplayName('  Jane   Doe '), 'Jane Doe')
  assert.equal(cleanDisplayName('   '), null)
  assert.equal(cleanDisplayName(null), null)
  assert.equal(displayNameProblem('Jane Doe'), null)
  assert.equal(displayNameProblem('Zoë Ōkami-Lee'), null)
  assert.match(displayNameProblem('@jane')!, /@/)
  assert.match(displayNameProblem('a'.repeat(61))!, /60/)
  assert.ok(displayNameProblem('Jane\u202eeoD'))
})

test('usernames follow the sign-up rule', () => {
  assert.ok(USERNAME_PATTERN.test('jane_doe'))
  assert.ok(!USERNAME_PATTERN.test('jd'))
  assert.ok(!USERNAME_PATTERN.test('jane doe'))
  assert.ok(!USERNAME_PATTERN.test('a'.repeat(31)))
})
