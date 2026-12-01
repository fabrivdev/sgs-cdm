import { describe, expect, it } from "vitest";
import { fuelMonthRows, usesMonthlyFuel } from "./vehicleFuelSummary";
import { estimatedConsumption, fuelIntervals, type FuelEntry } from "./managementModel";
import { fuelOdometerIssues } from "./fuelOdometer";
import { fuelPeriodSegments } from "./fuelPeriodSegments";
import { latestFuelMileage } from "./maintenanceAlert";

const entries = [
  ["2026-01-02", 1000, 40, 600, 40],
  ["2026-01-20", 1400, 40, 1000, 40],
  ["2026-02-02", 1800, 60, 1400, 40],
  ["2026-02-20", 2300, 60, 1800, 60],
].map(
  ([date, km, liters, previous, priorLiters], i) =>
    ({
      id: String(i),
      vehicle_id: "v",
      plate: "TEST",
      occurred_at: date + "T10:00:00",
      odometer_km: km,
      liters,
      previous_odometer_km: previous,
      previous_liters: priorLiters,
      product: "Diesel",
      net_amount: 100,
      currency: "PYG",
      station: "Station",
      raw_data: {},
      source_key: String(i),
    }) as FuelEntry,
);

describe("vehicle monthly consumption", () => {
  it("keeps imported loads but excludes an impossible jump and its repeated baseline", () => {
    const [lastValid, jump, repeated] = [
      ["2026-10-29", 31542, 70, 31000, 65],
      ["2026-11-14", 3200171, 67, 31542, 70],
      ["2026-11-30", 3200175, 71, 3200171, 67],
    ].map(([date, km, liters, previous, priorLiters], index) => ({
      ...entries[0],
      id: `fuel-${index}`,
      occurred_at: `${date}T12:00:00`,
      odometer_km: Number(km),
      liters: Number(liters),
      previous_odometer_km: Number(previous),
      previous_liters: Number(priorLiters),
    }));
    const rows = [repeated, lastValid, jump];
    const issues = fuelOdometerIssues(rows);
    expect([...issues.keys()]).toEqual([jump, repeated]);
    expect(latestFuelMileage(rows, "2026-12-01")?.km).toBe(31542);
    expect(fuelIntervals(rows, false)).toMatchObject({ km: 0, intervals: 0 });
    const [november] = fuelMonthRows(rows, { from: "2026-11-01", to: "2026-11-30" });
    expect(november).toMatchObject({ loads: 2, liters: 138, km: null, consumption: null });
    expect(fuelPeriodSegments(rows, (row) => row.vehicle_id).size).toBe(0);
  });

  it("keeps totals and weighted consumption distinct and compares adjacent complete months", () => {
    const f = { from: "2026-01-01", to: "2026-12-31" };
    const months = fuelMonthRows(entries, f, "2026-03-01");
    expect(months.map((r) => r.liters)).toEqual([80, 120]);
    expect(months.map((r) => r.consumption)).toEqual([10, 12]);
    expect(months[1].trend).toBe("+20 %");
    expect(months[1].trendValue).toBeCloseTo(20);
    expect(months[0].average).toBeCloseTo((100 / 900) * 100);
    expect(
      months.map(
        (r) =>
          r.consumption != null &&
          r.average != null &&
          r.consumption > r.average,
      ),
    ).toEqual([false, true]);
    const february = fuelMonthRows(
      entries,
      { from: "2026-02-01", to: "2026-02-28" },
      "2026-03-01",
    );
    expect(february[0].consumption).toBe(february[0].average);
    expect(february[0].average).toBe(12);
    expect(estimatedConsumption(entries).l100).toBeCloseTo((100 / 900) * 100);
    expect(usesMonthlyFuel(f)).toBe(true);
    expect(usesMonthlyFuel({ from: months[0].from, to: months[0].to })).toBe(
      false,
    );
  });
  it("does not compare an incomplete month, partial selection or a month without a valid predecessor", () => {
    expect(
      fuelMonthRows(
        entries,
        { from: "2026-01-01", to: "2026-12-31" },
        "2026-02-25",
      )[1].trend,
    ).toBe("—");
    expect(
      fuelMonthRows(
        entries,
        { from: "2026-02-01", to: "2026-02-28" },
        "2026-03-01",
      )[0].trend,
    ).toBe("+20 %");
    expect(
      fuelMonthRows(
        entries,
        { from: "2026-01-01", to: "2026-02-20" },
        "2026-03-01",
      )[1].trend,
    ).toBe("—");
  });
});
