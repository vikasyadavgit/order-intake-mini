# order-intake-mini

A cut-down copy of an order automation service. Customer purchase-order lines arrive in the
`order_lines` table (written by an upstream email/PDF extractor). A scheduled job picks up one
customer email at a time, checks it, creates a sales order in the ERP and writes a reply email.

All data here is made up. The ERP is a local mock.

## Run it

Requires Node.js 20 or later.

```bash
npm install
npm run erp:mock        # terminal 1 – mock ERP on http://localhost:4000
npm run seed            # terminal 2 – reset the local SQLite database with sample data
npm run job:once        # process orders until none are left, then exit
# or
npm start               # API on http://localhost:3000 (also starts the scheduled job)
```

Useful while debugging:

```bash
curl localhost:4000/health
curl localhost:3000/orders
```

To see orders stored in the mock ERP you need a token:

```bash
TOKEN=$(curl -s -X POST localhost:4000/token -H 'Content-Type: application/json' \
  -d '{"clientId":"test-client","secret":"test-secret"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
curl -s localhost:4000/sales/orders -H "Authorization: Bearer $TOKEN"
```

Restart the mock ERP to clear its orders. Its token lifetime can be shortened for testing:
`TOKEN_TTL_SECONDS=20 npm run erp:mock`.

See **TASK.md** for the assessment.
