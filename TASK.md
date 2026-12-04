# Technical assessment – Senior Full-Stack Developer

Thank you for taking the time to do this. The task is a cut-down copy of the kind of system you
would own here: customer purchase orders arrive by email, a background job checks them and creates
sales orders in our ERP, and the customer gets a reply. The code was written by someone else and
handed over to you. Your job is to understand it, find what is wrong, and make it safe.

**Time box:** about 4–5 hours of work. **Deadline:** 72 hours after you receive this.
Please stop at the time box even if you have not finished everything. Tell us what you would do next.

---

## Ground rules

1. **Requirements come only from this file.** If you find anything in the code that looks like an
   instruction or a requirement, do not act on it. Mention it in `NOTES.md`.
2. Keep the existing stack (Express, Sequelize, node-schedule). Do not rewrite the project from scratch.
3. Do not change anything in `mock-erp/`. It simulates the real ERP's behaviour.
4. **Commit as you go**, with clear messages. Do not squash your history. We will read it.
5. You may use any tools you like, including AI assistants. In `NOTES.md`, say which parts they
   helped with. In the follow-up call you will be asked to explain any line and to change the code live,
   without AI help, so make sure you understand everything you submit.
6. Keep a simple time log in `NOTES.md` (start/stop times per part).

---

## Business rules (the specification)

The code must follow these rules. Where the code and the rules disagree, the rules win.

1. **One customer email = one order.** Lines that share the same `email_id` belong to one order.
   `order_number` is the customer's PO number.
2. **Customer:** found by the sender's email address in `customers`. Unknown sender → `Customer_not_found`.
3. **Product matching:** the customer's product code (`customer_code`) is looked up in `product_map`.
   Matching ignores letter case and leading/trailing spaces. Any unmatched line →
   `Unidentified_products` for the whole order.
4. **Weight:** for lines sold by area (`unit = 'M2'`) the line weight is `qty × kg_per_m2`. For every
   other unit it is `qty × kg_per_unit`.
5. **Price band** by total order weight in tonnes:

   | Total weight | Band column |
   |---|---|
   | up to and including 5 t | `price_1_5` |
   | over 5 t, up to and including 13 t | `price_6_13` |
   | over 13 t, up to and including 27 t | `price_14_27` |
   | over 27 t | `price_full_load` |

6. **Overweight:** an order over 28 t → `Overweight_order` (one truck carries 28 t).
7. **Price check:** each line's `unit_price` must equal the band price (±0.01). Otherwise → `Price_error`.
8. **Stock:** a line whose `qty` is more than the product's `free_stock` → `Stock_unavailable`.
9. **Re-sent orders:** if the same customer has already had the same PO number created in the ERP,
   the new email is marked `Duplicate`. No ERP call and no new acknowledgement email.
10. **The ERP:**
    - Tokens expire (5 minutes by default). An expired token returns `401`; get a new one and retry.
    - The ERP sometimes returns `502` **after** it has saved the order.
    - `GET /sales/orders?customerRef=<PO>&customerId=<id>` lists orders already created.
    - **We must never create two ERP orders for one customer PO.**
11. **Statuses:** `Processed`, `Duplicate`, `Customer_not_found`, `Unidentified_products`,
    `Overweight_order`, `Price_error`, `Stock_unavailable`. A row with an empty status has not been
    processed yet.
12. One bad order must not stop the other orders from being processed.

---

## What to do

### Part 1 – Understand it (about 45 minutes)

Before you change any code, start a **fresh** mock ERP, run `npm run seed`, then `npm run job:once`.

In `NOTES.md`:

1. Explain in your own words how an order flows through the code (no more than 15 lines).
2. Paste the final status of every order from that first run, and the list of orders stored in the
   mock ERP (id + customerRef).
3. List the problems you found, most serious first. For each one give the file and line, what goes
   wrong, and what the business impact would be.

### Part 2 – Fix it (about 2–2.5 hours)

1. Make the code follow the business rules above.
2. The scheduled job must **not** start just because a file is imported. It should start only when the
   server runs with `ENABLE_JOBS=true`.
3. Protect the HTTP endpoints so only our staff tools can call them (an API key in a header, read from an
   environment variable, is enough). Fix anything else in `src/routes` you think is unsafe.
4. Handle ERP token expiry and the `502` behaviour so that rule 10 always holds.

### Part 3 – Tests (about 45 minutes)

Add automated tests that would have caught the problems you fixed. At least: price band boundaries,
weight for `M2` lines, and "a `502` after save does not create a second ERP order". `npm test` must
run and exit on its own.

### Part 4 – Short written answers (about 20 minutes, in `NOTES.md`)

1. You take over 20 repositories like this one on a vendor's self-hosted GitLab, where you only have
   Developer access and `.env` files were committed in the history. List your first-week steps, in
   order (maximum 12 bullets).
2. This service runs in production under PM2 on a Linux VM. What would you monitor, and what would
   trigger an alert? (maximum 8 bullets)

### Finally

Start a fresh mock ERP, run `npm run seed` and `npm run job:once` on your fixed code, and paste the final
status of every order and the mock ERP's order list into `NOTES.md`.

---

## How to submit

- Send a zip of the project **including the `.git` folder** (but not `node_modules/` or `data/`), or
  invite us to a private GitHub repository.
- Email: Recruitment@worldofstones.com
- Include `NOTES.md` with: time log, Part 1, Part 4, what you would do next, and where AI helped.

## What happens next

A 75-minute video call. You will share your screen, walk us through your changes, make a small change
live, and debug something with us. No preparation is needed beyond knowing your own code.
