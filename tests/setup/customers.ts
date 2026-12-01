import { beforeEach } from "vitest";
import { Customer } from "@/models/customer.model";
import { CustomerLedgerEntry } from "@/models/customer-ledger-entry.model";
import { Counter } from "@/models/counter.model";
import { createCustomer } from "@/services/customer.service";

/** The ledger is immutable through Mongoose; tests clear it via the raw driver. */
export function clearCustomersBeforeEach(): void {
  beforeEach(async () => {
    await Promise.all([
      Customer.deleteMany({}),
      CustomerLedgerEntry.collection.deleteMany({}),
      Counter.deleteMany({}),
    ]);
  });
}

let counter = 0;

export async function newCustomer(overrides: Record<string, unknown> = {}) {
  counter += 1;
  return createCustomer({
    type: "INDIVIDUAL",
    name: `Customer ${counter}`,
    phone: "+20 100 000 0000",
    ...overrides,
  });
}
