import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CircleHelp } from "lucide-react";
import { PageShell, PageHeader, Panel, SectionHeader, KpiItem, KpiStrip } from "@/components/layout/AppPrimitives";
import { FiltersBar, FilterSelect } from "@/components/filters/FiltersBar";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SectionActionsMenu } from "@/components/exports/SectionActionsMenu";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { loadUnifiedCoverage, unifiedCoverageProjection } from "@/lib/unifiedCoverage";
import { cn } from "@/lib/utils";
import { loadReportBilling, loadReportOrders, MIN_YEAR, MONTHS, summarizeReport, TIME_LABELS, TIME_TYPES, yearWindow } from "@/features/service-report/model";
import { OrdersReportFilters, OrdersReportTab, useOrdersReportQuery } from "@/features/service-report/OrdersReportTab";
import { OpportunitiesTab } from "@/features/service-report/OpportunitiesTab";
import { customerPrintFilters, CustomerReportFilters, CustomersTab } from "@/features/service-report/CustomersTab";
import { crossSellPark } from "@/features/service-report/customerCrossSell";
import { loadOpportunityPark } from "@/features/service-report/opportunities";
import { OperatingResultTab } from "@/features/service-report/OperatingResultTab";
import { loadOperatingResult } from "@/features/service-report/operatingResult";
import { reportPrintState, reportTabTitles, ServiceReportTab, useServiceReportPrint, type ReportTabId } from "@/features/service-report/serviceReportPrint";

const emptyCustomerFilters = { branch: "all", search: "", state: "all" };

