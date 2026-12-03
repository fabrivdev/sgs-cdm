import { CartesianGrid, Cell, ReferenceArea, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import type { partsOpportunities } from "./opportunities";

type Prospect = ReturnType<typeof partsOpportunities>["prospects"][number];
const recentDays = 30;
const yearDays = 365;
const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
const servicePosition = (days: number) => Math.log2(1 + days / yearDays);
const regularColor = "hsl(200 30% 48%)";
const recentColor = "hsl(38 72% 44%)";
const date = (iso: string) => iso.split("-").reverse().join("/");

export function ContactPriorityChart({ prospects, history, cutoff }: {
  prospects: Prospect[]; history: ReadonlyMap<string, string>; cutoff: string;
}) {
  const groups = new Map<string, { recency: number; serviceDays: number | null; machines: number;
    customers: { name: string; branch: string; purchase: string; lastService?: string }[] }>();
  for (const prospect of prospects) {
    const lastService = history.get(prospect.id);
    const recency = daysBetween(prospect.purchase, cutoff);
    const serviceDays = lastService ? daysBetween(lastService, cutoff) : null;
    const key = `${recency}|${serviceDays}`;
    const group = groups.get(key) ?? { recency, serviceDays, machines: 0, customers: [] };
    group.machines += prospect.machines;
    group.customers.push({ name: prospect.name, branch: prospect.branch, purchase: prospect.purchase, lastService });
    groups.set(key, group);
  }
  const values = [...groups.values()];
  const maximumServiceDays = Math.max(yearDays * 2, ...values.map(row => row.serviceDays ?? 0));
  const yearTicks = [0, 1, 2, 4, 8, 16, 32, 64].filter(tick => tick * yearDays <= maximumServiceDays);
  const lane = servicePosition(maximumServiceDays) + 0.38;
  const data = values.map(group => ({
    ...group,
    service: group.serviceDays === null ? lane : servicePosition(group.serviceDays),
    recentGap: group.recency <= recentDays && (group.serviceDays === null || group.serviceDays >= yearDays),
  })).sort((a, b) => b.machines - a.machines);
  const maxAge = Math.max(90, Math.ceil(Math.max(0, ...data.map(row => row.recency)) / 30) * 30);
  const recencyTicks = [0, 30, 90, 180, 270, 360].filter(tick => tick <= maxAge);
  const yearByTick = new Map(yearTicks.map(tick => [servicePosition(tick * yearDays), tick]));

  return <div className="min-w-0">
    <div className="h-[16rem]">
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 10, right: 18, bottom: 24, left: 4 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="recency" type="number" reversed domain={[0, maxAge + 5]} ticks={recencyTicks}
            tick={{ fontSize: 11 }} tickLine={false} label={{ value: "Días desde la última compra", position: "bottom", fontSize: 11 }} />
          <YAxis dataKey="service" type="number" domain={[0, lane + 0.22]} ticks={[...yearByTick.keys(), lane]}
            tickFormatter={tick => tick === lane ? "Sin registro" : `${yearByTick.get(tick)} a.`}
            width={72} tick={{ fontSize: 11 }} tickLine={false} />
          <ZAxis dataKey="machines" type="number" range={[42, 210]} domain={[1, Math.max(2, ...data.map(row => row.machines))]} />
          <ReferenceArea x1={0} x2={recentDays} y1={servicePosition(yearDays)} y2={lane + 0.22} fill={recentColor} fillOpacity={0.09} />
          <ReferenceLine x={recentDays} stroke="hsl(var(--muted-foreground))" strokeDasharray="4 4" />
          <ReferenceLine y={lane - 0.17} stroke="hsl(var(--muted-foreground))" strokeDasharray="4 4" />
          <Tooltip cursor={false} content={({ active, payload }) => {
            const row = active ? payload?.[0]?.payload as typeof data[number] | undefined : undefined;
            if (!row) return null;
            const first = row.customers[0];
            return <div className="max-w-60 rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-sm">
              <p className="font-semibold">{row.customers.length === 1 ? first.name : `${row.customers.length} clientes en este punto`}</p>
              {row.customers.length === 1 && <p className="text-muted-foreground">{first.branch}</p>}
              <p>Última compra · {date(first.purchase)}</p>
              <p>Último servicio · {first.lastService ? date(first.lastService) : "Sin registro histórico"}</p>
              <p>{row.machines} {row.machines === 1 ? "máquina activa" : "máquinas activas"}</p>
            </div>;
          }} />
          <Scatter data={data} isAnimationActive={false} stroke="hsl(var(--background))" strokeWidth={1}>
            {data.map(point => <Cell key={`${point.recency}|${point.serviceDays}`} fill={point.recentGap ? recentColor : regularColor} fillOpacity={0.78} />)}
          </Scatter>
        </ScatterChart>
      </ResponsiveContainer>
    </div>
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <li>Años desde el último servicio ↑</li>
      <li>Tamaño · máquinas activas</li>
      <li className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2 rounded-full" style={{ background: recentColor }} />Compra reciente y atención pendiente</li>
    </ul>
  </div>;
}
