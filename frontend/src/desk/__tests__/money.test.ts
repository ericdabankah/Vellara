import { describe, expect, it } from "vitest";
import { amountToMinor, formatAmount, formatMinor, minorToAmount, round2, toNumber } from "../money";

describe("money units", () => {
  it("converts reservation minor units to plain amounts and back", () => {
    expect(minorToAmount(10000)).toBe(100);
    expect(minorToAmount("230000")).toBe(2300);
    expect(amountToMinor(100)).toBe(10000);
    expect(amountToMinor(19.99)).toBe(1999);
    expect(amountToMinor(1.005)).toBe(101);
  });
  it("never produces NaN from missing or bad values", () => {
    expect(toNumber(null)).toBe(0);
    expect(toNumber("abc")).toBe(0);
    expect(minorToAmount(undefined)).toBe(0);
    expect(round2(Number.NaN + 1)).toBe(0);
  });
  it("formats plain amounts and minor units the same way", () => {
    expect(formatAmount(1150)).toBe("GHS 1,150");
    expect(formatAmount(1150.5)).toBe("GHS 1,150.50");
    expect(formatMinor(115000)).toBe("GHS 1,150");
    expect(formatMinor(10050, "GHS")).toBe("GHS 100.50");
  });
});