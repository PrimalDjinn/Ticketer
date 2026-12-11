import { sql } from 'drizzle-orm'
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core'

const createdAt = () =>
  integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .default(sql`(unixepoch() * 1000)`)

export const companies = sqliteTable('companies', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
})

/**
 * Registered people and anonymous guests share one table so a guest who later signs up keeps their tickets and
 * chats: registering fills in email/password on the same row.
 */
export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  email: text('email').unique(),
  name: text('name').unique(),
  passwordHash: text('password_hash'),
  /**
   * Internal people: admin (manages people, projects and support), member (works on tasks and support), viewer
   * (read-only). external: someone outside the team; sees their own and public tickets and chats with support.
   */
  role: text('role', { enum: ['admin', 'member', 'viewer', 'external'] })
    .notNull()
    .default('member'),
  isGuest: integer('is_guest', { mode: 'boolean' }).notNull().default(true),
  companyId: integer('company_id').references(() => companies.id, { onDelete: 'set null' }),
  /** Email a copy of notifications. Null: the default for the role (on for people outside the team, off for the team). */
  emailNotifications: integer('email_notifications', { mode: 'boolean' }),
  /** Remind me about tasks assigned to me (or that I follow, when unassigned) the day before and on the day they're due. */
  taskReminders: integer('task_reminders', { mode: 'boolean' }).notNull().default(true),
  /** Set for an installed app's own account (its "bot"): the app it belongs to. Bots have no email or password. */
  botAppId: text('bot_app_id'),
  /** The name shown to others (any characters). Null: the username (`name`) is shown. `@mentions` use the username. */
  displayName: text('display_name'),
  /** IANA time zone (e.g. `Africa/Nairobi`) chosen on the Account page. Null: the browser's. */
  timeZone: text('time_zone'),
  /** Blob pathname of the profile picture (`avatars/<random>.<ext>`). The random part makes the URL unguessable. */
  avatarKey: text('avatar_key'),
  /** Set when an admin suspends the account: no sign-in, sessions and tokens stop working, history stays. */
  suspendedAt: integer('suspended_at', { mode: 'timestamp_ms' }),
  /** The admin who suspended it (no foreign key: adding one would rebuild this table on existing databases). */
  suspendedById: text('suspended_by_id'),
  /**
   * When two-factor sign-in was turned on: an authenticator app (`totp_authenticators`) or a passkey (`passkeys`) was
   * added. Null: off. Kept here so the session check and the Members page need no extra query.
   */
  twoFactorAt: integer('two_factor_at', { mode: 'timestamp_ms' }),
  createdAt: createdAt(),
})

/**
 * One row per signed-in browser (the sealed session cookie carries its id), so people can see their devices and sign
 * one out. A session whose row is missing or revoked is refused. API tokens are separate (`api_tokens`).
 */
export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    /** Updated at most once a minute. */
    lastSeenAt: integer('last_seen_at', { mode: 'timestamp_ms' }).notNull(),
    ip: text('ip'),
    userAgent: text('user_agent'),
    revokedAt: integer('revoked_at', { mode: 'timestamp_ms' }),
    /**
     * When the person last proved who they are on this device: signing in with a password or passkey, or confirming
     * their password. Security changes (two-factor, passkeys) need it to be recent.
     */
    verifiedAt: integer('verified_at', { mode: 'timestamp_ms' }),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
)

/**
 * A person's authenticator app (TOTP, RFC 6238). The shared secret is encrypted with the app secret
 * (server/utils/secrets.ts). Unconfirmed rows are an enrolment in progress and don't count.
 */
export const totpAuthenticators = sqliteTable('totp_authenticators', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  secret: text('secret').notNull(),
  /** Set once the person typed a code from the app. */
  confirmedAt: integer('confirmed_at', { mode: 'timestamp_ms' }),
  /** The 30-second time step of the last accepted code: a code is accepted once. */
  lastStep: integer('last_step'),
  createdAt: createdAt(),
})

/** Single-use recovery codes for when the second factor is lost. Only a keyed hash of each code is stored. */
export const recoveryCodes = sqliteTable(
  'recovery_codes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    usedAt: integer('used_at', { mode: 'timestamp_ms' }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('recovery_codes_user_code_idx').on(t.userId, t.codeHash)],
)

/** WebAuthn credentials (passkeys and security keys): a second factor, or a sign-in on their own. */
export const passkeys = sqliteTable(
  'passkeys',
  {
    /** The credential ID, base64url. */
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** COSE public key, base64url. */
    publicKey: text('public_key').notNull(),
    counter: integer('counter').notNull().default(0),
    transports: text('transports', { mode: 'json' }).$type<string[]>(),
    /** `singleDevice` or `multiDevice` (synced, e.g. iCloud Keychain or Google Password Manager). */
    deviceType: text('device_type'),
    backedUp: integer('backed_up', { mode: 'boolean' }).notNull().default(false),
    /** The host it was registered on: it only works there. */
    rpId: text('rp_id').notNull(),
    createdAt: createdAt(),
    lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' }),
  },
  (t) => [index('passkeys_user_idx').on(t.userId)],
)

/** Outstanding WebAuthn challenges: each is used once, within a few minutes. */
export const webauthnChallenges = sqliteTable('webauthn_challenges', {
  /** The random challenge itself, base64url. */
  challenge: text('challenge').primaryKey(),
  purpose: text('purpose', { enum: ['register', 'sign_in', 'second_factor'] }).notNull(),
  userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
})

/** A requested email change, applied when the link sent to the new address is opened. Only the token's hash is stored. */
export const emailChanges = sqliteTable(
  'email_changes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    usedAt: integer('used_at', { mode: 'timestamp_ms' }),
    createdAt: createdAt(),
  },
  (t) => [index('email_changes_user_idx').on(t.userId)],
)

export const passwordResets = sqliteTable('password_resets', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  usedAt: integer('used_at', { mode: 'timestamp_ms' }),
  createdAt: createdAt(),
})

/** An admin's invitation to join. The link carries the token; only its hash is stored. */
export const invites = sqliteTable(
  'invites',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    email: text('email').notNull(),
    role: text('role', { enum: ['admin', 'member', 'viewer', 'external'] })
      .notNull()
      .default('member'),
    tokenHash: text('token_hash').notNull().unique(),
    invitedById: text('invited_by_id').references(() => users.id, { onDelete: 'set null' }),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    acceptedAt: integer('accepted_at', { mode: 'timestamp_ms' }),
    acceptedById: text('accepted_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [index('invites_email_idx').on(t.email)],
)

/** Instance-wide settings edited by admins (key → JSON value). */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).notNull(),
})

export const tickets = sqliteTable(
  'tickets',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    reference: text('reference').notNull().unique(),
    /** Short summary. Older tickets have none; their first line of `info` stands in. */
    title: text('title'),
    info: text('info').notNull(),
    urgency: text('urgency', { enum: ['Default', 'Urgent', 'Emergency'] })
      .notNull()
      .default('Default'),
    status: text('status', { enum: ['Open', 'Pending', 'Resolved', 'Closed'] })
      .notNull()
      .default('Open'),
    creatorId: text('creator_id').references(() => users.id, { onDelete: 'set null' }),
    /** The support person handling the ticket. */
    assigneeId: text('assignee_id').references(() => users.id, { onDelete: 'set null' }),
    /** private: the reporter and internal people. public: anyone, including visitors without an account. */
    visibility: text('visibility', { enum: ['private', 'public'] })
      .notNull()
      .default('private'),
    publishedAt: integer('published_at', { mode: 'timestamp_ms' }),
    createdAt: createdAt(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }),
    resolvedAt: integer('resolved_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    index('tickets_status_idx').on(t.status),
    index('tickets_creator_idx').on(t.creatorId),
    index('tickets_assignee_idx').on(t.assigneeId),
    index('tickets_visibility_idx').on(t.visibility),
  ],
)

/** People following a ticket's updates: the reporter, people who replied, and anyone who pressed Follow. */
export const ticketWatchers = sqliteTable(
  'ticket_watchers',
  {
    ticketId: integer('ticket_id')
      .notNull()
      .references(() => tickets.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.ticketId, t.userId] }), index('ticket_watchers_user_idx').on(t.userId)],
)