const number = new Intl.NumberFormat("es-PY", { maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat("es-PY", { maximumFractionDigits: 0 });
const dollar = (value: number) => value < 0 ? "−$" + integer.format(-value) : "$" + integer.format(value);
const moneyAxis = (value: number) => value ? "$" + number.format(value / 1000) + " mil" : "$0";
const percent = (value: number | null | undefined) => value == null ? "—" : number.format(value) + " %";
const change = (current: number, previous: number) => previous > 0 ? (current / previous - 1) * 100 : null;
const deltaText = (value: number | null) => value == null ? "—" : (value > 0 ? "+" : "") + percent(value);
const tone = (value: number | null) => value == null || value === 0 ? "default" : value > 0 ? "positive" : "danger";
const priorBar = "hsl(var(--muted-foreground) / 0.58)";
const actualBar = "hsl(var(--primary))";
const priorInternal = "hsl(var(--muted-foreground) / 0.24)";
const actualInternal = "hsl(var(--primary) / 0.28)";
const panelGrid = "grid min-w-0 gap-3 xl:grid-cols-2";
type Summary = ReturnType<typeof summarizeReport>;
type Period = Summary["current"];

function plotTitle(title: string) {
  return <SectionHeader title={title} />;
}

function Chart({ title, rows, current, previous, money = false, singleLabel }: {
  title: string;
  rows: Array<{ name: string; current: number; previous?: number; currentInternal?: number; previousInternal?: number }>;
  current?: number; previous?: number; money?: boolean; singleLabel?: string;
}) {
  const hasInternal = rows.some(row => row.currentInternal || row.previousInternal);
  const format = money ? dollar : integer.format;
  return <Panel>
    {plotTitle(title)}
    {!rows.length ? <p className="py-8 text-center text-sm text-muted-foreground">Sin datos para el período.</p> :
      <div className="mt-1 h-[236px] min-w-0" role="img" aria-label={title + ". " + rows.map(row =>
        row.name + ": " + (previous === undefined || row.previous === undefined ? "" : (previous + " " + format(row.previous + (row.previousInternal ?? 0)) + ", ")) +
        (current ?? "") + " " + format(row.current + (row.currentInternal ?? 0))).join("; ")}>
        <ResponsiveContainer width="100%" height="100%" debounce={80}>
          <BarChart data={rows} barGap={3} margin={{ top: 10, right: 4, left: 0, bottom: 0 }} stackOffset="sign">
            <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="name" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={5} />
            <YAxis width={money ? 61 : 33} tickFormatter={money ? moneyAxis : integer.format} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} />
            <Tooltip formatter={value => format(Number(value))} cursor={{ fill: "hsl(var(--muted))", opacity: 0.5 }} />
            <Legend content={() => <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 pt-1 text-xs text-muted-foreground">
              {previous !== undefined && <span><i className="mr-1 inline-block size-2.5 rounded-sm align-middle" style={{ background: priorBar }} />{previous}</span>}
              <span><i className="mr-1 inline-block size-2.5 rounded-sm align-middle" style={{ background: actualBar }} />{current ?? singleLabel ?? "Facturado"}</span>
              {hasInternal && <span><i className="mr-1 inline-block size-2.5 rounded-sm align-middle" style={{ background: actualInternal }} />Interno sin facturar</span>}
            </div>} />
            {previous !== undefined && <Bar dataKey="previous" name={String(previous)} stackId="previous" fill={priorBar} maxBarSize={34} isAnimationActive={false} />}
            {previous !== undefined && hasInternal && <Bar dataKey="previousInternal" name={"Interno " + previous} stackId="previous" fill={priorInternal} maxBarSize={34} isAnimationActive={false} />}
            <Bar dataKey="current" name={String(current ?? singleLabel)} stackId="current" fill={actualBar} maxBarSize={34} isAnimationActive={false} />
            {hasInternal && <Bar dataKey="currentInternal" name={"Interno " + current} stackId="current" fill={actualInternal} maxBarSize={34} isAnimationActive={false} />}
          </BarChart>
        </ResponsiveContainer>
      </div>}
  </Panel>;
}

function ComparisonTable({ summary }: { summary: Summary }) {
  const { current, previous } = summary;
  const types = TIME_TYPES.filter(type => type === "Cliente" || type === "Garantia" || type === "Interno" || current.billedType[type] || previous.billedType[type]);
  const rows = [
    ...types.map(type => ({ label: TIME_LABELS[type] + (type === "Garantia" ? " facturada" : ["Cliente", "Interno"].includes(type) ? " facturado" : ""), value: (p: Period) => dollar(p.billedType[type]) })),
    { label: "Total facturado", value: (p: Period) => dollar(p.invoiced), strong: true },
    { label: "Garantía valorizada en OS", value: (p: Period) => dollar(p.warranty) },
    { label: "Interno valorizado en OS", value: (p: Period) => dollar(p.internal) },
    { label: "Total con interno valorizado", value: (p: Period) => dollar(p.total), strong: true },
    { label: "% facturado a Cliente", value: (p: Period) => percent(p.clientShare), strong: true },
  ];
  return <Panel>
    {plotTitle("MO + KM por tipo de tiempo")}
    <table className="mt-1 w-full table-fixed text-xs sm:text-[13px]">
      <thead className="border-b text-muted-foreground"><tr><th scope="col" className="w-1/2 py-2 text-left">Concepto</th><th scope="col" className="text-right">{previous.year}</th><th scope="col" className="pr-1 text-right">{current.year}</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.label} className={cn("border-b last:border-0", "strong" in row && row.strong && "bg-primary/10 font-semibold")}>
        <th scope="row" className="px-1 py-1.5 text-left font-medium">{row.label}</th>
        <td className="text-right tabular-nums">{row.value(previous)}</td>
        <td className="pr-1 text-right font-medium tabular-nums">{row.value(current)}</td>
      </tr>)}</tbody>
    </table>
  </Panel>;
}

