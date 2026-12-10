import { describe, expect, it } from 'vitest'
import { plainFirstLine, pushContent, type PushNotice } from '../server/utils/push/payload.ts'

const options = { appName: 'Acme Support', server: 'https://tickets.example.com' }
const reply: PushNotice = {
  id: 7,
  message: 'Jane replied on “Printer jams”',
  link: '/tickets/12#comment-40',
  firstLine: 'Try turning it off and on again',
}
const chat: PushNotice = {
  id: 8,
  message: 'Sam: my card was charged twice, number 4111…',
  summary: 'Sam sent a message',
  link: '/conversations/3',
}

describe('phone push content', () => {
  it('keeps to the headline by default: no text anyone wrote', () => {
    expect(pushContent(reply, { ...options, mode: 'title' })).toEqual({
      title: 'Acme Support',
      body: 'Jane replied on “Printer jams”',
      link: '/tickets/12#comment-40',
      server: 'https://tickets.example.com',
      tag: '/tickets/12',
    })
    // Chat notifications quote the message; the push uses the summary without it.
    expect(pushContent(chat, { ...options, mode: 'title' }).body).toBe('Sam sent a message')
  })

  it('adds the first line when admins choose it', () => {
    expect(pushContent(reply, { ...options, mode: 'first_line' }).body).toBe(
      'Jane replied on “Printer jams”\nTry turning it off and on again',
    )
    expect(pushContent(chat, { ...options, mode: 'first_line' }).body).toBe(chat.message)
  })

  it('never carries more than the notification: no ids, emails or other fields', () => {
    const content = pushContent({ ...reply, link: null }, { ...options, mode: 'first_line' })
    expect(Object.keys(content).sort()).toEqual(['body', 'server', 'tag', 'title'])
    expect(content.tag).toBe('n7')
  })

  it('shortens long text to one line', () => {
    const long = pushContent(
      { ...reply, message: 'x'.repeat(500), firstLine: `${'y'.repeat(400)}\nsecond line` },
      { ...options, mode: 'first_line' },
    )
    const [headline, line] = long.body!.split('\n')
    expect(headline!.length).toBeLessThanOrEqual(240)
    expect(line!.length).toBeLessThanOrEqual(240)
    expect(long.body).not.toContain('second line')
  })
})

describe('plainFirstLine', () => {
  it('takes the first line of Markdown as plain text', () => {
    expect(plainFirstLine('> quoted\n\n**Thanks**, see [the guide](https://example.com/guide) `now`\nmore')).toBe(
      'Thanks, see the guide now',
    )
    expect(plainFirstLine('```\ncode\n```\n- item one')).toBe('item one')
    expect(plainFirstLine('![screenshot](/files/1/a.png)')).toBeNull()
    expect(plainFirstLine('')).toBeNull()
  })
})
