import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarClock, ClipboardCheck, ClipboardList, Timer } from "lucide-react";
import { FilterSelect } from "@/components/filters/FiltersBar";
import { KpiItem, KpiStrip, Panel, SectionHeader } from "@/components/layout/AppPrimitives";
import { cn } from "@/lib/utils";
import { TIME_LABELS, TIME_TYPES } from "./model";
import {
  AGE_BANDS, type PreparedOrder, loadOrdersReport, prepareOrderReportRows, summarizeOrdersReport,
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
const card = "flex h-full min-h-0 flex-col overflow-hidden";
const tableScroll = "mt-2 min-h-0 overflow-auto";
const tableHeader = "sticky top-0 z-[1] bg-muted text-muted-foreground";
const all = "all";
const difference = (current: number, previous: number) => (current > previous ? "+" : "") + integer.format(current - previous);
const legend = { fontSize: 12, paddingTop: 8 };
const variation = (current: number, prior: number, observed: boolean) =>
  observed ? difference(current, prior) + " vs. año anterior" : undefined;
const dayCount = (value: number | null) => value === null ? "—" : decimal.format(value) + " d";
const displayedCount = (value: number) => value ? integer.format(value) : "—";
const percent = (value: number | null) => value === null ? "—" : decimal.format(value) + " %";
const dataOptions = (values: string[], label: string) =>
  [{ value: all, label }, ...Array.from(new Set(values)).sort((a, b) => a.localeCompare(b, "es"))
    .map(value => ({ value, label: value }))];

type Dashboard = ReturnType<typeof summarizeOrdersReport>;

function OrderVolume({ data, year }: { data: Dashboard; year: number }) {
  const months = data.months.map(row => ({ ...row, entries: row.opened.length, exits: row.closed.length }));
  return <Panel className={card}>
    <SectionHeader title="Aperturas y cierres por mes" />
    <div className={cn(chartClass, "shrink-0")} role="img" aria-label="Órdenes ingresadas y cerradas por mes">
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
        <tbody>{(["entries", "exits"] as const).map(key => <tr key={key} className="border-t">
          <th scope="row" className="py-2 text-left font-medium">{key === "entries" ? "Ingresadas" : "Cerradas"}</th>
          {months.map(month => <td key={month.name}>{displayedCount(month[key])}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
  </Panel>;
}

function ClosureMatrix({ data, branch }: { data: Dashboard; branch: string }) {
  const rows = data.byBranch.filter(row => branch === all || row.name === branch);
  const max = Math.max(1, ...rows.flatMap(row => row.closureBands));
  return <Panel className={card}>
    <SectionHeader title="Plazos de cierre por sucursal" />
    <div className={tableScroll}>
      <table className="w-full min-w-[390px] text-center text-xs tabular-nums">
        <thead className={tableHeader}><tr>
          <th scope="col" className="px-2 py-2 text-left">Sucursal</th>
          {AGE_BANDS.map(band => <th key={band.label} scope="col" className="px-1">{band.label}</th>)}
          <th scope="col" className="whitespace-nowrap px-2">Con plazo</th>
          <th scope="col" className="whitespace-nowrap px-2" title="Órdenes ingresadas en el período con cierre registrado al corte, sobre las ingresadas sin anular ni cancelar">% cierre</th>
        </tr></thead>
        <tbody>{rows.map(row => <tr key={row.name} className="border-b last:border-0">
          <th scope="row" className="whitespace-nowrap px-2 py-1.5 text-left font-medium">{row.name}</th>
          {row.closureBands.map((count, index) => <td key={AGE_BANDS[index].min} className="px-1 py-1">
            <span className={cn("block rounded px-1 py-2 font-semibold", !count && "text-muted-foreground")}
              style={count ? { backgroundColor: index >= 3
                ? "hsl(var(--destructive) / " + (0.06 + count / max * 0.17) + ")"
                : "hsl(var(--primary) / " + (0.06 + count / max * 0.25) + ")" } : undefined}>
              {displayedCount(count)}
            </span>
          </td>)}
          <td className="px-2 font-semibold">{integer.format(row.dated)}</td>
          <td className="px-2 font-semibold" title={row.opened ? row.closedAtCutoff + " cierres de " + row.opened + " ingresadas" : undefined}>{percent(row.closureShare)}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </Panel>;
}

function Workload({ data }: { data: Dashboard }) {
  const series = TIME_TYPES.filter(type => data.months.some(month => month.hours[type] !== 0));
  return <Panel className={card}>
    <SectionHeader title="Horas de OS cerradas por tipo de tiempo" />
    {series.length ? <div className={cn(chartClass, "xl:h-0 xl:flex-1")} role="img" aria-label="Horas registradas en órdenes por mes de cierre y tipo de tiempo">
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
  </Panel>;
}

function TimeTypeMix({ data }: { data: Dashboard }) {
  const slices = TIME_TYPES.map((type, index) => ({
    name: TIME_LABELS[type], hours: data.hoursByType[type], color: typeColors[index],
  })).filter(slice => slice.hours > 0).sort((a, b) => b.hours - a.hours);
  const total = slices.reduce((sum, slice) => sum + slice.hours, 0);
  return <Panel className={card}>
    <SectionHeader title="Distribución de horas por tipo de tiempo" />
    {total > 0 ? <div className="grid min-h-0 flex-1 items-center gap-3 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="relative mx-auto h-[210px] w-full max-w-[255px] overflow-hidden" role="img"
        aria-label={slices.map(slice => slice.name + " " + decimal.format(slice.hours / total * 100) + " %").join(", ")}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={slices} dataKey="hours" nameKey="name" innerRadius="68%" outerRadius="94%"
              startAngle={90} endAngle={-270} stroke="hsl(var(--card))" strokeWidth={2} isAnimationActive={false}>
              {slices.map(slice => <Cell key={slice.name} fill={slice.color} />)}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div aria-hidden className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xl font-semibold tabular-nums">{decimal.format(total)} h</span>
          <span className="text-xs text-muted-foreground">OS cerradas</span>
        </div>
      </div>
      <dl className="space-y-2.5 text-xs">
        {slices.map(slice => <div key={slice.name} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 border-b pb-2 last:border-0">
          <dt><i aria-hidden className="mr-1.5 inline-block size-2.5 rounded-sm" style={{ background: slice.color }} />{slice.name}</dt>
          <dd className="tabular-nums text-muted-foreground">{decimal.format(slice.hours)} h</dd>
          <dd className="min-w-12 text-right font-semibold tabular-nums">{decimal.format(slice.hours / total * 100)} %</dd>
        </div>)}
      </dl>
    </div> : <p className="py-8 text-center text-sm text-muted-foreground">Sin horas registradas en los cierres del período.</p>}
  </Panel>;
}


function EquipmentReturns({ data }: { data: Dashboard }) {
  const top = data.returns.filter(row => row.returned > 0).slice(0, 7);
  return <Panel className={card}>
    <SectionHeader title="Máquinas que vuelven a requerir servicio en 90 días" />
    {top.length ? <div className="mt-2">
      <table className="w-full text-xs tabular-nums">
        <thead className="bg-muted text-muted-foreground"><tr>
          <th scope="col" className="px-2 py-2 text-left">Familia</th>
          <th scope="col" className="w-[44%] px-2 text-left">Volvieron</th>
          <th scope="col" className="whitespace-nowrap px-2 text-right">Máquinas</th>
        </tr></thead>
        <tbody>{top.map(row => <tr key={row.name} className="border-b last:border-0">
          <th scope="row" className="break-words px-2 py-2.5 text-left font-medium">{row.name}</th>
          <td className="px-2">
            <div className="grid grid-cols-[minmax(0,1fr)_3.5rem] items-center gap-2">
              <span aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
                <span className="block h-full rounded-full bg-primary" style={{ width: row.share + "%" }} />
              </span>
              <span className="text-right font-semibold">{percent(row.share)}</span>
            </div>
          </td>
          <td className="whitespace-nowrap px-2 text-right text-muted-foreground">{integer.format(row.returned)} de {integer.format(row.total)}</td>
        </tr>)}</tbody>
      </table>
    </div> : <p className="py-8 text-center text-sm text-muted-foreground">{data.returns.length
      ? "No se registraron retornos dentro de los 90 días."
      : "Sin máquinas con 90 días de seguimiento en el período."}</p>}
  </Panel>;
}

function CustomerConcentration({ data }: { data: Dashboard }) {
  const { top, others } = data.customers;
  const max = Math.max(1, ...top.flatMap(row => [row.hoursShare, row.machineShare]));
  const step = [1, 2, 5, 10, 15, 20, 25].find(value => value * 4 >= max) ?? 25;
  const scale = step * 4;
  const axis = [0, 1, 2, 3, 4].map(index => index * 25);
  const columns = "grid grid-cols-[minmax(5.5rem,1fr)_minmax(0,1.1fr)_2.85rem_3.15rem] items-center gap-2 sm:grid-cols-[minmax(8rem,1fr)_minmax(0,1.4fr)_3.5rem_4.5rem]";
  return <Panel className={card}>
    <SectionHeader title="Concentración de la atención por cliente" />
    {top.length ? <div className="mt-2 min-w-0 text-xs tabular-nums">
      <div className={cn(columns, "rounded-t bg-muted px-2 py-2 font-medium text-muted-foreground")}>
        <span>Cliente</span>
        <span aria-hidden className="relative mx-1 h-4 text-[9px] sm:text-[10px]">
          {axis.map((position, index) => <span key={position}
            className={cn("absolute -translate-x-1/2", index % 2 !== 0 && "hidden sm:inline")}
            style={{ left: position + "%" }}>{step * index}%</span>)}
        </span>
        <span className="text-right"><i aria-hidden className="mr-1 hidden size-2 rounded-full align-baseline sm:inline-block" style={{ background: primary }} />Horas</span>
        <span className="text-right"><i aria-hidden className="mr-1 hidden size-2 rounded-full align-baseline sm:inline-block" style={{ background: slate }} />Máquinas</span>
      </div>
      <ol>
        {top.map(row => <li key={row.name} className={cn(columns, "border-b px-2")}>
          <span title={row.name} className="truncate font-medium">{row.name}</span>
          <span aria-hidden className="relative mx-1 block h-[33px]">
            {axis.map(position => <i key={position} className="absolute inset-y-0 border-l border-border/70" style={{ left: position + "%" }} />)}
            <span className="absolute top-1/2 h-0.5 -translate-y-1/2 bg-muted-foreground/40" style={{
              left: Math.min(row.hoursShare, row.machineShare) / scale * 100 + "%",
              width: Math.abs(row.hoursShare - row.machineShare) / scale * 100 + "%",
            }} />
            <span className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-[85%] rounded-full ring-1 ring-card"
              style={{ left: row.hoursShare / scale * 100 + "%", background: primary }} />
            <span className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-[20%] rounded-full ring-1 ring-card"
              style={{ left: row.machineShare / scale * 100 + "%", background: slate }} />
          </span>
          <span className="whitespace-nowrap text-right font-semibold"><span className="sr-only">Horas </span>{percent(row.hoursShare)}</span>
          <span className="whitespace-nowrap text-right text-muted-foreground"><span className="sr-only">Máquinas </span>{percent(row.machineShare)}</span>
        </li>)}
      </ol>
      {others && <div className={cn(columns, "rounded-b bg-muted/60 px-2 py-2.5 font-semibold")}>
        <span className="col-span-2">Otros</span>
        <span className="whitespace-nowrap text-right"><span className="sr-only">Horas </span>{percent(others.hoursShare)}</span>
        <span className="whitespace-nowrap text-right"><span className="sr-only">Máquinas </span>{percent(others.machineShare)}</span>
      </div>}
    </div> : <p className="py-8 text-center text-sm text-muted-foreground">Sin horas con cliente y chasis identificados en el período.</p>}
  </Panel>;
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
  const filtered = useMemo(() => (query.data ?? []).filter(row =>
    (branch === all || row.branch === branch) && (brand === all || row.brand === brand)), [query.data, branch, brand]);
  const data = useMemo(() => summarizeOrdersReport(filtered, year, month, cutoffDay, query.data), [filtered, year, month, cutoffDay, query.data]);
  if (!query.data) return <Panel className="flex flex-col items-center gap-2 py-8 text-center text-sm">
    {query.isError ? <p role="alert">No se pudieron cargar las órdenes del informe.</p>
      : <p role="status" className="text-muted-foreground">Cargando órdenes…</p>}
  </Panel>;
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
    <div className="grid min-w-0 gap-3 xl:auto-rows-[392px] xl:grid-cols-2">
      <OrderVolume data={data} year={year} />
      <ClosureMatrix data={data} branch={branch} />
      <TimeTypeMix data={data} />
      <Workload data={data} />
      <EquipmentReturns data={data} />
      <CustomerConcentration data={data} />
    </div>
  </>;
}
