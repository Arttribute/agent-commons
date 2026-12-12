# Educator copilot programme operations

The educator copilot can use the same course, cohort, registration and payment records as the educator console. It does not create a separate booking system.

Example requests:

- “Prepare another cohort of this camp. Keep the existing brand and tracks. Use these dates, fee and capacity. Prepare the poster, parent guide and organiser kit, update the programme page and organise the final files.”
- “Show registrations and completed payments for the December cohort.”
- “Create a 15% code for two places in this cohort.”
- “Prepare a showcase from these approved team game links, including an editable presentation and a PDF.”
- “Email this completed payment's QR receipt to the payer.”

## Operations

| Tool | Purpose |
| --- | --- |
| `get_programme` | Read current configuration, cohorts, offers, branding, resources and links. |
| `get_programme_bookings` | Paginated cohort payment desk and totals. Contact and participant fields are separately opt-in. |
| `create_programme` | Create an educator-owned unpublished course draft. |
| `configure_programme` | Batch cohort, price, capacity, native form, offer, showcase, receipt, provider and publication settings. |
| `get_programme_pages` | Discover owned projects/pages and read complete page source. |
| `programme_page` | Create, edit, preview and publish custom CommonLab pages using the educator's personal Commons credentials. |
| `programme_files` | Attach verified owned Library files to a project and remember their cohort, purpose and audience. |
| `send_programme_receipt` | Send or explicitly resend an existing verified payment receipt. |
| `invite_programme_collaborator` | Owner/co-owner invitation with concrete recipient and role. |
| `get_programme_capabilities` | Check connected production tools and cloud accounts before promising external deliverables. |

Existing tools still handle curriculum, skill paths, live sessions, uploaded sources and educator memory. Platform image and file tools produce the graphics, editable slides/documents, PDFs, spreadsheets and print assets. Connected tools handle Google Drive filing. Without an authorised Google connection the copilot returns actual Library files and identifies the missing connection.

## Review and history

Programme writes create a stored proposal in both manual and auto modes. Content edits retain their existing auto mode. Related course configuration changes belong in one batch so dates, prices and registration can be reviewed together. Approval rereads authorization and rejects a stale course version. A Mongo transaction serializes configuration against checkout reservations and redemptions.

Approval atomically claims one stored action. A concurrent approval cannot send the same receipt twice. Chat turns append messages instead of replacing historical approval states. Completed programme actions collapse to a compact result with links.

Repeated deliveries share a course curriculum. Each dated cohort keeps its own fee, capacity, offers and showcase. Existing payments and receipt snapshots remain intact. The copilot cannot mark a payment paid, change merchant credentials, grant itself ownership or disclose receipt tokens. Page and Library operations require the educator's personal Commons token, with Core API ownership checks; they never fall back to a service key.

Files saved in the programme manifest remain private according to their existing permissions. An audience label does not publish a file or grant Drive access. Public pages and showcases must use approved work and omit private family details.

## Verification

`scripts/educator-programme.test.cjs` runs against a disposable Mongo replica-set database and stubs email, page and payment providers. It covers authorization, manual/auto proposals, transaction rollback, stale versions, historic records, coupon usage, native checkout pricing, private booking fields, page credentials, file references and concurrent approvals. CI runs it beside the native registration tests.
