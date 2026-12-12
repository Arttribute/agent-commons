# Programme cohorts and showcases

A course owns its curriculum, brand, educator and collaborators. Its dated cohorts own the schedule, price, currency, capacity, status, access codes and optional project showcase. The featured cohort is the default for `/register/<course-slug>`. A fixed invitation uses `?cohort=<cohort-id>`.

Manage cohorts from **Learners → Cohorts**. Use each cohort's Participants and Payments links for its roster, receipt controls and CSV export. Select All cohorts for the complete payment history. Curriculum progress remains shared through the existing unique learner/course enrollment; `cohortIds` records attendance entitlements for returning families.

Checkout, quote and capacity allocation resolve the requested cohort on the server. An unknown ID never falls back to the featured cohort. The transaction lock serializes course checkouts, including pending holds and coupon use. Bookings snapshot their cohort and programme details. Payment callbacks resolve the original cohort, and receipt verification links remain unchanged when the featured dates move forward.

When enabling cohorts on an existing course, the manager archives the original settings and access programme as `previous-dates`, associates existing enrollments with it, and treats payments without a cohort ID as that legacy cohort. Never delete an existing cohort or rewrite paid bookings to move them to new dates. For operational migrations, snapshot the existing settings before changing the featured price.

## Showcases

Edit a cohort and open Project showcase. Add team names, project descriptions, HTTPS play/view links and optional image links. Publish only approved work. Do not include registration data, contact details or children’s names in public project descriptions. Draft showcases never appear in the public API or cohort picker.

The public gallery is `/showcase/<course-slug>?cohort=<cohort-id>`. A programme page can link to this gallery or render the safe public response from:

```js
const response = await fetch(
  "https://commonlab.agentcommons.io/api/v1/public-events/<course-slug>/showcase?cohort=<cohort-id>",
  { credentials: "omit" },
);
const { data } = await response.json();
// Render data.title, summary and items with your own page branding.
// Each item provides title, team, description, kind, url, coverImageUrl and controls.
```

This endpoint returns only explicitly published showcase fields. It supports public GET requests across origins so a custom programme page can retain its own layout. The course and cohort remain the source of truth. Parent booking data and unpublished work are not included.

Hosted Commons pages run with network access disabled. To feature the linked course's showcase inside such a page, send a `commons-page:showcase` message to `pageContext().hostOrigin`, with `id`, `nonce` from `pageContext()` and an optional `cohortId`. The host validates the iframe, origin and nonce, reads the published showcase, and replies with `commons-page:showcase-reply` carrying the same `id` and `nonce` and the public `data` (or null). Listen for replies only from the parent window and the expected host origin. Retry briefly while the host hydrates. This bridge is read-only and always resolves the course from the host's registration link, never a child-supplied URL or credential.
