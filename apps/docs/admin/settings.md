# Find your way around Settings

This page explains how **Settings** is organised, how to find a setting, and what the overview's states mean. Only
admins see **Settings**.

## Before you begin

- You're signed in as an admin.
- To open **Settings**, select it at the bottom of the sidebar, or press `G` then `S`.

## Groups

| Group                   | Sections                                                                                     |
| ----------------------- | -------------------------------------------------------------------------------------------- |
| **Plan & usage**        | **Plan**: on a hosted service only; see [Run Tenzi as a hosted service](/guide/managed-mode) |
| **Workspace**           | **Branding**, **Email**, **Push notifications**                                              |
| **People & access**     | **People** (its own page), **Who can sign up**, **Sign-in**                                  |
| **Security**            | **Bot protection**, **Audit log**                                                            |
| **Support**             | **AI**, **Automations**                                                                      |
| **Projects**            | **Due-date reminders**                                                                       |
| **Monitoring & paging** | **Alert channels**, **Paging settings**                                                      |
| **Integrations**        | **Apps**, **Launch links**, **Webhooks**, **API access**, **GitHub**                         |
| **Data**                | **Export data**                                                                              |

On a phone or tablet, choose the section from the menu at the top instead of the list on the side.

**Alert channels**, **Paging settings** and **Who can sign up** used to be on **Monitoring** and **People**. Links to
their old places still work.

## Find a setting

- On **Settings** > **Overview**, type in **Find a setting**. It matches section names, what they're for and words
  people use for them: `slack` finds **Alert channels**, `2fa` finds **Sign-in**, `smtp` finds **Email**.
- From anywhere, press `Ctrl+K` (or `Cmd+K` on a Mac) and type the same words.

## What the overview tells you

Each section shows one line about its state. While a section's state loads, its line is a grey placeholder.
**Needs attention** lists the sections that need you, at the top, once every section has loaded.

| State               | Meaning                                                                                                 | Examples                                                                                                                                                                                                                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Needs attention** | Something you set up isn't working, something asks for your decision, or something essential is missing | Email isn't set up; single sign-on is on but can't work; the Telegram bot's token can't be read; Tenzi switched a failing webhook off, or one that's on is failing; an alert channel that's on is failing; an app asks for more access; an automation failed; a plan limit is reached or the plan can't be verified |
| **Optional**        | Off or not set up, which is fine                                                                        | No single sign-on, no push relay, bot protection off, no webhooks or all switched off, every alert channel off, AI off                                                                                                                                                                                              |
| **Status unknown**  | Tenzi couldn't load the section's state                                                                 | A request failed, such as the two-factor settings for **Sign-in**; reload the page                                                                                                                                                                                                                                  |
| (no word)           | Set up and working                                                                                      |                                                                                                                                                                                                                                                                                                                     |

Your own notifications, paging and sign-in are under **Account**, in the menu with your name: see
[Manage your account](/use/account).

## What's next

- [Set up email](/admin/email)
- [Control who can sign up](/admin/sign-up)
- [Monitor services and get alerts](/admin/monitoring)
- [Set up paging](/admin/paging)
