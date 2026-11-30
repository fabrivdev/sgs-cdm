import { supabase } from "@/integrations/supabase/client";
import type { Json, Tables } from "@/integrations/supabase/types";
import { canonicalSituacion, canonicalTipoTiempo, marcaDesdeOS } from "@/features/service-orders/useOperationsModel";
import { resolveDashboardServiceOrderBranch } from "@/lib/serviceOrderBranch";
import { normalizeTechnicianName } from "@/lib/technicianMatching";
import { MONTHS, TIME_TYPES, type TimeType, yearWindow } from "./model";

const branches = {
  canonical_branch: "canonical_branch",
  source_branch_code: "source_branch_code",
  source_branch: "source_branch",
  branch: "branch",
  branch_code: "branch_code",
  sucursal: "Sucursal",
  sucursal_upper: "SUCURSAL",
  FILIAL: "FILIAL",
  filial: "Filial",
  loja: "Loja",
} as const;
const branchColumns = Object.entries(branches).map(([alias, key]) => alias + ":raw_data->" + key);
const columns = "os_numero,fecha_abierta_os,fecha_cierre_os,situacion_os,marca,cliente_nombre,responsable,tipo_tiempo,servicios_cantidad,km_cantidad";
const reportColumns = [
  columns, ...branchColumns, 'dolphinBranch:raw_data->>"Cod. Sucursal"',
  "job:trabajos!ordenes_servicio_importadas_trabajo_id_fkey(sucursal)",
  "totales:raw_data->totales_por_tipo", "principales:raw_data->tecnicos_responsables",
].join(",");
type OrderTable = Tables<"ordenes_servicio_importadas">;
export type OrderReportRow = Pick<OrderTable,
  "os_numero" | "fecha_abierta_os" | "fecha_cierre_os" | "situacion_os" | "marca" | "cliente_nombre" |
  "responsable" | "tipo_tiempo" | "servicios_cantidad" | "km_cantidad"> &
  Partial<Record<keyof typeof branches | "totales" | "principales", Json>> & {
    dolphinBranch?: string | null;
    job?: { sucursal: string | null } | null;
  };

const dolphinBranchCodes: Record<string, string> = {
  "2": "Katuete", "4": "Misiones", "5": "Loma Plata", "7": "Santa Rosa",
};

export async function loadOrdersReport(to: string, signal: AbortSignal) {
  const upper = new Date(to + "T00:00:00Z");
  upper.setUTCDate(upper.getUTCDate() + 1);
  const end = upper.toISOString().slice(0, 10);
  const result: OrderReportRow[] = [];
  const page = 1000;
  let cursor: string | null = null;
  for (;;) {
    signal.throwIfAborted();
    const request = supabase.from("ordenes_servicio_importadas")
      .select(reportColumns)
      .or("fecha_abierta_os.lt." + end + ",and(fecha_abierta_os.is.null,fecha_cierre_os.lt." + end + ")")
      .order("os_numero").limit(page).abortSignal(signal);
    const { data, error } = await (cursor === null ? request : request.gt("os_numero", cursor))
      .overrideTypes<OrderReportRow[], { merge: false }>();
    if (error) throw error;
    result.push(...data);
    if (data.length < page) return result;
    cursor = data[data.length - 1].os_numero;
  }
}

const datePart = (value: string | null) => value?.slice(0, 10) ?? null;
const age = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / 86_400_000;
const number = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;
const emptyHours = () => Object.fromEntries(TIME_TYPES.map(type => [type, 0])) as Record<TimeType, number>;
const asObject = (value: Json | undefined) => value && typeof value === "object" && !Array.isArray(value) ? value : {};
export const AGE_BANDS = [
  { label: "0–7 d", min: 0, max: 7 },
  { label: "8–30 d", min: 8, max: 30 },
  { label: "31–60 d", min: 31, max: 60 },
  { label: "61–90 d", min: 61, max: 90 },
  { label: "91+ d", min: 91, max: Infinity },
];

