import { expect, it } from "vitest";
import { demandByAge, equipmentDemand, ledgerAccounts, ledgerCalendarComplete, ledgerTotal, operatingComparison, type LedgerMonth } from "./businessModel";
import type { PreparedOrder } from "./ordersReport";

const month = (mes: string, hasta: string, cuentas: LedgerMonth["cuentas"]): LedgerMonth => ({ mes, desde: mes, hasta, estado: "SIN_CONFIRMAR", cuentas });
const account = (grupo: LedgerMonth["cuentas"][number]["grupo"], cuenta: string, impacto: number) => ({ grupo, cuenta, impacto, descripcion: cuenta });

it("keeps internal revenue separate and automatically compares complete ledger months", () => {
  const base = month("2026-07-01", "2026-07-31", [account("mo_km", "4", 110.12), account("nomina", "5", -125.12)]);
  const current = month("2026-08-01", "2026-08-31", [account("mo_km", "4", 120.22), account("interno", "4", 30), account("ajustes", "41", -1.10), account("nomina", "5", -112.12)]);
  expect(ledgerTotal(base).result).toBe(-15);
  expect(ledgerTotal(current)).toMatchObject({ result: 37, external: 120.22, internal: 30, costs: 112.12, adjustments: -1.10 });
  expect(ledgerAccounts(current, "external").map(row => row.impacto)).toEqual([120.22]);
  expect(ledgerAccounts(current, "internal").map(row => row.impacto)).toEqual([30]);
  const partial = month("2026-09-01", "2026-09-15", []);
  expect(operatingComparison([current, partial, base], 2026)).toEqual({ current, previous: base });
  expect(operatingComparison([base, partial], 2026)).toEqual({ current: base, previous: undefined });
  expect(operatingComparison([partial], 2026)).toEqual({ current: partial, previous: undefined });
  expect(operatingComparison([base], 2025)).toEqual({ current: undefined, previous: undefined });
  expect(ledgerCalendarComplete(current)).toBe(true);
  expect(ledgerCalendarComplete({ ...current, hasta: "2026-08-20" })).toBe(false);
  expect(ledgerCalendarComplete({ ...current, desde: "2026-08-02" })).toBe(false);
  expect(ledgerCalendarComplete({ ...current, estado: "PARCIAL" })).toBe(false);
});

it("uses distinct active chassis, close dates and the time mix in the demand matrix", () => {
  const tractor = { id: "1", serie: "A-51300", anio: 2024, marca: "CLAAS", modelo_tipo: "AXION 870", subgrupo: "TRACTORES" } as const;
  const park = [tractor, { ...tractor, id: "2", serie: "A51400" }, { ...tractor, id: "3", serie: "X12345" }, { ...tractor, id: "4", serie: "X-12345" }];
  const hours: PreparedOrder["hours"] = { Cliente: 4, Garantia: 6, Interno: 2, "Agrega al costo": 1, "Sin tipo": 0 };
  const order: PreparedOrder = { id: "1", opened: "2025-12-10", closed: "2026-01-15", status: "Cerrada", branch: "Santa Rita",
    brand: "CLAAS", chassis: "A51300", family: "AXION", customer: "", customerName: null, eligibleService: true, hours, totalHours: 13 };
  const rows = [order, { ...order, id: "2" }, { ...order, id: "3", chassis: "X12345" }, { ...order, id: "4", eligibleService: false },
    { ...order, id: "5", closed: "2026-02-01" }, { ...order, id: "6", closed: null }];
  const result = equipmentDemand(park, rows, "2026-01-01", "2026-01-31", 2026, "CLAAS");
  expect(result.rows).toHaveLength(1);
  expect(result.rows[0].cells[0]).toMatchObject({ family: "AXION", age: "0–2 años", machines: 2, attended: 1, total: 26,
    hours: { Cliente: 8, Garantia: 12, Interno: 4, "Agrega al costo": 2 } });
  expect(demandByAge(result, "all")[0]).toMatchObject({ machines: 2, attended: 1, total: 26 });
  expect(result.sourceOrders.map(row => row.order.id)).toEqual(["1", "2"]);
  expect(result.sourceOrders.reduce((sum, row) => sum + row.total, 0)).toBe(26);
  expect(demandByAge(result, "LEXION").every(row => row.machines === 0)).toBe(true);
});
