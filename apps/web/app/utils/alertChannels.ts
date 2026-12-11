/** Each kind of alert channel: its name, icon and the fields an admin fills in (Settings > Alert channels). */
export type AlertChannelType = AlertChannelDTO['type']

export interface AlertChannelField {
  key: string
  label: string
  placeholder?: string
  secret?: boolean
  list?: boolean
  textarea?: boolean
  optional?: boolean
}

export const alertChannelTypes: Record<AlertChannelType, { label: string; icon: string; fields: AlertChannelField[] }> =
  {
    slack: {
      label: 'Slack',
      icon: 'i-simple-icons-slack',
      fields: [
        { key: 'url', label: 'Incoming webhook URL', placeholder: 'https://hooks.slack.com/services/…', secret: true },
      ],
    },
    mattermost: {
      label: 'Mattermost',
      icon: 'i-simple-icons-mattermost',
      fields: [
        { key: 'url', label: 'Incoming webhook URL', placeholder: 'https://chat.example.com/hooks/…', secret: true },
        { key: 'channel', label: 'Channel', optional: true },
      ],
    },
    discord: {
      label: 'Discord',
      icon: 'i-simple-icons-discord',
      fields: [{ key: 'url', label: 'Webhook URL', placeholder: 'https://discord.com/api/webhooks/…', secret: true }],
    },
    teams: {
      label: 'Microsoft Teams',
      icon: 'i-lucide-users',
      fields: [{ key: 'url', label: 'Incoming webhook or workflow URL', secret: true }],
    },
    telegram: {
      label: 'Telegram',
      icon: 'i-simple-icons-telegram',
      fields: [
        { key: 'botToken', label: 'Bot token', secret: true },
        { key: 'chatId', label: 'Chat ID' },
      ],
    },
    ntfy: {
      label: 'ntfy',
      icon: 'i-lucide-bell-ring',
      fields: [
        { key: 'url', label: 'Topic URL', placeholder: 'https://ntfy.sh/your-topic' },
        { key: 'token', label: 'Access token', secret: true, optional: true },
      ],
    },
    email: {
      label: 'Email',
      icon: 'i-lucide-mail',
      fields: [{ key: 'to', label: 'Addresses, one per line', list: true, textarea: true }],
    },
    whatsapp: {
      label: 'WhatsApp (Meta)',
      icon: 'i-simple-icons-whatsapp',
      fields: [
        { key: 'phoneNumberId', label: 'Phone number ID' },
        { key: 'accessToken', label: 'Access token', secret: true },
        { key: 'to', label: 'Numbers, one per line', list: true, textarea: true, placeholder: '+254700000000' },
        { key: 'template', label: 'Approved template name', optional: true },
        { key: 'language', label: 'Template language', optional: true, placeholder: 'en' },
      ],
    },
    twilio: {
      label: 'WhatsApp or SMS (Twilio)',
      icon: 'i-lucide-message-square-text',
      fields: [
        { key: 'accountSid', label: 'Account SID' },
        { key: 'authToken', label: 'Auth token', secret: true },
        { key: 'from', label: 'From', placeholder: 'whatsapp:+14155238886 or +15551234567' },
        { key: 'to', label: 'To, one per line', list: true, textarea: true, placeholder: 'whatsapp:+254700000000' },
      ],
    },
    apprise: {
      label: 'Apprise (100+ services)',
      icon: 'i-lucide-megaphone',
      fields: [
        { key: 'url', label: 'Apprise API address', placeholder: 'https://apprise.example.com' },
        {
          key: 'urls',
          label: 'Apprise URLs',
          optional: true,
          secret: true,
          placeholder: 'pover://user@token, pagerduty://…',
        },
        { key: 'key', label: 'Or a stored configuration key', optional: true },
        { key: 'token', label: 'Bearer token', optional: true, secret: true },
      ],
    },
    webhook: { label: 'Signed webhook', icon: 'i-lucide-webhook', fields: [{ key: 'url', label: 'URL' }] },
    http: {
      label: 'Custom HTTP request',
      icon: 'i-lucide-send',
      fields: [
        { key: 'url', label: 'URL', placeholder: 'https://api.example.com/page?service={{monitor}}' },
        { key: 'method', label: 'Method', placeholder: 'POST' },
        {
          key: 'headers',
          label: 'Headers, one per line',
          textarea: true,
          optional: true,
          secret: true,
          placeholder: 'Content-Type: application/json\nAuthorization: Bearer …',
        },
        {
          key: 'body',
          label: 'Body',
          textarea: true,
          optional: true,
          placeholder: '{ "text": "{{message}}", "service": "{{monitor}}", "status": "{{status}}" }',
        },
      ],
    },
  }
