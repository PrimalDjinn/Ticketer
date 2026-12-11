// Types shared by the Vue app and the Nitro server (auto-imported from `shared/types`).
import type { FIELD_TYPES, RELATION_KINDS, SIGNUP_MODES, TASK_PRIORITIES, TASK_REPEATS, TICKET_STATUSES, TICKET_URGENCIES, TICKET_VISIBILITIES, USER_ROLES } from '../utils/constants'
import type { ConversationDTO, ConversationMessageDTO, ConversationStatus } from './conversations'

export type TicketStatus = (typeof TICKET_STATUSES)[number]

export type TicketUrgency = (typeof TICKET_URGENCIES)[number]

export type TicketVisibility = (typeof TICKET_VISIBILITIES)[number]

export interface PublicUser {
  id: string
  /** The name to show: the display name, else the username ("Guest 1a2b3c" for guests). */
  name: string
  /** The unique handle used for `@mentions` and sign-up. Null for guests. */
  username: string | null
  email: string | null
  role: UserRole
  isAdmin: boolean
  isGuest: boolean
  /** admin, member or viewer (not a guest). */
  isInternal: boolean
  /** Profile picture URL, or null for initials. */
  avatarUrl: string | null
  /** Suspended by an admin: can't sign in, be assigned or be mentioned; their history stays. */
  suspended: boolean
  /** Set on an app's account that can be assigned work or @mentioned (an agent). */
  agent?: { assignable: boolean; mentionable: boolean }
}

/** A signed-in browser, on the Account page. */
export interface DeviceDTO {
  /** A browser session's id, or `app_<grant id>` for a sign-in of the desktop and mobile app. */
  id: string
  kind: 'browser' | 'app'
  /** "Firefox on Windows", "Tenzi app on Android". */
  label: string
  browser: string
  os: string | null
  mobile: boolean
  ip: string | null
  createdAt: string | number | Date
  lastSeenAt: string | number | Date
  /** The browser or app making the request. */
  current: boolean
}

/** GET /api/account */
export interface AccountDTO {
  user: PublicUser
  /** The display name as set (null: the username is shown). */
  displayName: string | null
  timeZone: string | null
  createdAt: string | number | Date
  /** Accounts without a password (single sign-on, app-created) can't change their email or password here. */
  hasPassword: boolean
  /** A change waiting for the link sent to the new address. */
  pendingEmail: string | null
  deletion: { blocker: string | null; privateTickets: number; publicTickets: number; conversations: number; directChats: number }
}

/** A registered passkey, on the Account page. */
export interface PasskeyDTO {
  id: string
  name: string
  /** Synced across devices by a password manager (iCloud Keychain, Google Password Manager, 1Password…). */
  synced: boolean
  createdAt: string | number | Date
  lastUsedAt: string | number | Date | null
}

/** GET /api/account/security: two-factor sign-in and passkeys. */
export interface SecurityDTO {
  /** Accounts without a password (single sign-on, app-created) use their identity provider's protection instead. */
  available: boolean
  /** Two-factor sign-in is on: an authenticator app or at least one passkey. */
  enabled: boolean
  enabledAt: string | number | Date | null
  authenticator: { enabled: boolean; addedAt: string | number | Date | null }
  recoveryCodes: { remaining: number; createdAt: string | number | Date | null }
  passkeys: PasskeyDTO[]
  /** An admin requires two-factor for the team, and it applies to this account. */
  required: boolean
}

/** Returned by sign-in steps when a second factor is needed instead of a session. */
export interface TwoFactorChallenge {
  /** Signed, short-lived proof that the first step passed; send it back with the second factor. */
  token: string
  expiresAt: number
  methods: { authenticator: boolean; passkey: boolean; recoveryCode: boolean }
}

export type UserRole = (typeof USER_ROLES)[number]
export type SignupMode = (typeof SIGNUP_MODES)[number]

export interface InviteDTO {
  id: number
  email: string
  role: UserRole
  invitedBy: string | null
  createdAt: string | number | Date
  expiresAt: string | number | Date
  expired: boolean
}

