import { describe, expect, it } from "vitest";
import { seatLimitReached } from "@/lib/seats";

describe("limite de pessoas por sede", () => {
  it("bloqueia ao atingir ou passar do limite", () => {
    expect(seatLimitReached(10, 10)).toBe(true);
    expect(seatLimitReached(11, 10)).toBe(true);
  });

  it("libera abaixo do limite", () => {
    expect(seatLimitReached(9, 10)).toBe(false);
    expect(seatLimitReached(0, 1)).toBe(false);
  });

  it("sem limite (null) nunca bloqueia", () => {
    expect(seatLimitReached(9999, null)).toBe(false);
    expect(seatLimitReached(9999, undefined)).toBe(false);
  });
});
