import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { reportChassisKey, TIME_TYPES, type TimeType } from "./model";
import { reportEquipmentFamily, type PreparedOrder } from "./ordersReport";

export const RESULT_GROUPS = {
  mo_km: "MO y KM externos",
  externo_otro: "Otros ingresos externos",
  interno: "Cargos internos",
  ajustes: "Ajustes de ingresos",
  nomina: "Nómina técnica",
  movilidad: "Rodados y viajes",
  otros_costos: "Otros costos directos",
  gastos: "Gastos operativos",
};
type ResultGroup = keyof typeof RESULT_GROUPS;
type Account = { grupo: ResultGroup; cuenta: string; descripcion: string | null; impacto: number };
export type LedgerMonth = { mes: string; estado: string; desde: string; hasta: string; cuentas: Account[] };

export async function loadOperatingResult(from: string, to: string, signal: AbortSignal) {
  const { data, error } = await supabase.rpc("servicios_resultado_operativo_v1", { p_desde: from, p_hasta: to }).abortSignal(signal);
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error("El mayor devolvió un resultado inválido.");
  return data as LedgerMonth[];
}

const cents = (amount: number) => Math.round(amount * 100);
export function ledgerTotal(month: LedgerMonth) {
  const sum = (groups: ResultGroup[]) => month.cuentas.reduce((total, row) => total + (groups.includes(row.grupo) ? cents(row.impacto) : 0), 0) / 100;
  const external = sum(["mo_km", "externo_otro"]);
  const internal = sum(["interno"]);
  const adjustments = sum(["ajustes"]);
  const costs = -sum(["nomina", "movilidad", "otros_costos", "gastos"]);
  const income = external + internal + adjustments;
  const result = (cents(income) - cents(costs)) / 100;
  return { result, external, externalAfterCosts: (cents(external) - cents(costs)) / 100,
    margin: income > 0 ? result / income * 100 : null, costCoverage: costs > 0 ? external / costs * 100 : null };
}

export function ledgerCalendarComplete(month: LedgerMonth) {
  const next = new Date(month.mes + "T00:00:00Z");
  next.setUTCMonth(next.getUTCMonth() + 1, 0);
  return month.estado !== "PARCIAL" && month.desde === month.mes && month.hasta === next.toISOString().slice(0, 10);
}

export function operatingBridge(base: LedgerMonth, current: LedgerMonth) {
  let total = cents(ledgerTotal(base).result);
  return (Object.keys(RESULT_GROUPS) as ResultGroup[]).map(group => {
    const accounts = new Map<string, { code: string; description: string | null; base: number; current: number }>();
    for (const [period, month] of [["base", base], ["current", current]] as const) {
      for (const row of month.cuentas) {
        if (row.grupo !== group) continue;
        const account = accounts.get(row.cuenta) ?? { code: row.cuenta, description: row.descripcion, base: 0, current: 0 };
        account[period] += cents(row.impacto);
        if (row.descripcion) account.description = row.descripcion;
        accounts.set(row.cuenta, account);
      }
    }
    const details = [...accounts.values()].map(row => ({ ...row, change: (row.current - row.base) / 100 }))
      .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
    const delta = [...accounts.values()].reduce((net, row) => net + row.current - row.base, 0);
    const from = total;
    total += delta;
    return { group, name: RESULT_GROUPS[group], from: from / 100, to: total / 100, delta: delta / 100, details };
  });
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
type DemandCell = { family: string; age: EquipmentAge; machines: number; attended: number; withHours: number; total: number; hours: Record<TimeType, number> };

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
    const cell = cells.get(key) ?? { family, age, machines: 0, attended: 0, withHours: 0, total: 0, hours: blankHours() };
    cell.machines++;
    cells.set(key, cell);
    machineCells.set(chassis, cell);
  }
  const attended = new Set<string>();
  const withHours = new Set<string>();
  let closed = 0;
  for (const order of orders) {
    if (!order.closed || order.closed < from || order.closed > to || !order.eligibleService) continue;
    closed++;
    const cell = machineCells.get(order.chassis);
    if (!cell) continue;
    if (!attended.has(order.chassis)) cell.attended++;
    attended.add(order.chassis);
    if (TIME_TYPES.some(type => order.hours[type] > 0) && !withHours.has(order.chassis)) {
      cell.withHours++;
      withHours.add(order.chassis);
    }
    for (const type of TIME_TYPES) {
      const hours = Math.max(0, order.hours[type]);
      cell.hours[type] += hours;
      cell.total += hours;
    }
  }
  const families = new Map<string, { name: string; machines: number; total: number; cells: DemandCell[] }>();
  for (const cell of cells.values()) {
    const row = families.get(cell.family) ?? { name: cell.family, machines: 0, total: 0, cells: [] };
    row.cells.push(cell);
    row.machines += cell.machines;
    row.total += cell.total;
    families.set(row.name, row);
  }
  return { rows: [...families.values()].sort((a, b) => b.total - a.total || b.machines - a.machines || a.name.localeCompare(b.name)),
    machines: machineCells.size, attended: attended.size, closed,
    brands: [...new Set(park.map(row => row.marca))].sort(),
    excluded: park.filter(row => (brand === "all" || row.marca === brand) && !byChassis.get(reportChassisKey(row.serie))).length };
}
