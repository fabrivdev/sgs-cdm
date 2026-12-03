import { supabase } from "@/integrations/supabase/client";
import type { ReportWindow } from "./model";

export type LedgerMonth = {
  mes: string;
  desde: string;
  hasta: string;
  cuentas: { grupo: string; cuenta: string; impacto: number }[];
};

export async function loadOperatingResult(period: ReportWindow, signal: AbortSignal): Promise<LedgerMonth[]> {
  const { data, error } = await supabase.rpc("servicios_resultado_operativo_v1", {
    p_desde: period.from, p_hasta: period.to,
  }).abortSignal(signal);
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error("Respuesta inválida del Libro Mayor.");
  return data as LedgerMonth[];
}

const income = [
  ["internal", "Cargos internos a Campos del Mañana"],
  ["local", "Facturación local a terceros"],
  ["external", "Facturación al exterior"],
  ["adjustments", "Otros ingresos y ajustes"],
] as const;
const directCosts = [
  ["payroll", "Nómina técnica, IPS y provisiones"],
  ["vehicles", "Rodados: combustible, mantenimiento, seguros y grúas"],
  ["travel", "Viajes: hospedaje, alimentación, pasajes y peajes"],
  ["recoverable", "Servicios pagados a recuperar"],
  ["otherCosts", "Otros costos: reparaciones, fletes y ajustes"],
] as const;
const operatingExpenses = [
  ["depreciation", "Depreciaciones"],
  ["workshop", "Taller: insumos, herramientas y mantenimiento"],
  ["training", "Capacitación, uniformes y seguro médico"],
  ["infrastructure", "Infraestructura: alquileres, comunicaciones y vigilancia"],
  ["otherExpenses", "Otros gastos operativos"],
] as const;

type AccountGroups = typeof income | typeof directCosts | typeof operatingExpenses;
type AccountGroup = AccountGroups[number][0];
type StatementRow = { key: string; label: string; kind: "section" | "detail" | "result" | "margin";
  values: (number | null)[]; total: number | null };
const workshop = new Set(["51315002", "51315005", "51315007", "51320011"]);
const employeeExpenses = new Set(["51312002", "51312003", "51312004"]);

function accountGroup({ grupo, cuenta }: LedgerMonth["cuentas"][number]): AccountGroup {
  if (cuenta.startsWith("4")) {
    if (grupo === "interno") return "internal";
    if (cuenta.startsWith("41111")) return "local";
    if (cuenta.startsWith("41112")) return "external";
    return "adjustments";
  }
  if (cuenta.startsWith("51311")) return "payroll";
  if (cuenta.startsWith("51316") || cuenta === "51322002") return "vehicles";
  if (cuenta.startsWith("51313")) return "travel";
  if (cuenta === "51195007") return "recoverable";
  if (cuenta.startsWith("511")) return "otherCosts";
  if (cuenta.startsWith("51325")) return "depreciation";
  if (workshop.has(cuenta)) return "workshop";
  if (employeeExpenses.has(cuenta)) return "training";
  if (/^513(14|21)/.test(cuenta) || cuenta === "51318005") return "infrastructure";
  return "otherExpenses";
}

export function operatingStatement(months: readonly LedgerMonth[]) {
  const ordered = [...months].sort((a, b) => a.mes.localeCompare(b.mes));
  const monthly = ordered.map(({ cuentas }) => {
    const groups = new Map<AccountGroup, number>();
    for (const line of cuentas) {
      const group = accountGroup(line);
      const cents = Math.round(line.impacto * 100) * (line.cuenta.startsWith("4") ? 1 : -1);
      groups.set(group, (groups.get(group) ?? 0) + cents);
    }
    const sum = (accounts: AccountGroups) => accounts.reduce((total, [key]) => total + (groups.get(key) ?? 0), 0);
    const revenues = sum(income);
    const costs = sum(directCosts);
    const expenses = sum(operatingExpenses);
    return { groups, revenues, costs, expenses, gross: revenues - costs, result: revenues - costs - expenses };
  });
  const rows: StatementRow[] = [];
  const push = (key: string, label: string, kind: StatementRow["kind"], cents: number[]) => {
    rows.push({ key, label, kind, values: cents.map(value => value / 100),
      total: cents.reduce((total, value) => total + value, 0) / 100 });
  };
  const section = (key: "revenues" | "costs" | "expenses", label: string, accounts: AccountGroups) => {
    push(key, label, "section", monthly.map(row => row[key]));
    for (const [id, name] of accounts) push(id, name, "detail", monthly.map(row => row.groups.get(id) ?? 0));
  };
  section("revenues", "Ingresos netos", income);
  section("costs", "Costos directos", directCosts);
  push("gross", "Resultado después de costos directos", "result", monthly.map(row => row.gross));
  section("expenses", "Gastos operativos", operatingExpenses);
  push("result", "Resultado operativo", "result", monthly.map(row => row.result));
  const revenue = monthly.reduce((sum, row) => sum + row.revenues, 0);
  const result = monthly.reduce((sum, row) => sum + row.result, 0);
  const margin = (income: number, outcome: number) => income > 0 ? 100 * outcome / income : null;
  rows.push({
    key: "margin", label: "Margen operativo", kind: "margin",
    values: monthly.map(row => margin(row.revenues, row.result)), total: margin(revenue, result),
  });
  return { months: ordered, rows };
}
