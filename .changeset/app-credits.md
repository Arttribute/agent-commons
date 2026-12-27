---
"@agent-commons/sdk": minor
---

Give the people in your app their own credits. `developer.setCredits` names them, sets what people start with, how they refill and what each thing costs. `people.get`, `people.give` and `people.list` read and change balances from your server with a key that has `people:credits`. A call for someone with nothing left gets a 402 with the code `person_out_of_credits`.