/** Returned when an admin creates or renews an invitation; the link is only ever shown at this moment. */
export interface InviteCreated {
  invite: InviteDTO
  link: string
  emailed: boolean
}

/** What the sign-up page needs to know before showing the form. */
export interface SignupInfo {
  /** True until the first registered account exists; that account becomes the admin. */
  firstAccount: boolean
  mode: SignupMode
  invite: { email: string; role: UserRole; invitedBy: string | null } | null
  /** Set when an invitation token was given but cannot be used. */
  inviteError: string | null
}

export interface AttachmentDTO {
  id: number
  name: string
  contentType: string
  size: number
  url: string
  createdAt: string | number | Date
}

export interface TicketDTO {
  id: number
  reference: string
  /** The ticket's title, or the first line of its description for tickets created before titles existed. */
  title: string
  info: string
  urgency: TicketUrgency
  status: TicketStatus
  creatorId: string | null
  creatorName?: string | null
  /** Support person handling the ticket. */
  assigneeId: string | null
  assigneeName?: string | null
  visibility: TicketVisibility
  publishedAt: string | number | Date | null
  createdAt: string | number | Date
  updatedAt: string | number | Date | null
  resolvedAt: string | number | Date | null
  /** Tasks created from this ticket. Only the ticket list for the team fills this in. */
  tasks?: { ref: string; projectKey: string; number: number }[]
  /** Labels: the team only; always empty for people outside it. */
  labelIds: number[]
}

export interface CommentDTO {
  id: number
  ticketId: number
  parentId: number | null
  authorId: string | null
  authorName: string
  authorAvatarUrl?: string | null
  /** The author is on the team (shown with a "Team" badge to people outside it). */
  authorIsInternal: boolean
  /** Internal note: only internal people ever receive these. */
  internal: boolean
  /** Empty with no attachments: the comment was deleted but kept as "removed" because it has replies. */
  body: string
  createdAt: string | number | Date
  /** When the text was last changed; null when never edited. */
  editedAt: string | number | Date | null
  attachments: AttachmentDTO[]
  /** Mirrored from elsewhere (a GitHub issue comment): `authorName` is the GitHub login. */
  external?: { source: 'github'; url: string | null } | null
  /**
   * Posted from the other end of a ticket ↔ task link: on a ticket, the task comment it came from (`ref` "WEB-12");
   * on a task, the ticket comment (`ref` "#AB12CD34"). The team only: people outside it never receive this.
   */
  origin?: { type: 'task' | 'ticket'; ref: string; link: string } | null
}

export interface TicketDetailDTO extends TicketDTO {
  attachments: AttachmentDTO[]
  comments: CommentDTO[]
  /** Whether the current user follows this ticket, and how many people do. */
  watching: boolean
  watcherCount: number
  /** Support conversation this ticket was opened from (internal people only). */
  conversationId: number | null
  /** Tasks created from this ticket (visible to members only). */
  tasks: { id: number; ref: string; title: string; projectKey: string; number: number; status: string; isDone: boolean }[]
}

/**
 * A public ticket as anyone (no account needed) sees it on the public issues page. Carries no emails, user ids,
 * internal notes, linked tasks or conversation ids.
 */
export interface PublicTicketDTO {
  id: number
  reference: string
  title: string
  status: TicketStatus
  urgency: TicketUrgency
  /** First lines of the description, for lists. */
  excerpt: string
  reporterName: string | null
  /** Display name of the person handling it. */
  assigneeName: string | null
  createdAt: string | number | Date
  publishedAt: string | number | Date | null
  updatedAt: string | number | Date | null
  resolvedAt: string | number | Date | null
  /** Latest public activity (reply, status change or publishing). */
  lastActivityAt: string | number | Date
  /** Public replies (internal notes never count). */
  replyCount: number
}

export interface PublicCommentDTO {
  id: number
  parentId: number | null
  authorName: string
  /** Written by someone on the team ("Team" badge). */
  fromTeam: boolean
  body: string
  createdAt: string | number | Date
  editedAt: string | number | Date | null
  attachments: AttachmentDTO[]
}

