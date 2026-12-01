# Tesla ERP — Product Specification

**Document type:** Product, Functional, Technical, and Acceptance Specification  
**Status:** Living source of truth for implementation  
**Intended readers:** Claude Code, developers, reviewers, and project stakeholders  
**Project:** Tesla Medical ERP  

---

## 1. Purpose of This Document

This document defines what the Tesla ERP application is expected to become, how its business workflows must behave, and what a successful final implementation looks like.

Claude Code and any developer working in this repository must read this document before implementing or changing a feature. Treat it as the product-level source of truth, while treating the existing repository as the source of truth for what is already implemented.

### Instructions for Claude Code

1. Read this document completely before starting a task.
2. Inspect the current repository before changing code. Verify the real implementation status from files, tests, database models, and Git state; do not assume a feature is complete because this document describes it.
3. Preserve working features, established architecture, user data, and existing conventions. Do not perform broad rewrites just to match a preferred architecture.
4. Implement only the phase or task explicitly requested by the user. Do not silently start future modules.
5. Reuse existing authentication, authorization, database, transaction, audit, validation, UI, and error-handling infrastructure.
6. Never weaken a business rule, permission check, validation rule, financial invariant, or inventory invariant to make a test pass.
7. Do not invent unresolved business policies. Identify the decision, explain the consequences, and ask for approval before implementing it.
8. Do not add dependencies without a clear technical need. Do not use destructive package upgrades or `npm audit fix --force`.
9. Do not commit, push, delete user data, reset the database, or make destructive migrations without explicit approval.
10. After each task, run relevant tests and checks, report exact results, list changed files, identify remaining risks, and stop at the approved scope boundary.
11. Update this document only when the user approves a change to the product requirements. Do not silently rewrite the specification to match an implementation shortcut.

---

## 2. Product Vision

Build a reliable, modern, secure, and maintainable ERP system for a medical-device and spare-parts business.

The application must manage the complete operational lifecycle of products, stock, customers, suppliers, sales, purchases, payments, returns, engineers, service work, and management reporting.

It must provide a trustworthy record of:

- What the company owns.
- Where each item is located.
- Which engineer currently has company-owned items in their custody.
- What was sold, purchased, transferred, consumed, returned, or adjusted.
- What each customer owes the company, or what credit the company owes the customer.
- What the company owes each supplier.
- Which transactions created each balance and stock movement.
- Who performed each important operation and when.

The system must prioritize correctness, traceability, and data integrity over quick implementation or visual complexity.

### Expected final result

A user with the correct role should be able to run the company's normal daily operations from one consistent application, without maintaining conflicting stock spreadsheets or manually changing customer and supplier balances.

Every important financial or inventory balance must be explainable from its underlying immutable transaction history.

---

## 3. Users, Roles, and Access Control

The ERP must support authenticated users, roles, and granular permissions.

### Expected roles

The system should support configurable roles. The following are baseline business roles, not necessarily hard-coded role names:

- **Administrator:** manages users, roles, permissions, configuration, and all authorized business operations.
- **Manager:** views operational and financial information and performs approved management actions.
- **Sales:** manages customers and sales workflows permitted by policy; can view products and available stock but must not receive unrestricted access to cost prices or inventory adjustments.
- **Accountant:** manages or views permitted customer/supplier financial records, receipts, payments, and financial reports; access to operational catalog and stock screens must be explicitly controlled.
- **Warehouse:** receives, transfers, counts, and manages stock according to assigned permissions.
- **Engineer:** views assigned work and their own custody stock; cannot perform unrestricted warehouse or financial operations.

The business may add or change roles through the permission system.

### Access-control requirements

- Enforce authorization on the server for every protected page, API route, server action, and mutation.
- Hiding a button or navigation item is not sufficient authorization.
- A direct API request by an unauthorized user must be rejected.
- Use least-privilege defaults.
- Permission changes and account deactivation must take effect promptly, not only after a long-lived session expires.
- Protect administrator recovery and last-active-administrator safeguards against concurrent changes.
- Record important user, role, permission, and account changes in the audit log.

### Permission examples

Use the repository's established naming convention, with equivalent granular permissions for:

- User and role administration.
- Product and category read/write operations.
- Customer records and customer ledger.
- Supplier records and supplier ledger.
- Inventory read, receipt, transfer, adjustment, and movement history.
- Sales, purchases, returns, payments, installments, and service orders.
- Cost-price visibility and inventory valuation.
- Reports, exports, audit history, and system settings.

