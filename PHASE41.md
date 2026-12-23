# Phase 41 • Internal security review and regression runbook

22 December 2026 • Private staging candidate

The review covered the local application and packaged code, with synthetic tenants and simulated vendor responses. Keep production credentials, live money, paid campaigns and customer messages disconnected until the corresponding checks pass. For earlier configuration see PHASE40.md, PHASE39.md and PHASE35.md. This release replaces the earlier guidance on feed pagination and account sessions.

## Findings and disposition

| Area | Change or evidence | Residual work |
|---|---|---|
| Account security | Reauthentication, MFA changes, account linking, unlinking and device revocation now rotate the active session on completion and revoke the other sessions. MFA setup starts without rotation. The database keeps the original expiry. Duplicate and malformed session cookie values are rejected. | Sign in again on other devices. Test through the intended HTTPS proxy. See the [OWASP session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html). |
| Tenant access | Owner, manager, sales, read-only, finance, agency and partner paths have role and workspace regression tests. Portal sessions remain restricted. | Verify the actual role matrix for each tenant and the separate portal installation. |
| Deletion | The legacy local field removal action now adds the same contact suppression tag as a reviewed purge. Editing lead identity during a managed case is blocked. Equivalent import checks prevent the erased number from returning through the normal lead workflow. | Cases in review need owner resolution. Legacy field removal still retains an anonymized row. Verify processors, restore quarantine, free text and external copies under the PHASE40 procedure. |
| Vendor imports | Validate the complete bounded read before forwarding. One external ID for conflicting numbers, an invalid row, a repeated cursor or an incomplete continuation stops the run. Repeats with matching ID and normalized phone use the first record. Ten domestic digits use the CRM India convention. | Reconcile stable IDs against actual provider exports. No cross-run ID directory. A failed outbound write can still leave earlier writes committed. Replay identical signed events after checking receipts. |
| Media | Added upload size enforcement in the processor, static JPEG and PNG checks, video dimension limits, H.264 cut validation and Linux PDF CPU and address-space bounds. Interrupted or oversized worker output is rejected. Added an OCR check to the Docker build. | Verify Linux image build, fonts, OCR languages, Whisper volume and resource limits. Test only approved synthetic media. See [OWASP upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html). |
| Billing and workflow | Local coverage includes checkout replay, refunds, subscription status, wallet charging, delivery suppression, signed callbacks, activation, staff assignment and review queues. | A partial or recurring refund remains a finance decision. Recording a review does not change balances or service access. Sandbox-only refund credentials remain restricted. |
| Recovery and deployment | Local migration, standby, encrypted restore and load checks are provided. | Verify a production-sized isolated restore, offsite retention, proxy failover and target capacity. The existing standby uses a single active writer. |

## Dependency disposition

The npm production audit reported zero known advisories for 126 dependencies. The Python scan checked all 25 pinned entries from requirements.txt and returned one finding for Pillow 13.0.0. See [GHSA-rr9w-vmjp-9cg9](https://github.com/advisories/GHSA-rr9w-vmjp-9cg9). The audit response included no fixed version. This is an open dependency finding with an application mitigation.

The CRM does not require ImageMath. The four Python media entry points disable loading PIL.ImageMath and PIL._imagingmath before importing the media libraries. Photo input accepts only static JPEG and PNG. Keep the restriction and rescan at deployment. Upgrade when an approved fixed version is available and repeat conversion, export, recording and OCR tests. The kit includes the npm snapshot and a compact Python report with package IDs, versions and available fixes. These scans do not cover container OS packages, external infrastructure or private model files.

## Reproduction

Use a clean directory and disposable databases. Check SHA256SUMS from the outer developer kit before extracting the source. Keep private files outside source control.

1. Use Node 24.13 or later. Run npm ci --ignore-scripts and npm test. For the same worker limit as this review run `PILLAR_AI=off node --test --test-concurrency=4 test.js crew-test.js phase*-test.js`.
2. Run `npm audit --omit=dev` and `pip-audit -r requirements.txt --no-deps --disable-pip` in the audit environment. The second command only checks explicitly pinned entries.
3. Follow README.md for local media dependencies. Use `python -B test37.py` and `python -I -B test41.py --ocr` with the media virtual environment. On macOS compile ocr36.swift as described in Setup Media.command. On Linux provide Poppler, Tesseract and DejaVu fonts. The scanned PDF test uses an English fixture.
4. The PostgreSQL test environment uses PILLAR_PG_TEST=yes and disposable schemas. Use the staging instructions for a separate database. Run failover-check.mjs, migration-check.mjs, upgrade-check.mjs and stage34.sh in isolation. Never run load38-check.mjs against a customer database. See the kit for local timing and scope.
5. The browser suite uses separately installed Playwright, Chromium, local models and synthetic audio. See Local-test-results.txt for individual harness names. The test account addresses and transactions are synthetic. Recheck every enabled external service using the provider sandbox.

## Import operating limits

The operator stages up to 50,000 candidate rows per invocation, with up to 100 pages and 2,000 rows per page. The default page cap is 25. Split larger datasets into non-overlapping exports. Provide stable contact IDs and names no longer than 80 characters. The preview command checks a single sample. Use the full sync against a test workspace to verify cross-page consistency. Provider rows lacking either phone or name in the native Zoho and Salesforce readers are skipped and require separate source reconciliation.

## Release decision

Local validation supports a private pilot. Independent security assessment, hosted environment acceptance, production processor evidence and financial sign-off are open. Any release involving live customers requires decisions on the open items in Status-register.csv and Launch-checklist.csv.