export interface PublicTicketDetailDTO extends PublicTicketDTO {
  info: string
  attachments: AttachmentDTO[]
  comments: PublicCommentDTO[]
  watcherCount: number
  /** What the signed-in person may do here; null for anonymous visitors. */
  viewer: { registered: boolean; internal: boolean; isReporter: boolean; watching: boolean; canReply: boolean; canFollow: boolean } | null
}

export interface PublicTicketPage {
  items: PublicTicketDTO[]
  total: number
  page: number
  pageSize: number
}

export interface MessageDTO {
  id: number
  chatId: string
  fromId: string
  toId: string
  body: string
  readAt: string | number | Date | null
  createdAt: string | number | Date
  attachments: AttachmentDTO[]
}

export interface ChatDTO {
  id: string
  with: PublicUser
  messages: MessageDTO[]
  lastMessageAt: string | number | Date | null
}

export interface NotificationDTO {
  id: number
  type: string
  message: string
  link: string | null
  readAt: string | number | Date | null
  createdAt: string | number | Date
}

export interface TicketStats {
  Open: number
  Pending: number
  Resolved: number
  Closed: number
}

/**
 * A deleted comment. `kept`: it has replies, so it stays in the thread as an empty "removed" placeholder (no text, no
 * files) and the replies stay; otherwise the comment is gone. `internal` (ticket comments) marks internal notes.
 */
export interface CommentRemoval {
  id: number
  kept: boolean
  internal?: boolean
}

/** Every realtime event the server can publish. */
export type RealtimeEvent =
  | { type: 'ticket.created'; body: TicketDTO }
  | { type: 'ticket.updated'; body: TicketDTO }
  | { type: 'ticket.deleted'; body: { id: number } }
  | { type: 'comment.created'; body: CommentDTO }
  | { type: 'comment.updated'; body: CommentDTO }
  | { type: 'comment.deleted'; body: CommentRemoval & { ticketId: number } }
  | { type: 'message.created'; body: MessageDTO }
  | { type: 'messages.read'; body: { chatId: string; readerId: string } }
  | { type: 'notification'; body: NotificationDTO }
  | { type: 'conversation.updated'; body: ConversationDTO }
  | { type: 'conversation.message'; body: ConversationMessageDTO }
  | { type: 'conversation.read'; body: { conversationId: number; userId: string; readAt: string | number | Date } }
  | { type: 'hello'; body: { clientId: string; transport: RealtimeTransport } }
  /** Public issues, sent to everyone with the site open: newly published, changed, or no longer public. */
  | { type: 'issue.published'; body: PublicTicketDTO & { actorId: string | null } }
  | { type: 'issue.updated'; body: PublicTicketDTO }
  | { type: 'issue.removed'; body: { reference: string } }
  | { type: 'ping'; body: number }
  | { type: 'agent.session.updated'; body: AgentSessionDTO }
  | { type: 'ai.suggestions'; body: { ticketId: number; suggestions: AiSuggestionDTO[] } }
  | { type: 'ticket.duplicates'; body: { ticketIds: number[] } }
  /** A page opened, changed or resolved (team only). */
  | { type: 'page.updated'; body: PageDTO }
  /** The person's paging channels changed (a Telegram link completed): to that person only. */
  | { type: 'paging.channels'; body: { userId: string } }
  | TaskRealtime

export type RealtimeEventType = RealtimeEvent['type']

/** An app working on a ticket or task (server/utils/agents.ts). */
export interface AgentSessionDTO {
  id: string
  app: { id: string; name: string | null }
  subject: { type: 'ticket' | 'task'; id: number }
  trigger: 'assigned' | 'mentioned'
  state: 'pending' | 'active' | 'awaiting_input' | 'complete' | 'error'
  externalUrl: string | null
  createdAt: string | number | Date
  updatedAt: string | number | Date | null
  activities: {
    id: number
    type: 'prompt' | 'thought' | 'action' | 'elicitation' | 'response' | 'error'
    body: string
    authorName: string | null
    commentId: number | null
    createdAt: string | number | Date
  }[]
}
export type RealtimeTransport = 'websocket' | 'sse' | 'poll'


