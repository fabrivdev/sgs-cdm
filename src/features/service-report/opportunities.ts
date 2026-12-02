import { supabase } from "@/integrations/supabase/client";
import { unifiedCoverageWindow, type UnifiedCoverage } from "@/lib/unifiedCoverage";
import { reportChassisKey, type ReportWindow } from "./model";
import type { PreparedOrder } from "./ordersReport";

export function customerRetention(orders: PreparedOrder[], current: ReportWindow, previous: ReportWindow) {
  const before = new Map<string, { name: string; orders: number; last: string }>();
  const returned = new Set<string>();
  for (const row of orders) {
    if (!row.customer || !row.customerName || !row.closed || !row.eligibleService) continue;
    const closed = row.closed;
    if (closed >= previous.from && closed <= previous.to) {
      const client = before.get(row.customer) ?? { name: row.customerName, orders: 0, last: closed };
      client.orders++;
      if (closed > client.last) client.last = closed;
      before.set(row.customer, client);
    }
    if (closed >= current.from && closed <= current.to) returned.add(row.customer);
  }
  const missing = [...before].filter(([key]) => !returned.has(key)).map(([key, client]) => ({ key, ...client }))
    .sort((a, b) => b.orders - a.orders || a.last.localeCompare(b.last) || a.name.localeCompare(b.name));
  return { previousCustomers: before.size, returned: before.size - missing.length, missing };
}

type ParkRow = { id: string; cliente_id: string | null; serie: string; clientes: { nombre: string } | null };

export async function loadOpportunityPark(signal: AbortSignal) {
  const rows: ParkRow[] = [];
  let cursor: string | undefined;
  const size = 1000;
  for (;;) {
    const query = supabase.from("parque_maquinas").select("id,cliente_id,serie,clientes!parque_maquinas_cliente_id_fkey(nombre)")
      .eq("activo", true).order("id").limit(size).abortSignal(signal);
    const { data, error } = await (cursor ? query.gt("id", cursor) : query).overrideTypes<ParkRow[], { merge: false }>();
    if (error) throw error;
    rows.push(...data);
    if (data.length < size) return rows;
    cursor = data[data.length - 1].id;
  }
}

export function partsWithoutService(coverage: UnifiedCoverage, park: ParkRow[]) {
  const window = unifiedCoverageWindow(coverage, coverage.from, coverage.to);
  const serviced = new Set(window.services);
  const uncertain = new Set(coverage.uncertainOwners);
  const eligible = new Set(window.parts.filter(id => !serviced.has(id) && !uncertain.has(id)));
  const byChassis = new Map<string, string | null>();
  const customerNames = new Map<string, string>();
  for (const row of park) {
    const chassis = reportChassisKey(row.serie);
    if (!chassis) continue;
    if (!byChassis.has(chassis)) byChassis.set(chassis, row.cliente_id);
    else if (byChassis.get(chassis) !== row.cliente_id) byChassis.set(chassis, null);
    if (row.cliente_id && row.clientes?.nombre) customerNames.set(row.cliente_id, row.clientes.nombre);
  }
  const machines = new Map<string, number>();
  for (const id of byChassis.values()) {
    if (id && eligible.has(id)) machines.set(id, (machines.get(id) ?? 0) + 1);
  }
  return [...machines].map(([id, count]) => ({ id, machines: count, name: customerNames.get(id) }))
    .filter((row): row is typeof row & { name: string } => Boolean(row.name))
    .sort((a, b) => b.machines - a.machines || a.name.localeCompare(b.name));
}
