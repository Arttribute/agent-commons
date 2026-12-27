---
"@agent-commons/sdk": minor
---

Library calls now return their result under `data`, as their types always said. `list`, `get`, `update`, `grant`, `createShareLink` and `resolveShare` work with the current API. Agents can carry a `description`, and `a2aEnabled` and `a2aSkills` set what their agent card shows.
