# Set up AI

This page shows admins how to turn on AI in Ticketer: triage that labels new tickets, summaries of long tickets, and
writing help in the reply box. It covers choosing a provider, the classifier, each feature, and the daily limits.

AI is off until you turn it on. Ticket text is sent to the provider you choose, so check that this fits your privacy
commitments first.

## Before you begin

- You're signed in as an admin.
- One of these:
  - Ticketer runs on Cloudflare. Workers AI works with no key, through the `AI` binding.
  - A Cloudflare account ID and an API token with the **Workers AI** permission, for Workers AI from a Node server.
  - An API key for an OpenAI-compatible service (OpenAI, OpenRouter, Ollama, vLLM, LiteLLM) or an Anthropic-compatible
    one.

## Choose the writing model

Go to **Settings** > **AI**. Under **Writing model**, choose:

| Provider | Use it for | You enter |
| --- | --- | --- |
| **Cloudflare Workers AI** | Low cost, no extra account on Cloudflare | Optionally a **Model**; the default is `@cf/zai-org/glm-4.7-flash`. From Node, also the **Account ID** and **API token**. |
| **OpenAI-compatible** | OpenAI, OpenRouter, a local Ollama, your company's gateway | **Model**, **API key**, and a **Base URL** unless it's OpenAI, such as `https://openrouter.ai/api/v1` |
| **Anthropic-compatible** | Anthropic's API, or a service that speaks its format | **Model** and **API key**; **Base URL** only for a service other than Anthropic |

Keys are stored encrypted and never shown again. To keep them out of the database, set them as
[environment variables](/reference/environment-variables#ai) instead.

Ticketer only uses API keys. It doesn't sign in with consumer plans such as Claude Pro or ChatGPT Plus: their
providers forbid using them from other servers, and doing so risks the account.

## Choose the classifier

Triage uses the classifier to pick labels, urgency and possible spam:

| Classifier | How it works | Cost |
| --- | --- | --- |
| **Clef Flash** (Workers AI) | Cloudflare's decision model: a probability for each label you have | About $0.04 per million tokens read |
| **Clef** (Workers AI) | The larger Clef: more accurate | About $0.24 per million tokens read |
| **Jev** (OpenRouter) | TypeSafe's decision model, through OpenRouter. Needs an **OpenRouter API key**. | About $0.04 per million tokens read |
| **The writing model** | The model above chooses from your labels too, without probabilities | The writing model's price |

Decision models only answer the questions Ticketer asks about your labels, so a ticket can't talk them into doing
anything else. Clef runs on Workers AI, so from Node it needs the Cloudflare account ID and token.

## Test and turn it on

1. Select **Save**, then **Test**. Ticketer sends each model a tiny request and shows whether it answered.
2. Turn on the **AI on** switch. If something is missing, Ticketer says what and leaves AI off.
3. Under **Features**, turn on what you want:

   | Feature | What it does |
   | --- | --- |
   | **Triage new tickets** | When a ticket is opened, proposes labels and urgency, and flags possible spam. |
   | **Summaries** | Adds a **Summarise** button to tickets for the team. |
   | **Writing help** | Adds an **AI** menu to the reply box: draft a reply or note, improve, shorten, make friendlier or more formal, fix spelling. |

The main switch turns everything off at once; the feature switches stay as they are.

## Set up triage

- **Labels** and **Urgency**: **Suggest** shows the proposal on the ticket, for someone to **Accept** or **Dismiss**.
  **Apply** makes the change straight away; history shows it was made by **AI**.
- Triage only proposes labels you already have. Give each label a description (in a project's settings, under
  **Labels**) so triage knows when it applies.
- **Guidance**: a few sentences on how your team sorts tickets, such as "Anything about invoices or refunds is
  *billing*."
- **Flag possible spam**: marks likely spam on the ticket. Ticketer never acts on it by itself.
- **Duplicates**: looks for an open ticket about the same problem.
  - **Suggest to the team**: the team sees **Possible duplicate** on the new ticket, with **Link as duplicate** and
    **Dismiss**.
  - **Tell the reporter**: when the reporter can see the original (it's public, or they opened it too), AI also
    replies with a link to it and makes them follow it, so they hear about changes there. The reporter can select
    **This is a different problem**: the link and the follow are undone, and the team gets an internal note to look
    at it. If the reporter can't see the original, only the team is told; private tickets are never revealed.

Labels applied by AI can start [automations](/admin/automations), for example to assign every *billing* ticket to the
person who handles billing.

## Limits and usage

- **Tokens a day, for everyone**: past this, AI stops until midnight UTC. Triage on tickets from the public counts
  here too, so a flood of tickets can't run up your bill. Posting limits for people outside the team apply as well; see
  [Protect forms from bots](/admin/bot-protection#limits-on-how-fast-people-post).
- **Requests a day, per person**: how many summaries and writing requests each person can make.
- **Last 30 days** shows calls, failures and tokens per feature, and how many suggestions were accepted or dismissed.

Ticketer records counts only, never what was sent or answered. Summaries are kept on the ticket until it changes.

## What AI sees

| Feature | Sends |
| --- | --- |
| Triage | The ticket's title and description; for duplicates, also the title and start of each similar open ticket |
| Summaries | The ticket, its replies and internal notes |
| Drafting a reply | The ticket and its replies, without internal notes |
| Drafting an internal note | The ticket, its replies and internal notes |
| Improve, shorter, friendlier, formal, fix | The text in the reply box |

Attachments are never sent. Text longer than about 8,000 characters is cut. People outside the team never see AI
output: suggestions, summaries and the **AI** menu are for the team only, and a draft is only sent when someone
posts it.

## On a hosted service

If a hosting service runs your workspace, it provides the model: **Settings** > **AI** says **AI is provided by**
*the service* and hides the model, classifier and keys. You still turn AI and each feature on, and set the daily
limits. Your plan includes AI credits each month (one credit is 1,000 tokens); when they run out, AI stops until the
next month. If your plan lets you bring your own provider, the model settings are shown as usual, and calls made with
your own API key don't use credits. See [Run Ticketer as a hosted service](/guide/managed-mode).

## What's next

- [Automate routine work](/admin/automations)
- [Protect forms from bots](/admin/bot-protection)
- [Work with tickets](/use/tickets)
