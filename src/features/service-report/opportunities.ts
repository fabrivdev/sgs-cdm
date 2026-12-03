import { supabase } from "@/integrations/supabase/client";
import { canonicalMachineSubgroup, machineSubgroupLabel } from "@/lib/machineModels";
import type { UnifiedCoverage } from "@/lib/unifiedCoverage";
import { reportChassisKey } from "./model";

export type ParkRow = { id: string; cliente_id: string | null; serie: string; subgrupo?: string | null;
  subgrupo_personalizado?: string | null; clientes?: { sucursal: string | null; nombre?: string } | null };
const unconfirmedType = "Sin tipo confirmado";
const equipmentLabels = {
  TRACTORES: "Tractores", COSECHADORAS: "Cosechadoras", SEMBRADORAS: "Sembradoras",
  PULVERIZADORAS: "Pulverizadoras", PICADORAS: "Picadoras",
  "PLATAFORMAS/CABEZALES": "Plataformas y cabezales", SUELO: "Implementos de suelo",
} as const;

function opportunityEquipmentLabel(row: ParkRow) {
  const label = machineSubgroupLabel(row.subgrupo, row.subgrupo_personalizado);
  const type = canonicalMachineSubgroup(label);
  if (type !== "OTRO") return equipmentLabels[type];
  if (label === "OTRO") return unconfirmedType;
  return label.charAt(0) + label.slice(1).toLocaleLowerCase("es");
}

export async function loadOpportunityPark(signal: AbortSignal) {
  const rows: ParkRow[] = [];
  let cursor: string | undefined;
  const size = 1000;
  for (;;) {
    const query = supabase.from("parque_maquinas").select("id,cliente_id,serie,subgrupo,subgrupo_personalizado,clientes!parque_maquinas_cliente_id_fkey(sucursal,nombre)")
      .eq("activo", true).order("id").limit(size).abortSignal(signal);
    const { data, error } = await (cursor ? query.gt("id", cursor) : query);
    if (error) throw error;
    rows.push(...data);
    if (data.length < size) return rows;
    cursor = data[data.length - 1].id;
  }
}

function opportunityMachines(park: ParkRow[]) {
  const byChassis = new Map<string, { owner: string; type: string } | null>();
  for (const row of park) {
    const chassis = reportChassisKey(row.serie);
    if (!chassis) continue;
    const type = opportunityEquipmentLabel(row);
    const existing = byChassis.get(chassis);
    if (existing === undefined) byChassis.set(chassis, row.cliente_id ? { owner: row.cliente_id, type } : null);
    else if (existing && existing.owner !== row.cliente_id) byChassis.set(chassis, null);
    else if (existing && existing.type !== type) existing.type = unconfirmedType;
  }
  return [...byChassis.entries()].flatMap(([chassis, machine]) => machine ? [{ chassis, ...machine }] : []);
}

export function opportunityParkSize(park: ParkRow[]) {
  const machines = new Map<string, number>();
  for (const { owner } of opportunityMachines(park)) {
    machines.set(owner, (machines.get(owner) ?? 0) + 1);
  }
  return machines;
}

export function coverageOrderNumbers(services: UnifiedCoverage["services"]) {
  return [...new Set(services.map(([, , evidenceId, evidence]) => {
    if (evidence !== "jornada") return evidenceId;
    const separator = evidenceId.lastIndexOf(":");
    return separator > 0 ? evidenceId.slice(0, separator) : "";
  }))];
}

export async function loadServicedChassis(orderNumbers: string[], signal: AbortSignal) {
  if (orderNumbers.includes("")) throw new Error("Referencia de orden inválida.");
  const serviced = new Set<string>();
  const batchSize = 100;
  for (let index = 0; index < orderNumbers.length; index += batchSize) {
    const batch = orderNumbers.slice(index, index + batchSize);
    const { data, error } = await supabase.from("ordenes_servicio_importadas").select("os_numero,nro_chasis")
      .in("os_numero", batch).abortSignal(signal);
    if (error) throw error;
    if (new Set(data.map(row => row.os_numero)).size !== batch.length) {
      throw new Error("No se pudieron comprobar los chasis de las órdenes atendidas.");
    }
    for (const row of data) serviced.add(reportChassisKey(row.nro_chasis));
  }
  return serviced;
}

export function parkEquipmentCoverage(coverage: UnifiedCoverage, equipment: ParkRow[], serviced: ReadonlySet<string>) {
  const owners = new Set(coverage.owners);
  const uncertain = new Set(coverage.uncertainOwners);
  const byType = new Map<string, { label: string; machines: number; open: number }>();
  for (const { owner, type, chassis } of opportunityMachines(equipment)) {
    if (!owners.has(owner) || uncertain.has(owner)) continue;
    const row = byType.get(type) ?? { label: type, machines: 0, open: 0 };
    row.machines++;
    if (!serviced.has(chassis)) row.open++;
    byType.set(type, row);
  }
  return [...byType.values()].sort((a, b) => b.open - a.open || b.machines - a.machines || a.label.localeCompare(b.label, "es"));
}

