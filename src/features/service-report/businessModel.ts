import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { reportChassisKey, TIME_TYPES, type TimeType } from "./model";
import { reportEquipmentFamily, type PreparedOrder } from "./ordersReport";

type ResultGroup = "mo_km" | "externo_otro" | "interno" | "ajustes" | "nomina" | "movilidad" | "otros_costos" | "gastos";
type Account = { grupo: ResultGroup; cuenta: string; descripcion: string | null; impacto: number };
export type LedgerMonth = { mes: string; estado: string; desde: string; hasta: string; cuentas: Account[] };

export async function loadOperatingResult(from: string, to: string, signal: AbortSignal) {
  const { data, error } = await supabase.rpc("servicios_resultado_operativo_v1", { p_desde: from, p_hasta: to }).abortSignal(signal);
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error("El mayor devolvió un resultado inválido.");
  return data as LedgerMonth[];
}

const cents = (amount: number) => Math.round(amount * 100);
export const LEDGER_LINES = {
  external: { label: "Ingresos externos", groups: ["mo_km", "externo_otro"] },
  internal: { label: "Cargos internos", groups: ["interno"] },
  adjustments: { label: "Ajustes de ingresos", groups: ["ajustes"] },
  costs: { label: "Costos y gastos", groups: ["nomina", "movilidad", "otros_costos", "gastos"] },
} satisfies Record<string, { label: string; groups: ResultGroup[] }>;
export type LedgerLine = keyof typeof LEDGER_LINES;

export function ledgerAccounts(month: LedgerMonth, line: LedgerLine) {
  const groups: ResultGroup[] = LEDGER_LINES[line].groups;
  return month.cuentas.filter(row => groups.includes(row.grupo));
}

export function ledgerTotal(month: LedgerMonth) {
  const sum = (line: LedgerLine) => ledgerAccounts(month, line).reduce((total, row) => total + cents(row.impacto), 0) / 100;
  const external = sum("external");
  const internal = sum("internal");
  const adjustments = sum("adjustments");
  const costs = -sum("costs");
  const income = external + internal + adjustments;
  const result = (cents(income) - cents(costs)) / 100;
  return { result, external, internal, adjustments, costs,
    margin: income > 0 ? result / income * 100 : null };
}

export function ledgerCalendarComplete(month: LedgerMonth) {
  const next = new Date(month.mes + "T00:00:00Z");
  next.setUTCMonth(next.getUTCMonth() + 1, 0);
  return month.estado !== "PARCIAL" && month.desde === month.mes && month.hasta === next.toISOString().slice(0, 10);
}

export function operatingComparison(data: LedgerMonth[], year: number) {
  const months = [...data].sort((a, b) => a.mes.localeCompare(b.mes));
  const selectedYear = months.filter(month => month.mes.startsWith(`${year}-`));
  const complete = months.filter(ledgerCalendarComplete);
  const current = selectedYear.filter(ledgerCalendarComplete).at(-1) ?? selectedYear.at(-1);
  const previous = current && ledgerCalendarComplete(current) ? complete.filter(month => month.mes < current.mes).at(-1) : undefined;
  return { current, previous };
}

type ParkEquipment = Pick<Tables<"parque_maquinas">, "id" | "serie" | "anio" | "marca" | "modelo_tipo" | "subgrupo">;
export async function loadActiveEquipment(signal: AbortSignal) {
  const rows: ParkEquipment[] = [];
  const size = 1000;
  let cursor: string | undefined;
  for (;;) {
    const query = supabase.from("parque_maquinas").select("id,serie,anio,marca,modelo_tipo,subgrupo")
      .eq("activo", true).order("id").limit(size).abortSignal(signal);
    const { data, error } = await (cursor ? query.gt("id", cursor) : query);
    if (error) throw error;
    rows.push(...data);
    if (data.length < size) return rows;
    cursor = data[data.length - 1].id;
  }
}

