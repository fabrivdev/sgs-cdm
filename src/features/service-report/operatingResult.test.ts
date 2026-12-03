import { describe, expect, it } from "vitest";
import { operatingStatement, type LedgerMonth } from "./operatingResult";

function month(mes: string, lines: [cuenta: string, impacto: number, grupo?: string][]): LedgerMonth {
  return {
    mes, desde: mes, hasta: mes,
    cuentas: lines.map(([cuenta, impacto, grupo = ""]) => ({ cuenta, impacto, grupo })),
  };
}

describe("Resultado operativo de Servicios", () => {
  it("agrupa el Mayor, conserva los ajustes y calcula el margen sobre el ingreso acumulado", () => {
    const july = month("2026-07-01", [
      ["41111002", 100, "interno"], ["41111002", 50, "mo_km"], ["41112001", 10], ["41121004", -5],
      ["51311001", -70], ["51322002", -20], ["51313001", -10], ["51195007", -5], ["51195001", -2],
      ["51325001", -8], ["51315002", -4], ["51312003", -3], ["51318005", -2], ["51317001", -1],
    ]);
    const august = month("2026-08-01", [["41111002", 45], ["51311001", -60]]);
    const { months, rows } = operatingStatement([august, july]);
    const byKey = Object.fromEntries(rows.map(row => [row.key, row]));

    expect(months.map(row => row.mes)).toEqual([july.mes, august.mes]);
    expect(rows).toHaveLength(20);
    expect(byKey.internal.values).toEqual([100, 0]);
    expect(byKey.local.values).toEqual([50, 45]);
    expect(byKey.external.total).toBe(10);
    expect(byKey.adjustments.total).toBe(-5);
    expect(byKey.revenues.total).toBe(200);
    expect(byKey.costs.values).toEqual([107, 60]);
    expect(byKey.gross.values).toEqual([48, -15]);
    expect(byKey.expenses.values).toEqual([18, 0]);
    expect(byKey.result.values).toEqual([30, -15]);
    expect(byKey.result.total).toBe(15);
    expect(byKey.margin.total).toBe(7.5);
  });

  it("conserva el crédito de una cuenta de costos y omite el margen si no hay ingresos", () => {
    const { rows } = operatingStatement([month("2026-07-01", [["51313001", 0.31], ["51313002", -0.12]])]);
    expect(rows.find(row => row.key === "travel")?.total).toBe(-0.19);
    expect(rows.find(row => row.key === "result")?.total).toBe(0.19);
    expect(rows.find(row => row.key === "margin")?.total).toBeNull();
  });
});