function periodActivity(coverage: UnifiedCoverage) {
  return { owners: new Set(coverage.owners), service: new Set(coverage.services.map(([id]) => id)), uncertain: new Set(coverage.uncertainOwners) };
}

export async function loadOpportunityHistory(from: string, signal: AbortSignal) {
  const { data, error } = await supabase.rpc("servicios_continuidad_ultima_atencion_v1" as never,
    { p_inicio_actual: from } as never).abortSignal(signal);
  if (error) throw error;
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Historial de atención inválido.");
  const history = new Map<string, string>();
  for (const [id, date] of Object.entries(data)) {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date >= from) {
      throw new Error("Fecha inválida en el historial de atención.");
    }
    history.set(id, date);
  }
  return history;
}

export function customerTransitions(current: UnifiedCoverage, previous: UnifiedCoverage, park: ReadonlyMap<string, number>,
  history?: ReadonlyMap<string, string>) {
  const now = periodActivity(current);
  const old = periodActivity(previous);
  let stayed = 0;
  let gained = 0;
  let lost = 0;
  let neither = 0;
  const gains = history ? { first: 0, recovered: 0, latePrevious: 0 } : undefined;
  for (const id of park.keys()) {
    if (!now.owners.has(id) || !old.owners.has(id) || now.uncertain.has(id) || old.uncertain.has(id)) continue;
    const before = old.service.has(id);
    const after = now.service.has(id);
    if (before && after) stayed++;
    else if (before) lost++;
    else if (after) {
      gained++;
      if (gains && history) {
        const last = history.get(id);
        if (!last) gains.first++;
        else if (last < previous.from) gains.recovered++;
        else gains.latePrevious++;
      }
    }
    else neither++;
  }
  return { clients: stayed + lost + gained + neither, stayed, gained, lost, neither, gains };
}

export function partsOpportunities(coverage: UnifiedCoverage, park: ReadonlyMap<string, number>, equipment: ParkRow[]) {
  const { service, uncertain } = periodActivity(coverage);
  const customers = new Map(equipment.filter(row => row.cliente_id && row.clientes)
    .map(row => [row.cliente_id!, row.clientes!]));
  const branchFor = (id: string) => customers.get(id)?.sucursal?.trim() || "Sin sucursal";
  const branches = new Map<string, { label: string; parkClients: number; buyers: number; open: number }>();
  for (const id of park.keys()) {
    const label = branchFor(id);
    const branch = branches.get(label) ?? { label, parkClients: 0, buyers: 0, open: 0 };
    branch.parkClients++;
    branches.set(label, branch);
  }
  const monthly = new Map<string, Map<string, number>>();
  for (const [id, date, amount] of coverage.parts) {
    if (!park.has(id) || uncertain.has(id)) continue;
    const months = monthly.get(id) ?? new Map<string, number>();
    const month = date.slice(0, 7);
    months.set(month, (months.get(month) ?? 0) + Math.round(amount * 100));
    monthly.set(id, months);
  }
  let clients = 0;
  let repeat = 0;
  for (const [id, monthTotals] of monthly) {
    if ([...monthTotals.values()].reduce((sum, amount) => sum + amount, 0) <= 0) continue;
    const label = branchFor(id);
    const branch = branches.get(label)!;
    branch.buyers++;
    if (service.has(id)) continue;
    branch.open++;
    clients++;
    const months = [...monthTotals.values()].filter(amount => amount > 0).length;
    if (months > 1) repeat++;
  }
  const firstService = new Map<string, string>();
  for (const [id, date] of coverage.services) {
    const month = date.slice(0, 7);
    const first = firstService.get(id);
    if (!first || month < first) firstService.set(id, month);
  }
  const balances = new Map<string, number>();
  const trend: { month: string; buyers: number; clients: number }[] = [];
  const cursor = new Date(coverage.from.slice(0, 7) + "-01T00:00:00Z");
  while (cursor.toISOString().slice(0, 10) <= coverage.to) {
    const month = cursor.toISOString().slice(0, 7);
    let buyers = 0;
    let clients = 0;
    for (const [id, totals] of monthly) {
      const net = (balances.get(id) ?? 0) + (totals.get(month) ?? 0);
      balances.set(id, net);
      if (net <= 0) continue;
      buyers++;
      const first = firstService.get(id);
      if (!first || first > month) clients++;
    }
    trend.push({ month, buyers, clients });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return { clients, repeat, trend,
    branches: [...branches.values()].sort((a, b) => b.open - a.open || a.label.localeCompare(b.label)) };
}