// ---------------------------------------------------------------------------------------------------------------------
// Projects and tasks
// ---------------------------------------------------------------------------------------------------------------------

// Not `TaskPriority`: TypeScript 6's DOM types declare a global `TaskPriority` (the browser's task scheduling API).
export type TaskPriorityLevel = (typeof TASK_PRIORITIES)[number]
export type TaskRepeat = (typeof TASK_REPEATS)[number]
export type FieldType = (typeof FIELD_TYPES)[number]
export type RelationKind = (typeof RELATION_KINDS)[number]
export type FieldValue = string | number | boolean | string[]

export interface FieldDTO {
  id: number
  projectId: number
  name: string
  type: FieldType
  /** Choices for select / multiselect. */
  options: string[]
  required: boolean
  position: number
}

export interface TaskRelationDTO {
  id: number
  /** From the point of view of the task being viewed. */
  kind: RelationKind
  task: { id: number; ref: string; title: string; projectKey: string; number: number; status: string; statusColor: string; isDone: boolean }
}

export interface StatusDTO {
  id: number
  projectId: number
  name: string
  color: string
  position: number
  isDone: boolean
}

export interface LabelDTO {
  id: number
  name: string
  color: string
  description?: string | null
}

export interface ProjectDTO {
  id: number
  key: string
  name: string
  description: string
  color: string
  archivedAt: string | number | Date | null
  createdAt: string | number | Date
  statuses: StatusDTO[]
  fields: FieldDTO[]
  /** Open (not done) / total task counts, for the sidebar and project list. */
  openCount: number
  taskCount: number
  /** "owner/repo" when the project syncs with a GitHub repository. */
  githubRepo: string | null
}

/** A task as shown on boards and lists. */
export interface TaskDTO {
  id: number
  projectId: number
  /** e.g. "SUP-12" */
  ref: string
  number: number
  title: string
  statusId: number
  priority: TaskPriorityLevel
  assigneeId: string | null
  parentId: number | null
  ticketId: number | null
  startDate: string | null
  dueDate: string | null
  position: number
  repeat: TaskRepeat | null
  /** Days between occurrences when repeat is `periodically`. */
  repeatInterval: number | null
  /** Custom field values keyed by field id. */
  fieldValues: Record<number, FieldValue>
  /** Open tasks that block this one (drives the "blocked" marker on cards). */
  blockedByCount: number
  labelIds: number[]
  subtaskCount: number
  subtaskDoneCount: number
  commentCount: number
  attachmentCount: number
  createdAt: string | number | Date
  updatedAt: string | number | Date | null
  completedAt: string | number | Date | null
  /** The linked GitHub issue, when the project syncs with a repository. */
  github: { number: number; url: string; state: 'open' | 'closed' } | null
}

export interface TaskActivityDTO {
  id: number
  actorId: string | null
  actorName: string
  field: string
  fromValue: string | null
  toValue: string | null
  createdAt: string | number | Date
}

export interface TaskDetailDTO extends TaskDTO {
  description: string
  creatorId: string | null
  creatorName: string | null
  project: { id: number; key: string; name: string; color: string }
  attachments: AttachmentDTO[]
  /** Uses the same shape as ticket comments; `ticketId` holds the task id. */
  comments: CommentDTO[]
  subtasks: TaskDTO[]
  parent: { id: number; ref: string; title: string } | null
  relations: TaskRelationDTO[]
  activity: TaskActivityDTO[]
  /** People notified about comments, status changes and reassignment. */
  followers: TaskFollowerDTO[]
  /** The support ticket the task was made from, and the conversation that ticket came from. */
  support: TaskSupportDTO | null
}

export interface TaskSupportDTO {
  ticket: { id: number; reference: string; title: string; status: TicketStatus }
  conversation: { id: number; status: ConversationStatus; customerName: string } | null
}

export interface TaskFollowerDTO {
  id: string
  name: string
  avatarUrl: string | null
}

