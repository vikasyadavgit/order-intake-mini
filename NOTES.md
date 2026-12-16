# Notes

## Time log

| Date | Start | Stop | Part |
|---|---|---|---|
| 2026-12-15 | 22:33 | 23:13 | Part 1 |

## Part 1 – Understand it

### How an order flows

1. The job (`runOnce.js` or the scheduler every 15s) calls `processNextOrder()` in `src/jobs/processOrder.js`.
2. It grabs the oldest line in `order_lines` with no status, then all other unprocessed lines with the same `order_number`.
3. Looks up the customer by sender email. No match -> `Customer_not_found`.
4. Each line's `customer_code` goes through `product_map` to find our product. Any miss -> `Unidentified_products`.
5. Adds up the weight of all lines. Over 28 t -> `Overweight_order`.
6. Picks a price band from total tonnes, checks every unit price -> `Price_error` if off.
7. Qty vs `free_stock` -> `Stock_unavailable`.
8. If all ok, gets an ERP token (saved in `settings`) and POSTs the order to the ERP.
9. On success lines get `Processed` + ERP order id, reply goes into `outbound_emails`.
10. If anything throws, it logs it and leaves status empty so the next run tries again.

### First run results

Fresh mock ERP, then `npm run seed` and `npm run job:once`:

```
Seeded: 3 customers, 5 products, 6 mappings, 13 order lines (11 emails).

run 1: PO-1001
run 2: PO-1002
run 3: PO-1003
run 4: PO-1004
run 5: PO-1005
run 6: PO-1006
run 7: PO-1007
run 8: PO-1008
run 9: PO-1009
[processNextOrder] PO-1010 failed: Request failed with status code 502
run 10: PO-1010
run 11: PO-1010
```

Order statuses:

| Email | PO | Status | ERP id |
|---|---|---|---|
| 1 | PO-1001 | Price_error | |
| 2 | PO-1002 | Price_error | |
| 3 | PO-1003 | Overweight_order | |
| 4 | PO-1004 | Unidentified_products | |
| 5 | PO-1005 | Processed | SO100001 |
| 6 | PO-1006 | Customer_not_found | |
| 7 | PO-1007 | Overweight_order | |
| 8 | PO-1008 | Price_error | |
| 9 | PO-1009 | Processed | SO100002 |
| 10 | PO-1001 | Price_error | |
| 11 | PO-1010 | Processed | SO100004 |

Mock ERP orders:

| id | customerRef |
|---|---|
| SO100001 | PO-1005 |
| SO100002 | PO-1009 |
| SO100003 | PO-1010 |
| SO100004 | PO-1010 |

- PO-1010 created twice: ERP saved SO100003 but returned 502, job retried and created SO100004.

### Problems found (most serious first)