Sensitive permissions such as viewing cost price, profit, customer balances, supplier balances, and valuation must be explicit.

---

## 4. Core Business Concepts and Invariants

These rules apply across all modules. They must be implemented in services and database constraints, not only in the frontend.

### 4.1 Ledger-first architecture

- Inventory and account balances must be derived from recorded transactions.
- A cached balance may be maintained for performance, but it is a projection of the ledger, not an independently editable source of truth.
- Posted financial and stock ledger entries are immutable.
- Corrections must be represented by reversal or correcting transactions, preserving the original record and audit history.
- A user must never be able to fix a balance by directly editing a stored total.

### 4.2 Atomic operations

When one business action changes multiple related records, all changes must succeed or fail together.

Examples:

- Posting a stock receipt must create the inventory movement and update stock balances atomically.
- Posting a customer ledger entry must create the entry, update the cached customer balance, and create the audit record atomically.
- Confirming a future sales invoice must update the invoice state, stock ledger, customer ledger, and related projections in one transaction.

Use MongoDB transactions and the project's replica-set configuration for multi-document operations.

### 4.3 Concurrency and idempotency

- Concurrent requests must not overspend stock, create negative stock, double-post an invoice, double-pay an installment, or reverse the same entry twice.
- Use database-level uniqueness, conditional updates, transaction retries, version checks, or other appropriate concurrency controls.
- Operations that may be retried by a client should support idempotency or unique source-reference protection.
- A retry after an uncertain network response must not duplicate a financial or inventory event.

### 4.4 Historical integrity

- Posted invoices, receipts, payments, returns, and ledger entries must retain their historical meaning.
- Master-data changes must not rewrite old transaction values or descriptions unexpectedly.
- Use snapshots of relevant names, codes, quantities, prices, and tax details on posted documents where necessary for historical accuracy.
- Do not permanently delete records that are referenced by financial or inventory history.

### 4.5 Time and audit

- Persist timestamps consistently, preferably in UTC.
- Display dates and times in the user's configured business timezone.
- Audit important create, update, post, reverse, cancel, archive, permission, and configuration operations.
- Audit records should identify the actor, action, target, time, and relevant before/after or contextual data without storing passwords, tokens, or other secrets.

---

## 5. Product Catalog

The catalog manages products sold, purchased, stored, transferred, and consumed by the business.

### Product information

A product should support fields such as:

- Unique SKU/product code.
- Product name and description.
- Category and subcategory.
- Product kind or classification, including medical devices, new devices, and spare parts as applicable.
- Brand/manufacturer and model where applicable.
- Unit of measure.
- Barcode or alternate code when required.
- Serial-number tracking configuration.
- Purchase cost and selling price, subject to permission policy.
- Minimum stock/reorder threshold when configured.
- Active/inactive status.
- Images and attachments when supported.
- Created/updated metadata.

### Catalog behavior

- Enforce SKU uniqueness among active records according to the approved archival/reuse policy.
- Validate category relationships and prevent invalid category nesting.
- Support search, filtering, sorting, and pagination.
- Support product creation, editing, deactivation, and safe archival/deletion behavior.
- Prevent deletion when historical records require the product reference.
- Keep product read and write permissions separate.
- Hide cost information from roles that are not authorized to view it.

### Serialized products

For products tracked by serial number:

- Every physical unit must have a unique serial number within the applicable business scope.
- Track the unit's product, serial number, current location, and lifecycle status.
- A serialized unit must not exist in two locations at the same time.
- Transfers, sales, returns, and service actions must preserve the serial-number history.
- A serial number must not be silently reused after a unit has a permanent historical record.

---

## 6. Inventory and Stock Management

Inventory is company-owned stock held at different locations.

### 6.1 Stock locations

Use a consistent location model for:

- Warehouses.
- Engineer bags or engineer custody locations.
- Additional location types only when an approved business requirement needs them.

An engineer bag is a company inventory location linked to an engineer/user. Moving a product from a warehouse to an engineer changes its location and custody, not the company's total quantity.

Location data should include a unique code, name, type, active status, and relevant owner/reference fields.

Do not delete locations with stock or historical movement records.

### 6.2 Inventory ledger

Every stock movement must be recorded as an immutable inventory ledger entry.

