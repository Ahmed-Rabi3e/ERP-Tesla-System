# Tesla Medical ERP

ERP for a company that sells medical devices and spare parts, runs warehouses,
and sends field engineers for installation and maintenance. The same Next.js
app also serves the public marketing site (`/`, `/about`, `/products`).

Stack: Next.js 15 (App Router), React 19, TypeScript, MongoDB + Mongoose,
Tailwind CSS 4, shadcn/ui, Zod, React Hook Form, Vitest.

## Status

- Phase 1 (foundation) is complete: authentication, sessions, RBAC, user
  management, roles, audit logging, money helpers, and transaction support.
- Phase 2, step 1, the product catalog (`/catalog`), is complete: two-level
  categories and product master data (SKU, type, brand/model, Decimal128
  prices). Stock is intentionally not stored on products.
- Phase 2, step 2, stock locations and the inventory ledger (`/inventory`),
  is complete: warehouses and engineer bags, an immutable movement ledger
  (receipt, transfer, consumption, adjustment), cached balances updated in the
  same transaction, serial numbers, moving-average valuation, and a read-only
  reconciliation report.
- Phase 3, step 1, customers and the customer ledger (`/customers`), is
  complete: customer records, an immutable Decimal128 ledger (opening balance,
  debit/credit adjustments, reversals), cached balances updated in the same
  transaction, idempotent postings, and a read-only reconciliation report.

## Setup

1. Install dependencies: `npm install`
2. Start MongoDB **as a replica set** (required for transactions). For a local
   single node:
   ```bash
   mongod --replSet rs0 --dbpath <data-dir>
   mongosh --eval 'rs.initiate()'
   ```
3. Copy `.env.example` to `.env.local` and fill in the values
   (`AUTH_SECRET` must be at least 32 random characters).
4. Create the built-in roles, default categories, the `WH-MAIN` warehouse, and the first administrator:
   `npm run seed` (requires `SEED_ADMIN_PASSWORD`; there is no default password)
5. Start the app: `npm run dev`, then sign in at http://localhost:3000/login

### Upgrading an existing database

Older versions made `users.email` globally unique, which blocks reusing the
email of a deleted user. Replace that index once:

```bash
npm run db:migrate-user-indexes            # dry run: shows what would change
npm run db:migrate-user-indexes -- --apply # applies (indexes only, no data changes)
```

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / server |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |
| `npm test` | Unit and integration tests (in-memory MongoDB replica set) |
| `npm run test:watch` | Tests in watch mode |
| `npm run seed` | Upsert built-in roles, add missing default categories, create the first admin |
| `npm run db:migrate-user-indexes` | One-off user index migration (see above) |

The first `npm test` run downloads a MongoDB binary for `mongodb-memory-server`
(cached afterwards).

## Architecture

```
app/(erp)/        ERP pages (server components) — each page checks its permission
app/(marketing)/  public site
lib/auth/         sessions, RBAC (permissions.ts), guards, server actions
lib/db/           MongoDB connection and withTransaction()
services/         business logic; every operation authenticates and authorizes
models/           Mongoose models
validations/      Zod schemas shared by client forms and services
tests/            Vitest suites
```

Security model:

- The session cookie is a signed JWT holding only the user id and a session
  version. Every request reloads the user, so role and permission changes
  apply immediately, and disabling, deleting, or changing a user's password
  revokes their sessions.
- Role permissions are defined in code (`lib/auth/permissions.ts`); per-user
  grants and denials are stored on the user.
- Pages use `requirePagePermission` (redirects to `/forbidden`); services and
  actions use `requirePermission` (throws).
- Money is stored as `Decimal128` and calculated with `decimal.js`
  (`lib/money.ts`).
