import { supabase } from "@/integrations/supabase/client";
import type { Json, Tables } from "@/integrations/supabase/types";
import { canonicalSituacion, canonicalTipoTiempo, marcaDesdeOS } from "@/features/service-orders/useOperationsModel";
import { resolveDashboardServiceOrderBranch } from "@/lib/serviceOrderBranch";
import { canonicalClientName } from "@/lib/clientIdentity";
import { SUCURSALES } from "@/lib/constants";
import { importedOrderModel } from "@/features/service-orders/orderMetrics";
import { customerKey, MONTHS, normalizeReportCustomerName, reportChassisKey, TIME_TYPES, type TimeType, yearWindow } from "./model";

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
const columns = "os_numero,fecha_abierta_os,fecha_cierre_os,situacion_os,marca,cliente_nombre,nro_chasis,problema,tipo_tiempo,servicios_cantidad";
const reportColumns = [
  columns, ...branchColumns, 'dolphinBranch:raw_data->>"Cod. Sucursal"',
  "job:trabajos!ordenes_servicio_importadas_trabajo_id_fkey(sucursal)",
  "totales:raw_data->totales_por_tipo", "owner:raw_data->>Nombre", "payer:raw_data->>CLIFAC",
  "canonical_model:raw_data->>canonical_model", "MODELO:raw_data->>MODELO",
  "legacy_model:raw_data->>Modelo", "lower_model:raw_data->>modelo",
  "canonical_group:raw_data->>canonical_group", "observation:raw_data->>canonical_order_observation",
].join(",");
type OrderTable = Tables<"ordenes_servicio_importadas">;
export type OrderReportRow = Pick<OrderTable,
  "os_numero" | "fecha_abierta_os" | "fecha_cierre_os" | "situacion_os" | "marca" | "cliente_nombre" |
  "nro_chasis" | "problema" | "tipo_tiempo" | "servicios_cantidad"> &
  Partial<Record<keyof typeof branches | "totales", Json>> & {
    owner?: string | null;
    payer?: string | null;
    canonical_model?: string | null;
    MODELO?: string | null;
    legacy_model?: string | null;
    lower_model?: string | null;
    canonical_group?: string | null;
    observation?: string | null;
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
  { label: "0–15 d", min: 0, max: 15 },
  { label: "16–30 d", min: 16, max: 30 },
  { label: "31–60 d", min: 31, max: 60 },
  { label: "61–90 d", min: 61, max: 90 },
  { label: "91+ d", min: 91, max: Infinity },
];
const familyPattern = /\b(LEXION|TRION|TUCANO|AVERO|DOMINATOR|JAGUAR|AXION|ARION|XERION|MAESTRO|DAKAR|LEEB|AVATAR|PRONTO|SPRINTER|PARTNER|JOKER|TIGER|CULTRO|TERRANO|FOCUS|CONVIO|MAXFLEX|VARIO|ORBIS|STEIGER|EVO)\b/;
const preparation = /\b(?:PRE[\s-]*ENTREGA|ENTREGA\s+TECNICA|PUESTA\s+(?:EN\s+MARCHA|A\s+PUNTO))\b/;
const normalize = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toUpperCase();

function equipmentFamily(row: OrderReportRow) {
  const model = importedOrderModel({ canonical_model: row.canonical_model, MODELO: row.MODELO, Modelo: row.legacy_model, modelo: row.lower_model });
  const family = normalize(model ?? "").match(familyPattern)?.[1];
  if (family) return family;
  const group = normalize(row.canonical_group ?? "").replace(/^[A-Z]{2}\s*-\s*/, "").trim();
  return /^[A-Z][A-Z ]{3,30}$/.test(group) && !/^(OTROS?|NINGUNO|SIN )/.test(group) ? group + " · sin familia" : null;
}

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
    const owner = canonicalClientName(row.owner?.trim() || (row.payer?.trim() ? null : row.cliente_nombre));
    const hours = emptyHours();
    const items = Object.entries(asObject(row.totales));
    for (const [label, totals] of items.length ? items : [[row.tipo_tiempo, { horas: row.servicios_cantidad }]] as const) {
      const candidate = canonicalTipoTiempo(label);
      const type = TIME_TYPES.find(type => type === candidate) ?? "Sin tipo";
      hours[type] += number(asObject(totals).horas);
    }
    return {
      id: row.os_numero, opened, closed, status, branch, brand: marcaDesdeOS(row.marca),
      chassis: reportChassisKey(row.nro_chasis), family: equipmentFamily(row),
      customer: customerKey(normalizeReportCustomerName(owner)), customerName: owner,
      eligibleService: !preparation.test(normalize(row.observation || row.problema || "")),
      hours, totalHours: Object.values(hours).reduce((a, b) => a + b, 0),
    };
  });
}