Movement types should support, as applicable:

- Opening/initial stock.
- Purchase receipt.
- Transfer between warehouses.
- Transfer from warehouse to engineer.
- Return from engineer to warehouse.
- Engineer consumption/use.
- Sales issue.
- Customer return accepted back into stock.
- Supplier return.
- Approved stock adjustment.

Each movement should preserve:

- Product and, where relevant, serialized-unit reference.
- Quantity and unit of measure.
- Source and destination location where applicable.
- Movement type and reason.
- Source document/reference.
- Actor and timestamp.
- Cost snapshot/value information required by the approved valuation policy.
- Reversal or correction reference, where applicable.

### 6.3 Inventory rules

- Stock must never become negative.
- A transfer decreases the source location and increases the destination location by the same quantity within one transaction.
- A warehouse-to-engineer transfer does not change total company stock.
- Engineer consumption reduces company stock.
- A receipt increases stock only when the receipt is validly posted/accepted.
- A sales issue decreases stock only when the related sale is validly posted.
- A customer return increases stock only when the returned goods are inspected and accepted into a stock location.
- A supplier return decreases stock only when validly posted.
- Adjustments require a reason and an authorized permission.
- Posted movements must not be edited or deleted; reverse or correct them with new entries.
- Concurrent movements must be safe and must not create negative or inconsistent stock.

### 6.4 Inventory balances and reconciliation

- Maintain efficient quantity balances by product and location if needed.
- Update the ledger and balance projection atomically.
- Provide stock by product, warehouse, location, and engineer.
- Provide product movement history.
- Provide a reconciliation process that compares stored balances with ledger-derived balances.
- Reconciliation must identify differences and must not silently rewrite history.

### 6.5 Inventory value

The application must provide inventory valuation and an Inventory Value dashboard metric.

**Important unresolved policy:** the business must approve the costing method (for example, weighted average or FIFO), treatment of landed costs, and how returns/adjustments affect cost. Claude Code must inspect any existing approved implementation. If no policy exists, it must document the available choices and request approval rather than silently selecting one.

Cost values and valuation reports must be permission-protected. SALES and ENGINEER must not see cost prices or total valuation unless explicitly authorized.

---

## 7. Customer Management and Customer Ledger

### 7.1 Customer records

Customer records should support:

- Unique customer code.
- Individual or company classification.
- Person/company name.
- Primary and alternative phone numbers.
- Email.
- Address and location details.
- Tax information where applicable.
- Notes.
- Active/inactive status.
- Created/updated metadata.

Support search, filters, sorting, pagination, editing, deactivation, and safe archival.

Do not assume phone numbers are globally unique. Do not permanently delete customers with financial or transaction history.

### 7.2 Customer ledger

The customer ledger is the authoritative source for customer account balances.

Each posted entry must include:

- Customer reference.
- Debit or credit direction.
- Exact decimal amount and currency.
- Entry type and description/reason.
- Source document type and source reference, where applicable.
- Reference number.
- Actor and timestamp.
- Reversal reference, where applicable.

Accounting convention:

**Customer balance = Total Debit − Total Credit**

- Debit increases the amount the customer owes the company.
- Credit decreases the amount the customer owes the company.
- A negative balance represents a customer credit/advance owed by the company to the customer.

Do not prohibit negative balances unless the business explicitly approves such a rule.

### 7.3 Exact money handling

- Use MongoDB `Decimal128` for persisted monetary amounts.
- Accept amounts as validated decimal strings at API boundaries.
- Convert strings directly to Decimal128 after validation.
- Never use JavaScript `Number`, `parseFloat`, or floating-point arithmetic for monetary calculations.
- Do not convert Decimal128 to Number for calculations, comparison, or display formatting.
- Serialize monetary values as decimal strings in API responses.
- Validate allowed precision and reject unsupported precision; do not silently round input.
- Use decimal-safe database calculations and aggregation.
- Currency and rounding policy must be explicit and configurable where required.

Example acceptance rule: a debit of `1000.10` followed by a credit of `250.05` must produce exactly `750.05` in storage-derived balance and API output.

### 7.4 Customer balance projections

A cached balance may be used for fast customer lists, but the ledger remains the source of truth.

- Store cached balances as Decimal128.
- Update the ledger, balance projection, and audit record in the same transaction.
- Do not expose manual balance editing.
- Provide ledger-derived balance calculation and reconciliation.
- Identify mismatches without modifying historical entries.