/** Board payload: everything needed to render a project without further requests. */
export interface ProjectBoardDTO {
  project: ProjectDTO
  tasks: TaskDTO[]
  labels: LabelDTO[]
  members: PublicUser[]
}

export type TaskRealtime =
  | { type: 'task.created'; body: TaskDTO }
  | { type: 'task.updated'; body: TaskDTO }
  | { type: 'task.deleted'; body: { id: number; projectId: number } }
  | { type: 'task.comment.created'; body: CommentDTO & { taskId: number } }
  | { type: 'task.comment.updated'; body: CommentDTO & { taskId: number } }
  | { type: 'task.comment.deleted'; body: CommentRemoval & { taskId: number } }
  | { type: 'task.followers'; body: { taskId: number; followers: TaskFollowerDTO[] } }
  | { type: 'project.updated'; body: ProjectDTO }
  | { type: 'project.deleted'; body: { id: number } }
  | { type: 'labels.updated'; body: LabelDTO[] }

/** GET /api/public/overview: shown on the public home, the issues page and the chat widget. */
export interface PublicOverview {
  /** Median first reply in support chats over the last 30 days; `text` is null until there's enough data. */
  reply: { minutes: number | null; sample: number; text: string | null }
  status: {
    open: number
    urgent: boolean
    latest: { reference: string; title: string; status: TicketStatus; urgency: TicketUrgency; updatedAt: string | number | Date }[]
  }
}

/** GET /api/public/site: how this site presents itself, and what public forms need. Loaded once per visit. */
export interface SiteInfo {
  /** The organisation or product name shown everywhere ("Tenzi" until set). */
  name: string
  /** Public URL of the logo, or null for the name alone. */
  logoUrl: string | null
  accent: AccentColor
  /** The organisation's own website, linked from the public pages. */
  website: string | null
  /** Bot protection widget for sign-up and visitor forms; null when off. */
  captcha: { provider: CaptchaProvider; siteKey: string } | null
}

/** One limit of the plan and how much of it is used (Settings → Plan, managed mode). */
export interface PlanUsage {
  name: import('../utils/entitlements').PlanLimitName
  used: number
  /** Unanswered invitations that will use it when accepted (seats and viewers). */
  pending: number
  /** null = unlimited. */
  max: number | null
  /** used / max; null when unlimited. */
  ratio: number | null
}

/** GET /api/settings/plan. Self-hosted instances only get `{ managed: false }`. */
export type PlanView =
  | { managed: false }
  | {
      managed: true
      /** The hosting service's name. */
      managedBy: string
      /** Where the plan, export and deletion are handled; null when not configured. */
      consoleUrl: string | null
      workspaceId: string | null
      status: import('../utils/entitlements').EntitlementsStatus
      problem: string | null
      plan: { id: string; name: string }
      monitorMinIntervalSec: number | null
      features: Record<string, boolean>
      expiresAt: string | null
      usage: PlanUsage[]
    }

export type AutomationTrigger = (typeof AUTOMATION_TRIGGERS)[number]
export type AutomationOperator = (typeof AUTOMATION_OPERATORS)[number]
export interface AutomationCondition {
  /** A field of the event's data: `status`, `title`, `internal`… */
  field: string
  op: AutomationOperator
  value?: string
}
export type AutomationAction =
  | { type: 'ticket.set_status'; status: TicketStatus }
  | { type: 'ticket.assign'; userId: string | null }
  | { type: 'ticket.comment'; body: string; internal: boolean }
  | { type: 'ticket.add_label'; labelId: number }
  | { type: 'task.assign'; userId: string | null }
  | { type: 'task.set_priority'; priority: TaskPriorityLevel }
  | { type: 'task.comment'; body: string }
  | { type: 'notify'; userId: string; message: string }
export interface AutomationDTO {
  id: string
  name: string
  enabled: boolean
  trigger: AutomationTrigger
  conditions: AutomationCondition[]
  actions: AutomationAction[]
  runCount: number
  lastRunAt: string | number | Date | null
  lastError: string | null
  lastErrorAt: string | number | Date | null
  createdAt: string | number | Date
}