function AnnualEvolution({ summary, cutoff }: { summary: Summary; cutoff: string }) {
  const { current, previous, history } = summary;
  const totals = history.map(row => row.invoiced + row.internal);
  const max = Math.max(1, ...history.map(row => Math.max(0, row.invoiced) + Math.max(0, row.internal)));
  const min = Math.min(0, ...history.map(row => Math.min(0, row.invoiced) + Math.min(0, row.internal)));
  const scale = 100 / (max - min);
  const baseline = -min * scale;
  return <Panel>
    <SectionHeader title="Evolución anual" actions={<span className="text-xs text-muted-foreground">MO + KM · {cutoff}</span>} />
    {history.length ? <ol className="mt-6 grid grid-cols-4 gap-2 text-center text-xs sm:gap-4">
      {history.map((row, index) => {
        const total = totals[index];
        const baseBottom = baseline + Math.min(0, row.invoiced) * scale;
        const internalBottom = baseline + (row.internal >= 0 ? Math.max(0, row.invoiced) : Math.min(0, row.invoiced) + row.internal) * scale;
        const top = baseline + (Math.max(0, row.invoiced) + Math.max(0, row.internal)) * scale;
        const isCurrent = Number(row.name) === current.year;
        const prior = history[index - 1];
        const variance = prior && Number(prior.name) + 1 === Number(row.name) && prior.comparableWithValuation === row.comparableWithValuation
          ? change(total, totals[index - 1]) : null;
        return <li key={row.name} className="min-w-0" aria-label={row.name + ": " + dollar(total) + (variance == null ? "" : ", " + deltaText(variance))}>
          <div className="relative mx-auto h-36">
            <div className="absolute inset-x-0 border-t border-border" style={{ bottom: baseline + "%" }} />
            <div className="absolute inset-x-[20%] rounded-t-sm" style={{ bottom: baseBottom + "%", height: Math.abs(row.invoiced) * scale + "%", backgroundColor: isCurrent ? actualBar : priorBar }} />
            <div className="absolute inset-x-[20%] rounded-t-sm" style={{ bottom: internalBottom + "%", height: Math.abs(row.internal) * scale + "%", backgroundColor: isCurrent ? actualInternal : priorInternal }} />
            <span className={cn("absolute inset-x-0 mb-1 whitespace-nowrap text-[10px] font-semibold tabular-nums sm:text-xs", isCurrent && "text-foreground")}
              style={{ bottom: top + "%" }}>{dollar(total)}</span>
          </div>
          <p className="mt-2 font-medium">{row.name}</p>
          <p className={cn("mt-1 min-h-4 font-medium tabular-nums", variance != null && variance > 0 && "text-emerald-700 dark:text-emerald-400", variance != null && variance < 0 && "text-destructive")}>
            {variance != null ? deltaText(variance) : ""}
          </p>
        </li>;
      })}
    </ol> : <p className="py-8 text-center text-sm text-muted-foreground">Sin datos para el período.</p>}
    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t pt-3">
      <h3 className="text-xs font-semibold sm:text-sm">Técnicos con horas en OS</h3>
      <dl className="flex gap-5 text-center sm:gap-8">
        {[previous, current].map(period => <div key={period.year} className="min-w-12">
          <dt className="text-xs text-muted-foreground">{period.year}</dt>
          <dd className={cn("text-lg font-semibold leading-tight tabular-nums", period.year === current.year && "text-emerald-700 dark:text-emerald-400")}>{period.hasOrders ? period.technicians : "—"}</dd>
        </div>)}
      </dl>
    </div>
  </Panel>;
}