export type PreparedOrder = ReturnType<typeof prepareOrderReportRows>[number];
export type HoursDate = "opened" | "closed";

export function summarizeOrderHours(rows: PreparedOrder[], month: number, date: HoursDate) {
  const hoursByType = emptyHours();
  const months = MONTHS.slice(0, month).map(name => ({ name, hours: emptyHours() }));
  for (const row of rows) {
    const monthIndex = Number(row[date]?.slice(5, 7)) - 1;
    const bucket = months[monthIndex];
    if (!bucket) continue;
    for (const type of TIME_TYPES) {
      bucket.hours[type] += row.hours[type];
      hoursByType[type] += Math.max(0, row.hours[type]);
    }
  }
  return { hoursByType, months };
}

const RETURN_DAYS = 90;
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

const activeOrder = (row: PreparedOrder) => row.status !== "Anulada" && row.status !== "Cancelada";

function equipmentReturns(closures: PreparedOrder[], allRows: PreparedOrder[], to: string) {
  const visits = new Map<string, PreparedOrder[]>();
  let latestEvent = "";
  for (const row of allRows) {
    for (const date of [row.opened, row.closed]) if (date && date <= to && date > latestEvent) latestEvent = date;
    if (!row.chassis || !row.opened || row.opened > to || !row.eligibleService || !activeOrder(row)) continue;
    const group = visits.get(row.chassis) ?? [];
    group.push(row);
    visits.set(row.chassis, group);
  }
  const firstClosed = new Map<string, PreparedOrder>();
  for (const row of closures) {
    if (!row.chassis || !row.eligibleService || !row.closed) continue;
    const prior = firstClosed.get(row.chassis);
    if (!prior || row.closed < prior.closed! || (row.closed === prior.closed && row.id < prior.id)) firstClosed.set(row.chassis, row);
  }
  const byFamily = new Map<string, { name: string; total: number; returned: number; orders: Map<string, PreparedOrder> }>();
  for (const row of firstClosed.values()) {
    const closed = row.closed!;
    if (!latestEvent || age(closed, latestEvent) < RETURN_DAYS) continue;
    const machineVisits = visits.get(row.chassis) ?? [];
    const identifiedFamilies = new Set(machineVisits.flatMap(visit =>
      visit.family && !visit.family.endsWith(" · sin familia") ? [visit.family] : []));
    const name = row.family && !row.family.endsWith(" · sin familia") ? row.family
      : identifiedFamilies.size === 1 ? [...identifiedFamilies][0] : row.family ?? "Sin familia identificada";
    const group = byFamily.get(name) ?? { name, total: 0, returned: 0, orders: new Map<string, PreparedOrder>() };
    group.total++;
    const returns = machineVisits.filter(visit =>
      visit.id !== row.id && visit.opened! > closed && age(closed, visit.opened!) <= RETURN_DAYS);
    if (returns.length) group.returned++;
    for (const visit of returns) group.orders.set(visit.id, visit);
    byFamily.set(name, group);
  }
  return [...byFamily.values()].map(({ orders, ...row }) => ({ ...row, share: row.returned / row.total * 100, orders: [...orders.values()] }))
    .sort((a, b) => b.returned - a.returned || b.total - a.total || a.name.localeCompare(b.name, "es"));
}