/** What AI triage proposed for a ticket (server/utils/ai-triage.ts). Team only. */
export interface AiSuggestionDTO {
  id: number
  field: 'labels' | 'urgency' | 'spam'
  /** labels: label ids; urgency: a TicketUrgency; spam: true. */
  value: number[] | string | boolean
  /** 0–1 from a decision model (Clef, Jev); null from a chat model. */
  confidence: number | null
  state: 'pending' | 'accepted' | 'dismissed' | 'applied'
  model: string
  createdAt: string | number | Date
}

/** Which AI features are on, for the pages that offer them. */
export interface AiStatusDTO {
  summaries: boolean
  writing: boolean
  triage: boolean
}

/** Uptime monitoring (server/utils/monitoring.ts). Team only, except PublicServiceDTO. */
export interface MonitorDTO {
  id: number
  name: string
  publicName: string | null
  group: string | null
  type: 'http' | 'keyword'
  url: string
  method: 'GET' | 'HEAD' | 'POST'
  hasHeaders: boolean
  statusMin: number
  statusMax: number
  keyword: string | null
  keywordAbsent: boolean
  timeoutMs: number
  intervalSec: number
  confirmAfter: number
  degradedMs: number | null
  public: boolean
  enabled: boolean
  channelIds: number[]
  remindMinutes: number | null
  /** How loud its outage pages are (rfcs/0004-urgent-paging.md). */
  severity: 'urgent' | 'critical'
  /** Whether the person asking follows it, and how many people do. */
  following: boolean
  followers: number
  state: 'pending' | 'up' | 'down'
  degraded: boolean
  stateSince: string | number | Date | null
  lastCheckAt: string | number | Date | null
  lastMs: number | null
  lastError: string | null
  /** 0–1, or null before any check. */
  uptime24h: number | null
  uptime30d: number | null
}
export interface MonitorDayDTO {
  /** YYYY-MM-DD (UTC). */
  day: string
  /** 0–1, or null without checks that day. */
  uptime: number | null
  downMinutes: number
}
export interface PublicServiceDTO {
  id: number
  name: string
  group: string | null
  state: 'pending' | 'up' | 'degraded' | 'down'
  uptime90d: number | null
  days: MonitorDayDTO[]
}
/** A page (rfcs/0004-urgent-paging.md): something that needs a person now. Team only. */
export interface PageDTO {
  id: string
  source: 'ticket' | 'monitor' | 'manual'
  subject: { type: 'ticket' | 'monitor'; id: string; label: string; link: string }
  severity: 'urgent' | 'critical'
  state: 'held' | 'open' | 'acknowledged' | 'resolved'
  /** 1: as routed; 2: escalated to every admin. */
  step: number
  /** What the person who pressed Page the team wrote. */
  reason: string | null
  /** Why it opened or was held: who declared it, the policy, the outcome. */
  decision: Record<string, unknown>
  /** People it was sent to. */
  people: number
  openedBy: { id: string; name: string } | null
  acknowledgedBy: { id: string; name: string } | null
  acknowledgedAt: string | number | Date | null
  acknowledgedVia: string | null
  resolvedBy: { id: string; name: string } | null
  resolvedAt: string | number | Date | null
  resolvedVia: string | null
  nextEscalationAt: string | number | Date | null
  createdAt: string | number | Date
}

export interface AlertChannelDTO {
  id: number
  name: string
  type: 'email' | 'slack' | 'mattermost' | 'discord' | 'teams' | 'telegram' | 'ntfy' | 'whatsapp' | 'twilio' | 'apprise' | 'webhook' | 'http'
  enabled: boolean
  /** Which urgent tickets it also gets (rfcs/0004-urgent-paging.md). */
  tickets: 'off' | 'emergency' | 'urgent'
  /** How much of a ticket it gets. */
  contentLevel: 'minimal' | 'standard'
  /** Where it goes, without keys: a host, addresses or numbers. Admins only (null for the rest of the team). */
  target: string | null
  lastSentAt: string | number | Date | null
  /** Why the last delivery failed, cleaned of anything private (shared/utils/delivery-errors.ts). Admins only. */
  lastError: string | null
  /** The last delivery failed (everyone on the team sees this, without the reason). */
  failing: boolean
}

