import { supabase } from "@/integrations/supabase/client";
import { unifiedCoverageWindow, type UnifiedCoverage } from "@/lib/unifiedCoverage";
import { reportChassisKey } from "./model";

type ParkRow = { id: string; cliente_id: string | null; serie: string };

export async function loadOpportunityPark(signal: AbortSignal) {
  const rows: ParkRow[] = [];
  let cursor: string | undefined;
  const size = 1000;
  for (;;) {
    const query = supabase.from("parque_maquinas").select("id,cliente_id,serie")
      .eq("activo", true).order("id").limit(size).abortSignal(signal);
    const { data, error } = await (cursor ? query.gt("id", cursor) : query);
    if (error) throw error;
    rows.push(...data);
    if (data.length < size) return rows;
    cursor = data[data.length - 1].id;
  }
}

export const RELATIONSHIP = ["Sin actividad", "Solo repuestos", "Solo servicio", "Repuestos y servicio"] as const;
export const PARK_BANDS = ["1", "2", "3–4", "5–9", "10+"] as const;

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
  const window = unifiedCoverageWindow(coverage, coverage.from, coverage.to);
  return { owners: new Set(window.owners), parts: new Set(window.parts), service: new Set(window.services), uncertain: new Set(coverage.uncertainOwners) };
}

export function customerTransitions(current: UnifiedCoverage, previous: UnifiedCoverage, park: ReadonlyMap<string, number>) {
  const now = periodActivity(current);
  const old = periodActivity(previous);
  const group = (id: string, period: typeof now) => Number(period.parts.has(id)) + 2 * Number(period.service.has(id));
  const matrix = RELATIONSHIP.map(() => RELATIONSHIP.map(() => 0));
  let clients = 0;
  let gained = 0;
  let lost = 0;
  let previousServices = 0;
  for (const id of park.keys()) {
    if (!now.owners.has(id) || !old.owners.has(id) || now.uncertain.has(id) || old.uncertain.has(id)) continue;
    const before = group(id, old);
    const after = group(id, now);
    matrix[before][after]++;
    clients++;
    if (before >= 2) previousServices++;
    if (before < 2 && after >= 2) gained++;
    if (before >= 2 && after < 2) lost++;
  }
  return { clients, gained, lost, previousServices, matrix };
}

export function partsOpportunityBubbles(coverage: UnifiedCoverage, park: ReadonlyMap<string, number>) {
  const { parts, service, uncertain } = periodActivity(coverage);
  const eligible = new Set([...parts].filter(id => park.has(id) && !service.has(id) && !uncertain.has(id)));
  const monthly = new Map<string, Map<string, number>>();
  for (const [id, date, amount] of coverage.parts) {
    if (!eligible.has(id)) continue;
    const months = monthly.get(id) ?? new Map<string, number>();
    const month = date.slice(0, 7);
    months.set(month, (months.get(month) ?? 0) + Math.round(amount * 100));
    monthly.set(id, months);
  }
  const bubbles = new Map<string, { band: number; months: number; clients: number }>();
  let repeat = 0;
  for (const [id, monthTotals] of monthly) {
    const months = [...monthTotals.values()].filter(amount => amount > 0).length;
    const count = park.get(id)!;
    const band = count === 1 ? 0 : count === 2 ? 1 : count < 5 ? 2 : count < 10 ? 3 : 4;
    const key = `${band}:${months}`;
    const bubble = bubbles.get(key) ?? { band, months, clients: 0 };
    bubble.clients++;
    bubbles.set(key, bubble);
    if (months > 1) repeat++;
  }
  return { clients: eligible.size, repeat, bubbles: [...bubbles.values()] };
}