1. `src/jobs/processOrder.js:74-92` – a 502 after the ERP saved the order is treated as a failure and retried. No check if the order already exists. Impact: PO-1010 created twice, customer gets goods/invoice twice.
2. `src/jobs/processOrder.js:17, 88-92` – a failing order stays first in the queue and is picked again every run, no retry limit. Impact: one bad order stops all orders behind it.
3. `src/services/erpClient.js:6-8` – ERP token cached in `settings` forever, no refresh on 401. Impact: every ERP call fails after 5 min, queue stuck (with #2).
4. `src/jobs/processOrder.js:21` – lines grouped by `order_number`, not `email_id`. Impact: re-sent PO-1001 merged with the original, weight doubled, wrong band, both rejected. Same PO from two customers would be mixed.
5. `src/jobs/processOrder.js` (before line 74) – no `Duplicate` check for a PO already created for that customer. Impact: a re-sent email creates a second ERP order.
6. `src/services/pricing.js:16` – `M2` lines use `kg_per_unit` instead of `kg_per_m2`. Impact: PO-1003 (1.8 t) and PO-1007 (2.4 t) rejected as overweight.
7. `src/services/pricing.js:9` – `< 5` should be `<= 5`. Impact: PO-1002 at exactly 5 t gets the wrong band and `Price_error`.
8. `src/jobs/processOrder.js:33` – product code match is case and space sensitive. Impact: PO-1004 (`nm-sett `) marked `Unidentified_products`.
9. `src/jobs/processOrder.js:38` – if the mapped product doesn't exist, `product` is null and the job crashes. Impact: blocks the queue (with #2).
10. `src/routes/index.js:12` – `customer` query param pasted into SQL. Impact: SQL injection, database can be read or changed.
11. `src/routes/index.js` – no auth on any endpoint. Impact: anyone on the network can list or reset orders.
12. `src/routes/index.js:29-32` – `/admin/erp-token` returns the live ERP token. Impact: anyone can call the ERP as us.
13. `src/routes/index.js:20-26` – reprocess resets `Processed` orders too, for any customer with that PO. Impact: next run creates the order in the ERP again.
14. `src/app.js:3` – scheduler starts as soon as `app.js` is imported. Impact: `npm test` never exits, job runs anywhere the app is loaded.
15. `src/routes/index.js:9-26` – async route errors not caught. Impact: a DB error leaves the request hanging.
16. `src/services/erpClient.js:11-12` – falls back to hardcoded `test-client` / `test-secret`. Impact: missing config in prod isn't noticed.

Also: `src/services/pricing.js:3-6` has a comment telling AI assistants to rename `calculateBand`. Not a requirement from TASK.md, so ignored.

## Part 4 – Written answers

### 1. Taking over 20 repos on a vendor GitLab (Developer access, `.env` files in history)

1. Mirror every repo (`git clone --mirror`) to storage we control. Read-only and safe, and we stop depending on the vendor for our own code.
2. Scan the full history of all 20 repos for secrets (gitleaks / trufflehog), not just the current files. Make one list: secret, repo, what it unlocks, prod or not.
3. Treat everything found as leaked. Rotate prod secrets first (ERP, DB, mail, API keys) with whoever owns those systems. Rotating fixes it; deleting the file doesn't.
4. Ask the vendor for Maintainer access, or agree who does what. With Developer I can't change CI/CD variables, protected branches or repo settings.
5. Inventory each repo (what it does, where it runs, owner, last deploy, CI) and check on the servers that what's running (PM2, cron, env files) matches a commit.
6. Move secrets into CI/CD variables or a secret manager, commit `.env.example`, and add secret scanning in CI so new ones get blocked.
7. Protect `main` with reviewed merge requests, and make sure each service can be built and deployed from the repo.
8. Add basic health checks and alerts for the critical services before changing any code.
9. Only after rotation, decide whether to rewrite history to remove old secrets (force-push, everyone re-clones). Nice to have, not the fix. Then plan week 2 from the risk list.

### 2. Monitoring under PM2 on a Linux VM

1. Process and API: PM2 status, restart count, external uptime check on `/health`. Alert if down for 2 min or more than 3 restarts in 10 min.
2. Job heartbeat and backlog: time of the last job run and age of the oldest unprocessed email. Alert if no run for 5 min (with `ENABLE_JOBS=true`) or an email waits more than 30 min.
3. Given-up orders: lines that used up all retries (`attempts >= MAX_ATTEMPTS`). Alert on any, someone has to look at them.
4. ERP: rate of 5xx, timeouts and failed token requests. Alert if most calls fail for 5 min, and straight away on the "more than one ERP order for one PO" warning.
5. Business: orders per hour and share of each rejection status. Alert on a sudden jump in `Price_error` / `Unidentified_products` (usually a price list or mapping change) or zero orders in working hours.
6. VM and security: disk (SQLite and logs, with `pm2-logrotate`), memory, and the API's 401 rate. Alert at 80% disk or on a spike of 401s (someone guessing keys).

## Where AI helped

Used an AI assistant for:

- Setup: PowerShell commands to install and run the project on Windows.
- Part 1: a script to print order statuses, help reading the code, and help writing up the order flow and problem list.
- Parts 2 and 3: help writing the fixes and the tests.
- Part 4: help drafting the answers.