/** Duplicates around a ticket (server/utils/ai-duplicates.ts), filtered to what the viewer may see. */
export interface TicketDuplicatesDTO {
  /** Tickets this one may be a duplicate of. Outside the team: only linked ones they can see. */
  duplicateOf: {
    id: number
    state: 'suggested' | 'linked' | 'rejected'
    source: 'ai' | 'person'
    confidence: number | null
    ticket: { id: number; reference: string; title: string; status: TicketStatus; public: boolean; link: string }
    /** Whether the viewer may say it's a different problem (the reporter, for AI's links; the team, always). */
    canReject: boolean
  }[]
  /** Tickets linked as duplicates of this one: the footnote. */
  duplicates: { id: number; reference: string; title: string; status: TicketStatus; public: boolean; link: string }[]
}

/**
 * One row in the team's Home queue (server/api/me/queue.get.ts; what qualifies is in docs/use/home.md and
 * shared/utils/queue.ts). One row per subject: a mention about a ticket already listed marks that row instead.
 */
export interface QueueItem {
  kind: 'ticket' | 'chat' | 'task' | 'mention'
  /** The subject: `ticket:12`, `chat:4`, `task:WEB/3`; a mention without a listed subject: `mention:<id>`. */
  key: string
  /** The ticket's, chat's or task's id (Take uses it); a mention's notification id. */
  id: number
  /** Short reference shown in mono: #ABC12345, WEB-12, Chat, @. */
  ref: string
  title: string
  to: string | null
  /** One line of what's known: who, and why it's here. Never invented ("replied", "waiting 6 min"). */
  meta: string
  /** When it started waiting (see shared/utils/queue.ts); Home shows it relative. */
  at: string | number | Date
  /** A ticket's urgency, when not Default. A task's due date is a separate signal (`due`, `overdue`). */
  urgency?: 'Urgent' | 'Emergency'
  due?: string | null
  overdue?: boolean
  status?: TicketStatus
  /** Chat messages this person hasn't read. */
  unread?: number
  /** Unread mentions folded into this row (Home shows "mentioned you"); on a mention row, how many it stands for. */
  mentions?: number
  mentionId?: number
}

/** An unacknowledged page, for Home's alert. */
export interface QueuePage {
  id: string
  severity: 'urgent' | 'critical'
  subject: { type: 'ticket' | 'monitor'; label: string; link: string }
  reason: string | null
  createdAt: string | number | Date
  /** Best known personal channel delivery, not in-app notification receipt. */
  delivery: 'sent' | 'pending' | 'held' | 'failed' | null
}

/** One step of an admin's first setup (Home's setup row). */
export interface SetupStep {
  key: 'email' | 'team' | 'two-factor' | 'project' | 'monitor'
  label: string
  description: string
  to: string
  done: boolean
  /** Can wait: setup counts as complete without it. */
  optional: boolean
}

/** Home for the team: one request, kept fresh over realtime. People outside the team get a 404. */
export interface QueueDTO {
  owner: { id: string; role: UserRole }
  today: string
  timeZone: string
  followsBrowser: boolean
  byKind: Record<QueueItem['kind'], QueueItem[]>
  /** Open pages nobody has acknowledged: critical first, then personal channel status, then oldest. */
  pages: QueuePage[]
  /** Monitors that are down without an unacknowledged page about them. */
  servicesDown: { id: number; name: string }[]
  sections: {
    needsYou: QueueItem[]
    unassignedChats: QueueItem[]
    unassignedTickets: QueueItem[]
    waiting: QueueItem[]
    comingUp: QueueItem[]
  }
  /** Real totals (the lists above are capped). */
  totals: {
    needsYou: { all: number; chat: number; ticket: number; task: number; mention: number }
    unassignedChats: number
    unassignedTickets: number
    waiting: number
    comingUp: number
    openTickets: number
    pages: number
  }
  /** Admins only, while a required step is left; null for everyone else and once done. */
  setup: SetupStep[] | null
}