function customerConcentration(closures: PreparedOrder[]) {
  const clients = new Map<string, { name: string; hours: number; machines: number; orders: PreparedOrder[] }>();
  const owners = new Map<string, { date: string; clients: Set<string> }>();
  const attributed = closures.filter(row => row.chassis && row.customer && row.closed !== null);
  for (const row of attributed) {
    const closed = row.closed!;
    const owner = owners.get(row.chassis);
    if (!owner || owner.date < closed) owners.set(row.chassis, { date: closed, clients: new Set([row.customer]) });
    else if (owner.date === closed) owner.clients.add(row.customer);
  }
  const counted = new Set<string>();
  for (const row of attributed) {
    const owner = owners.get(row.chassis)!;
    if (owner.clients.size !== 1) continue;
    const client = clients.get(row.customer) ?? { name: row.customerName, hours: 0, machines: 0, orders: [] };
    client.orders.push(row);
    client.hours += Math.max(0, row.totalHours);
    if (owner.clients.has(row.customer) && !counted.has(row.chassis)) {
      client.machines++;
      counted.add(row.chassis);
    }
    clients.set(row.customer, client);
  }
  const totalHours = [...clients.values()].reduce((sum, client) => sum + client.hours, 0);
  const totalMachines = [...clients.values()].reduce((sum, client) => sum + client.machines, 0);
  if (!totalHours || !totalMachines) return { top: [], others: null };
  const top = [...clients.entries()].map(([key, client]) => ({ key, ...client })).filter(row => row.hours > 0)
    .sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name, "es")).slice(0, 8);
  const otherHours = totalHours - top.reduce((sum, row) => sum + row.hours, 0);
  const otherMachines = totalMachines - top.reduce((sum, row) => sum + row.machines, 0);
  const topKeys = new Set(top.map(row => row.key));
  return {
    top: top.map(row => ({ ...row, hoursShare: row.hours / totalHours * 100, machineShare: row.machines / totalMachines * 100 })),
    others: clients.size > top.length ? {
      hoursShare: Math.max(0, otherHours) / totalHours * 100,
      machineShare: otherMachines / totalMachines * 100,
      orders: [...clients.entries()].flatMap(([key, client]) => topKeys.has(key) ? [] : client.orders),
    } : null,
  };
}

export function summarizeOrdersReport(rows: PreparedOrder[], year: number, month: number, cutoffDay?: number, allRows = rows) {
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
  const activeAdmissions = admissions.filter(activeOrder);
  const closedAdmissions = activeAdmissions.filter(row => row.closed !== null && row.closed <= to).length;
  const pendingAdmissions = activeAdmissions.filter(row => priorKnownOpen(row, to)).length;
  // A historical backlog is usable only when recorded terminal orders can be placed before or after the cutoff.
  const previousBacklog = previousObserved && previousClosuresObserved
    && !rows.some(row => row.opened && row.opened <= previous.to && ["Cerrada", "Facturada"].includes(row.status) && !row.closed)
    ? rows.filter(row => priorKnownOpen(row, previous.to)).length : null;
  const workload = summarizeOrderHours(closures, month, "closed");
  const months = MONTHS.slice(0, month).map((name, index) => {
    const key = "-" + String(index + 1).padStart(2, "0");
    const opened = admissions.filter(row => row.opened?.slice(4, 7) === key);
    const closed = closures.filter(row => row.closed?.slice(4, 7) === key);
    return { name, opened, closed, hours: workload.months[index].hours,
      previousOpened: previousAdmissions.filter(row => row.opened?.slice(4, 7) === key).length };
  });
  const branchNames = new Set([...SUCURSALES, ...[...admissions, ...closures].map(row => row.branch)]);
  const byBranch = Array.from(branchNames, name => {
    const branchClosures = closures.filter(row => row.branch === name);
    const dated = branchClosures.flatMap(order => order.opened && order.closed ? [{ order, days: age(order.opened, order.closed) }] : []);
    const closureOrders = AGE_BANDS.map(band => dated.filter(row => row.days >= band.min && row.days <= band.max).map(row => row.order));
    const opened = admissions.filter(row => row.branch === name && activeOrder(row));
    const closedAtCutoff = opened.filter(row => row.closed !== null && row.closed <= to).length;
    return {
      name, opened: opened.length, closedAtCutoff, dated: dated.length,
      closureShare: opened.length ? closedAtCutoff / opened.length * 100 : null,
      closureBands: closureOrders.map(orders => orders.length), closureOrders,
    };
  });
  const resolutionDays = closures.flatMap(row => row.opened && row.closed ? [age(row.opened, row.closed)] : []).sort((a, b) => a - b);
  const previousResolutionDays = previousClosures.flatMap(row => row.opened && row.closed ? [age(row.opened, row.closed)] : []).sort((a, b) => a - b);
  const closedShare = activeAdmissions.length ? closedAdmissions / activeAdmissions.length * 100 : null;
  const pendingShare = activeAdmissions.length ? pendingAdmissions / activeAdmissions.length * 100 : null;
  const durationBands = AGE_BANDS.map((_, index) => byBranch.reduce((sum, branch) => sum + branch.closureBands[index], 0));
  return { admissions, closures, pending, previousAdmissions, previousClosures, previousObserved, previousClosuresObserved,
    closedShare, pendingShare, previousBacklog, durationBands, previousMedian: median(previousResolutionDays),
    median: median(resolutionDays), p90: p90(resolutionDays), dated: resolutionDays.length,
    months, byBranch, hoursByType: workload.hoursByType, returns: equipmentReturns(closures, allRows, to), customers: customerConcentration(closures) };
}