export const comments = sqliteTable(
  'comments',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    ticketId: integer('ticket_id')
      .notNull()
      .references(() => tickets.id, { onDelete: 'cascade' }),
    parentId: integer('parent_id').references((): AnySQLiteColumn => comments.id, { onDelete: 'cascade' }),
    authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
    body: text('body').notNull().default(''),
    /** Internal notes are only ever shown to internal people. */
    internal: integer('internal', { mode: 'boolean' }).notNull().default(false),
    createdAt: createdAt(),
    /** Last time the author changed the text; null when never edited. */
    editedAt: integer('edited_at', { mode: 'timestamp_ms' }),
    /** Posted from a task comment ("from task WEB-12", shown to the team only); never mirrored back to that task. */
    sourceTaskCommentId: integer('source_task_comment_id').references((): AnySQLiteColumn => taskComments.id, { onDelete: 'set null' }),
  },
  (t) => [index('comments_ticket_idx').on(t.ticketId)],
)

/**
 * Support conversations: someone outside the team (an external account or a guest) talking to the support team as a
 * whole. Any internal person can reply; one can be assigned.
 */
export const conversations = sqliteTable(
  'conversations',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    customerId: text('customer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subject: text('subject'),
    status: text('status', { enum: ['open', 'closed'] })
      .notNull()
      .default('open'),
    assigneeId: text('assignee_id').references(() => users.id, { onDelete: 'set null' }),
    /** Ticket opened from this conversation. */
    ticketId: integer('ticket_id').references(() => tickets.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    lastMessageAt: integer('last_message_at', { mode: 'timestamp_ms' }),
    closedAt: integer('closed_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    index('conversations_customer_idx').on(t.customerId),
    index('conversations_status_idx').on(t.status, t.lastMessageAt),
    index('conversations_assignee_idx').on(t.assigneeId),
  ],
)

export const conversationMessages = sqliteTable(
  'conversation_messages',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    conversationId: integer('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
    body: text('body').notNull().default(''),
    /** Notes between teammates inside a conversation; never shown to the customer. */
    internal: integer('internal', { mode: 'boolean' }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('conversation_messages_conversation_idx').on(t.conversationId)],
)

/** How far each person has read a conversation (customer and every teammate separately). */
export const conversationReads = sqliteTable(
  'conversation_reads',
  {
    conversationId: integer('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    readAt: integer('read_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.conversationId, t.userId] })],
)

/**
 * Direct messages between two internal people; the id is both user ids sorted and joined, so it is stable. Support
 * chats with people outside the team live in `conversations`.
 */
export const chats = sqliteTable('chats', {
  id: text('id').primaryKey(),
  userA: text('user_a')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  userB: text('user_b')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  ticketId: integer('ticket_id').references(() => tickets.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  lastMessageAt: integer('last_message_at', { mode: 'timestamp_ms' }),
})

export const messages = sqliteTable(
  'messages',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    chatId: text('chat_id')
      .notNull()
      .references(() => chats.id, { onDelete: 'cascade' }),
    fromId: text('from_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    toId: text('to_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull().default(''),
    readAt: integer('read_at', { mode: 'timestamp_ms' }),
    createdAt: createdAt(),
  },
  (t) => [index('messages_chat_idx').on(t.chatId), index('messages_to_unread_idx').on(t.toId, t.readAt)],
)

/**
 * Files stored in blob storage (R2 on Cloudflare, `.data/blob` on Node). Exactly one owner column is set.
 */
export const attachments = sqliteTable(
  'attachments',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    pathname: text('pathname').notNull(),
    name: text('name').notNull(),
    contentType: text('content_type').notNull().default('application/octet-stream'),
    size: integer('size').notNull().default(0),
    uploaderId: text('uploader_id').references(() => users.id, { onDelete: 'set null' }),
    ticketId: integer('ticket_id').references(() => tickets.id, { onDelete: 'cascade' }),
    commentId: integer('comment_id').references(() => comments.id, { onDelete: 'cascade' }),
    messageId: integer('message_id').references(() => messages.id, { onDelete: 'cascade' }),
    taskId: integer('task_id').references((): AnySQLiteColumn => tasks.id, { onDelete: 'cascade' }),
    taskCommentId: integer('task_comment_id').references((): AnySQLiteColumn => taskComments.id, { onDelete: 'cascade' }),
    conversationMessageId: integer('conversation_message_id').references((): AnySQLiteColumn => conversationMessages.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('attachments_pathname_idx').on(t.pathname),
    index('attachments_ticket_idx').on(t.ticketId),
    index('attachments_comment_idx').on(t.commentId),
    index('attachments_message_idx').on(t.messageId),
    index('attachments_task_idx').on(t.taskId),
    index('attachments_task_comment_idx').on(t.taskCommentId),
    index('attachments_conversation_message_idx').on(t.conversationMessageId),
  ],
)

export const notifications = sqliteTable(
  'notifications',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    message: text('message').notNull(),
    link: text('link'),
    readAt: integer('read_at', { mode: 'timestamp_ms' }),
    /** When a copy was emailed; used to send at most one email per link every few minutes. */
    emailedAt: integer('emailed_at', { mode: 'timestamp_ms' }),
    createdAt: createdAt(),
  },
  (t) => [index('notifications_user_unread_idx').on(t.userId, t.readAt)],
)

/** Browsers that receive Web Push notifications (one row per browser profile and person). */
export const pushSubscriptions = sqliteTable(
  'push_subscriptions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull().unique(),
    /** The browser's P-256 public key and auth secret (base64url), used to encrypt each message. */
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
    lastSentAt: integer('last_sent_at', { mode: 'timestamp_ms' }),
  },
  (t) => [index('push_subscriptions_user_idx').on(t.userId)],
)

// ---------------------------------------------------------------------------------------------------------------------
// Projects (Kaneo-style task tracking)
// ---------------------------------------------------------------------------------------------------------------------

export const projects = sqliteTable('projects', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  /** Short uppercase prefix for task numbers, e.g. SUP -> SUP-12. */
  key: text('key').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  color: text('color').notNull().default('indigo'),
  nextNumber: integer('next_number').notNull().default(1),
  createdById: text('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  archivedAt: integer('archived_at', { mode: 'timestamp_ms' }),
})

/** The project's workflow: one board column per status, ordered by `position`. */
export const projectStatuses = sqliteTable(
  'project_statuses',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: text('color').notNull().default('neutral'),
    position: integer('position').notNull().default(0),
    /** Tasks in a done column count as completed. */
    isDone: integer('is_done', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [index('project_statuses_project_idx').on(t.projectId)],
)

export const tasks = sqliteTable(
  'tasks',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    statusId: integer('status_id')
      .notNull()
      .references(() => projectStatuses.id),
    priority: text('priority', { enum: ['none', 'low', 'medium', 'high', 'urgent'] })
      .notNull()
      .default('none'),
    assigneeId: text('assignee_id').references(() => users.id, { onDelete: 'set null' }),
    creatorId: text('creator_id').references(() => users.id, { onDelete: 'set null' }),
    parentId: integer('parent_id').references((): AnySQLiteColumn => tasks.id, { onDelete: 'cascade' }),
    ticketId: integer('ticket_id').references(() => tickets.id, { onDelete: 'set null' }),
    startDate: text('start_date'),
    dueDate: text('due_date'),
    /** Order inside a board column; fractional so a drop only rewrites the moved card. */
    position: real('position').notNull().default(0),
    /** Recurrence: when the task reaches a done column, the next occurrence is created in the first open column. */
    repeat: text('repeat', { enum: ['daily', 'weekly', 'monthly', 'yearly', 'periodically'] }),
    /** Days between occurrences when `repeat` is `periodically`. */
    repeatInterval: integer('repeat_interval'),
    /** The task this one was repeated from, so an occurrence is only spawned once. */
    repeatedFromId: integer('repeated_from_id'),
    /** The due date a reminder was last sent for; a new due date arms a new reminder. */
    dueRemindedFor: text('due_reminded_for'),
    createdAt: createdAt(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }),
    completedAt: integer('completed_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    uniqueIndex('tasks_project_number_idx').on(t.projectId, t.number),
    index('tasks_status_idx').on(t.statusId),
    index('tasks_assignee_idx').on(t.assigneeId),
    index('tasks_parent_idx').on(t.parentId),
    index('tasks_ticket_idx').on(t.ticketId),
  ],
)

