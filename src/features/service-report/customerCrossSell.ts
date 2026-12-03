import type { UnifiedCoverage } from "@/lib/unifiedCoverage";
import { opportunityParkSize, type ParkRow } from "./opportunities";

const milestones = [30, 60, 90] as const;
type Segment = "both" | "parts" | "service" | "neither";
type Direction = typeof directions[number];
type Activity = { firstParts?: string; lastParts?: string; net: number; purchaseDays: number;
  firstService?: string; lastService?: string; serviceDays: Set<string> };
const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

export function crossSellPark(park: ParkRow[]) {
  const sizes = opportunityParkSize(park);
  const owners = new Map(park.filter(row => row.cliente_id && row.clientes)
    .map(row => [row.cliente_id!, row.clientes!]));
  return [...sizes].map(([id, machines]) => ({
    id, machines, name: owners.get(id)?.nombre?.trim() || "Cliente sin nombre",
    branch: owners.get(id)?.sucursal || "Sin sucursal",
  }));
}

function activityByOwner(source: UnifiedCoverage) {
  const records = new Map<string, Activity>();
  function owner(id: string) {
    const activity = records.get(id) ?? { net: 0, purchaseDays: 0, serviceDays: new Set<string>() };
    records.set(id, activity);
    return activity;
  }
  for (const [id, date, value] of source.parts) {
    const activity = owner(id);
    activity.net += value;
    if (value <= 0) continue;
    activity.purchaseDays++;
    if (!activity.firstParts || date < activity.firstParts) activity.firstParts = date;
    if (!activity.lastParts || date > activity.lastParts) activity.lastParts = date;
  }
  for (const [id, date] of source.services) {
    const activity = owner(id);
    activity.serviceDays.add(date);
    if (!activity.firstService || date < activity.firstService) activity.firstService = date;
    if (!activity.lastService || date > activity.lastService) activity.lastService = date;
  }
  return records;
}

export function verifiedCustomers(source: UnifiedCoverage) {
  const uncertain = new Set(source.uncertainOwners);
  return new Set(source.owners.filter(id => !uncertain.has(id)));
}

export function crossSellReport(source: UnifiedCoverage, park: ReturnType<typeof crossSellPark>) {
  const activity = activityByOwner(source);
  const verified = verifiedCustomers(source);
  const counts: Record<Segment, number> = { both: 0, parts: 0, service: 0, neither: 0 };
  const cohorts = {
    parts: { eligible: 0, converted: [0, 0, 0] },
    service: { eligible: 0, converted: [0, 0, 0] },
  };
  const customers = park.map(customer => {
    if (!verified.has(customer.id)) return { ...customer, segment: "unverified" as const, parts: null, service: null, days: null };
    const events = activity.get(customer.id);
    const parts = events && Math.round(events.net * 100) > 0 ? events.firstParts : undefined;
    const service = events?.firstService;
    const segment: Segment = parts && service ? "both" : parts ? "parts" : service ? "service" : "neither";
    counts[segment]++;

    if (parts !== service) {
      const direction: Direction = parts && (!service || parts < service) ? "parts" : "service";
      const first = direction === "parts" ? parts! : service!;
      const second = direction === "parts" ? service : parts;
      if (daysBetween(first, source.to) >= milestones[2]) {
        const cohort = cohorts[direction];
        cohort.eligible++;
        if (second) milestones.forEach((day, idx) => {
          if (daysBetween(first, second) <= day) cohort.converted[idx]++;
        });
      }
    }
    const days = parts && service ? Math.abs(daysBetween(parts, service))
      : parts || service ? daysBetween((parts || service)!, source.to) : null;
    return {
      ...customer, segment, days,
      parts: parts ? { days: events!.purchaseDays, last: events!.lastParts! } : null,
      service: service ? { days: events!.serviceDays.size, last: events!.lastService! } : null,
    };
  });
  const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
  return { counts, cohorts, customers, total, excluded: park.length - total };
}