### 7.5 Reversals

- Posted customer ledger entries are immutable.
- Correct a posted entry with a reversal/correction entry.
- Preserve the original entry and its audit record.
- Prevent duplicate reversal, including under concurrent requests.
- Require a reason and proper permission for reversal.

### 7.6 Future integrations

Future sales invoices will normally create customer debit entries. Future customer receipts, credits, discounts, or approved adjustments will create credit entries according to the approved accounting rules. Each future source document must reference its ledger entry and must not duplicate posting logic.

---

## 8. Sales Management

Sales management will be implemented after the product, inventory, and customer-ledger foundations are stable.

### Sales invoice requirements

A sales invoice should support:

- Unique invoice number and document status.
- Customer and customer detail snapshots.
- Invoice date and due date.
- Product/service lines, quantities, unit prices, and approved discounts.
- Applicable tax details, if required by the business.
- Subtotal, discount, tax, and total using exact decimal arithmetic.
- Payment terms and notes.
- Created by, posted by, and timestamps.
- Stock location and serialized units where applicable.

### Posting behavior

When an invoice is posted, the system must atomically:

1. Validate the invoice and customer.
2. Validate stock availability and selected serialized units.
3. Create the stock issue movements.
4. Create the customer debit ledger entry for the receivable amount, according to the approved accounting policy.
5. Record the posted invoice state and audit event.
6. Commit all changes together.

If any part fails, nothing must be partially posted.

Draft invoices must not change stock or customer balances. Posted invoices must not be freely edited. Cancellation/voiding after posting must use a controlled reversal workflow that preserves history.

### Sales screens and reports

- Invoice list, search, filters, and pagination.
- Create/edit draft invoice.
- Invoice details and printable document.
- Post, cancel, and reversal workflow subject to permission and policy.
- Sales by period, customer, product, and salesperson.
- Outstanding customer receivables and aging where required.

---

## 9. Customer Receipts, Payments, and Installments

This module will connect cash/bank receipts to customer accounts and sales invoices.

Expected capabilities:

- Record customer receipts with date, amount, method, reference, and receiving account.
- Allocate a receipt to one or more invoices where the business permits.
- Support unallocated customer advances/credits where approved.
- Create the corresponding customer credit ledger entry atomically.
- Prevent allocation beyond the permitted outstanding amount unless an approved advance/overpayment rule applies.
- Reverse or void receipts through controlled, audited workflows.

### Installments

Where installment sales are approved, support:

- Installment plan attached to an invoice/customer.
- Down payment, installment count, amounts, due dates, and schedule.
- Exact decimal calculations and an explicit final-installment rounding policy.
- Installment status: pending, partially paid, paid, overdue, or cancelled as applicable.
- Payment allocation and remaining balance.
- Overdue and upcoming installment reports.
- Audit history for schedule changes and payment allocations.

Do not implement an installment schedule that causes the sum of installment amounts to differ from the contract total without an explicitly documented rounding/adjustment entry.

---

## 10. Supplier Management and Supplier Ledger

### Supplier records

Support:

- Unique supplier code.
- Supplier/company name.
- Contact names and phone numbers.
- Email and address.
- Tax information where applicable.
- Notes and status.
- Search, filtering, pagination, edit, deactivate, and safe archival.

### Supplier ledger

The supplier ledger must be immutable and exact-decimal based.

Recommended accounting convention:

**Supplier balance payable = Total Credit − Total Debit**

- Credit increases the amount the company owes the supplier.
- Debit decreases the amount the company owes the supplier.
- A negative balance represents a supplier advance or credit owed back to the company.

This convention must be clearly displayed and consistently applied.

Supplier ledger entries, cached balances, payments, and audit records must follow the same transaction, exact-decimal, immutability, reversal, concurrency, and reconciliation standards as the customer ledger.

---

## 11. Purchasing and Supplier Payments

Purchase workflows should support:

- Purchase orders if approved by the business.
- Purchase invoices and supplier references.
- Supplier and invoice dates.
- Product lines, quantities, costs, discounts, taxes, and totals.
- Partial receipts and remaining quantities if required.
- Stock receipt into a selected warehouse.
- Serialized device details where applicable.
- Supplier payable posting.
- Supplier payment recording and allocation.
- Purchase returns.
- Printing and purchase reports.