/** People following a task: its creator, assignees, commenters, and anyone who pressed Follow. */
export const taskWatchers = sqliteTable(
  'task_watchers',
  {
    taskId: integer('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.userId] }), index('task_watchers_user_idx').on(t.userId)],
)

export const labels = sqliteTable('labels', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
  color: text('color').notNull().default('neutral'),
  /** When the label applies, in a sentence: shown in pickers and used by AI triage. */
  description: text('description'),
})

export const taskLabels = sqliteTable(
  'task_labels',
  {
    taskId: integer('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    labelId: integer('label_id')
      .notNull()
      .references(() => labels.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.labelId] }), index('task_labels_label_idx').on(t.labelId)],
)

export const taskComments = sqliteTable(
  'task_comments',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    taskId: integer('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    parentId: integer('parent_id').references((): AnySQLiteColumn => taskComments.id, { onDelete: 'cascade' }),
    authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
    body: text('body').notNull().default(''),
    /** Internal notes brought over from a ticket or conversation: never pushed to GitHub or to apps without `notes:read`. */
    internal: integer('internal', { mode: 'boolean' }).notNull().default(false),
    createdAt: createdAt(),
    /** Last time the text changed (in Tenzi by its author, or on GitHub for mirrored comments); null when never edited. */
    editedAt: integer('edited_at', { mode: 'timestamp_ms' }),
    /** Comments mirrored from GitHub: the GitHub comment, its author's login and link (`authorId` is null). */
    githubCommentId: integer('github_comment_id'),
    externalAuthor: text('external_author'),
    externalUrl: text('external_url'),
    /** Carried over from a ticket comment ("from ticket #REF"); never posted back to that ticket. */
    sourceCommentId: integer('source_comment_id').references((): AnySQLiteColumn => comments.id, { onDelete: 'set null' }),
  },
  (t) => [index('task_comments_task_idx').on(t.taskId), uniqueIndex('task_comments_github_idx').on(t.githubCommentId)],
)

/** Field-level history shown in the task timeline. */
export const taskActivity = sqliteTable(
  'task_activity',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    taskId: integer('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    actorId: text('actor_id').references(() => users.id, { onDelete: 'set null' }),
    field: text('field').notNull(),
    fromValue: text('from_value'),
    toValue: text('to_value'),
    createdAt: createdAt(),
  },
  (t) => [index('task_activity_task_idx').on(t.taskId)],
)

/** Directed link between tasks: `blocks` (task blocks related) or `relates`. */
export const taskRelations = sqliteTable(
  'task_relations',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    taskId: integer('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    relatedTaskId: integer('related_task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    type: text('type', { enum: ['blocks', 'relates'] }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('task_relations_pair_idx').on(t.taskId, t.relatedTaskId),
    index('task_relations_related_idx').on(t.relatedTaskId),
  ],
)

/** Per-project custom fields shown on every task of the project. */
export const projectFields = sqliteTable(
  'project_fields',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    type: text('type', { enum: ['text', 'number', 'date', 'select', 'multiselect', 'checkbox'] }).notNull(),
    /** Choices for select / multiselect. */
    options: text('options', { mode: 'json' }).$type<string[]>().notNull().default([]),
    required: integer('required', { mode: 'boolean' }).notNull().default(false),
    position: integer('position').notNull().default(0),
  },
  (t) => [index('project_fields_project_idx').on(t.projectId)],
)

export const taskFieldValues = sqliteTable(
  'task_field_values',
  {
    taskId: integer('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    fieldId: integer('field_id')
      .notNull()
      .references(() => projectFields.id, { onDelete: 'cascade' }),
    /** JSON-encoded: string | number | boolean | string[] */
    value: text('value', { mode: 'json' }).$type<FieldValue>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.fieldId] }), index('task_field_values_field_idx').on(t.fieldId)],
)

export type FieldValue = string | number | boolean | string[]

export type User = typeof users.$inferSelect
export type Ticket = typeof tickets.$inferSelect
export type Comment = typeof comments.$inferSelect
export type Message = typeof messages.$inferSelect
export type Attachment = typeof attachments.$inferSelect
export type Notification = typeof notifications.$inferSelect
export type Project = typeof projects.$inferSelect
export type ProjectStatus = typeof projectStatuses.$inferSelect
export type Task = typeof tasks.$inferSelect
export type Label = typeof labels.$inferSelect
export type Invite = typeof invites.$inferSelect
export type Conversation = typeof conversations.$inferSelect
export type ConversationMessage = typeof conversationMessages.$inferSelect

// ---------------------------------------------------------------------------------------------------------------------
// Single sign-on and app integrations
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Another product allowed to send its users here ("Report a problem" buttons). The API key is stored as a SHA-256 hash
 * only; the signing secret (HMAC for browser links) has to be recoverable, so it is kept encrypted (see `encryptSecret`).
 */
export const integrationApps = sqliteTable('integration_apps', {
  /** Public id, used in signed links (`app=`). */
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** Origins (scheme://host[:port]) a `returnUrl` may point to. Empty: no "Back to" link. */
  allowedOrigins: text('allowed_origins', { mode: 'json' }).$type<string[]>().notNull().default([]),
  /** Where people land when the request names no target. */
  landing: text('landing', { enum: ['new-ticket', 'chat', 'tickets'] })
    .notNull()
    .default('new-ticket'),
  /** May create accounts for people who have none yet (always as external). */
  canProvision: integer('can_provision', { mode: 'boolean' }).notNull().default(true),
  /** May delete the accounts of people it brought here (DELETE /api/integrations/v1/users). Off unless an admin enables it. */
  canDelete: integer('can_delete', { mode: 'boolean' }).notNull().default(false),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  keyHash: text('key_hash').notNull().unique(),
  /** First characters of the key, so admins can tell keys apart. */
  keyPrefix: text('key_prefix').notNull(),
  signingSecret: text('signing_secret').notNull(),
  createdById: text('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  rotatedAt: integer('rotated_at', { mode: 'timestamp_ms' }),
  lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' }),
  /** API calls made with the key. */
  apiCalls: integer('api_calls').notNull().default(0),
  /** People signed in through the app (login links and signed links). */
  signIns: integer('sign_ins').notNull().default(0),
  ticketsCreated: integer('tickets_created').notNull().default(0),
})

/**
 * An outside identity linked to an account: `oidc` (subject = the provider's `sub`) or `app:<integration app id>`
 * (subject = the other product's user id).
 */
export const userIdentities = sqliteTable(
  'user_identities',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    provider: text('provider').notNull(),
    subject: text('subject').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    email: text('email'),
    createdAt: createdAt(),
    lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' }),
  },
  (t) => [uniqueIndex('user_identities_provider_subject_idx').on(t.provider, t.subject), index('user_identities_user_idx').on(t.userId)],
)

/** Single-use sign-in links handed out to integration apps (valid for minutes). Only the token's hash is stored. */
export const loginLinks = sqliteTable(
  'login_links',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tokenHash: text('token_hash').notNull().unique(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    appId: text('app_id').references(() => integrationApps.id, { onDelete: 'cascade' }),
    /** Internal path to open after signing in, built by the server. */
    target: text('target').notNull(),
    /** Validated against the app's allowed origins when the link was made. */
    returnUrl: text('return_url'),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    usedAt: integer('used_at', { mode: 'timestamp_ms' }),
    createdAt: createdAt(),
  },
  (t) => [index('login_links_expires_idx').on(t.expiresAt)],
)

/** Nonces of signed launch links already seen, kept until the link would have expired anyway (replay protection). */
export const integrationNonces = sqliteTable(
  'integration_nonces',
  {
    appId: text('app_id')
      .notNull()
      .references(() => integrationApps.id, { onDelete: 'cascade' }),
    nonce: text('nonce').notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.appId, t.nonce] }), index('integration_nonces_expires_idx').on(t.expiresAt)],
)

export type IntegrationApp = typeof integrationApps.$inferSelect
export type UserIdentity = typeof userIdentities.$inferSelect

/**
 * Proof that an account was erased, kept without personal data: the opaque user id, when, how and by whom. Written by
 * `deleteAccount` (server/utils/accounts.ts).
 */
