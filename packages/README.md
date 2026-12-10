# packages

Shared packages for the apps in `apps/`. Code moves here when more than one app needs it:

| Package | What | Used by |
| --- | --- | --- |
| `push` (`@ticketer/push`) | FCM and APNs senders (service account and .p8 JWTs with WebCrypto) and the push relay protocol | `apps/web`, `apps/push-relay` |
