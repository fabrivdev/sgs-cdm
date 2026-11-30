import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarClock, ChevronRight, ClipboardCheck, ClipboardList, Timer, X } from "lucide-react";
import { FilterSelect } from "@/components/filters/FiltersBar";
import { KpiItem, KpiStrip, Panel, SectionHeader } from "@/components/layout/AppPrimitives";
import { cn } from "@/lib/utils";
import { TIME_LABELS, TIME_TYPES, type TimeType, yearWindow } from "./model";
import {
  AGE_BANDS, type PreparedOrder, loadOrdersReport, prepareOrderReportRows, summarizeOrderHours, summarizeOrdersReport,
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
const legend = { fontSize: 12, paddingTop: 8 };
const dayCount = (value: number | null) => value === null ? "—" : decimal.format(value) + " d";
const displayedCount = (value: number) => value ? integer.format(value) : "—";
const percent = (value: number | null) => value === null ? "—" : decimal.format(value) + " %";
const dataOptions = (values: string[], label: string) =>
  [{ value: all, label }, ...Array.from(new Set(values)).sort((a, b) => a.localeCompare(b, "es"))
    .map(value => ({ value, label: value }))];

type Dashboard = ReturnType<typeof summarizeOrdersReport>;
type Hours = ReturnType<typeof summarizeOrderHours>;
type HoursScope = { kind: "retornos" | "cliente" | "plazo"; key: string };
type SelectScope = (scope: HoursScope) => void;
const hoursControl = "rounded hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const isSelected = (current: HoursScope | null, candidate: HoursScope) =>
  current?.kind === candidate.kind && current.key === candidate.key;
const closureScopeKey = (branch: string, band: number) => branch + "|" + band;
const durationColors = ["#648a47", "#8da553", "#bb9b50", "#c87948", "#ba5b55"];

function KpiComparison({ year, current, previous, unit = "", lowerIsBetter = false }: {
  year: number; current: number | null; previous: number | null; unit?: string; lowerIsBetter?: boolean;
}) {
  if (previous === null || current === null) return <span>Sin dato comparable de {year - 1}</span>;
  const change = current - previous;
  const changePercent = previous > 0 ? change / previous * 100 : null;
  const signed = (value: number) => (value > 0 ? "+" : "") + decimal.format(value);
  const direction = lowerIsBetter ? -change : change;
  return <span className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
    <span>{decimal.format(previous)}{unit} en {year - 1}</span>
    <span className={cn("whitespace-nowrap font-semibold",
      direction > 0 && "text-emerald-700 dark:text-emerald-400", direction < 0 && "text-destructive")}>
      {signed(change)}{unit}{changePercent === null ? "" : " · " + signed(changePercent) + " %"}
    </span>
  </span>;
}

function ClosureDurationBar({ counts, total }: { counts: number[]; total: number }) {
  if (!total) return null;
  const segments = AGE_BANDS.map((band, index) => ({
    label: band.label, color: durationColors[index], share: counts[index] / total * 100,
  }));
  return <div className="mt-1 space-y-0.5" role="img"
    aria-label={"Distribución de cierres por plazo. " + segments.map(segment => segment.label + ": " + percent(segment.share)).join(", ")}>
    <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
      {segments.filter(segment => segment.share > 0).map(segment => <span key={segment.label}
        title={segment.label + " · " + percent(segment.share)}
        style={{ width: segment.share + "%", backgroundColor: segment.color }} />)}
    </div>
    <div className="flex flex-wrap justify-between gap-x-1 text-[9px] leading-3 tabular-nums" aria-hidden="true">
      {segments.map(segment => <span key={segment.label} className="whitespace-nowrap">
        <i className="mr-0.5 inline-block size-1.5 rounded-full" style={{ backgroundColor: segment.color }} />
        {segment.label.replace(" d", "")}
      </span>)}
    </div>
  </div>;
}

function OrdersKpis({ data, year }: { data: Dashboard; year: number }) {
  return <KpiStrip>
    <KpiItem label="Ingresadas" value={integer.format(data.admissions.length)} icon={<ClipboardList />} detailClassName=""
      detail={<KpiComparison year={year} current={data.admissions.length} previous={data.previousObserved ? data.previousAdmissions.length : null} />} />
    <KpiItem label="Cerradas" value={integer.format(data.closures.length)} icon={<ClipboardCheck />} detailClassName=""
      detail={<>
        {data.closedShare !== null && <p><strong className="font-semibold text-foreground">{percent(data.closedShare)}</strong> de las ingresadas cerró al corte</p>}
        <KpiComparison year={year} current={data.closures.length} previous={data.previousClosuresObserved ? data.previousClosures.length : null} />
      </>} />
    <KpiItem label="Pendientes al corte" value={integer.format(data.pending.length)} icon={<CalendarClock />} detailClassName=""
      detail={<>
        {data.pendingShare !== null && <p><strong className="font-semibold text-foreground">{percent(data.pendingShare)}</strong> de las ingresadas sigue pendiente</p>}
        <p>{integer.format(data.pending.filter(row => row.days > 30).length)} con más de 30 días</p>
        {data.previousBacklog !== null && <KpiComparison year={year} current={data.pending.length} previous={data.previousBacklog} lowerIsBetter />}
      </>} />
    <KpiItem label="Mediana de cierre" value={dayCount(data.median)} icon={<Timer />} detailClassName=""
      detail={<>
        {data.p90 !== null && <p>90 % en {dayCount(data.p90)} o menos</p>}
        {data.previousMedian !== null && <KpiComparison year={year} current={data.median} previous={data.previousMedian} unit=" d" lowerIsBetter />}
        <ClosureDurationBar counts={data.durationBands} total={data.dated} />
      </>} />
  </KpiStrip>;
}

function ActiveHoursScope({ label, onClear }: { label: string; onClear: () => void }) {
  return <button type="button" onClick={onClear} aria-label={"Quitar filtro «" + label + "»"}
    className={cn(hoursControl, "mt-1 flex w-fit max-w-full items-center gap-1.5 border border-primary/30 bg-primary/10 px-2 py-1 text-left text-xs font-medium")}>
    <span className="truncate">{label}</span><X aria-hidden className="size-3 shrink-0" />
  </button>;
}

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

function ClosureMatrix({ data, branch, selected, select }: { data: Dashboard; branch: string; selected: HoursScope | null; select: SelectScope }) {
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
          {row.closureBands.map((count, index) => {
            const scope = { kind: "plazo", key: closureScopeKey(row.name, index) } as const;
            return <td key={AGE_BANDS[index].min} className="px-1 py-1">
              {count ? <button type="button" aria-label={"Filtrar horas de " + row.name + " · " + AGE_BANDS[index].label}
                aria-pressed={isSelected(selected, scope)} onClick={() => select(scope)}
                className={cn(hoursControl, "block w-full px-1 py-2 font-semibold aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-primary")}
                style={{ backgroundColor: index >= 3
                ? "hsl(var(--destructive) / " + (0.06 + count / max * 0.17) + ")"
                : "hsl(var(--primary) / " + (0.06 + count / max * 0.25) + ")" }}>
                {integer.format(count)}
              </button> : <span className="block px-1 py-2 text-muted-foreground">—</span>}
            </td>;
          })}
          <td className="px-2 font-semibold">{integer.format(row.dated)}</td>
          <td className="px-2 font-semibold" title={row.opened ? row.closedAtCutoff + " cierres de " + row.opened + " ingresadas" : undefined}>{percent(row.closureShare)}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </Panel>;
}

function Workload({ data, returns, selectedType, scope, clear }: {
  data: Hours; returns: boolean; selectedType: TimeType | null; scope?: string; clear: () => void;
}) {
  const series = TIME_TYPES.filter(type => (!selectedType || type === selectedType) && data.months.some(month => month.hours[type] !== 0));
  return <Panel className={card}>
    <SectionHeader title={returns ? "Horas de retornos cerrados por mes de apertura" : "Horas de OS cerradas por tipo de tiempo"} />
    {(scope || selectedType) && <ActiveHoursScope label={[scope, selectedType && TIME_LABELS[selectedType]].filter(Boolean).join(" · ")} onClear={clear} />}
    {series.length ? <div className={cn(chartClass, "xl:h-0 xl:flex-1")} role="img" aria-label={returns ? "Horas de las órdenes de retorno por mes de apertura" : "Horas registradas en órdenes por mes de cierre y tipo de tiempo"}>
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
    </div> : <p className="py-8 text-center text-sm text-muted-foreground">{scope ? "Sin horas registradas en esta selección." : "Sin horas registradas en los cierres del período."}</p>}
  </Panel>;
}

function TimeTypeMix({ data, returns, scope, clear, selectedType, selectType }: {
  data: Hours; returns: boolean; scope?: string; clear: () => void;
  selectedType: TimeType | null; selectType: (type: TimeType) => void;
}) {
  const slices = TIME_TYPES.map((type, index) => ({
    type, name: TIME_LABELS[type], hours: data.hoursByType[type], color: typeColors[index],
  })).filter(slice => slice.hours > 0).sort((a, b) => b.hours - a.hours);
  const total = slices.reduce((sum, slice) => sum + slice.hours, 0);
  return <Panel className={card}>
    <SectionHeader title="Distribución de horas por tipo de tiempo" />
    {scope && <ActiveHoursScope label={scope} onClear={clear} />}
    {total > 0 ? <div className="grid min-h-0 flex-1 items-center gap-3 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="relative mx-auto h-[210px] w-full max-w-[255px] overflow-hidden" role="img"
        aria-label={slices.map(slice => slice.name + " " + decimal.format(slice.hours / total * 100) + " %").join(", ")}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={slices} dataKey="hours" nameKey="name" innerRadius="68%" outerRadius="94%"
              startAngle={90} endAngle={-270} stroke="hsl(var(--card))" strokeWidth={2} isAnimationActive={false}>
              {slices.map(slice => <Cell key={slice.name} fill={slice.color} cursor="pointer"
                onClick={() => selectType(slice.type)} fillOpacity={!selectedType || selectedType === slice.type ? 1 : 0.35} />)}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div aria-hidden className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xl font-semibold tabular-nums">{decimal.format(total)} h</span>
          <span className="text-xs text-muted-foreground">{returns ? "Retornos cerrados" : "OS cerradas"}</span>
        </div>
      </div>
      <ul className="text-xs">
        {slices.map(slice => <li key={slice.name} className="border-b last:border-0"><button type="button"
          aria-label={"Filtrar evolución por " + slice.name} aria-pressed={selectedType === slice.type}
          onClick={() => selectType(slice.type)}
          className={cn(hoursControl, "grid w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 px-1 py-2.5 text-left aria-pressed:bg-primary/15")}>
          <span><i aria-hidden className="mr-1.5 inline-block size-2.5 rounded-sm" style={{ background: slice.color }} />{slice.name}</span>
          <span className="tabular-nums text-muted-foreground">{decimal.format(slice.hours)} h</span>
          <span className="min-w-12 text-right font-semibold tabular-nums">{percent(slice.hours / total * 100)}</span>
        </button></li>)}
      </ul>
    </div> : <p className="py-8 text-center text-sm text-muted-foreground">{scope ? "Sin horas registradas en esta selección." : "Sin horas registradas en los cierres del período."}</p>}
  </Panel>;
}


function EquipmentReturns({ data, selected, select, leadingType }: {
  data: Dashboard; selected: HoursScope | null; select: SelectScope; leadingType?: string;
}) {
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
        <tbody>{top.map(row => {
          const scope = { kind: "retornos", key: row.name } as const;
          const active = isSelected(selected, scope);
          return <tr key={row.name} className={cn("border-b last:border-0", active && "bg-primary/10")}>
            <th scope="row" className="px-1 text-left font-medium">
              <button type="button" onClick={() => select(scope)} aria-pressed={active} aria-label={"Ver horas de retornos de " + row.name}
                className={cn(hoursControl, "flex w-full items-center justify-between gap-1 break-words px-1 py-2.5 text-left")}>
                {row.name}<ChevronRight aria-hidden className="size-3 shrink-0 text-muted-foreground" />
              </button>
            </th>
            <td className="px-2">
              <div className="grid grid-cols-[minmax(0,1fr)_3.5rem] items-center gap-2">
                <span aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
                  <span className="block h-full rounded-full bg-primary" style={{ width: row.share + "%" }} />
                </span>
                <span className="text-right font-semibold">{percent(row.share)}</span>
              </div>
            </td>
            <td className="whitespace-nowrap px-2 text-right text-muted-foreground">{integer.format(row.returned)} de {integer.format(row.total)}</td>
          </tr>;
        })}</tbody>
      </table>
      {selected?.kind === "retornos" && <p role="status" className="mt-2 text-xs text-muted-foreground">{selected.key} · {leadingType ?? "Sin horas en retornos cerrados"}</p>}
    </div> : <p className="py-8 text-center text-sm text-muted-foreground">{data.returns.length
      ? "No se registraron retornos dentro de los 90 días."
      : "Sin máquinas con 90 días de seguimiento en el período."}</p>}
  </Panel>;
}

