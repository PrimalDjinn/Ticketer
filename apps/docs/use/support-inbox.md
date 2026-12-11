# Answer chats

This page explains how chats with customers work: how people outside the team start one, and how the team answers them
from **Chats**, assigns them, writes internal notes, closes them, and turns them into tickets.

## How customers start a chat

People outside the team, including visitors without an account, can start a chat from:

- **Start a chat** on the public help page at `/`, or under **Need help without signing in?** on the sign-in page;
- the chat button in the corner of the public and sign-in pages, labelled **Chat with support**;
- the chat button in the top bar of the app.

They can add a **Subject** and send their first message. A visitor gets a guest session with the first message and
keeps the chat if they register later.

## Reply time shown to customers

The public help page and the chat panel tell customers how quickly the team usually replies, for example "Usually
replies in about 20 minutes". Tenzi measures it as the median time from the start of a support conversation to the
team's first reply that isn't an internal note, over conversations started in the last 30 days that got a reply.

With fewer than 5 such replies, Tenzi doesn't show a time. The help page then says "The team replies here as soon as
they can", and the chat panel says "The team replies as soon as they can". The figure can be up to a minute old.

Customers see their own chats only. They see the team's replies, marked **Team**, but never internal notes.

People on the team talk to each other in direct messages instead: select **Direct messages** (the speech bubble) in
the top bar, then a teammate.

## Open the inbox

The team finds all chats under **Chats** in the sidebar, or with `G` then `C`. The badge shows how many are unread
(**3 new**), or else how many are open. New chats notify admins.

**Chats** has four tabs: **Open**, **Mine** (assigned to you), **Unassigned** and **Closed**. Use the search box to
search by name, email, subject or message text. A guest who didn't give a name is found by the label you see, such as
`Guest 4k9x2m`; type `guest` alone to match every such guest. The command palette (`Ctrl+K` or `Cmd+K`) searches chats the
same way, open and closed, from any page; see [Search from anywhere](/use/tickets#search-from-anywhere).

Viewers can read chats but can't reply, assign or close them.

## Reply or write an internal note

1. Select a conversation.
2. In the message box, choose **Reply** or **Internal note**. The box starts on **Reply** and stays on your last
   choice, here and on tickets, until you change it.
3. Write the message and select **Send** (or **Add note**).

The customer is notified of replies. Internal notes are for the team only; the assignee is notified of them. Notes are
amber, in the message box and in the thread, the same as internal notes on tickets.

## Apps in a conversation

If an admin has added apps that work with support chats, their panels appear at the top of the conversation, and
their actions in an **Apps** menu there.

## Assign a conversation

Choose a person under **Assignee**, or select **Assign to me**. Conversations can be assigned to admins and members.
On **Home**, **Take** assigns the next unassigned chat to you and opens it, unless someone took it first. See
[Take a chat or ticket](/use/home#take-a-chat-or-ticket).
Replying doesn't assign the conversation to you; assignment is always explicit. The assignee is notified of new
customer messages. While nobody is assigned, every admin and member is notified of them.

## Close and reopen

Select **Close** when the conversation is done, and **Reopen** to open it again.

- When the customer writes to a closed conversation, it reopens.
- When a teammate replies to a closed conversation, it stays closed.

## Turn a conversation into a ticket

1. Select **Create ticket**.
2. Choose what comes along:

   | Option | What it does |
   | --- | --- |
   | **Copy the messages as comments** | The customer's first message becomes the description, and the rest of the thread becomes comments on the ticket, with their authors, times and files. Unticked, the customer's messages are combined into the description. |
   | **Include … internal notes** | Copies the conversation's internal notes too. They stay internal notes on the ticket. |

   Both start ticked.
3. Select **Create ticket**.

Tenzi:

1. Opens a private ticket on the customer's behalf. Its title is the subject or the first message. The
   conversation's assignee becomes the ticket's assignee.
2. Makes the customer, and the conversation's assignee, follow the ticket.
3. Posts a reply in the conversation telling the customer the ticket's reference, and notifies them.

After that, the button reads **View ticket**, and the ticket shows **Opened from a support conversation** with a link
back. Tasks made from the ticket link to the conversation too, under **Support**.

Comments on the ticket can also be posted in the conversation. See
[Post a comment to the conversation and tasks too](/use/tickets#post-a-comment-to-the-conversation-and-tasks-too).

## What's next

- [Work with tickets](/use/tickets)
- [Roles and permissions](/reference/roles)