Posting a purchase receipt/invoice must atomically create the appropriate inventory receipt and supplier ledger entry according to the approved document workflow.

A draft purchase must not change stock or supplier balance. Posted purchase documents must preserve history and use controlled reversal/return workflows.

### Supplier returns

- Select the original purchase or traceable received stock where applicable.
- Validate quantities and serialized units.
- Record return reason and destination.
- Decrease inventory only when the supplier return is posted.
- Create the supplier debit/credit correction required by the approved accounting convention.
- Prevent returning more stock than the valid available/returnable quantity.

---

## 12. Customer Returns

Customer returns must be linked to the original sale wherever possible.

Requirements:

- Record original invoice, customer, product, quantity, serial number, condition, and reason.
- Support inspection and disposition: accepted into sellable stock, accepted into damaged/quarantine stock, sent for service, or rejected according to business policy.
- Increase stock only for quantities actually accepted into a stock location.
- Create the appropriate customer credit ledger entry only when the return is validly posted.
- Prevent returning more than the eligible sold quantity, after previous returns.
- Preserve links to the original invoice, stock movements, and customer ledger entries.
- Use immutable posted records and controlled reversals.

---

## 13. Engineers and Service Management

Engineers may hold company-owned devices and spare parts in assigned custody locations.

### Engineer custody

- Show stock currently assigned to each engineer.
- Show transfers to and from the engineer.
- Show consumed, returned, damaged, or missing stock through explicit transactions.
- The engineer must not be able to edit their own stock balance.
- Warehouse and management users should have permission-controlled custody views.

### Service orders

If enabled by the business, service management should support:

- Customer and device details.
- Device serial number and warranty information.
- Complaint/problem description.
- Assigned engineer.
- Status and service dates.
- Diagnosis, work performed, and resolution.
- Spare parts consumed from an engineer or warehouse location.
- Parts returned or marked damaged.
- Labor/parts charges when applicable.
- Attachments and service notes.
- Customer sign-off or delivery confirmation if required.

Parts consumption must create inventory ledger entries. A service order must not change stock merely because a draft work order was created.

---

## 14. Dashboard and Reports

The dashboard must provide a useful operational overview, not just decorative charts.

Potential dashboard metrics, subject to user permission and available data:

- Total active products.
- Stock quantity and low-stock items.
- Inventory value (permission-protected and based on the approved costing method).
- Stock held by engineers / Engineer Custody.
- Sales totals and trends.
- Purchase totals and trends.
- Customer receivables and overdue balances.
- Supplier payables.
- Upcoming/overdue installments.
- Recent sales, purchases, receipts, transfers, and returns.

### Report requirements

- Date-range filters and relevant business filters.
- Consistent totals that reconcile to underlying records.
- Permission enforcement on both report endpoints and UI.
- Export to Excel/CSV and printable PDF where required.
- Clear indication of the selected period, currency, and report filters.
- Avoid exposing costs, margins, or customer/supplier balances to unauthorized roles.

Reports must be derived from posted business documents and ledgers, not from arbitrary manually maintained totals.

---

## 15. Audit Trail

The ERP must provide a reliable audit trail for important business and security actions.

At minimum, audit:

- User login/security-relevant events as appropriate.
- User, role, and permission changes.
- Product and category changes.
- Customer and supplier record changes.
- Stock receipts, transfers, consumption, adjustments, and reversals.
- Customer and supplier ledger postings and reversals.
- Sales, purchases, payments, returns, and service order status changes.
- Configuration changes affecting financial or operational behavior.

Audit records must not contain passwords, session tokens, authentication secrets, or unnecessary sensitive personal information.

Audit events for a financial or inventory posting must commit in the same transaction as the operation they describe.

---

## 16. Technical Architecture and Engineering Standards

### Current target stack

Use the existing repository's established versions and conventions. The known target stack is:

- Next.js App Router, currently maintained on the Next.js 15 line (`15.5.29` was the approved upgrade target in the project discussion).
- React and TypeScript.
- MongoDB with Mongoose.
- Tailwind CSS and the existing component/design system (including shadcn/ui if already present).
- Zod for runtime validation.
- Existing authentication, session, and RBAC infrastructure.
- Existing test framework and project scripts.

Do not upgrade major frameworks or replace the database architecture without explicit approval.

### Architecture rules