export const accountDeletions = sqliteTable('account_deletions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  /** The deleted account's id (a random ULID; the row it pointed to is gone). */
  userId: text('user_id').notNull(),
  role: text('role').notNull(),
  /** self: the person deleted their own account; admin: from Members; app: through the integrations API. */
  via: text('via', { enum: ['self', 'admin', 'app'] }).notNull(),
  /** Admin user id or integration app id. No foreign key: the actor may be deleted later. */
  actorId: text('actor_id'),
  tickets: text('tickets', { enum: ['keep', 'delete-private', 'delete'] }).notNull(),
  /** Counts of what was removed, e.g. { tickets: 2, files: 5, conversations: 1 }. */
  summary: text('summary', { mode: 'json' }).$type<Record<string, number>>().notNull(),
  createdAt: createdAt(),
})

// ---------------------------------------------------------------------------------------------------------------------
// GitHub issues sync (see server/utils/github*.ts)
// ---------------------------------------------------------------------------------------------------------------------

/** Admin-confirmed assignment mapping, not a sign-in identity. GitHub account IDs are scoped to an API instance. */
export const githubAssigneeIdentities = sqliteTable(
  'github_assignee_identities',
  {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    apiUrl: text('api_url').notNull(),
    accountId: integer('account_id').notNull(),
    login: text('login').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.apiUrl] }), uniqueIndex('github_assignee_account_idx').on(t.apiUrl, t.accountId)],
)

/** Accounts (users or organisations) the GitHub App is installed on. `id` is GitHub's installation id. */
export const githubInstallations = sqliteTable('github_installations', {
  id: integer('id').primaryKey(),
  accountLogin: text('account_login').notNull(),
  accountType: text('account_type').notNull().default('User'),
  suspended: integer('suspended', { mode: 'boolean' }).notNull().default(false),
  createdAt: createdAt(),
})

/** The repository a project syncs with (one repository per project, one project per repository) and what flows which way. */
export const projectGithub = sqliteTable(
  'project_github',
  {
    projectId: integer('project_id')
      .primaryKey()
      .references(() => projects.id, { onDelete: 'cascade' }),
    installationId: integer('installation_id').notNull(),
    /** GitHub's numeric repository id: survives renames and transfers, checked before every write. */
    repoId: integer('repo_id').notNull(),
    repoFullName: text('repo_full_name').notNull(),
    /** New tasks become issues. */
    createIssues: integer('create_issues', { mode: 'boolean' }).notNull().default(true),
    /** New issues become tasks. */
    importIssues: integer('import_issues', { mode: 'boolean' }).notNull().default(true),
    commentsFromGithub: integer('comments_from_github', { mode: 'boolean' }).notNull().default(true),
    /** Task comments are team-only, so posting them to a (possibly public) repository is opt-in. */
    commentsToGithub: integer('comments_to_github', { mode: 'boolean' }).notNull().default(false),
    createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('project_github_repo_idx').on(t.repoId)],
)

/** A task's GitHub issue. */
export const taskGithub = sqliteTable(
  'task_github',
  {
    taskId: integer('task_id')
      .primaryKey()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    repoId: integer('repo_id').notNull(),
    issueNumber: integer('issue_number').notNull(),
    url: text('url').notNull(),
    state: text('state', { enum: ['open', 'closed'] }).notNull().default('open'),
    syncedAt: integer('synced_at', { mode: 'timestamp_ms' }),
  },
  (t) => [uniqueIndex('task_github_issue_idx').on(t.repoId, t.issueNumber)],
)

/** Webhook deliveries already handled (GitHub's X-GitHub-Delivery), so a redelivery is applied once. */
export const githubDeliveries = sqliteTable('github_deliveries', {
  id: text('id').primaryKey(),
  receivedAt: createdAt(),
})

// ---------------------------------------------------------------------------------------------------------------------
// Public API, events and webhooks (rfcs/0001-apps-platform.md)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Everything that happened, as the team would hear it: the source for webhooks and `GET /api/v1/events`. `data` is the
 * subject after the change (as the team sees it), `changes` the top-level fields that changed. Kept 30 days.
 */
export const events = sqliteTable(
  'events',
  {
    /** `evt_` + ULID: sorts by time. Also the `webhook-id` of its deliveries. */
    id: text('id').primaryKey(),
    type: text('type').notNull(),
    occurredAt: integer('occurred_at', { mode: 'timestamp_ms' }).notNull(),
    /** `user`, `app` (an integration or GitHub) or `system` (scheduled jobs). */
    actorType: text('actor_type', { enum: ['user', 'app', 'automation', 'ai', 'system'] }).notNull(),
    actorId: text('actor_id'),
    actorName: text('actor_name'),
    subjectType: text('subject_type').notNull(),
    subjectId: text('subject_id').notNull(),
    data: text('data', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
    changes: text('changes', { mode: 'json' }).$type<Record<string, { from: unknown; to: unknown }> | null>(),
  },
  (t) => [index('events_subject_idx').on(t.subjectType, t.subjectId, t.id), index('events_occurred_idx').on(t.occurredAt)],
)

/** Personal access tokens: act as their owner, limited to `scopes`. Only a hash is stored. */
export const apiTokens = sqliteTable(
  'api_tokens',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** `personal` (tkp_, made under Account), `oauth` (tko_, granted to a client such as an AI assistant), `app` (tka_). */
    kind: text('kind', { enum: ['personal', 'oauth', 'app'] })
      .notNull()
      .default('personal'),
    /** The OAuth client (its client_id) or app this token was issued to. */
    clientId: text('client_id'),
    appId: text('app_id'),
    /** OAuth refresh token hash: exchanging it rotates both tokens. */
    refreshHash: text('refresh_hash').unique(),
    refreshExpiresAt: integer('refresh_expires_at', { mode: 'timestamp_ms' }),
    keyHash: text('key_hash').notNull().unique(),
    /** First characters of the token, so people can tell tokens apart. */
    keyPrefix: text('key_prefix').notNull(),
    scopes: text('scopes', { mode: 'json' }).$type<string[]>().notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
    lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' }),
    /** The desktop and mobile app's sign-ins: the device's last address and user agent, for Account > Devices. */
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
  },
  (t) => [index('api_tokens_user_idx').on(t.userId)],
)

/**
 * Phones (and, later, computers) that receive push notifications from the desktop and mobile app. Each belongs to one
 * app sign-in (`grantId`, an api_tokens row of the built-in client): signing the app out removes it.
 */
export const pushDevices = sqliteTable(
  'push_devices',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    grantId: text('grant_id')
      .notNull()
      .references(() => apiTokens.id, { onDelete: 'cascade' }),
    platform: text('platform', { enum: ['android', 'ios', 'desktop'] }).notNull(),
    /** `fcm` and `apns` go through the push relay (or FCM directly); `unifiedpush` straight to the endpoint. */
    provider: text('provider', { enum: ['fcm', 'apns', 'unifiedpush'] }).notNull(),
    /** The FCM or APNs device token, or the UnifiedPush endpoint URL. */
    token: text('token').notNull().unique(),
    /** UnifiedPush with Web Push encryption (RFC 8291): the app's P-256 public key and auth secret, base64url. */
    p256dh: text('p256dh'),
    auth: text('auth'),
    appVersion: text('app_version'),
    createdAt: createdAt(),
    lastSentAt: integer('last_sent_at', { mode: 'timestamp_ms' }),
  },
  (t) => [index('push_devices_user_idx').on(t.userId), index('push_devices_grant_idx').on(t.grantId)],
)