export const EQUIPMENT_AGES = ["0–2 años", "3–5 años", "6–10 años", "11+ años", "Sin año"] as const;
type EquipmentAge = typeof EQUIPMENT_AGES[number];
const ageBand = (year: number | null, asOfYear: number): EquipmentAge => {
  if (!year || year < 1900 || year > asOfYear) return "Sin año";
  const age = asOfYear - year;
  return EQUIPMENT_AGES[age <= 2 ? 0 : age <= 5 ? 1 : age <= 10 ? 2 : 3];
};

const blankHours = () => Object.fromEntries(TIME_TYPES.map(type => [type, 0])) as Record<TimeType, number>;
type DemandCell = { family: string; age: EquipmentAge; machines: number; attended: number; total: number; hours: Record<TimeType, number> };

export function equipmentDemand(park: ParkEquipment[], orders: PreparedOrder[], from: string, to: string, asOfYear: number, brand: string) {
  const byChassis = new Map<string, ParkEquipment | null>();
  for (const machine of park) {
    const chassis = reportChassisKey(machine.serie);
    if (chassis) byChassis.set(chassis, byChassis.has(chassis) ? null : machine);
  }
  const cells = new Map<string, DemandCell>();
  const machineCells = new Map<string, DemandCell>();
  for (const [chassis, machine] of byChassis) {
    if (!machine || (brand !== "all" && machine.marca !== brand)) continue;
    const family = reportEquipmentFamily(machine.modelo_tipo) ?? (machine.subgrupo === "OTRO" ? "Sin familia" : machine.subgrupo + " · sin familia");
    const age = ageBand(machine.anio, asOfYear);
    const key = `${family}|${age}`;
    const cell = cells.get(key) ?? { family, age, machines: 0, attended: 0, total: 0, hours: blankHours() };
    cell.machines++;
    cells.set(key, cell);
    machineCells.set(chassis, cell);
  }
  const attended = new Set<string>();
  const sourceOrders: { order: PreparedOrder; family: string; age: EquipmentAge; hours: Record<TimeType, number>; total: number }[] = [];
  for (const order of orders) {
    if (!order.closed || order.closed < from || order.closed > to || !order.eligibleService) continue;
    const cell = machineCells.get(order.chassis);
    if (!cell) continue;
    if (!attended.has(order.chassis)) cell.attended++;
    attended.add(order.chassis);
    const recorded = blankHours();
    let total = 0;
    for (const type of TIME_TYPES) {
      const hours = Math.max(0, order.hours[type]);
      recorded[type] = hours;
      cell.hours[type] += hours;
      total += hours;
    }
    cell.total += total;
    if (total > 0) sourceOrders.push({ order, family: cell.family, age: cell.age, hours: recorded, total });
  }
  const families = new Map<string, { name: string; machines: number; total: number; cells: DemandCell[] }>();
  for (const cell of cells.values()) {
    const row = families.get(cell.family) ?? { name: cell.family, machines: 0, total: 0, cells: [] };
    row.cells.push(cell);
    row.machines += cell.machines;
    row.total += cell.total;
    families.set(row.name, row);
  }
  return { rows: [...families.values()].sort((a, b) => b.total - a.total || b.machines - a.machines || a.name.localeCompare(b.name)), sourceOrders,
    brands: [...new Set(park.map(row => row.marca))].sort() };
}

export function demandByAge(demand: ReturnType<typeof equipmentDemand>, family: string) {
  const cells = demand.rows.filter(row => family === "all" || row.name === family).flatMap(row => row.cells);
  return EQUIPMENT_AGES.map(age => {
    const hours = blankHours();
    let machines = 0;
    let attended = 0;
    let total = 0;
    for (const cell of cells) {
      if (cell.age !== age) continue;
      machines += cell.machines;
      attended += cell.attended;
      total += cell.total;
      for (const type of TIME_TYPES) hours[type] += cell.hours[type];
    }
    return { age, machines, attended, total, hours };
  });
}