- Keep domain/business logic in service modules.
- Keep route handlers/server actions thin: authenticate, authorize, validate, call service, return consistent response.
- Centralize database connection and transaction handling.
- Reuse common error handling and validation patterns.
- Use typed DTOs and explicit API serialization.
- Separate server-only modules from client components.
- Never expose Mongoose models, secrets, or privileged data to client bundles.
- Use indexes that reflect real query patterns and uniqueness requirements.
- Use pagination for potentially large tables and histories.
- Avoid N+1 query patterns where practical.
- Do not put business rules only in client-side components.

### MongoDB transaction requirement

The application relies on MongoDB multi-document transactions for financial and inventory consistency. Development and production database configurations must support transactions through a replica set or an equivalent supported deployment topology. A standalone MongoDB server must not be treated as transaction-capable for these workflows.

### Error handling

- Return consistent, safe application errors.
- Distinguish validation, authentication, authorization, conflict, not-found, and internal errors.
- Do not leak stack traces, connection strings, secrets, or internal database details to clients.
- Ensure errors inside transactions cause a full rollback.

### Performance

- Index product codes, customer/supplier codes, serial numbers, document numbers, source references, and common filter fields appropriately.
- Use server-side pagination, filtering, and sorting.
- Avoid loading all records into the browser.
- Optimize dashboard queries without compromising ledger accuracy.
- Cache only where invalidation and correctness are understood.

---

## 17. User Interface and Experience Expectations

The application should feel like a coherent, modern business ERP.

### General UI expectations

- Professional, elegant, clean, and consistent visual language.
- Clear navigation organized by business modules.
- Responsive layouts for desktop, tablet, and practical mobile usage.
- Consistent spacing, typography, colors, forms, buttons, tables, dialogs, and status indicators.
- Useful empty states, loading states, validation messages, and error states.
- Accessible labels, keyboard navigation, and adequate contrast.
- Confirmation for sensitive or irreversible actions.
- Do not use color alone to communicate a status.
- Avoid unnecessary animation, visual clutter, and dashboard decoration that does not help a real task.

### Data-entry expectations

- Validate data both in the browser and on the server.
- Show clear field-level errors.
- Prevent accidental duplicate submissions.
- Display document numbers and posting status clearly.
- Distinguish drafts from posted/confirmed transactions.
- Show a clear explanation when an operation is blocked by insufficient stock or missing permission.

### Table expectations

- Search, filters, sorting, and pagination where relevant.
- Useful column choices and readable values.
- Currency values formatted from exact decimal strings without converting through floating-point arithmetic.
- Permission-aware columns and actions.

---

## 18. Security, Privacy, and Operational Reliability

- Store passwords using a suitable secure password hash; never store plaintext passwords.
- Keep secrets in environment variables or the approved secret-management mechanism.
- Never commit `.env.local`, credentials, tokens, or production secrets.
- Validate and sanitize all untrusted inputs.
- Protect authentication and sensitive operations against brute force and abuse using a deployment-appropriate rate-limit strategy.
- Configure trusted proxy behavior explicitly; do not assume proxy headers are safe.
- Use secure session cookies and appropriate session invalidation.
- Apply least privilege to database users and application roles.
- Protect exports and attachments using authorization checks.
- Use safe backup, restore, and recovery procedures.
- Do not expose internal error details to users.

### Dependency security

- Review security advisories when upgrading dependencies.
- Prefer compatible patched releases.
- Do not force major upgrades or override framework-pinned dependencies without approval and testing.
- Record accepted residual vulnerabilities with affected versions, severity, exposure, and a review plan.

---

## 19. Future Offline Windows Desktop Requirement

The long-term product goal includes a fully offline Windows desktop deployment.

This is a future delivery target; do not implement Electron unless explicitly authorized.

The architecture should avoid unnecessary cloud-only dependencies so the application can later run locally.

Expected future desktop behavior:

- A Windows desktop application, potentially using Electron as the wrapper.
- A locally running application server and local database.
- Local assets, fonts, and application resources; no mandatory CDN for core functionality.
- No required internet connection for ordinary local ERP operations.
- Local printing and PDF generation.
- Local backup and restore workflows.
- Reliable startup, shutdown, and recovery.
- Database configured to support transactions locally (for example, a supported single-node replica-set setup where appropriate).
- A documented update and data-migration strategy.

