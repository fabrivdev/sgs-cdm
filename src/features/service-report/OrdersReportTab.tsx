import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarClock, ClipboardCheck, ClipboardList, Timer } from "lucide-react";
import { FilterSelect } from "@/components/filters/FiltersBar";
import { KpiItem, KpiStrip, Panel, SectionHeader } from "@/components/layout/AppPrimitives";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { operationsDate } from "@/features/service-orders/format";
import { cn } from "@/lib/utils";
import { TIME_LABELS, TIME_TYPES, yearWindow } from "./model";
import {
  AGE_BANDS, CLOSURE_WINDOWS, type PreparedOrder, loadOrdersReport, prepareOrderReportRows, summarizeOrdersReport,
} from "./ordersReport";

const integer = new Intl.NumberFormat("es-PY", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("es-PY", { maximumFractionDigits: 1 });
const primary = "hsl(var(--primary))";
const slate = "#547889";
const muted = "hsl(var(--muted-foreground))";
const typeColors = [primary, slate, "#ba8b46", "#877998", "#979a9e"];
const tick = { fill: muted, fontSize: 11 };
const grid = "hsl(var(--border))";
const hover = { fill: "hsl(var(--muted))", opacity: 0.55 };
const tooltip = { backgroundColor: "hsl(var(--popover))", color: "hsl(var(--popover-foreground))", borderColor: grid, borderRadius: 8 };
const chartClass = "mt-2 h-60 min-w-0 overflow-hidden";
const all = "all";
const difference = (current: number, previous: number) => (current > previous ? "+" : "") + integer.format(current - previous);
const legend = { fontSize: 12, paddingTop: 8 };
const variation = (current: number, prior: number, observed: boolean) =>
  observed ? difference(current, prior) + " vs. año anterior" : undefined;
const dayCount = (value: number | null) => value === null ? "—" : decimal.format(value) + " d";
const displayedCount = (value: number) => value ? integer.format(value) : "—";
const dataOptions = (values: string[], label: string) =>
  [{ value: all, label }, ...Array.from(new Set(values)).sort((a, b) => a.localeCompare(b, "es"))
    .map(value => ({ value, label: value }))];

type Drilldown = { title: string; rows: PreparedOrder[] };
type Dashboard = ReturnType<typeof summarizeOrdersReport>;
type OpenDetail = (detail: Drilldown) => void;

function OrderVolume({ data, year, openDetail }: { data: Dashboard; year: number; openDetail: OpenDetail }) {
  const months = data.months.map(row => ({ ...row, entries: row.opened.length, exits: row.closed.length }));
  const monthMetrics = (month: typeof months[number]) => [
    { count: month.entries, label: "Ingresadas", rows: month.opened },
    { count: month.exits, label: "Cerradas", rows: month.closed },
  ];
  return <Panel>
    <SectionHeader title="Aperturas y cierres por mes" />
    <div className={chartClass} role="img" aria-label="Órdenes ingresadas y cerradas por mes">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={months} margin={{ top: 10, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={grid} />
          <XAxis dataKey="name" tick={tick} tickLine={false} axisLine={false} />
          <YAxis width={40} tick={tick} tickLine={false} axisLine={false} allowDecimals={false} />
          <Tooltip contentStyle={tooltip} cursor={hover} formatter={value => integer.format(Number(value))} />
          <Legend wrapperStyle={legend} />
          <Bar dataKey="entries" name="Ingresadas" fill={primary} maxBarSize={26} isAnimationActive={false} radius={[3, 3, 0, 0]} />
          <Bar dataKey="exits" name="Cerradas" fill={slate} maxBarSize={26} isAnimationActive={false} radius={[3, 3, 0, 0]} />
          {data.previousObserved && <Line dataKey="previousOpened" name={"Ingresadas " + (year - 1)} stroke={muted}
            strokeDasharray="4 4" strokeWidth={2} dot={false} isAnimationActive={false} />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
    <div className="mt-2 overflow-x-auto border-t">
      <table className="w-full min-w-[350px] text-center text-xs tabular-nums">
        <thead><tr><th className="sr-only">Métrica</th>{months.map(row => <th key={row.name} scope="col" className="py-1.5 font-normal text-muted-foreground">{row.name}</th>)}</tr></thead>
        <tbody>{[0, 1].map(index => <tr key={index} className="border-t">
          <th scope="row" className="py-1 text-left font-medium">{index === 0 ? "Ingresadas" : "Cerradas"}</th>
          {months.map(month => {
            const { count, label, rows } = monthMetrics(month)[index];
            return <td key={month.name}><button type="button" disabled={!count} className="min-h-8 w-full rounded hover:bg-muted disabled:text-muted-foreground max-sm:min-h-11"
              aria-label={month.name + " · " + count + " " + label.toLowerCase()}
              onClick={() => openDetail({ title: label + " · " + month.name, rows })}>{displayedCount(count)}</button></td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
  </Panel>;
}

function PendingMatrix({ data, openDetail }: { data: Dashboard; openDetail: OpenDetail }) {
  const rows = data.byBranch.filter(branch => branch.pending);
  const max = Math.max(1, ...rows.flatMap(row => row.bands.map(band => band.length)));
  return <Panel>
    <SectionHeader title="Antigüedad de pendientes por sucursal" actions={
      <Button size="sm" variant="outline" disabled={!data.pending.length}
        onClick={() => openDetail({ title: "Pendientes al corte", rows: data.pending })}>{integer.format(data.pending.length)} OS</Button>
    } />
    {rows.length ? <div className="mt-2 overflow-x-auto">
      <table className="w-full min-w-[320px] text-center text-xs tabular-nums">
        <thead className="bg-muted/60 text-muted-foreground"><tr>
          <th scope="col" className="px-2 py-2 text-left">Sucursal</th>
          {AGE_BANDS.map(band => <th key={band.label} scope="col" className="px-1">{band.label}</th>)}
          <th scope="col" className="px-2">Total</th>
        </tr></thead>
        <tbody>{rows.map(row => <tr key={row.name} className="border-b last:border-0">
          <th scope="row" className="whitespace-nowrap px-2 py-1.5 text-left font-medium">{row.name}</th>
          {row.bands.map((band, index) => <td key={AGE_BANDS[index].min} className="px-1 py-1">
            <button type="button" disabled={!band.length}
              aria-label={row.name + " · " + AGE_BANDS[index].label + " · " + band.length + " órdenes"}
              className="min-h-8 w-full rounded px-1 font-semibold hover:ring-1 hover:ring-ring disabled:text-muted-foreground max-sm:min-h-11 sm:px-2"
              style={band.length ? { backgroundColor: index >= 3
                ? "hsl(var(--destructive) / " + (0.06 + band.length / max * 0.17) + ")"
                : "hsl(var(--primary) / " + (0.06 + band.length / max * 0.25) + ")" } : undefined}
              onClick={() => openDetail({ title: row.name + " · " + AGE_BANDS[index].label, rows: band })}>
              {displayedCount(band.length)}
            </button>
          </td>)}
          <td className="px-2 font-semibold">{integer.format(row.pending)}</td>
        </tr>)}</tbody>
      </table>
    </div> : <p className="py-8 text-center text-sm text-muted-foreground">Sin pendientes identificados al corte.</p>}
  </Panel>;
}

function Workload({ data }: { data: Dashboard }) {
  const series = TIME_TYPES.filter(type => data.months.some(month => month.hours[type] !== 0));
  return <Panel>
    <SectionHeader title="Horas de OS cerradas por tipo de tiempo" actions={<span className="text-xs text-muted-foreground">
      {decimal.format(data.recordedHours)} h · {decimal.format(data.recordedKm)} KM
    </span>} />
    {series.length ? <div className={chartClass} role="img" aria-label="Horas registradas en órdenes por mes de cierre y tipo de tiempo">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data.months.map(month => ({ name: month.name, ...month.hours }))} stackOffset="sign"
          margin={{ top: 10, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={grid} />
          <XAxis dataKey="name" tick={tick} tickLine={false} axisLine={false} />
          <YAxis width={43} tick={tick} tickLine={false} axisLine={false} />
          <Tooltip cursor={hover} contentStyle={tooltip} formatter={value => decimal.format(Number(value)) + " h"} />
          <Legend wrapperStyle={legend} />
          {series.map(type => <Bar key={type} dataKey={type} name={TIME_LABELS[type]} stackId="hours"
            fill={typeColors[TIME_TYPES.indexOf(type)]} maxBarSize={35} isAnimationActive={false} />)}
        </BarChart>
      </ResponsiveContainer>
    </div> : <p className="py-8 text-center text-sm text-muted-foreground">Sin horas registradas en los cierres del período.</p>}
    {!!data.closures.length && <p className="mt-2 border-t pt-2 text-xs text-muted-foreground">
      {integer.format(data.withHours)} de {integer.format(data.closures.length)} OS con horas registradas
    </p>}
  </Panel>;
}

function BranchComparison({ data, openDetail }: { data: Dashboard; openDetail: OpenDetail }) {
  const rows = data.byBranch.filter(row => row.opened || row.closed);
  return <Panel>
    <SectionHeader title="Actividad y tiempos de cierre por sucursal" />
    <div className="mt-2 overflow-x-auto">
      <table className="w-full min-w-[440px] text-xs tabular-nums">
        <thead className="bg-muted/60 text-muted-foreground"><tr>
          <th scope="col" className="px-2 py-2 text-left">Sucursal</th>
          {["Ingresadas", "Cerradas", "Con plazo", "Mediana", "90 % en"].map(label => <th key={label} scope="col" className="px-2 text-right">{label}</th>)}
        </tr></thead>
        <tbody>{rows.map(row => <tr key={row.name} className="border-b last:border-0">
          <th scope="row" className="whitespace-nowrap px-2 py-2 text-left font-medium">{row.name}</th>
          <td className="px-2 text-right">{integer.format(row.opened)}</td>
          <td className="px-2 text-right"><button type="button" disabled={!row.closed}
            className="min-h-8 min-w-8 rounded hover:bg-muted disabled:text-muted-foreground max-sm:min-h-11"
            aria-label={row.name + " · " + row.closed + " órdenes cerradas"}
            onClick={() => openDetail({ title: "Cerradas · " + row.name, rows: data.closures.filter(order => order.branch === row.name) })}>
            {integer.format(row.closed)}
          </button></td>
          <td className="px-2 text-right text-muted-foreground">{integer.format(row.dated)}</td>
          <td className="px-2 text-right font-medium">{dayCount(row.median)}</td>
          <td className="px-2 text-right font-semibold">{dayCount(row.p90)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {!rows.length && <p className="py-7 text-center text-sm text-muted-foreground">Sin actividad en el período.</p>}
    {!!data.undatedClosures && <p className="mt-2 border-t pt-2 text-xs text-muted-foreground">
      {integer.format(data.undatedClosures)} OS ingresadas en el período figuran cerradas sin fecha válida de cierre
    </p>}
  </Panel>;
}

function AnnualOrders({ data }: { data: Dashboard }) {
  return <Panel>
    <SectionHeader title="Evolución anual al mismo corte" />
    <div className={chartClass} role="img" aria-label="Órdenes ingresadas y cerradas por año al mismo corte">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data.history} margin={{ top: 10, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={grid} />
          <XAxis dataKey="year" tick={tick} tickLine={false} axisLine={false} />
          <YAxis width={45} tick={tick} tickLine={false} axisLine={false} allowDecimals={false} />
          <Tooltip contentStyle={tooltip} cursor={hover} formatter={value => integer.format(Number(value))} />
          <Legend wrapperStyle={legend} />
          <Bar dataKey="opened" name="Ingresadas" fill={primary} maxBarSize={34} isAnimationActive={false} radius={[3, 3, 0, 0]} />
          <Bar dataKey="closed" name="Cerradas" fill={slate} maxBarSize={34} isAnimationActive={false} radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  </Panel>;
}

function ClosureCohorts({ data, openDetail }: { data: Dashboard; openDetail: OpenDetail }) {
  return <Panel>
    <SectionHeader title="Cierre en 7, 30 y 90 días desde la apertura" />
    <div className="mt-2 overflow-x-auto">
      <table className="w-full min-w-[310px] text-center text-xs tabular-nums">
        <thead className="bg-muted/60 text-muted-foreground"><tr>
          <th scope="col" className="px-2 py-2 text-left">Mes de apertura</th>
          {CLOSURE_WINDOWS.map(days => <th key={days} scope="col" className="px-1">≤ {days} d</th>)}
        </tr></thead>
        <tbody>{data.months.filter(month => month.opened.length > 0).map(month => <tr key={month.name} className="border-b last:border-0">
          <th scope="row" className="px-2 py-1 text-left font-medium">{month.name}</th>
          {month.cohort.map((cell, index) => <td key={CLOSURE_WINDOWS[index]} className="px-1 py-1">
            {cell.percent === null ? <span className="text-muted-foreground">—</span> : <button type="button"
              disabled={!cell.resolved.length}
              className="flex min-h-8 w-full items-center justify-center gap-2 rounded px-1 hover:ring-1 hover:ring-ring max-sm:min-h-11"
              aria-label={month.name + " · " + cell.resolved.length + " de " + cell.count + " cerradas en " + CLOSURE_WINDOWS[index] + " días"}
              style={{ backgroundColor: "hsl(var(--primary) / " + (0.05 + cell.percent / 100 * 0.24) + ")" }}
              onClick={() => openDetail({ title: month.name + " · Cerradas en " + CLOSURE_WINDOWS[index] + " días", rows: cell.resolved })}>
              <span className="font-semibold">{decimal.format(cell.percent)} %</span>
              <span className="text-[10px] text-muted-foreground">{cell.resolved.length}/{cell.count}</span>
            </button>}
          </td>)}
        </tr>)}</tbody>
      </table>
    </div>
    {!data.admissions.length && <p className="py-7 text-center text-sm text-muted-foreground">Sin aperturas en el período.</p>}
  </Panel>;
}

function OrderDetail({ detail, to, close }: { detail: Drilldown; to: string; close: () => void }) {
  const [search, setSearch] = useState("");
  const needle = search.trim().toLocaleLowerCase("es");
  const rows = detail.rows.filter(row => !needle || [row.id, row.client, row.chassis, row.technician, row.model, row.description]
    .some(value => value?.toLocaleLowerCase("es").includes(needle)));
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent closeLabel="Cerrar" className="flex max-h-[85dvh] min-w-0 max-w-5xl flex-col overflow-hidden p-4 sm:p-6" aria-describedby={undefined}>
      <DialogHeader><DialogTitle>{detail.title}</DialogTitle></DialogHeader>
      <div className="flex items-center gap-2">
        <Input className="max-w-sm" value={search} onChange={event => setSearch(event.target.value)}
          aria-label="Buscar en el detalle" placeholder="Buscar OS, cliente, equipo o técnico" />
        <span className="shrink-0 text-xs text-muted-foreground">{integer.format(rows.length)} OS</span>
      </div>
      <div className="overflow-auto rounded border">
        <table className="w-full min-w-[980px] table-fixed text-xs">
          <thead className="sticky top-0 bg-muted"><tr>
            {["OS", "Cliente", "Sucursal", "Equipo", "Apertura", "Cierre", "Técnico", "Detalle", "Días"].map((label, index) =>
              <th key={label} scope="col" className={cn("px-2 py-2 text-left", index === 1 && "w-[17%]",
                index === 7 && "w-[18%]", index === 8 && "w-14 text-right")}>{label}</th>)}
          </tr></thead>
          <tbody>{rows.map(row => {
            const until = row.closed && row.closed <= to ? row.closed : null;
            const days = "days" in row && typeof row.days === "number" ? row.days
              : row.opened && until ? (Date.parse(until) - Date.parse(row.opened)) / 86_400_000 : null;
            const date = row.opened ?? until;
            const path = "/servicios/ordenes?" + new URLSearchParams({ q: row.id, ...(date ? { desde: date, hasta: date } : {}) });
            return <tr key={row.id} className="border-t hover:bg-muted/40">
              <th scope="row" className="px-2 py-2 text-left font-medium"><Link className="underline-offset-2 hover:underline" to={path}>{row.id}</Link></th>
              {[row.client, row.branch, [row.brand, row.model, row.chassis].filter(Boolean).join(" · "),
                operationsDate(row.opened), operationsDate(until), row.technician, row.description].map((value, index) =>
                <td key={index} title={value ?? undefined} className="truncate px-2 py-2">{value ?? "—"}</td>)}
              <td className="px-2 py-2 text-right tabular-nums">{days === null ? "—" : integer.format(days)}</td>
            </tr>;
          })}</tbody>
        </table>
        {!rows.length && <p className="p-4 text-center text-sm text-muted-foreground">Sin coincidencias.</p>}
      </div>
    </DialogContent>
  </Dialog>;
}

export function useOrdersReportQuery(userId: string | undefined, to: string, enabled: boolean) {
  return useQuery({
    queryKey: ["servicios-informe-operativo", userId, to],
    queryFn: ({ signal }) => loadOrdersReport(to, signal),
    select: prepareOrderReportRows,
    enabled: enabled && Boolean(userId), staleTime: 60_000,
  });
}

export function OrdersReportFilters({ rows, branch, brand, setBranch, setBrand }: { rows?: PreparedOrder[]; branch: string; brand: string;
  setBranch: (value: string) => void; setBrand: (value: string) => void }) {
  return <>
    <FilterSelect label="Sucursal" placeholder="Todas" value={branch} onChange={setBranch}
      options={dataOptions([...(rows ?? []).map(row => row.branch), ...(branch === all ? [] : [branch])], "Todas")} />
    <FilterSelect label="Marca" placeholder="Todas" value={brand} onChange={setBrand}
      options={dataOptions([...(rows ?? []).map(row => row.brand), ...(brand === all ? [] : [brand])], "Todas")} />
  </>;
}

export function OrdersReportTab({ query, year, month, cutoffDay, branch, brand }:
  { query: ReturnType<typeof useOrdersReportQuery>; year: number; month: number; cutoffDay?: number; branch: string; brand: string }) {
  const { to } = yearWindow(year, month, cutoffDay);
  const filtered = useMemo(() => (query.data ?? []).filter(row =>
    (branch === all || row.branch === branch) && (brand === all || row.brand === brand)), [query.data, branch, brand]);
  const data = useMemo(() => summarizeOrdersReport(filtered, year, month, cutoffDay), [filtered, year, month, cutoffDay]);
  const [detail, setDetail] = useState<Drilldown | null>(null);
  if (!query.data) return <Panel className="flex flex-col items-center gap-2 py-8 text-center text-sm">
    {query.isError ? <>
      <p role="alert">No se pudieron cargar las órdenes del informe.</p>
      <Button variant="outline" size="sm" onClick={() => void query.refetch()}>Reintentar</Button>
    </> : <p role="status" className="text-muted-foreground">Cargando órdenes…</p>}
  </Panel>;
  if (!data.admissions.length && !data.closures.length && !data.pending.length && !data.history.length) {
    return <Panel><p className="py-6 text-center text-sm text-muted-foreground">Sin órdenes para estos filtros.</p></Panel>;
  }
  return <>
    <KpiStrip>
      <KpiItem label="Ingresadas" value={integer.format(data.admissions.length)} icon={<ClipboardList />}
        detail={variation(data.admissions.length, data.previousAdmissions.length, data.previousObserved)} />
      <KpiItem label="Cerradas" value={integer.format(data.closures.length)} icon={<ClipboardCheck />}
        detail={variation(data.closures.length, data.previousClosures.length, data.previousClosuresObserved)} />
      <KpiItem label="Pendientes al corte" value={integer.format(data.pending.length)} icon={<CalendarClock />}
        detail={integer.format(data.pending.filter(row => row.days > 30).length) + " con más de 30 días"} />
      <KpiItem label="Mediana de cierre" value={dayCount(data.median)} icon={<Timer />}
        detail={data.dated ? "90 % en " + dayCount(data.p90) : undefined} />
    </KpiStrip>
    <div className="grid min-w-0 items-start gap-3 xl:grid-cols-2">
      <OrderVolume data={data} year={year} openDetail={setDetail} />
      <div className="min-w-0 space-y-3">
        <PendingMatrix data={data} openDetail={setDetail} />
        <BranchComparison data={data} openDetail={setDetail} />
      </div>
      <div className="min-w-0 space-y-3">
        <Workload data={data} />
        {!!data.history.length && <AnnualOrders data={data} />}
      </div>
      <ClosureCohorts data={data} openDetail={setDetail} />
    </div>
    {detail && <OrderDetail detail={detail} to={to} close={() => setDetail(null)} />}
  </>;
}
