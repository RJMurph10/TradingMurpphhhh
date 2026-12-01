import { describe, expect, it } from "vitest";
import { clockSession, nextClockChange, upcomingClosures } from "@/features/market/session";

describe("market status badge (New York time)", () => {
  it.each([
    ["2026-11-30T08:30:00Z", "overnight"], // Mon 3:30 AM ET
    ["2026-11-30T14:00:00Z", "pre"], // Mon 9:00 AM ET
    ["2026-11-30T15:00:00Z", "regular"], // Mon 10:00 AM ET
    ["2026-11-30T21:30:00Z", "post"], // Mon 4:30 PM ET
    ["2026-12-01T01:30:00Z", "overnight"], // Mon 8:30 PM ET
    ["2026-12-05T02:00:00Z", "closed"], // Fri 9 PM ET: weekend starts
    ["2026-11-28T15:00:00Z", "closed"], // Saturday
    ["2026-11-30T00:30:00Z", "closed"], // Sun 7:30 PM ET
    ["2026-11-30T01:30:00Z", "overnight"], // Sun 8:30 PM ET
    ["2026-11-26T15:00:00Z", "closed"], // Thanksgiving
    ["2026-11-26T03:00:00Z", "closed"], // Wed night before Thanksgiving
    ["2026-11-27T18:30:00Z", "post"], // Early close day, 1:30 PM ET
    ["2026-11-27T23:00:00Z", "closed"], // Early close day, 6 PM ET
    ["2026-07-01T14:00:00Z", "regular"], // Summer (UTC-4): 10:00 AM ET
  ])("%s is %s", (iso, expected) => {
    expect(clockSession(new Date(iso))).toBe(expected);
  });

  it("knows when the market opens next", () => {
    const next = nextClockChange(new Date("2026-11-30T14:10:00Z"))!; // Mon 9:10 AM ET
    expect(next.to).toBe("regular");
    expect(next.at.toISOString()).toBe("2026-11-30T14:30:00.000Z");
    const weekend = nextClockChange(new Date("2026-11-28T15:00:00Z"))!; // Saturday
    expect(weekend.to).toBe("overnight");
    expect(weekend.at.toISOString()).toBe("2026-11-30T01:00:00.000Z"); // Sun 8 PM ET
  });

  it("lists upcoming closures in order", () => {
    const list = upcomingClosures(new Date("2026-11-30T15:00:00Z"), 3);
    expect(list.map((c) => c.date)).toEqual(["2026-12-24", "2026-12-25", "2027-01-01"]);
    expect(list[0]!.early).toBe(true);
  });
});
