import { supabase } from "@/integrations/supabase/client";
import type { UnifiedCoverage } from "@/lib/unifiedCoverage";
import { reportChassisKey } from "./model";

type ParkRow = { id: string; cliente_id: string | null; serie: string; clientes?: { sucursal: string | null } | null };

export async function loadOpportunityPark(signal: AbortSignal) {
  const rows: ParkRow[] = [];
  let cursor: string | undefined;
  const size = 1000;
  for (;;) {
    const query = supabase.from("parque_maquinas").select("id,cliente_id,serie,clientes!parque_maquinas_cliente_id_fkey(sucursal)")
      .eq("activo", true).order("id").limit(size).abortSignal(signal);
    const { data, error } = await (cursor ? query.gt("id", cursor) : query);
    if (error) throw error;
    rows.push(...data);
    if (data.length < size) return rows;
    cursor = data[data.length - 1].id;
  }
}

const PARK_BANDS = ["1 máquina", "2–4 máquinas", "5–9 máquinas", "10+ máquinas"] as const;
export const PURCHASE_FREQUENCY = ["1 mes", "2–3 meses", "4 meses o más"] as const;

export function opportunityParkSize(park: ParkRow[]) {
  const byChassis = new Map<string, string | null>();
  for (const row of park) {
    const chassis = reportChassisKey(row.serie);
    if (!chassis) continue;
    if (!byChassis.has(chassis)) byChassis.set(chassis, row.cliente_id);
    else if (byChassis.get(chassis) !== row.cliente_id) byChassis.set(chassis, null);
  }
  const machines = new Map<string, number>();
  for (const owner of byChassis.values()) {
    if (owner) machines.set(owner, (machines.get(owner) ?? 0) + 1);
  }
  return machines;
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

export function partsOpportunityFrequency(coverage: UnifiedCoverage, park: ReadonlyMap<string, number>, equipment: ParkRow[]) {
  const { service, uncertain } = periodActivity(coverage);
  const branchesByOwner = new Map(equipment.filter(row => row.cliente_id && row.clientes?.sucursal?.trim())
    .map(row => [row.cliente_id!, row.clientes!.sucursal!.trim()]));
  const branches = new Map<string, { label: string; parkClients: number; buyers: number; open: number }>();
  for (const id of park.keys()) {
    const label = branchesByOwner.get(id) ?? "Sin sucursal";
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
  const bands = PARK_BANDS.map(label => ({ label, total: 0, counts: [0, 0, 0] }));
  let repeat = 0;
  for (const [id, monthTotals] of monthly) {
    if ([...monthTotals.values()].reduce((sum, amount) => sum + amount, 0) <= 0) continue;
    const label = branchesByOwner.get(id) ?? "Sin sucursal";
    const branch = branches.get(label)!;
    branch.buyers++;
    if (service.has(id)) continue;
    branch.open++;
    const months = [...monthTotals.values()].filter(amount => amount > 0).length;
    const count = park.get(id)!;
    const band = bands[count === 1 ? 0 : count < 5 ? 1 : count < 10 ? 2 : 3];
    band.counts[months === 1 ? 0 : months < 4 ? 1 : 2]++;
    band.total++;
    if (months > 1) repeat++;
  }
  const firstService = new Map<string, string>();
  for (const [id, date] of coverage.services) {
    const month = date.slice(0, 7);
    const first = firstService.get(id);
    if (!first || month < first) firstService.set(id, month);
  }
  const balances = new Map<string, number>();
  const trend: { month: string; buyers: number; clients: number; entered: number; served: number; adjusted: number }[] = [];
  const cursor = new Date(coverage.from.slice(0, 7) + "-01T00:00:00Z");
  while (cursor.toISOString().slice(0, 10) <= coverage.to) {
    const month = cursor.toISOString().slice(0, 7);
    let buyers = 0;
    let clients = 0;
    let entered = 0;
    let served = 0;
    let adjusted = 0;
    for (const [id, totals] of monthly) {
      const priorNet = balances.get(id) ?? 0;
      const net = priorNet + (totals.get(month) ?? 0);
      balances.set(id, net);
      if (net > 0) buyers++;
      const first = firstService.get(id);
      const wasOpen = priorNet > 0 && (!first || first >= month);
      const isOpen = net > 0 && (!first || first > month);
      if (isOpen) {
        clients++;
        if (!wasOpen) entered++;
      } else if (wasOpen) {
        if (first === month) served++;
        else adjusted++;
      }
    }
    trend.push({ month, buyers, clients, entered, served, adjusted });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return { clients: bands.reduce((sum, band) => sum + band.total, 0), repeat, bands, trend,
    branches: [...branches.values()].sort((a, b) => b.open - a.open || a.label.localeCompare(b.label)) };
}