/** An address Tenzi sends signed events to (Standard Webhooks). */
export const webhooks = sqliteTable('webhooks', {
  id: text('id').primaryKey(),
  /** The app this webhook belongs to (its manifest's `webhook`); managed with the app, not on its own. */
  appId: text('app_id'),
  name: text('name').notNull(),
  url: text('url').notNull(),
  /** Event types, or `['*']` for all. */
  events: text('events', { mode: 'json' }).$type<string[]>().notNull(),
  /** `whsec_…`, encrypted with encryptSecret. */
  secret: text('secret').notNull(),
  /** Internal notes (ticket and chat) are sent only when this is on. */
  includeNotes: integer('include_notes', { mode: 'boolean' }).notNull().default(false),
  /** Email addresses are removed from payloads unless this is on. */
  includeEmails: integer('include_emails', { mode: 'boolean' }).notNull().default(false),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  /** Why Tenzi turned it off, if it did. */
  disabledReason: text('disabled_reason'),
  /** First failure since the last success: after 3 days of failures the webhook is turned off. */
  failingSince: integer('failing_since', { mode: 'timestamp_ms' }),
  lastSuccessAt: integer('last_success_at', { mode: 'timestamp_ms' }),
  createdById: text('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
})

/** One event on its way to one webhook, with its attempts. Kept 7 days. */
export const webhookDeliveries = sqliteTable(
  'webhook_deliveries',
  {
    id: text('id').primaryKey(),
    webhookId: text('webhook_id')
      .notNull()
      .references(() => webhooks.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    eventType: text('event_type').notNull(),
    /** `pending` (waiting for its next attempt), `success` or `failed` (gave up). */
    status: text('status', { enum: ['pending', 'success', 'failed'] })
      .notNull()
      .default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: integer('next_attempt_at', { mode: 'timestamp_ms' }),
    responseStatus: integer('response_status'),
    responseMs: integer('response_ms'),
    /** The start of the response body, or the network error. */
    responseExcerpt: text('response_excerpt'),
    createdAt: createdAt(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }),
  },
  (t) => [index('webhook_deliveries_due_idx').on(t.status, t.nextAttemptAt), index('webhook_deliveries_hook_idx').on(t.webhookId, t.createdAt)],
)

/** Responses to `Idempotency-Key` requests, replayed for 24 hours so a retried POST doesn't act twice. */
export const idempotencyKeys = sqliteTable(
  'idempotency_keys',
  {
    /** Who sent it (`token:<id>` or `app:<id>`) and their key. */
    scope: text('scope').notNull(),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    status: integer('status').notNull(),
    response: text('response', { mode: 'json' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.key] })],
)

/**
 * Apps (rfcs/0001-apps-platform.md, phase 4): software outside Tenzi that acts through the API as its own bot
 * account, hears events through its webhook, and can add actions and panels to Tenzi's pages. `custom` apps are
 * created here by an admin; `shared` apps are installed from a manifest URL (which is also their OAuth client_id).
 */
export const apps = sqliteTable('apps', {
  id: text('id').primaryKey(),
  kind: text('kind', { enum: ['custom', 'shared'] }).notNull(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  homepageUrl: text('homepage_url'),
  iconUrl: text('icon_url'),
  /** Shared apps: where the manifest lives (also the OAuth client_id). */
  manifestUrl: text('manifest_url').unique(),
  manifest: text('manifest', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  /** What an admin approved. */
  scopes: text('scopes', { mode: 'json' }).$type<string[]>().notNull(),
  /** Scopes a newer manifest asks for that an admin hasn't approved yet. */
  pendingScopes: text('pending_scopes', { mode: 'json' }).$type<string[]>(),
  botUserId: text('bot_user_id').references(() => users.id, { onDelete: 'set null' }),
  /** Where Tenzi sends interaction requests (actions, panels). */
  interactionsUrl: text('interactions_url'),
  /** `whsec_…`, encrypted: signs this app's webhook deliveries and interaction requests. */
  signingSecret: text('signing_secret').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  installedById: text('installed_by_id').references(() => users.id, { onDelete: 'set null' }),
  manifestCheckedAt: integer('manifest_checked_at', { mode: 'timestamp_ms' }),
  createdAt: createdAt(),
})

/** OAuth clients registered dynamically (RFC 7591), for MCP clients that don't use a client ID metadata document. */
export const oauthClients = sqliteTable('oauth_clients', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  redirectUris: text('redirect_uris', { mode: 'json' }).$type<string[]>().notNull(),
  createdAt: createdAt(),
})

/** Authorization codes: single use, 10 minutes, PKCE-bound. Only a hash is stored. */
export const oauthCodes = sqliteTable('oauth_codes', {
  codeHash: text('code_hash').primaryKey(),
  clientId: text('client_id').notNull(),
  redirectUri: text('redirect_uri').notNull(),
  codeChallenge: text('code_challenge').notNull(),
  scopes: text('scopes', { mode: 'json' }).$type<string[]>().notNull(),
  /** Who approved: the token acts as them, or as the app's bot when `appId` is set (an app install). */
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  appId: text('app_id'),
  resource: text('resource'),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
})

/** Links to things elsewhere (a pull request, an error report, a Linear issue) shown on tickets and tasks. */
export const externalLinks = sqliteTable(
  'external_links',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    subjectType: text('subject_type', { enum: ['ticket', 'task'] }).notNull(),
    subjectId: integer('subject_id').notNull(),
    url: text('url').notNull(),
    title: text('title').notNull(),
    subtitle: text('subtitle'),
    /** A short state shown as a badge, such as "Open", "Merged", "Deployed". */
    status: text('status'),
    iconUrl: text('icon_url'),
    appId: text('app_id'),
    createdById: text('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }),
  },
  (t) => [uniqueIndex('external_links_subject_url_idx').on(t.subjectType, t.subjectId, t.url)],
)

/**
 * Agent sessions (rfcs/0001-apps-platform.md, phase 6): an app that can be assigned or @mentioned is asked to work on a
 * ticket or task. The app reports progress as activities; responses and questions also become comments.
 */
export const agentSessions = sqliteTable(
  'agent_sessions',
  {
    id: text('id').primaryKey(),
    appId: text('app_id').notNull(),
    subjectType: text('subject_type', { enum: ['ticket', 'task'] }).notNull(),
    subjectId: integer('subject_id').notNull(),
    trigger: text('trigger', { enum: ['assigned', 'mentioned'] }).notNull(),
    triggeredById: text('triggered_by_id').references(() => users.id, { onDelete: 'set null' }),
    /** pending (not answered yet), active (working), awaiting_input (asked a question), complete, error. */
    state: text('state', { enum: ['pending', 'active', 'awaiting_input', 'complete', 'error'] })
      .notNull()
      .default('pending'),
    /** Where the agent shows its own view of the work, if it has one. */
    externalUrl: text('external_url'),
    createdAt: createdAt(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }),
  },
  (t) => [index('agent_sessions_subject_idx').on(t.subjectType, t.subjectId)],
)

export const agentActivities = sqliteTable(
  'agent_activities',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sessionId: text('session_id')
      .notNull()
      .references(() => agentSessions.id, { onDelete: 'cascade' }),
    /** prompt (from a person), thought, action, elicitation (a question back), response, error. */
    type: text('type', { enum: ['prompt', 'thought', 'action', 'elicitation', 'response', 'error'] }).notNull(),
    body: text('body').notNull(),
    authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
    /** The comment a response or question became. */
    commentId: integer('comment_id'),
    createdAt: createdAt(),
  },
  (t) => [index('agent_activities_session_idx').on(t.sessionId)],
)

/**
 * Automations (rfcs/0001-apps-platform.md, phase 7): when an event happens and its conditions hold, run actions.
 * Defined by admins in Settings → Automations; run by server/utils/automations.ts as the "Automations" account.
 */
export const automations = sqliteTable('automations', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  /** An event type: ticket.created, task.updated… */
  trigger: text('trigger').notNull(),
  conditions: text('conditions', { mode: 'json' }).$type<AutomationCondition[]>().notNull(),
  actions: text('actions', { mode: 'json' }).$type<AutomationAction[]>().notNull(),
  createdById: text('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  runCount: integer('run_count').notNull().default(0),
  lastRunAt: integer('last_run_at', { mode: 'timestamp_ms' }),
  lastError: text('last_error'),
  lastErrorAt: integer('last_error_at', { mode: 'timestamp_ms' }),
  createdAt: createdAt(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }),
})

/** Labels on tickets: the same workspace labels tasks use. Team only. */
export const ticketLabels = sqliteTable(
  'ticket_labels',
  {
    ticketId: integer('ticket_id')
      .notNull()
      .references(() => tickets.id, { onDelete: 'cascade' }),
    labelId: integer('label_id')
      .notNull()
      .references(() => labels.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.ticketId, t.labelId] }), index('ticket_labels_label_idx').on(t.labelId)],
)

/** Fixed-window counters for rate limits that must hold across Workers isolates and Node processes. */
export const rateLimits = sqliteTable('rate_limits', {
  key: text('key').primaryKey(),
  windowStart: integer('window_start').notNull(),
  count: integer('count').notNull().default(0),
})

/**
 * AI (rfcs/0002-ai.md): one row per model call, for budgets and the usage view. Never the prompt or the answer.
 */