function resolveOrderBranch(row: OrderReportRow) {
  const rawData = Object.fromEntries(Object.entries(branches).map(([alias, key]) => [key, row[alias as keyof typeof branches]]));
  const sourceBranch = resolveDashboardServiceOrderBranch({ jobBranch: row.job?.sucursal, rawData, orderNumber: row.os_numero });
  // El campo Cod. Sucursal de Dolphin tiene su propio catálogo. CENTRAL no identifica una sede operativa.
  const dolphinBranch = dolphinBranchCodes[String(row.dolphinBranch ?? "").trim().replace(/^0+/, "")];
  return sourceBranch ?? dolphinBranch
    ?? resolveDashboardServiceOrderBranch({ clientName: row.cliente_nombre }) ?? "Sin sucursal";
}

export function prepareOrderReportRows(rows: OrderReportRow[]) {
  return rows.map(row => {
    const opened = datePart(row.fecha_abierta_os);
    const status = canonicalSituacion(row.situacion_os);
    const close = datePart(row.fecha_cierre_os);
    const closed = status === "Cerrada" && close && (!opened || close >= opened) ? close : null;
    const branch = resolveOrderBranch(row);
    const technicians = Array.isArray(row.principales)
      ? row.principales.flatMap(value => typeof value === "string" ? [normalizeTechnicianName(value)] : []).filter(Boolean)
      : [];
    const principal = normalizeTechnicianName(row.responsable);
    const hours = emptyHours();
    const items = Object.entries(asObject(row.totales));
    for (const [label, totals] of items.length ? items : [[row.tipo_tiempo, { horas: row.servicios_cantidad }]] as const) {
      const candidate = canonicalTipoTiempo(label);
      const type = TIME_TYPES.find(type => type === candidate) ?? "Sin tipo";
      hours[type] += number(asObject(totals).horas);
    }
    return {
      id: row.os_numero, opened, closed, status, branch, brand: marcaDesdeOS(row.marca),
      technicians: [...new Set(technicians.length ? technicians : principal ? [principal] : [])],
      hours, totalHours: Object.values(hours).reduce((a, b) => a + b, 0), km: number(row.km_cantidad),
    };
  });
}

export type PreparedOrder = ReturnType<typeof prepareOrderReportRows>[number];
export const CLOSURE_WINDOWS = [7, 30, 90] as const;
const within = (day: string | null, from: string, to: string) => day !== null && day >= from && day <= to;
const belongsToYear = (day: string | null, year: number) => day?.startsWith(String(year) + "-") ?? false;

function priorKnownOpen(row: PreparedOrder, to: string) {
  return row.opened !== null && row.opened <= to
    && (row.status === "Abierta" || (row.closed !== null && row.closed > to));
}

function median(sortedDays: number[]) {
  if (!sortedDays.length) return null;
  const middle = Math.floor(sortedDays.length / 2);
  return sortedDays.length % 2 ? sortedDays[middle] : (sortedDays[middle - 1] + sortedDays[middle]) / 2;
}

function p90(sortedDays: number[]) {
  return sortedDays[Math.ceil(sortedDays.length * 0.9) - 1] ?? null;
}

function rankTechnicians(admissions: PreparedOrder[], previous: PreparedOrder[], cutoff: string) {
  function byTechnician(orders: PreparedOrder[]) {
    const groups = new Map<string, Map<string, PreparedOrder>>();
    for (const order of orders) {
      if (order.status === "Anulada" || order.status === "Cancelada") continue;
      for (const name of order.technicians) {
        const group = groups.get(name) ?? new Map<string, PreparedOrder>();
        group.set(order.id, order);
        groups.set(name, group);
      }
    }
    return groups;
  }
  const previousGroups = byTechnician(previous);
  return [...byTechnician(admissions)].map(([name, group]) => {
    const closedDays: number[] = [];
    let pending = 0;
    for (const row of group.values()) {
      if (row.opened && row.closed && row.closed <= cutoff) closedDays.push(age(row.opened, row.closed));
      else if (priorKnownOpen(row, cutoff)) pending++;
    }
    return { name, opened: group.size, closed: closedDays.length, pending,
      previous: previousGroups.get(name)?.size ?? 0, median: median(closedDays.sort((a, b) => a - b)) };
  }).sort((a, b) => b.opened - a.opened || b.closed - a.closed || a.name.localeCompare(b.name, "es"));
}