function HoursTable({ summary }: { summary: Summary }) {
  const { current, previous } = summary;
  const types = TIME_TYPES.filter(type => type === "Cliente" || type === "Garantia" || type === "Interno" || current.hours[type] || previous.hours[type]);
  const maximum = Math.max(1, ...[previous, current].flatMap(period => period.monthly.flatMap(month => types.map(type => month.hours[type]))));
  const color = (hours: number) => hours > 0 ? { backgroundColor: "hsl(var(--primary) / " + (0.04 + (hours / maximum) ** 0.65 * 0.23) + ")" } : undefined;
  const total = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const variance = change(current.totalHours, previous.totalHours);
  return <Panel>
    <SectionHeader title="Horas de OS por mes y tipo de tiempo" actions={<span className={cn("text-xs font-semibold", variance != null && variance > 0 && "text-emerald-700 dark:text-emerald-400", variance != null && variance < 0 && "text-destructive")}>{deltaText(variance)}</span>} />
    {[previous, current].map(period => <div key={period.year} className="mt-3">
      <h3 className="rounded bg-muted px-2 py-1 text-xs font-semibold">{period.year}</h3>
      <table className="hidden w-full table-fixed text-xs tabular-nums lg:table">
        <thead className="text-muted-foreground"><tr><th scope="col" className="w-28 py-2 text-left">Tipo de tiempo</th>{period.monthly.map(month => <th scope="col" key={month.name} className="text-right">{month.name}</th>)}<th scope="col" className="text-right">Total h</th></tr></thead>
        <tbody>{types.map(type => <tr key={type} className="border-t"><th scope="row" className="py-1.5 text-left font-medium">{TIME_LABELS[type]}</th>
          {period.monthly.map(month => <td key={month.name} style={color(month.hours[type])} className="px-1 text-right">{number.format(month.hours[type])}</td>)}
          <td className="px-1 text-right font-semibold">{number.format(period.hours[type])}</td></tr>)}
          <tr className="border-t bg-muted/60 font-semibold"><th scope="row" className="py-1.5 text-left">Total</th>{period.monthly.map(month => <td key={month.name} className="px-1 text-right">{number.format(total(Object.values(month.hours)))}</td>)}<td className="px-1 text-right">{number.format(period.totalHours)}</td></tr>
        </tbody>
      </table>
      <table className="w-full table-fixed text-xs tabular-nums lg:hidden">
        <thead className="text-muted-foreground"><tr><th scope="col" className="py-2 text-left">Mes</th>{types.map(type => <th scope="col" key={type} className="break-words text-right">{TIME_LABELS[type]}</th>)}<th scope="col" className="text-right">Total h</th></tr></thead>
        <tbody>{period.monthly.map(month => <tr key={month.name} className="border-t"><th scope="row" className="py-1.5 text-left font-medium">{month.name}</th>
          {types.map(type => <td key={type} style={color(month.hours[type])} className="text-right">{number.format(month.hours[type])}</td>)}
          <td className="text-right font-medium">{number.format(total(Object.values(month.hours)))}</td></tr>)}
          <tr className="border-t bg-muted/60 font-semibold"><th scope="row" className="py-1.5 text-left">Total</th>{types.map(type => <td key={type} className="text-right">{number.format(period.hours[type])}</td>)}<td className="text-right">{number.format(period.totalHours)}</td></tr>
        </tbody>
      </table>
    </div>)}
  </Panel>;
}

function QueryState({ error, retry }: { error?: boolean; retry: () => void }) {
  return <Panel className="flex flex-col items-center gap-2 py-8 text-center text-sm" >
    {error ? <><p role="alert">No se pudieron cargar los datos del informe.</p><Button variant="outline" size="sm" onClick={retry}>Reintentar</Button></> : <p role="status" className="text-muted-foreground">Cargando informe…</p>}
  </Panel>;
}

function Coverage({ coverage, loading, error, retry, canSeeParts }: {
  coverage?: { service: number | null; parts: number | null; both: number | null; owners: number };
  loading: boolean; error: boolean; retry: () => void; canSeeParts: boolean;
}) {
  if (!coverage && (loading || error)) return <QueryState error={error} retry={retry} />;
  const rows = [{ label: "Servicio", value: coverage?.service }, ...(canSeeParts ? [
    { label: "Repuestos", value: coverage?.parts }, { label: "Servicio o repuestos", value: coverage?.both },
  ] : [])];
  return <Panel>
    <SectionHeader title="Cobertura de posventa" actions={coverage && <span className="text-xs text-muted-foreground">{coverage.owners} clientes del parque</span>} />
    <dl className="mt-2 space-y-4 pb-2">
      {rows.map(row => <div key={row.label}>
        <div className="flex justify-between gap-2 text-sm"><dt>{row.label}</dt><dd className="font-semibold tabular-nums">{percent(row.value)}</dd></div>
        {row.value != null && <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: row.value + "%" }} /></div>}
      </div>)}
    </dl>
  </Panel>;
}