export const aiUsage = sqliteTable(
  'ai_usage',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    feature: text('feature', { enum: ['summary', 'writing', 'triage', 'test'] }).notNull(),
    model: text('model').notNull(),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    userId: text('user_id'),
    subjectType: text('subject_type'),
    subjectId: integer('subject_id'),
    ok: integer('ok', { mode: 'boolean' }).notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index('ai_usage_created_idx').on(t.createdAt), index('ai_usage_user_idx').on(t.userId, t.createdAt)],
)

/** What AI triage proposed for a ticket, field by field, and what became of it. Team only. */
export const aiSuggestions = sqliteTable(
  'ai_suggestions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    ticketId: integer('ticket_id')
      .notNull()
      .references(() => tickets.id, { onDelete: 'cascade' }),
    field: text('field', { enum: ['labels', 'urgency', 'spam'] }).notNull(),
    /** labels: label ids; urgency: a TicketUrgency; spam: true. */
    value: text('value', { mode: 'json' }).$type<number[] | string | boolean>().notNull(),
    /** 0–1 when the classifier gives one (Clef, Jev); null from a chat model. */
    confidence: real('confidence'),
    state: text('state', { enum: ['pending', 'accepted', 'dismissed', 'applied'] })
      .notNull()
      .default('pending'),
    model: text('model').notNull(),
    createdAt: createdAt(),
    decidedById: text('decided_by_id').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [index('ai_suggestions_ticket_idx').on(t.ticketId)],
)

/** A ticket's AI summary, kept until the thread changes. */
export const aiSummaries = sqliteTable('ai_summaries', {
  ticketId: integer('ticket_id')
    .primaryKey()
    .references(() => tickets.id, { onDelete: 'cascade' }),
  /** Fingerprint of the thread it summarises: comment count and last change. */
  sourceKey: text('source_key').notNull(),
  body: text('body').notNull(),
  model: text('model').notNull(),
  createdAt: createdAt(),
})

/**
 * Uptime monitoring (rfcs/0003-uptime-monitoring.md). Monitors are checked by the every-minute job; raw checks are
 * kept a few days, hourly and daily rollups much longer, outages for good.
 */
export const monitors = sqliteTable('monitors', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  /** What the status page shows instead of the name, so internal names stay internal. */
  publicName: text('public_name'),
  group: text('group'),
  type: text('type', { enum: ['http', 'keyword'] }).notNull().default('http'),
  url: text('url').notNull(),
  method: text('method', { enum: ['GET', 'HEAD', 'POST'] }).notNull().default('GET'),
  /** Request headers as encrypted JSON (they often hold tokens). */
  headers: text('headers'),
  statusMin: integer('status_min').notNull().default(200),
  statusMax: integer('status_max').notNull().default(399),
  keyword: text('keyword'),
  /** keyword monitors: up when the body contains it, or when it doesn't. */
  keywordAbsent: integer('keyword_absent', { mode: 'boolean' }).notNull().default(false),
  timeoutMs: integer('timeout_ms').notNull().default(10_000),
  intervalSec: integer('interval_sec').notNull().default(60),
  confirmAfter: integer('confirm_after').notNull().default(2),
  /** Up but slower than this counts as degraded. */
  degradedMs: integer('degraded_ms'),
  public: integer('public', { mode: 'boolean' }).notNull().default(false),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  channelIds: text('channel_ids', { mode: 'json' }).$type<number[]>().notNull().default([]),
  /** Remind the channels every N minutes while down; null = once. */
  remindMinutes: integer('remind_minutes'),
  position: integer('position').notNull().default(0),
  state: text('state', { enum: ['pending', 'up', 'down'] }).notNull().default('pending'),
  stateSince: integer('state_since', { mode: 'timestamp_ms' }),
  failStreak: integer('fail_streak').notNull().default(0),
  lastCheckAt: integer('last_check_at', { mode: 'timestamp_ms' }),
  nextCheckAt: integer('next_check_at', { mode: 'timestamp_ms' }),
  lastMs: integer('last_ms'),
  lastError: text('last_error'),
  lastAlertAt: integer('last_alert_at', { mode: 'timestamp_ms' }),
  /**
   * Replaced by `alert_deliveries`: a down or up alert some channels couldn't take yet. Only read, to move retries
   * pending at upgrade onto the queue; drop the column a release later.
   */
  alertRetry: text('alert_retry', { mode: 'json' }).$type<MonitorAlertRetry | null>(),
  /** How loud its outage pages are (rfcs/0004-urgent-paging.md): `critical` wakes people in quiet hours, `urgent` doesn't. */
  severity: text('severity', { enum: ['urgent', 'critical'] }).notNull().default('critical'),
  createdAt: createdAt(),
})

export interface MonitorAlertRetry {
  /** The alert as first sent (`MonitorAlert` in server/utils/alerts.ts). */
  alert: { kind: 'down' | 'up'; monitor: { id: number; name: string; url: string }; error: string | null; status: number | null; since: string; downFor: number; link: string }
  /** The channels still to reach. */
  channelIds: number[]
  /** Attempts so far, the first send included. */
  attempts: number
  /** Not before this time (ms). */
  nextAt: number
}

export const monitorChecks = sqliteTable(
  'monitor_checks',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    monitorId: integer('monitor_id')
      .notNull()
      .references(() => monitors.id, { onDelete: 'cascade' }),
    at: integer('at', { mode: 'timestamp_ms' }).notNull(),
    ok: integer('ok', { mode: 'boolean' }).notNull(),
    status: integer('status'),
    ms: integer('ms'),
    error: text('error'),
  },
  (t) => [index('monitor_checks_monitor_at_idx').on(t.monitorId, t.at), index('monitor_checks_at_idx').on(t.at)],
)

/** Rollups: `bucket` is the start of the hour (ms) or the UTC day (ms at 00:00). */
export const monitorHourly = sqliteTable(
  'monitor_hourly',
  {
    monitorId: integer('monitor_id')
      .notNull()
      .references(() => monitors.id, { onDelete: 'cascade' }),
    bucket: integer('bucket').notNull(),
    checks: integer('checks').notNull(),
    failures: integer('failures').notNull(),
    totalMs: integer('total_ms').notNull(),
    maxMs: integer('max_ms').notNull(),
  },
  (t) => [primaryKey({ columns: [t.monitorId, t.bucket] })],
)

export const monitorDaily = sqliteTable(
  'monitor_daily',
  {
    monitorId: integer('monitor_id')
      .notNull()
      .references(() => monitors.id, { onDelete: 'cascade' }),
    bucket: integer('bucket').notNull(),
    checks: integer('checks').notNull(),
    failures: integer('failures').notNull(),
    totalMs: integer('total_ms').notNull(),
    maxMs: integer('max_ms').notNull(),
  },
  (t) => [primaryKey({ columns: [t.monitorId, t.bucket] })],
)

export const monitorOutages = sqliteTable(
  'monitor_outages',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    monitorId: integer('monitor_id')
      .notNull()
      .references(() => monitors.id, { onDelete: 'cascade' }),
    startedAt: integer('started_at', { mode: 'timestamp_ms' }).notNull(),
    endedAt: integer('ended_at', { mode: 'timestamp_ms' }),
    error: text('error'),
  },
  (t) => [index('monitor_outages_monitor_idx').on(t.monitorId, t.startedAt)],
)

/** Where alerts go: chat tools, email, phones, or any HTTP request. `config` is encrypted JSON (it holds keys). */
export const alertChannels = sqliteTable('alert_channels', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  type: text('type', { enum: ['email', 'slack', 'mattermost', 'discord', 'teams', 'telegram', 'ntfy', 'whatsapp', 'twilio', 'apprise', 'webhook', 'http'] }).notNull(),
  config: text('config').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  /** Which urgent tickets this channel also gets (rfcs/0004-urgent-paging.md): off, Emergency only, or both. */
  tickets: text('tickets', { enum: ['off', 'emergency', 'urgent'] }).notNull().default('off'),
  /** How much of a ticket it gets: minimal (urgency, reference, link) or standard (also title, reporter, excerpt). */
  contentLevel: text('content_level', { enum: ['minimal', 'standard'] }).notNull().default('minimal'),
  lastSentAt: integer('last_sent_at', { mode: 'timestamp_ms' }),
  lastError: text('last_error'),
  createdAt: createdAt(),
})

