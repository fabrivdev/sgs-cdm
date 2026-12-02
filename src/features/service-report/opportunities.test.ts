import { expect, it } from "vitest";
import type { UnifiedCoverage } from "@/lib/unifiedCoverage";
import type { PreparedOrder } from "./ordersReport";
import { customerRetention, partsWithoutService } from "./opportunities";

it("ranks previous clients using the same dates and credits only eligible returns", () => {
  const closed = (id: string, customer: string, through: string, eligibleService = true) => ({
    id, customer, customerName: customer, closed: through, eligibleService,
  }) as PreparedOrder;
  const rows = [closed("1", "A", "2025-03-04"), closed("2", "A", "2025-04-04"), closed("3", "B", "2025-03-06"),
    closed("4", "B", "2026-01-14"), closed("5", "A", "2026-03-02", false), closed("6", "C", "2025-05-01"), closed("7", "D", "2026-01-08")];
  expect(customerRetention(rows, { from: "2026-01-01", to: "2026-04-30" }, { from: "2025-01-01", to: "2025-04-30" })).toEqual({
    previousCustomers: 2, returned: 1, missing: [{ key: "A", name: "A", orders: 2, last: "2025-04-04" }],
  });
});

it("keeps positive net buyers with verified absence of service and unique active chassis", () => {
  const from = "2026-01-01", to = "2026-06-30";
  const coverage: UnifiedCoverage = { version: 1, policy: "all_park_closed_or_completed_v2", from, to,
    owners: ["A", "B", "C", "D"], parts: [["A", from, 300], ["B", from, 100], ["C", from, 100], ["D", from, 120], ["D", to, -120]],
    services: [["B", from, "OS1", "cierre"]], uncertainOwners: ["C"] };
  const machine = (id: string, owner: string, serie: string) => ({ id, serie, cliente_id: owner, clientes: { nombre: owner } });
  const park = [machine("1", "A", "A-43001"), machine("2", "A", "A43001"), machine("3", "A", "A43002"),
    machine("4", "A", "A43003"), machine("5", "B", "A-43003"), machine("6", "C", "A43004"), machine("7", "D", "A43005")];
  expect(partsWithoutService(coverage, park)).toEqual([{ id: "A", name: "A", machines: 2 }]);
});