function CustomerConcentration({ data, selected, select }: { data: Dashboard; selected: HoursScope | null; select: SelectScope }) {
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
        {top.map(row => {
          const scope = { kind: "cliente", key: row.key } as const;
          return <li key={row.key} className="border-b"><button type="button" aria-pressed={isSelected(selected, scope)}
            aria-label={"Ver horas de " + row.name} onClick={() => select(scope)}
            className={cn(columns, hoursControl, "w-full px-2 text-left aria-pressed:bg-primary/10")}>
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
          </button></li>;
        })}
      </ol>
      {others && <button type="button" aria-label="Ver horas de Otros clientes"
        aria-pressed={selected?.kind === "cliente" && selected.key === ""}
        onClick={() => select({ kind: "cliente", key: "" })}
        className={cn(columns, hoursControl, "w-full rounded-b bg-muted/60 px-2 py-2.5 text-left font-semibold aria-pressed:bg-primary/15")}>
        <span className="col-span-2">Otros</span>
        <span className="whitespace-nowrap text-right"><span className="sr-only">Horas </span>{percent(others.hoursShare)}</span>
        <span className="whitespace-nowrap text-right"><span className="sr-only">Máquinas </span>{percent(others.machineShare)}</span>
      </button>}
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
  const [selected, setSelected] = useState<HoursScope | null>(null);
  const [selectedType, setSelectedType] = useState<TimeType | null>(null);
  const { to } = yearWindow(year, month, cutoffDay);
  const filtered = useMemo(() => (query.data ?? []).filter(row =>
    (branch === all || row.branch === branch) && (brand === all || row.brand === brand)), [query.data, branch, brand]);
  const data = useMemo(() => summarizeOrdersReport(filtered, year, month, cutoffDay, query.data), [filtered, year, month, cutoffDay, query.data]);
  const focus = useMemo(() => {
    if (selected?.kind === "retornos") {
      const row = data.returns.find(row => row.name === selected.key);
      return row && { label: "Retornos · " + row.name, orders: row.orders };
    }
    if (selected?.kind === "cliente") {
      if (selected.key === "") return data.customers.others && { label: "Otros clientes", orders: data.customers.others.orders };
      const row = data.customers.top.find(row => row.key === selected.key);
      return row && { label: row.name, orders: row.orders };
    }
    if (selected?.kind === "plazo") {
      for (const row of data.byBranch) {
        const index = AGE_BANDS.findIndex((_, i) => closureScopeKey(row.name, i) === selected.key);
        if (index !== -1) return { label: row.name + " · " + AGE_BANDS[index].label, orders: row.closureOrders[index] };
      }
    }
    return null;
  }, [data, selected]);
  const returns = selected?.kind === "retornos" && Boolean(focus);
  const hours = useMemo(() => focus
    ? summarizeOrderHours(focus.orders.filter(row => row.closed && row.closed <= to), month, returns ? "opened" : "closed")
    : data, [focus, month, returns, data, to]);
  const maxHours = Math.max(...Object.values(hours.hoursByType));
  const leading = TIME_TYPES.filter(type => maxHours > 0 && hours.hoursByType[type] === maxHours);
  const totalHours = Object.values(hours.hoursByType).reduce((sum, value) => sum + value, 0);
  const leadingType = leading.length ? leading.map(type => TIME_LABELS[type]).join(" y ") + " · "
    + percent(maxHours / totalHours * 100) + (leading.length > 1 ? " cada uno" : " de las horas") : undefined;
  const select: SelectScope = next => {
    setSelected(previous => isSelected(previous, next) ? null : next);
    setSelectedType(null);
  };
  const clear = () => {
    setSelected(null);
    setSelectedType(null);
  };
  if (!query.data) return <Panel className="flex flex-col items-center gap-2 py-8 text-center text-sm">
    {query.isError ? <p role="alert">No se pudieron cargar las órdenes del informe.</p>
      : <p role="status" className="text-muted-foreground">Cargando órdenes…</p>}
  </Panel>;
  return <>
    <OrdersKpis data={data} year={year} />
    <div className="grid min-w-0 gap-3 xl:auto-rows-[392px] xl:grid-cols-2">
      <OrderVolume data={data} year={year} />
      <ClosureMatrix data={data} branch={branch} selected={selected} select={select} />
      <EquipmentReturns data={data} selected={selected} select={select} leadingType={leadingType} />
      <TimeTypeMix data={hours} returns={returns} scope={focus?.label} clear={clear} selectedType={selectedType}
        selectType={type => setSelectedType(previous => previous === type ? null : type)} />
      <CustomerConcentration data={data} selected={selected} select={select} />
      <Workload data={hours} returns={returns} scope={focus?.label} selectedType={selectedType} clear={clear} />
    </div>
  </>;
}