/**
 * Alerts on their way to alert channels: monitor alerts and urgent ticket pages. Sent at once, then retried by the
 * every-minute job until sent or `maxAttempts` is reached (utils/alerts.ts). Kept 7 days. `held` rows are ticket pages
 * over a channel's limit, summed up in one message when the pause ends; `skipped` ones were no longer needed.
 */
export const alertDeliveries = sqliteTable(
  'alert_deliveries',
  {
    /** ULID: sorts by time. */
    id: text('id').primaryKey(),
    channelId: integer('channel_id')
      .notNull()
      .references(() => alertChannels.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['monitor', 'ticket', 'summary'] }).notNull(),
    /** What it's about: `monitor:<id>`, `ticket:<id>`, or the summary's reason (`pause`, `release`, `capped`). */
    subject: text('subject').notNull(),
    /** The alert as sent: `Alert` in shared/utils/paging.ts, already reduced to the channel's content level. */
    alert: text('alert', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
    status: text('status', { enum: ['pending', 'sent', 'failed', 'held', 'skipped'] })
      .notNull()
      .default('pending'),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    nextAttemptAt: integer('next_attempt_at', { mode: 'timestamp_ms' }),
    lastError: text('last_error'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    sentAt: integer('sent_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    index('alert_deliveries_due_idx').on(t.status, t.nextAttemptAt),
    index('alert_deliveries_channel_idx').on(t.channelId, t.createdAt),
    index('alert_deliveries_subject_idx').on(t.subject, t.status),
  ],
)

/**
 * One row per ticket and urgency that could page alert channels: pages once per level (raising Urgent to Emergency
 * pages again), and counts customers' pages for the caps. `requester` (`user:<id>`, or a hash of a guest's network
 * address) is cleared after two days.
 */
export const ticketPages = sqliteTable(
  'ticket_pages',
  {
    ticketId: integer('ticket_id')
      .notNull()
      .references(() => tickets.id, { onDelete: 'cascade' }),
    urgency: text('urgency', { enum: ['Urgent', 'Emergency'] }).notNull(),
    /** Who declared the urgency. */
    source: text('source', { enum: ['team', 'customer', 'guest'] }).notNull(),
    requester: text('requester'),
    /** paged, or why not: guest paging is off, or a cap was reached. */
    outcome: text('outcome', { enum: ['paged', 'guest', 'capped'] }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.ticketId, t.urgency] }), index('ticket_pages_requester_idx').on(t.requester, t.createdAt), index('ticket_pages_source_idx').on(t.source, t.createdAt)],
)

// ---------------------------------------------------------------------------------------------------------------------
// Pages and personal channels (rfcs/0004-urgent-paging.md, phase 2; server/utils/pages/)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * A person's own place to be paged: a Telegram chat with the instance's bot, or an ntfy topic. Browser and phone push
 * aren't rows here: they use `push_subscriptions` and `push_devices`, with the person's preferences. `config` is
 * encrypted JSON (ntfy: the topic URL and token).
 */
export const userChannels = sqliteTable(
  'user_channels',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider', { enum: ['telegram', 'ntfy'] }).notNull(),
    /** Telegram: the person's user id (not the username, which can change). Null for ntfy. */
    externalUserId: text('external_user_id'),
    /** Telegram: the private chat's id. */
    externalChatId: text('external_chat_id'),
    /** What the person sees: `@jane_d`, or the ntfy topic's host and name. */
    displayName: text('display_name').notNull(),
    config: text('config'),
    /** `critical`: Critical pages only; `urgent`: Urgent and Critical. */
    severities: text('severities', { enum: ['critical', 'urgent'] })
      .notNull()
      .default('urgent'),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    /** `pending`: an ntfy topic waiting for its confirmation code; `disconnected`: the provider refused (blocked bot). */
    state: text('state', { enum: ['pending', 'connected', 'disconnected'] })
      .notNull()
      .default('connected'),
    lastSentAt: integer('last_sent_at', { mode: 'timestamp_ms' }),
    lastError: text('last_error'),
    createdAt: createdAt(),
  },
  (t) => [index('user_channels_user_idx').on(t.userId), uniqueIndex('user_channels_external_idx').on(t.provider, t.externalUserId)],
)

/** One-time codes that link a chat account to a person: 10 minutes, single use, only the hash kept. */
export const channelLinkCodes = sqliteTable(
  'channel_link_codes',
  {
    codeHash: text('code_hash').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider', { enum: ['telegram', 'ntfy'] }).notNull(),
    /** ntfy: the channel the code confirms. */
    channelId: integer('channel_id'),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    usedAt: integer('used_at', { mode: 'timestamp_ms' }),
    createdAt: createdAt(),
  },
  (t) => [index('channel_link_codes_user_idx').on(t.userId), index('channel_link_codes_expires_idx').on(t.expiresAt)],
)

/** What pages a person, and when. No row: the defaults for their role (shared/utils/pages.ts). */
export const pagingPreferences = sqliteTable('paging_preferences', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  tickets: text('tickets', { enum: ['off', 'emergency', 'urgent'] }).notNull(),
  ticketScope: text('ticket_scope', { enum: ['mine', 'mine_or_unassigned', 'all'] }).notNull(),
  monitors: text('monitors', { enum: ['off', 'following', 'all'] }).notNull(),
  /** Quiet hours as `HH:MM` in `time_zone`; both null: none. */
  quietStart: text('quiet_start'),
  quietEnd: text('quiet_end'),
  timeZone: text('time_zone'),
  /** Still send Critical pages during quiet hours. */
  quietCritical: integer('quiet_critical', { mode: 'boolean' }).notNull().default(true),
  onCall: integer('on_call', { mode: 'boolean' }).notNull().default(false),
  /** How much a page to this person's own channels says: `minimal` or, when admins allow it, `standard`. */
  contentLevel: text('content_level', { enum: ['minimal', 'standard'] })
    .notNull()
    .default('minimal'),
  /** Pages as browser and phone pushes: off, Critical only, or Urgent and Critical. */
  browserPush: text('browser_push', { enum: ['off', 'critical', 'urgent'] })
    .notNull()
    .default('urgent'),
  appPush: text('app_push', { enum: ['off', 'critical', 'urgent'] })
    .notNull()
    .default('urgent'),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }),
})

/** People who follow a monitor: its outages page them when their preferences say **Ones I follow**. */
export const monitorFollowers = sqliteTable(
  'monitor_followers',
  {
    monitorId: integer('monitor_id')
      .notNull()
      .references(() => monitors.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.monitorId, t.userId] }), index('monitor_followers_user_idx').on(t.userId)],
)

/**
 * A page: something that needs a person now, with a state. One open page per `dedupe_key` (`ticket:<id>`,
 * `monitor:<id>:outage:<outageId>`, `manual:<type>:<id>`). `held` pages weren't sent (past the customer limits, or a
 * guest's) and wait for someone to press **Page the team**.
 */
