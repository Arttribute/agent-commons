---
"@agent-commons/sdk": minor
"@agent-commons/cli": patch
---

Support busy apps. `client.forUser(id)` gives each person a fair share of an app's limits. Calls that are turned away because Agent Commons is busy wait and try again on their own, and errors carry `code`, `retryAfter` and `busy`. `billing.usage()` returns calls, spending, people and limits for a project key, and `developer` covers usage, spending controls, statements and the prepaid balance for a signed-in owner. Large private storage is listed in pages.