export function summarizeOrdersReport(rows: PreparedOrder[], year: number, month: number, cutoffDay?: number) {
  const { from, to } = yearWindow(year, month, cutoffDay);
  const previous = yearWindow(year - 1, month, cutoffDay);
  const admissions = rows.filter(row => within(row.opened, from, to));
  const closures = rows.filter(row => within(row.closed, from, to));
  const pending = rows.filter(row => priorKnownOpen(row, to))
    .map(row => ({ ...row, days: age(row.opened!, to) })).sort((a, b) => b.days - a.days || a.id.localeCompare(b.id));
  const previousAdmissions = rows.filter(row => within(row.opened, previous.from, previous.to));
  const previousClosures = rows.filter(row => within(row.closed, previous.from, previous.to));
  const previousObserved = rows.some(row => belongsToYear(row.opened, year - 1));
  const previousClosuresObserved = rows.some(row => belongsToYear(row.closed, year - 1));
  const undatedClosures = admissions.filter(row => row.status === "Cerrada" && row.closed === null).length;
  const months = MONTHS.slice(0, month).map((name, index) => {
    const key = "-" + String(index + 1).padStart(2, "0");
    const opened = admissions.filter(row => row.opened?.slice(4, 7) === key);
    const closed = closures.filter(row => row.closed?.slice(4, 7) === key);
    const hours = emptyHours();
    for (const row of closed) for (const type of TIME_TYPES) hours[type] += row.hours[type];
    const cohort = CLOSURE_WINDOWS.map(days => {
      const eligible = opened.filter(row => (row.closed !== null || row.status === "Abierta") && age(row.opened!, to) >= days);
      const resolved = eligible.filter(row => row.closed !== null && age(row.opened!, row.closed) <= days);
      return { count: eligible.length, resolved, percent: eligible.length ? resolved.length / eligible.length * 100 : null };
    });
    return { name, opened, closed, hours, cohort,
      previousOpened: previousAdmissions.filter(row => row.opened?.slice(4, 7) === key).length };
  });
  const branchNames = new Set([...admissions, ...closures, ...pending].map(row => row.branch));
  const byBranch = Array.from(branchNames, name => {
    const branchClosures = closures.filter(row => row.branch === name);
    const days = branchClosures.flatMap(row => row.opened && row.closed ? [age(row.opened, row.closed)] : []).sort((a, b) => a - b);
    return {
      name, opened: admissions.filter(row => row.branch === name).length,
      closed: branchClosures.length, dated: days.length,
      median: median(days), p90: p90(days),
      closureBands: AGE_BANDS.map(band => days.filter(value => value >= band.min && value <= band.max).length),
    };
  }).sort((a, b) => b.closed - a.closed || b.opened - a.opened || a.name.localeCompare(b.name));
  const resolutionDays = closures.flatMap(row => row.opened && row.closed ? [age(row.opened, row.closed)] : []).sort((a, b) => a - b);
  const historicalYears = Array.from({ length: 6 }, (_, index) => year - 5 + index)
    .filter(target => rows.some(row => belongsToYear(row.opened, target) || belongsToYear(row.closed, target)));
  const history = historicalYears.map(target => {
    const window = yearWindow(target, month, cutoffDay);
    return {
      year: target,
      opened: rows.some(row => belongsToYear(row.opened, target))
        ? rows.filter(row => within(row.opened, window.from, window.to)).length : null,
      closed: rows.some(row => belongsToYear(row.closed, target))
        ? rows.filter(row => within(row.closed, window.from, window.to)).length : null,
    };
  });
  const hoursByType = emptyHours();
  for (const row of closures) for (const type of TIME_TYPES) hoursByType[type] += Math.max(0, row.hours[type]);
  return { admissions, closures, pending, previousAdmissions, previousClosures, previousObserved, previousClosuresObserved, undatedClosures,
    median: median(resolutionDays), p90: p90(resolutionDays), dated: resolutionDays.length,
    recordedHours: closures.reduce((sum, row) => sum + row.totalHours, 0),
    recordedKm: closures.reduce((sum, row) => sum + row.km, 0), withHours: closures.filter(row => row.totalHours > 0).length,
    months, byBranch, history, hoursByType, technicians: rankTechnicians(admissions, previousAdmissions, to) };
}
