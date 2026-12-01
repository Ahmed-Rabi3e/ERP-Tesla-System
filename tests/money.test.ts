import { describe, expect, it } from "vitest";
import mongoose from "mongoose";
import Decimal from "decimal.js";
import {
  addMoney,
  isMoneyEqual,
  money,
  moneyToDecimal128,
  moneyToString,
  multiplyMoney,
  subtractMoney,
} from "@/lib/money";

describe("money helpers", () => {
  it("avoids binary floating-point errors", () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(addMoney("0.1", "0.2").toString()).toBe("0.3");
    expect(addMoney(0.1, 0.2).toString()).toBe("0.3");
  });

  it("subtracts and multiplies exactly", () => {
    expect(subtractMoney("100.00", "99.99").toString()).toBe("0.01");
    expect(multiplyMoney("19.99", 3).toString()).toBe("59.97");
  });

  it("formats with a fixed scale using banker's rounding", () => {
    expect(moneyToString("2.345")).toBe("2.34");
    expect(moneyToString("2.355")).toBe("2.36");
    expect(moneyToString("10")).toBe("10.00");
    expect(moneyToString("1.23456", 4)).toBe("1.2346");
  });

  it("round-trips through Decimal128 at 4 decimal places", () => {
    const stored = moneyToDecimal128("12345.6789");
    expect(stored).toBeInstanceOf(mongoose.Types.Decimal128);
    expect(stored.toString()).toBe("12345.6789");
    expect(money(stored).toString()).toBe("12345.6789");
    expect(moneyToDecimal128("1.23456").toString()).toBe("1.2346");
  });

  it("handles large values without precision loss", () => {
    const big = "9999999999999999.99";
    expect(money(big).plus("0.01").toFixed(2)).toBe("10000000000000000.00");
  });

  it("accepts Decimal instances and compares by value", () => {
    const value = new Decimal("5.5");
    expect(money(value)).toBe(value);
    expect(isMoneyEqual("5.50", 5.5)).toBe(true);
    expect(isMoneyEqual("5.50", "5.51")).toBe(false);
  });

  it("rejects NaN and Infinity", () => {
    expect(() => money(Number.NaN)).toThrow("Invalid money value.");
    expect(() => money(Number.POSITIVE_INFINITY)).toThrow("Invalid money value.");
  });

  it("rejects non-numeric strings", () => {
    expect(() => money("abc")).toThrow();
  });
});