Do not assume cloud authentication, remote APIs, external file storage, or internet access will always be available. Any feature that truly requires connectivity must be identified explicitly and designed with an offline limitation or alternative.

---

## 20. Backup, Restore, and Data Migration

The final operational system must have a safe data-protection strategy.

Expected capabilities before production rollout:

- Documented backup procedure.
- Scheduled or user-triggered backups according to deployment policy.
- Backup verification and restore testing.
- Secure handling of backup files.
- Database schema/index migration strategy.
- Migration logs and failure recovery.
- No destructive migration without backup and explicit approval.
- Ability to identify the application/database version associated with a backup.

A backup is not considered reliable until a restore has been tested successfully.

---

## 21. Testing and Quality Gates

Every feature must have tests appropriate to its business risk.

### Required test layers

- Unit tests for validation, calculations, and pure business rules.
- Service tests for business workflows and permission enforcement.
- Database integration tests for indexes, transactions, rollback, and concurrency.
- API tests for authentication, authorization, validation, and response serialization.
- UI or smoke tests for important user workflows.
- Regression tests for previously completed modules.

### Critical scenarios that must be tested

- Unauthorized direct API access is rejected.
- Disabled or deauthorized users cannot continue privileged operations.
- Duplicate codes and serial numbers are rejected according to policy.
- Concurrent stock movements cannot create negative or duplicated inventory.
- Warehouse-to-engineer transfer changes location/custody but not total company stock.
- Engineer consumption reduces company stock.
- Ledger entries cannot be edited or deleted after posting.
- Reversals preserve the original transaction and cannot be duplicated.
- Financial amounts remain exact decimal values.
- Related records roll back together if any transaction step fails.
- Cached stock and account balances reconcile to their ledgers.
- Cost information is not exposed to unauthorized roles.

### Release gate

Before declaring a phase complete:

1. Run type checking.
2. Run linting.
3. Run all relevant automated tests.
4. Run regression tests for previously completed phases.
5. Run a production build.
6. Run the relevant end-to-end or smoke tests against the actual project environment when possible.
7. Report any tests that were run in a temporary copy or different environment; do not imply that they ran in the user's project folder.
8. Report failures honestly. Do not mark a task complete while critical checks are skipped or failing.

---

## 22. Suggested Functional Delivery Order

The following is a target sequence, not permission to implement every phase at once. The user must approve each phase or task before work begins.

1. **Foundation and security:** database, authentication, sessions, users, roles, permissions, audit foundations, testing infrastructure.
2. **Product Catalog:** categories, products, validation, search, filters, authorization.
3. **Inventory foundations:** stock locations, engineer custody locations, immutable inventory ledger, balances, receipts, transfers, adjustments, movement history, reconciliation, valuation policy.
4. **Customers and customer ledger:** customer records, exact-decimal debit/credit ledger, balance projections, reversals, reconciliation.
5. **Sales:** invoices, stock issue, customer debit posting, invoice state, print/export.
6. **Customer receipts and installments:** receipt allocations, customer credits, installment schedules, payments, overdue tracking.
7. **Suppliers and supplier ledger:** supplier records, exact-decimal payable ledger, reversals, reconciliation.
8. **Purchasing:** purchase documents, receipts, supplier postings, supplier payments, supplier returns.
9. **Customer returns:** inspection/disposition, stock restoration, customer credits.
10. **Service management:** service orders, engineer assignment, part consumption, service history.
11. **Dashboard and reporting:** operational KPIs, financial reports, stock valuation, exports, audit review.
12. **Production hardening:** performance, security review, backups, restore, migrations, deployment documentation.
13. **Windows offline desktop:** only after explicit approval; Electron or another approved packaging strategy, local database, local printing, backup/restore, and offline verification.

The actual order may be adjusted only when the user approves the change or when a technical dependency requires a documented adjustment.

---

## 23. Definition of Done for the Final ERP

The ERP is not complete merely because pages render or CRUD forms work.

The final system is acceptable when all of the following are true:

### Business correctness

- Users can complete the approved end-to-end workflows for catalog, inventory, customers, sales, suppliers, purchasing, payments, returns, and service operations.
- Every posted financial and inventory event has a traceable source and immutable history.
- Customer and supplier balances are derived from exact-decimal ledgers.
- Stock quantities by location are derived from inventory movements.
- Transfers, consumption, sales, receipts, returns, and adjustments follow the defined business rules.
- Financial and stock transactions are atomic and concurrency-safe.
- Reports reconcile with the underlying records.

