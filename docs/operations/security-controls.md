# Agent Commons technical security operations

This guide covers deployed web, API, Identity, gateway, repository, build and managed Postgres controls. The desktop installer, published libraries, customer-managed runtimes, external model and tool providers, object storage and other products sharing Identity also need an explicit scope decision. A release record alone cannot establish operating effectiveness.

## Check and record

Run `bash scripts/security/check-controls.sh` from an operator environment with read access through GitHub CLI, AWS CLI and Supabase CLI. Use the intended organization and AWS region. The script uses jq and checks configuration metadata. Save the UTC time, release SHA, summary and remediation ticket in restricted storage. An incomplete run or a nonzero exit needs investigation. A missing API response is never a pass. Keep tenant data, credentials, raw logs, account identifiers and private findings out of public PRs and artifacts.

The table is an engineering cross-reference for [ISO/IEC 27001:2022](https://www.iso.org/standard/27001) Annex A and the [AICPA Trust Services Criteria](https://www.aicpa-cima.com/resources/download/2017-trust-services-criteria-with-revised-points-of-focus-2022). Applicability depends on the organization's risk assessment and service commitments.

| Practice | ISO Annex A | SOC 2 | Evidence and verification |
| --- | --- | --- | --- |
| Identity and authorization | 5.15–5.18, 8.2, 8.3, 8.5 | CC6.1–6.3 | Check production access enforcement and ownership regression tests. Reconcile active staff, service accounts, roles, MFA coverage, offboarding and emergency access with the approved roster. Record reviewer and removals. |
| Data and connections | 8.12, 8.20, 8.24 | CC6.6, CC6.7 | Verify managed Postgres TLS in each deployed client, public-schema grants and row security. Test an authorized write and denied web-role access with disposable data. Inventory remaining database clients before enforcing TLS globally. Check storage policy, encryption, rotation, private response caching and deletion across copies. |
| Logging and response | 8.15–8.17, 5.24–5.28 | CC7.2–7.5 | Preserve deployment, filter, event-count and alarm history. Validate actual notification delivery and service clocks. Restrict log access, set approved retention and protect evidence against tampering. |
| Change control | 8.9, 8.25, 8.29, 8.31, 8.32 | CC8.1 | Link the staging PR, checks, staging validation, promotion, production verification and rollback decision. Verify effective branch rules. Record independent review and emergency changes. |
| Supply chain | 5.19–5.23, 8.8, 8.28 | CC7.1, CC9.2 | Review newly introduced dependencies, action pins and image findings. Archive the SPDX inventory for the release. Resolve high-risk findings in private tracking with package, version, reachability, owner, due date and retest. |
| Recovery | 8.13, 5.29, 5.30 | CC7.5, A1.2–A1.3 if selected | Check backup completion. Run the synthetic CI restore. Separately time an isolated real backup restore against approved recovery point and recovery time objectives. Verify data, role policies, storage objects and application consistency, then remove temporary copies under the retention policy. |

## Release verification

1. Use the route in [AGENTS.md](../../AGENTS.md). Verify the actual staging API endpoint from ECS Express and check web redirects and framing policies. Run session, tool, streaming, cancellation and renewal tests. Keep the previous working task and web deployment available during the rollout.
2. Verify the production gateway's health and protected-resource metadata and Identity's health and public keys. Exercise login, refresh, revocation, public access and tenant isolation with dedicated test accounts. Confirm an unauthenticated private request is denied and never cached. Avoid repeated negative probes because status alarms affect deployments.
3. Check the deployment status for every changed target and review error rates. If service degrades, use the existing rollback path and fix forward through staging. Preserve the release and incident timeline. Do not reverse database protections to roll back an application.
4. Desktop users need a separately tagged, tested release following the desktop instructions. Track the deployed binary independently of the website.

## Security monitoring

Use `bash infra/aws/deploy-security-events.sh SERVICE` to validate the template and active ECS log group. After the corresponding branch is merged, add `--apply` for staging first, then each promoted production service. Repeat after any service replacement. Review custom CloudWatch metric and alarm charges. The stack adds counters and alarms and has no traffic, autoscaling or rollback actions.

- Two successive five-minute periods with at least 30 denials or rate limits per period, or five server errors per period, raise separate alarms. These are initial thresholds. Tune against measured traffic, tracked in a PR. Missing samples are treated as nonbreaching. Compare with health and log ingestion because a silent producer could mask an incident.
- Check the service, UTC window and current release. Use restricted CloudWatch queries grouped by event, controller or route and status. Do not copy credentials, queries, prompts, tool content or personal data into incident notes. Treat pseudonymous references as sensitive. A gateway and API can both log the same request.
- Confirm the production topic has an approved, subscribed recipient and demonstrate end-to-end delivery in a planned exercise. Staging has no notification action. Record triage, impact, containment, recovery and any communication decisions with an owner. Check the incident plan and contractual notification obligations.
- The scheduled security workflow stores a public-package inventory for 30 days. Review its results, including failures. It exercises a synthetic database only. [Supabase database backups](https://supabase.com/docs/guides/platform/backups) do not include the contents of Storage objects. Maintain and test a separate recovery path for those files.

## Boundaries that need independent review

Check agent and connector scopes at execution time, enforce workspace isolation, require authorization for consequential actions, keep secrets out of prompts and traces, and test tool and session revocation. Review new providers for data use, location, retention and deletion. Resolve the inventory of subprocessors and customer commitments before finalizing the system description. For implementation guidance see [OWASP agent security](https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html), [OWASP logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html), [GitHub Actions hardening](https://docs.github.com/en/actions/reference/security/secure-use), [NIST SSDF](https://csrc.nist.gov/projects/ssdf) and [Supabase TLS enforcement](https://supabase.com/docs/guides/platform/ssl-enforcement).