export const pages = sqliteTable(
  'pages',
  {
    /** `pg_` + lowercase ULID. */
    id: text('id').primaryKey(),
    dedupeKey: text('dedupe_key').notNull(),
    source: text('source', { enum: ['ticket', 'monitor', 'manual'] }).notNull(),
    subjectType: text('subject_type', { enum: ['ticket', 'monitor'] }).notNull(),
    subjectId: text('subject_id').notNull(),
    severity: text('severity', { enum: ['urgent', 'critical'] }).notNull(),
    state: text('state', { enum: ['held', 'open', 'acknowledged', 'resolved'] }).notNull(),
    /** Why it opened or was held, for the timeline: `PageDecision` in shared/utils/pages.ts. Never message text. */
    decision: text('decision', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
    /** Page the team: the reason the person gave (team text; leaves Tenzi at the Standard level only). */
    reason: text('reason'),
    /** 1: as routed; 2: escalated to every admin. */
    step: integer('step').notNull().default(1),
    nextEscalationAt: integer('next_escalation_at', { mode: 'timestamp_ms' }),
    nextReminderAt: integer('next_reminder_at', { mode: 'timestamp_ms' }),
    reminders: integer('reminders').notNull().default(0),
    openedById: text('opened_by_id').references(() => users.id, { onDelete: 'set null' }),
    acknowledgedById: text('acknowledged_by_id').references(() => users.id, { onDelete: 'set null' }),
    acknowledgedAt: integer('acknowledged_at', { mode: 'timestamp_ms' }),
    /** `app`, `telegram`, `link`. */
    acknowledgedVia: text('acknowledged_via'),
    resolvedById: text('resolved_by_id').references(() => users.id, { onDelete: 'set null' }),
    resolvedAt: integer('resolved_at', { mode: 'timestamp_ms' }),
    resolvedVia: text('resolved_via'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    uniqueIndex('pages_open_dedupe_idx').on(t.dedupeKey).where(sql`${t.state} <> 'resolved'`),
    index('pages_subject_idx').on(t.subjectType, t.subjectId, t.createdAt),
    index('pages_state_idx').on(t.state, t.createdAt),
  ],
)

/**
 * A page on its way to one person through one channel: a Telegram chat or ntfy topic (`user_channel_id`), their
 * browsers (`webpush`) or their phones (`app`). Sent at once, retried by the every-minute job 1, 2, 5, 10 and 20 minutes
 * later; `held` rows wait for quiet hours to end. Kept 90 days with their page.
 */
export const pageDeliveries = sqliteTable(
  'page_deliveries',
  {
    /** ULID: sorts by time. */
    id: text('id').primaryKey(),
    pageId: text('page_id')
      .notNull()
      .references(() => pages.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channel: text('channel', { enum: ['telegram', 'ntfy', 'webpush', 'app'] }).notNull(),
    userChannelId: integer('user_channel_id').references(() => userChannels.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['page', 'reminder', 'escalation', 'update', 'acknowledged', 'resolved', 'summary'] }).notNull(),
    /** Why this person: `assignee`, `on_call`, `preferences`, `follows`, `escalation`… */
    reason: text('reason').notNull(),
    status: text('status', { enum: ['pending', 'sent', 'failed', 'held', 'skipped'] })
      .notNull()
      .default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: integer('next_attempt_at', { mode: 'timestamp_ms' }),
    /** Telegram: `chat_id:message_id`, so later phases can reply in the thread. */
    providerMessageKey: text('provider_message_key'),
    error: text('error'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    sentAt: integer('sent_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    index('page_deliveries_due_idx').on(t.status, t.nextAttemptAt),
    index('page_deliveries_page_idx').on(t.pageId, t.createdAt),
    index('page_deliveries_user_idx').on(t.userId, t.channel, t.createdAt),
  ],
)

/** A page's timeline besides its deliveries: opened, raised, escalated, acknowledged, resolved, by whom and how. */
export const pageLog = sqliteTable(
  'page_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    pageId: text('page_id')
      .notNull()
      .references(() => pages.id, { onDelete: 'cascade' }),
    type: text('type', { enum: ['opened', 'held', 'raised', 'reminded', 'escalated', 'acknowledged', 'resolved', 'not_urgent'] }).notNull(),
    actorId: text('actor_id').references(() => users.id, { onDelete: 'set null' }),
    actorName: text('actor_name'),
    /** `app`, `telegram`, `link`, `system`. */
    via: text('via'),
    note: text('note'),
    at: integer('at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [index('page_log_page_idx').on(t.pageId, t.at)],
)

/** Signed acknowledge and resolve links already used: each works once (`<delivery id>:<action>`). */
export const pageLinkUses = sqliteTable('page_link_uses', {
  key: text('key').primaryKey(),
  usedAt: integer('used_at', { mode: 'timestamp_ms' }).notNull(),
})

/** Inbound webhook updates already handled (Telegram `update_id`), so a redelivery doesn't act twice. Kept a day. */
export const inboundDeliveries = sqliteTable(
  'inbound_deliveries',
  {
    provider: text('provider').notNull(),
    id: text('id').notNull(),
    receivedAt: integer('received_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.provider, t.id] }), index('inbound_deliveries_received_idx').on(t.receivedAt)],
)

/**
 * Duplicate tickets (rfcs/0002-ai.md): `ticketId` looks like the same problem as `duplicateOfId`. Found by AI triage
 * or linked by a person; a reporter can say theirs is different.
 */
export const ticketDuplicates = sqliteTable(
  'ticket_duplicates',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    ticketId: integer('ticket_id')
      .notNull()
      .references(() => tickets.id, { onDelete: 'cascade' }),
    duplicateOfId: integer('duplicate_of_id')
      .notNull()
      .references(() => tickets.id, { onDelete: 'cascade' }),
    source: text('source', { enum: ['ai', 'person'] }).notNull(),
    /** suggested: only the team sees it. linked: confirmed, or AI told the reporter. rejected: not the same. */
    state: text('state', { enum: ['suggested', 'linked', 'rejected'] }).notNull(),
    confidence: real('confidence'),
    /** AI told the reporter and made them follow the original: undo the follow if they say it's different. */
    addedFollow: integer('added_follow', { mode: 'boolean' }).notNull().default(false),
    decidedById: text('decided_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('ticket_duplicates_pair').on(t.ticketId, t.duplicateOfId), index('ticket_duplicates_of_idx').on(t.duplicateOfId)],
)

/**
 * The audit log (Settings → Audit log, admins only): who changed people, security settings, instance settings, apps
 * and monitoring, and every sign-in. `data` holds only what the action's allowlist names (shared/utils/audit.ts):
 * secrets are recorded as a changed field name, never a value. Kept for `AUDIT_RETENTION_DAYS`.
 */
export const auditLog = sqliteTable(
  'audit_log',
  {
    /** ULID: sorts by time. */
    id: text('id').primaryKey(),
    at: integer('at', { mode: 'timestamp_ms' }).notNull(),
    actorType: text('actor_type', { enum: ['person', 'app', 'automation', 'system'] }).notNull(),
    /** No foreign key: the entry outlives the account. `actorName` keeps the name it had then. */
    actorId: text('actor_id'),
    actorName: text('actor_name'),
    /** `area.verb`, e.g. `settings.mail.updated` (AUDIT_ACTIONS). */
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    targetName: text('target_name'),
    data: text('data', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
    ip: text('ip'),
    userAgent: text('user_agent'),
  },
  (t) => [index('audit_log_at_idx').on(t.at), index('audit_log_actor_idx').on(t.actorId, t.at), index('audit_log_action_idx').on(t.action, t.at), index('audit_log_target_idx').on(t.targetType, t.targetId)],
)

/** What a workspace export has done so far, for Settings → Export data and the control plane. */
export interface ExportProgress {
  /** tables, then files, then finishing the archive. */
  phase: 'queued' | 'tables' | 'files' | 'finishing' | 'done'
  tablesDone: number
  tablesTotal: number
  rows: number
  files: number
  /** Bytes of the archive written so far. */
  bytes: number
}

/**
 * Whole-workspace exports (Settings → Export data, `POST /api/managed/export`): a ZIP of every table as NDJSON plus the
 * stored files, built in steps by the every-minute job (server/utils/export/). `state` is the step's resume point;
 * `leaseId`/`leaseUntil` keep two runners from working on one export. Finished archives are deleted after 7 days.
 */
export const workspaceExports = sqliteTable(
  'workspace_exports',
  {
    /** `exp_` + lowercase ULID. */
    id: text('id').primaryKey(),
    status: text('status', { enum: ['queued', 'running', 'done', 'failed', 'expired'] })
      .notNull()
      .default('queued'),
    /** admin: Settings → Export data; control: the hosting service's control plane. */
    via: text('via', { enum: ['admin', 'control'] }).notNull(),
    requestedById: text('requested_by_id').references(() => users.id, { onDelete: 'set null' }),
    /** Where the archive is stored (with the workspace prefix in managed mode). */
    pathname: text('pathname').notNull(),
    size: integer('size'),
    progress: text('progress', { mode: 'json' }).$type<ExportProgress>().notNull(),
    state: text('state', { mode: 'json' }).$type<Record<string, unknown> | null>(),
    error: text('error'),
    /** Failed steps in a row; the export gives up after a few. */
    attempts: integer('attempts').notNull().default(0),
    leaseId: text('lease_id'),
    leaseUntil: integer('lease_until'),
    createdAt: createdAt(),
    startedAt: integer('started_at', { mode: 'timestamp_ms' }),
    finishedAt: integer('finished_at', { mode: 'timestamp_ms' }),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
  },
  (t) => [index('workspace_exports_status_idx').on(t.status, t.createdAt)],
)