### Security

- Every protected action is enforced server-side.
- Role permissions are granular and tested.
- Sensitive costs, valuations, balances, and reports are restricted to authorized roles.
- Sessions and account deactivation behave securely.
- Secrets and user data are protected.

### Usability

- The application has a consistent, professional, responsive interface.
- Daily tasks can be completed with clear forms, useful search/filtering, and understandable feedback.
- Users can inspect the history behind important balances and transactions.
- Errors explain what the user can correct without exposing internal details.

### Reliability and maintainability

- The project builds cleanly and passes agreed tests.
- Database migrations and indexes are documented and safe.
- Backups can be restored successfully.
- Important actions are audited.
- The codebase has a clear separation between UI, APIs, validation, services, and data models.
- No critical known defect is hidden or dismissed without documentation.

### Offline readiness

Before the Windows offline release is declared complete, ordinary core workflows must operate without internet access, including authentication, catalog, stock, customer/supplier accounts, sales/purchases, printing, and backup/restore, subject to the final approved scope.

---

## 24. Decisions That Must Be Confirmed Before Implementation

Claude Code must not silently guess the following business policies if they are not already defined in the repository or explicitly approved:

1. **Inventory costing:** weighted average, FIFO, or another approved method; treatment of freight/landed costs and returns.
2. **Currency and precision:** base currency, supported currencies, decimal scale, and rounding rules.
3. **Taxes:** tax types, rates, inclusive/exclusive pricing, and invoice requirements for the business's jurisdiction.
4. **Discount policy:** line-level vs invoice-level discounts, authorization thresholds, and accounting treatment.
5. **Negative customer/supplier balances:** confirm how advances and overpayments are represented and settled.
6. **Stock adjustment policy:** who can approve adjustments and whether approval is required above thresholds.
7. **Invoice numbering:** numbering format, financial-year reset rules, and uniqueness scope.
8. **Return policy:** return windows, restocking conditions, damaged/quarantine handling, and refund/credit treatment.
9. **Installment rules:** down-payment minimums, schedule changes, late fees, and final-installment rounding.
10. **Multi-warehouse and multi-company scope:** confirm whether the first release is one legal company with multiple warehouses or must support multiple companies.
11. **Offline authentication and licensing:** account administration, device licensing, and local recovery requirements for the Windows release.
12. **Business timezone and locale:** default timezone, language(s), number formatting, and document language.

If a decision is needed for the current task, present the options and consequences and request approval. Do not block unrelated work that does not depend on that decision.

---

## 25. Required Implementation Report After Every Phase

At the end of every approved phase, provide a concise but complete report containing:

1. What was implemented and what was deliberately not implemented.
2. Files created, modified, and deleted.
3. Database models, indexes, and migrations added or changed.
4. API endpoints and server actions added or changed.
5. Permissions and role mappings added or changed.
6. UI screens and user workflows delivered.
7. Transaction, ledger, audit, and concurrency behavior.
8. Tests added, exact test counts, and pass/fail results.
9. Typecheck, lint, production build, and smoke-test results.
10. Security advisories or known limitations that remain.
11. Any test run outside the actual project folder or in a temporary copy.
12. Recommended next task, without starting it automatically.

Never report a test as passing unless it actually ran and passed. Clearly distinguish verified behavior from assumptions or untested behavior.

---

## 26. Final Product Expectation

The expected result is a dependable ERP application for the day-to-day operation of the medical-device business—not a collection of disconnected CRUD pages.

The catalog, inventory ledger, customer ledger, supplier ledger, sales, purchasing, payments, returns, engineer custody, and reporting must work together through consistent business rules and traceable transactions.

A manager should be able to answer questions such as:

- What products do we own, and where are they?
- Which products and serial numbers are with each engineer?
- Why does a warehouse or engineer have this quantity?
- What changed a customer's balance?
- What do we owe each supplier?
- Which invoices remain unpaid or partially paid?
- Which installments are overdue?
- What stock was sold, returned, consumed, transferred, or adjusted?
- What is the inventory value under the approved costing policy?
- Who performed a transaction, when did it happen, and what source document supports it?

Every answer must be backed by accurate records, permissions, and a traceable history.

**The most important principle: correctness and traceability first; convenience and visual polish second.**