const localNow = () => {
  const parts = new Intl.DateTimeFormat("en", { timeZone: "America/Asuncion", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts();
  return { year: Number(parts.find(part => part.type === "year")?.value),
    month: Number(parts.find(part => part.type === "month")?.value), day: Number(parts.find(part => part.type === "day")?.value) };
};

export default function ServiceReport() {
  const { user, hasSectionAccess, isAdmin, isGerencia } = useAuth();
  const now = localNow();
  const lastYear = now.year;
  const lastMonth = now.month;
  const [year, setYear] = useState(lastYear);
  const [month, setMonth] = useState(lastMonth);
  const canBill = hasSectionAccess("servicios.ventas");
  const canSeeResult = (isAdmin || isGerencia) && canBill && hasSectionAccess("servicios.ordenes");
  const canCover = hasSectionAccess("parque.maquinas");
  const canSeeParts = hasSectionAccess("repuestos.ventas");
  const canSeeParkOpportunities = canCover && canSeeParts && hasSectionAccess("parque.clientes");
  const [view, setView] = useState<ReportTabId>(canBill ? "servicios" : "posventa");
  const [branch, setBranch] = useState("all");
  const [brand, setBrand] = useState("all");
  const [customerFilters, setCustomerFilters] = useState(emptyCustomerFilters);
  const activeView = (!canBill && view === "servicios") || (!canSeeParkOpportunities && view === "clientes")
    || (!canSeeResult && view === "resultado") ? "posventa" : view;
  const cutoffDay = year === now.year && month === now.month ? now.day : undefined;
  const dates = yearWindow(year, month, cutoffDay);
  const availableTabs = (Object.keys(reportTabTitles) as ReportTabId[]).filter(tab =>
    (tab !== "servicios" || canBill) && (tab !== "resultado" || canSeeResult)
    && ((tab !== "clientes" && tab !== "oportunidades") || canSeeParkOpportunities));
  const printing = useServiceReportPrint(activeView, availableTabs, JSON.stringify([user?.id, availableTabs, activeView, dates.to, branch, brand, customerFilters]));
  const loads = (tab: ReportTabId) => activeView === tab || Boolean(printing.plan?.tabs.includes(tab));
  const customerView = activeView === "clientes";
  const customersPark = useQuery({ queryKey: ["oportunidades-parque-chasis", user?.id],
    queryFn: ({ signal }) => loadOpportunityPark(signal), select: crossSellPark,
    enabled: Boolean(user?.id) && loads("clientes"), staleTime: 60_000 });
  const activeCustomerFilters = Number(!!customerFilters.search.trim())
    + Number(customerFilters.branch !== "all") + Number(customerFilters.state !== "all");
  const cutoff = "Ene–" + MONTHS[month - 1] + (cutoffDay && dates.to !== yearWindow(year, month).to ? " · al " + cutoffDay : "");
  const operationalOrders = useOrdersReportQuery(user?.id, dates.to, loads("ordenes"));
  const operatingResult = useQuery({
    queryKey: ["servicios-informe-resultado", user?.id, dates.from, dates.to],
    queryFn: ({ signal }) => loadOperatingResult(dates, signal),
    enabled: Boolean(user?.id && canSeeResult) && loads("resultado"),
    staleTime: 60_000,
  });
  const orders = useQuery({
    queryKey: ["servicios-informe-os", user?.id, dates.to],
    queryFn: ({ signal }) => loadReportOrders(yearWindow(Math.max(MIN_YEAR, year - 2)).from, dates.to, signal),
    enabled: loads("servicios") || loads("posventa"),
    staleTime: 60_000,
  });
  const billing = useQuery({
    queryKey: ["servicios-informe-ventas", user?.id, dates.to],
    queryFn: ({ signal }) => loadReportBilling(year, month, signal, cutoffDay),
    enabled: canBill && loads("servicios"),
    staleTime: 60_000,
  });
  const technicians = useQuery({
    queryKey: ["servicios-informe-tecnicos", user?.id],
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("servicios_listar_tecnicos_activos").abortSignal(signal);
      if (error) throw error;
      return new Set(data.map(row => row.id)).size;
    },
    enabled: canBill && loads("servicios"),
    staleTime: 60_000,
  });
  const coverage = useQuery({
    queryKey: ["servicios-informe-cobertura", user?.id, dates.to, canSeeParts],
    queryFn: async ({ signal }) => {
      const source = await loadUnifiedCoverage(dates.from, dates.to, signal);
      const project = (parts: ("services" | "parts")[]) => unifiedCoverageProjection(source, dates.from, dates.to, parts)?.percent ?? null;
      return { service: project(["services"]), parts: canSeeParts ? project(["parts"]) : null,
        both: canSeeParts ? project(["services", "parts"]) : null, owners: source.owners.length };
    },
    enabled: canCover && loads("posventa"),
    staleTime: 60_000,
  });
  const summary = useMemo(() => summarizeReport(orders.data ?? [], canBill ? billing.data : undefined, year, month, cutoffDay),
    [orders.data, canBill, billing.data, year, month, cutoffDay]);
  const { current, previous } = summary;
  const monthOptions = MONTHS.slice(0, year === lastYear ? lastMonth : 12)
    .map((label, i) => ({ label: year === now.year && i + 1 === now.month ? label + " · al " + now.day : label, value: String(i + 1) }));
  const years = Array.from({ length: Math.max(1, lastYear - MIN_YEAR + 1) }, (_, i) => lastYear - i);
  const progressRows = (key: "machines" | "customers") => current.monthly.map((m, i) => ({ name: m.name, current: m[key], previous: previous.monthly[i][key] }));
  const totalChange = change(current.total, previous.total);
  const machineChange = change(current.machines, previous.machines);
  const customerChange = change(current.customers, previous.customers);
  const printTab = { active: activeView, plan: printing.plan, period: year + " · " + cutoff };
  return <Tabs value={activeView} onValueChange={tab => setView(tab as ReportTabId)} className="min-w-0">
    <PageShell rootRef={printing.rootRef}>
      <PageHeader title="Informe" tabs={<TabsList aria-label="Vistas del informe de servicios"
        className={canSeeParkOpportunities || canSeeResult ? "max-[520px]:grid max-[520px]:grid-cols-3" : undefined}>
        {canBill && <TabsTrigger value="servicios">Servicios</TabsTrigger>}
        <TabsTrigger value="ordenes">Órdenes</TabsTrigger>
        <TabsTrigger value="posventa">Atención</TabsTrigger>
        <TabsTrigger value="oportunidades">Oportunidades</TabsTrigger>
        {canSeeParkOpportunities && <TabsTrigger value="clientes">Clientes</TabsTrigger>}
        {canSeeResult && <TabsTrigger value="resultado">Resultado</TabsTrigger>}
      </TabsList>} />
      <FiltersBar key={customerView ? "clientes" : "informe"} mobileContext={year + " · " + cutoff}
        secondaryActions={user?.id && availableTabs.includes(activeView) && <SectionActionsMenu options={printing.actions} />}
        search={customerView ? { value: customerFilters.search, placeholder: "Buscar cliente",
          ariaLabel: "Buscar cliente", onChange: search => setCustomerFilters(filters => ({ ...filters, search })) } : undefined}
        activeCount={customerView ? activeCustomerFilters : activeView === "ordenes" ? Number(branch !== "all") + Number(brand !== "all") : 0}
        onClear={customerView ? () => setCustomerFilters(emptyCustomerFilters)
          : activeView === "ordenes" ? () => { setBranch("all"); setBrand("all"); } : undefined}>
        <FilterSelect label="Año" placeholder="Año" value={String(year)} options={years.map(y => ({ label: String(y), value: String(y) }))}
          onChange={value => { const selected = Number(value); setYear(selected); if (selected === lastYear) setMonth(m => Math.min(m, lastMonth)); }} />
        <FilterSelect label="Acumulado hasta" placeholder="Mes" value={String(month)} options={monthOptions} onChange={value => setMonth(Number(value))} />
        {activeView === "ordenes" && <OrdersReportFilters rows={operationalOrders.data} branch={branch} brand={brand}
          setBranch={setBranch} setBrand={setBrand} />}
        {customerView && <CustomerReportFilters park={customersPark.data} filters={customerFilters} onChange={setCustomerFilters} />}
      </FiltersBar>
      <ServiceReportTab id="ordenes" {...printTab} state={reportPrintState([operationalOrders])}
        filters={[branch !== "all" ? branch : "", brand !== "all" ? brand : ""].filter(Boolean).join(" · ")}>
        <OrdersReportTab key={[dates.to, branch, brand].join("|")} query={operationalOrders}
          year={year} month={month} cutoffDay={cutoffDay} branch={branch} brand={brand} />
      </ServiceReportTab>
      <ServiceReportTab id="oportunidades" {...printTab}>
        <OpportunitiesTab userId={user?.id} current={dates} previous={yearWindow(year - 1, month, cutoffDay)} canSeeParts={canSeeParkOpportunities} />
      </ServiceReportTab>
      {canSeeParkOpportunities && <ServiceReportTab id="clientes" {...printTab} filters={customerPrintFilters(customerFilters)}>
        <CustomersTab userId={user?.id} current={dates}
          park={customersPark.data} parkError={customersPark.isError} retryPark={() => void customersPark.refetch()} filters={customerFilters} />
      </ServiceReportTab>}
      {canBill && <ServiceReportTab id="servicios" {...printTab} state={reportPrintState([orders, billing, technicians])}>
        {!orders.data || !billing.data ? <QueryState error={orders.isError || billing.isError} retry={() => { void orders.refetch(); void billing.refetch(); }} /> : <>
          <KpiStrip>
            <KpiItem label={"Total MO + KM · " + previous.year} value={dollar(previous.total)} />
            <KpiItem label={"Total MO + KM · " + current.year} value={dollar(current.total)} />
            <KpiItem label="Variación interanual" value={deltaText(totalChange)} tone={tone(totalChange)} />
            <KpiItem label="Técnicos activos hoy" value={technicians.data ?? (technicians.isPending ? "…" : "—")}
              detail={technicians.isError ? <button className="underline" onClick={() => void technicians.refetch()}>Reintentar</button> : undefined} />
          </KpiStrip>
          <div className={panelGrid} data-service-print-grid>
            <Chart title="MO + KM por mes" money current={year} previous={year - 1} rows={current.monthly.map((row, i) => ({
              name: row.name, current: row.invoiced, currentInternal: row.internal,
              previous: previous.monthly[i].invoiced, previousInternal: previous.monthly[i].internal,
            }))} />
            <ComparisonTable summary={summary} />
          </div>
          <div className="grid min-w-0 gap-3 2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" data-service-print-grid>
            <HoursTable summary={summary} />
            <AnnualEvolution summary={summary} cutoff={cutoff} />
          </div>
        </>}
      </ServiceReportTab>}
      <ServiceReportTab id="posventa" {...printTab} state={reportPrintState(canCover ? [orders, coverage] : [orders])}>
        {!orders.data ? <QueryState error={orders.isError} retry={() => void orders.refetch()} /> : <>
          <KpiStrip>
            <KpiItem label="Máquinas atendidas" value={current.machines} detail={deltaText(machineChange) + " interanual"} tone={tone(machineChange)} />
            <KpiItem label="Clientes externos atendidos" value={current.customers} detail={deltaText(customerChange) + " interanual"} tone={tone(customerChange)} />
            <KpiItem label="Clientes nuevos en servicio" value={current.newCustomers ?? "—"}
              detail={current.newCustomers !== null ? "Sin OS registrada en " + previous.year : "Sin base de comparación"} icon={<CircleHelp aria-hidden />} />
            {canCover && <KpiItem label="Cobertura de servicio" value={coverage.isPending ? "…" : percent(coverage.data?.service)} />}
          </KpiStrip>
          <div className={panelGrid} data-service-print-grid>
            <Chart title="Máquinas atendidas · acumulado" rows={progressRows("machines")} current={year} previous={previous.hasOrders ? year - 1 : undefined} />
            <Chart title="Clientes atendidos · acumulado" rows={progressRows("customers")} current={year} previous={previous.hasOrders ? year - 1 : undefined} />
            <Chart title="Clientes nuevos en servicio" singleLabel={String(year)}
              rows={current.newCustomers === null ? [] : current.monthly.map(row => ({ name: row.name, current: row.newCustomers }))} />
            {canCover && <Coverage coverage={coverage.data} error={coverage.isError} loading={coverage.isPending}
              retry={() => void coverage.refetch()} canSeeParts={canSeeParts} />}
          </div>
        </>}
      </ServiceReportTab>
      {canSeeResult && <ServiceReportTab id="resultado" {...printTab} period={String(year)} state={reportPrintState([operatingResult])}>
        <OperatingResultTab data={operatingResult.data} error={operatingResult.isError} retry={() => void operatingResult.refetch()} />
      </ServiceReportTab>}
    </PageShell>
  </Tabs>;
}
