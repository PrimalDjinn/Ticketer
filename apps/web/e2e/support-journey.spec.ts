import { expect, test, type BrowserContext, type Page } from '@playwright/test'

/**
 * The support journey in a real browser, on a fresh database: the first admin signs up, a visitor chats, the team
 * replies and turns the chat into a ticket, and the ticket page and the command palette work. Steps run in order and
 * share the two browser sessions.
 */
test.describe.configure({ mode: 'serial' })

const stamp = Date.now().toString(36)
const subject = `Export broken ${stamp}`
const ADMIN = { email: 'e2e-admin@example.com', password: 'e2e-password-123' }

let admin: BrowserContext
let visitor: BrowserContext
let adminPage: Page
let visitorPage: Page
let ticketUrl = ''

test.beforeAll(async ({ browser }) => {
  admin = await browser.newContext()
  visitor = await browser.newContext()
  adminPage = await admin.newPage()
  visitorPage = await visitor.newPage()
})

test.afterAll(async () => {
  await admin?.close()
  await visitor?.close()
})

test('the first person to register becomes the admin', async () => {
  const page = adminPage
  await page.goto('/auth/register')
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
  await page.getByLabel('Email').fill(ADMIN.email)
  await page.getByLabel('Password', { exact: true }).fill(ADMIN.password)
  await page.getByLabel('Confirm password').fill(ADMIN.password)
  await page.getByRole('button', { name: 'Create account' }).click()

  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible()
})

test('a visitor opens the support chat and sends a message', async () => {
  const page = visitorPage
  await page.goto('/')
  await page.getByRole('button', { name: /^Start a chat/ }).click()
  const chat = page.getByRole('dialog', { name: 'Chat with support' })
  await chat.getByRole('textbox', { name: 'Subject' }).fill(subject)
  await chat.getByRole('textbox', { name: 'Message' }).fill('The CSV export fails with a 500')
  await chat.getByRole('button', { name: 'Send' }).click()

  await expect(chat.getByText('The CSV export fails with a 500')).toBeVisible()
})

test('the team replies, and the visitor sees the reply', async () => {
  const page = adminPage
  await page.goto('/conversations')
  await page.getByText(subject).first().click()
  await expect(page.getByText('The CSV export fails with a 500').first()).toBeVisible()

  const type = page.getByRole('radiogroup', { name: 'Message type' })
  await type.getByRole('radio', { name: 'Reply' }).click()
  await page.getByRole('textbox', { name: 'Message' }).fill('Thanks, we are looking at it')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByText('Thanks, we are looking at it', { exact: true })).toBeVisible()

  // Realtime (or the next poll) brings it to the visitor's open chat.
  const chat = visitorPage.getByRole('dialog', { name: 'Chat with support' })
  await expect(chat.getByText('Thanks, we are looking at it')).toBeVisible({ timeout: 30_000 })
})

test('the team adds an internal note and creates a ticket from the chat', async () => {
  const page = adminPage
  const type = page.getByRole('radiogroup', { name: 'Message type' })
  await type.getByRole('radio', { name: 'Internal note' }).click()
  await expect(type.getByRole('radio', { name: 'Internal note' })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('textbox', { name: 'Message' }).fill('Probably the new exporter')
  await page.getByRole('button', { name: 'Add note' }).click()
  await expect(page.getByText('Probably the new exporter', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Create ticket' }).click()
  const modal = page.getByRole('dialog', { name: 'Create a ticket from this conversation' })
  const copy = modal.getByRole('checkbox', { name: 'Copy the messages as comments' })
  const notes = modal.getByRole('checkbox', { name: 'Include 1 internal note' })
  await expect(copy).toBeChecked()
  await expect(notes).toBeChecked()
  // Without copying the messages, there is nothing to copy the notes with.
  await copy.click()
  await expect(notes).toBeDisabled()
  await copy.click()
  await expect(notes).toBeEnabled()
  await modal.getByRole('button', { name: 'Create ticket' }).click()
  await expect(modal).toBeHidden()

  await page.getByRole('link', { name: 'View ticket' }).first().click()
  await expect(page).toHaveURL(/\/tickets\/\d+$/)
  ticketUrl = new URL(page.url()).pathname
  await expect(page.getByText(subject).first()).toBeVisible()
  // The thread came along: the visitor's message, the reply and the note (marked internal).
  await expect(page.getByText('Thanks, we are looking at it').first()).toBeVisible()
  await expect(page.getByText('Probably the new exporter').first()).toBeVisible()
})

test('the visitor never sees the internal note', async () => {
  // In the chat, after a fresh load…
  const page = visitorPage
  await page.goto('/')
  await page.getByRole('button', { name: /^Start a chat/ }).click()
  const chat = page.getByRole('dialog', { name: 'Chat with support' })
  await expect(chat.getByText('Thanks, we are looking at it', { exact: true })).toBeVisible()
  await expect(chat.getByText('Probably the new exporter')).toHaveCount(0)

  // …and in what the ticket API gives their guest session.
  const ticketId = ticketUrl.split('/').pop()
  const response = await visitor.request.get(`/api/tickets/${ticketId}`)
  expect(response.ok()).toBe(true)
  const ticket = (await response.json()) as { comments: { body: string; internal?: boolean }[] }
  expect(ticket.comments.some((c) => c.body === 'Thanks, we are looking at it')).toBe(true)
  expect(ticket.comments.some((c) => c.internal || c.body === 'Probably the new exporter')).toBe(false)
})

test('the comment box remembers Reply or Internal note after a reload', async () => {
  const page = adminPage
  await page.goto(ticketUrl)
  const type = page.getByLabel('Comment type')
  const reply = type.getByRole('tab', { name: 'Reply' })
  const note = type.getByRole('tab', { name: 'Internal note' })
  // The choice is shared with the chat composer, where the last message was a note.
  await expect(note).toHaveAttribute('aria-selected', 'true')

  await reply.click()
  await expect(reply).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('Reply — visible to', { exact: false })).toBeVisible()
  await page.reload()
  await expect(reply).toHaveAttribute('aria-selected', 'true')

  await note.click()
  await expect(note).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('Internal note — only your team can see this')).toBeVisible()
  await page.reload()
  await expect(note).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('Internal note — only your team can see this')).toBeVisible()
})

test('Ctrl+K finds the ticket and opens it', async () => {
  const page = adminPage
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible()
  const palette = page.getByRole('dialog', { name: 'Search…' })
  // The heading is server-rendered, so it can show before the app has hydrated and the shortcut is listening. Press
  // again until the palette opens, but never once it's open (a second press would close it).
  await expect(async () => {
    if (!(await palette.isVisible())) await page.keyboard.press('Control+k')
    await expect(palette).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 20_000 })
  await palette.getByRole('textbox').fill(stamp)
  const result = palette
    .getByRole('listbox', { name: 'Results' })
    .getByRole('option', { name: new RegExp(subject) })
    .first()
  await expect(result).toBeVisible()
  await result.click()
  await expect(page).toHaveURL(ticketUrl)
})
