import { expect, it } from "vitest";
import type { UnifiedCoverage } from "@/lib/unifiedCoverage";
import { crossSellPark, crossSellReport } from "./customerCrossSell";

it("uses verified park owners, signed parts and mature cohorts with an observable sequence", () => {
  const ids = ["parts-first", "service-first", "same-day", "pending", "refunded", "late", "uncertain", "no-activity"];
  const park = crossSellPark([...ids, "outside-source"].map((id, index) => ({
    id, cliente_id: id, serie: "A" + (43200 + index), clientes: { nombre: id, sucursal: "Santa Rita" },
  })));
  const source: UnifiedCoverage = {
    version: 1, policy: "all_park_closed_or_completed_v2",
    from: "2026-01-01", to: "2026-05-01", owners: [...ids, "no-machine"], uncertainOwners: ["uncertain"],
    parts: [
      ["parts-first", "2026-01-01", 100], ["service-first", "2026-03-05", 200], ["same-day", "2026-01-05", 100],
      ["pending", "2026-01-15", 50], ["pending", "2026-04-01", 10], ["refunded", "2026-01-01", 50],
      ["refunded", "2026-01-02", -50], ["late", "2026-04-25", 50], ["uncertain", "2026-01-15", 100],
      ["no-machine", "2026-01-15", 100],
    ],
    services: [
      ["parts-first", "2026-01-31", "OS-1", "cierre"], ["service-first", "2026-01-05", "OS-2", "cierre"],
      ["same-day", "2026-01-05", "OS-3", "cierre"], ["refunded", "2026-01-31", "OS-4", "apertura_historica"],
      ["late", "2026-04-26", "OS-5", "jornada"],
    ],
  };
  const report = crossSellReport(source, park);
  expect(report).toMatchObject({
    total: 7, excluded: 2,
    counts: { both: 4, parts: 1, service: 1, neither: 1 },
    cohorts: { parts: { eligible: 2, converted: [1, 1, 1] }, service: { eligible: 2, converted: [0, 1, 1] } },
  });
  expect(report.customers).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: "pending", segment: "parts", days: 106, parts: { days: 2, last: "2026-04-01" }, service: null }),
    expect.objectContaining({ id: "refunded", segment: "service", days: 90, parts: null, service: { days: 1, last: "2026-01-31" } }),
    expect.objectContaining({ id: "uncertain", segment: "unverified", days: null, parts: null, service: null }),
  ]));
});
