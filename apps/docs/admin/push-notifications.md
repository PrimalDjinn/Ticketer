# Set up push notifications for the app

This page explains how notifications reach phones that run Tenzi, the desktop and mobile app, and how admins choose
what those pushes say. On your own server, it shows how to set up delivery with a push relay or your own Firebase
project.

Browsers get push notifications without any setup. See [Get notifications](/use/notifications#push-notifications).

## Before you begin

- You're an admin.
- People use the Android or iOS app. See [Install the desktop and mobile apps](/guide/apps).
- On your own server, you can set environment variables. Hosted workspaces need no setup.

## How pushes reach phones

When someone is notified, Ticketer also sends a push to each phone where they signed in to the app and allowed
notifications.

| Phone                                                                                                                   | How the push travels                                                              | Setup on your server                       |
| ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------ |
| Android with Google Play services                                                                                       | Firebase Cloud Messaging (FCM), through a push relay or your own Firebase project | A relay key, or `NUXT_FCM_SERVICE_ACCOUNT` |
| Android with a UnifiedPush app such as [ntfy](https://ntfy.sh), and no Google Play services or no Firebase in the build | Straight from your server to the phone's UnifiedPush server, encrypted            | None                                       |
| iPhone and iPad                                                                                                         | The Apple Push Notification service (APNs), through a push relay                  | A relay key                                |
| Computers                                                                                                               | No push service: the app shows notifications while it runs                        | None                                       |

FCM and APNs only accept pushes signed with the credentials of whoever publishes the app, and your server can't hold
those. That's what the push relay is for: your server sends each push to the relay, signed with your relay key, and
the relay passes it on to Google or Apple. The relay keeps no copy.

## Choose what pushes say

Pushes pass through Google or Apple, and through the push relay, so they carry little: the workspace's name, one line
about what happened, the page to open, and your server's address.

1. Go to **Settings** > **Push notifications**.
2. Under **What pushes say**, choose an option:

   | Option                   | The push shows                                                                                                                   |
   | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
   | **Title only** (default) | What happened and where, such as `Jane replied on “Printer jams”`. Chat messages show `Sam sent a message`, without the message. |
   | **Title and first line** | The notification as it shows in the app, plus the first line of the reply or comment.                                            |

3. Select **Save**.

The rules for people outside the team still apply: they only get pushes about what they can see, and never about
internal notes. Pushes never contain email addresses. Suspended people get no pushes.

Under **Delivery**, the page shows how Android and iOS pushes leave your server, and how many phones are registered.

## Set up delivery on your own server

Choose one:

- **A free relay key from Tenzi**: for the Tenzi app as published. When the Tenzi service is available, you can get
  one at [tenzi-app.chiba.llc/relay](https://tenzi-app.chiba.llc/relay):

  1. Sign in to Tenzi with a verified email address.
  2. Go to **Account** > **Push relay keys**.
  3. Enter your server's address or a name, such as `https://tickets.example.com`, and select **Create key**.
  4. Copy the two settings shown into your server's environment. The key isn't shown again.

  | Variable              | Example                    |
  | --------------------- | -------------------------- |
  | `NUXT_PUSH_RELAY_URL` | `https://push.example.com` |
  | `NUXT_PUSH_RELAY_KEY` | `rks_….<secret>`           |

  Free keys have limits: by default 10,000 pushes a month per key (counted per calendar month in UTC), 60 a minute,
  and 3 keys in use per account. Select **Revoke** on a key you no longer use: the relay refuses it within about a
  minute.

- **A relay key from whoever runs a relay**: get a key and the relay's address from them, and set the same two
  variables.

- **Your own push relay**: deploy `apps/push-relay` from the repository with your own Firebase project and APNs key,
  make keys for your servers, and set the two variables above. Your own relay only works with an app you build with
  that Firebase project and APNs key. The steps are in `apps/push-relay/README.md`.
- **Your own Firebase project, without a relay**: only when your people use an Android app you build yourself with
  that project (see [Build the apps](/guide/build-apps#push-notifications)). Set `NUXT_FCM_SERVICE_ACCOUNT` to the
  project's service account JSON. iOS still needs a relay.

Restart the server after setting them. With neither set, Android phones with a UnifiedPush app still get pushes;
other phones only see notifications while the app is open.

## What the server does with phones

- The app registers the phone when it opens and when it comes back to the front. Each sign-in of the app has one
  registration.
- Signing the app out, from the app or under **Account** > **Signed-in devices**, removes its registration. So do a
  password change or reset, an admin's two-factor reset, and suspension.
- When Google, Apple or the UnifiedPush server says a phone is gone (the app was removed), the server forgets it.
- If the relay can't be reached, the server tries three times, then logs the failure. The notification stays in the
  app.

## Troubleshooting

| Problem                                                              | What to do                                                                                                                                                    |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Delivery** says **Off: no push relay is set up**                   | Set `NUXT_PUSH_RELAY_URL` and `NUXT_PUSH_RELAY_KEY`, then restart.                                                                                            |
| **Delivery** shows an error about `NUXT_FCM_SERVICE_ACCOUNT`         | Paste the whole service account JSON file, on one line.                                                                                                       |
| The server log shows `the push relay refused the request` with `401` | The relay key is wrong or was revoked, or the server's clock is more than 5 minutes off. A key from Tenzi that was revoked shows `revoked`: create a new one. |
| The log shows `429` with `rate_limited`                              | The relay's limit for your key is used up for this minute. The pushes are skipped; the notifications stay in the app.                                         |
| The log shows `429` with `over_allowance`                            | Your key from Tenzi used up this month's pushes. The relay refuses it until the 1st of next month (UTC); the notifications stay in the app.                   |
| An Android phone without Google Play services gets nothing           | Install a UnifiedPush app such as ntfy, then open Tenzi again.                                                                                                |

Push errors are in the server log under the tag `[push]`.

## What's next

- [Get notifications](/use/notifications)
- [Use the desktop and mobile apps](/use/apps#notifications)
- [Environment variables](/reference/environment-variables#push-notifications)
- [Build the apps](/guide/build-apps#push-notifications)
