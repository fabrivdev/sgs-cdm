import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CircleAlert, CircleCheck, CircleHelp, CircleMinus, Clock3 } from "lucide-react";
import { FilterCustom, FilterSelect } from "@/components/filters/FiltersBar";
import { Panel, SectionHeader } from "@/components/layout/AppPrimitives";
import { CompactListTable, type CompactListColumn } from "@/components/lists/CompactListTable";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TableCell, TableFooter, TableRow } from "@/components/ui/table";
import { useSalesTableSort } from "@/components/ventas/salesTableInteraction";
import { loadUnifiedCoverage } from "@/lib/unifiedCoverage";
import { cn } from "@/lib/utils";
import { crossSellReport, verifiedCustomers, type crossSellPark } from "./customerCrossSell";
import type { ReportWindow } from "./model";

type Report = ReturnType<typeof crossSellReport>;
type Customer = Report["customers"][number];
type Cohort = Report["cohorts"]["parts"];
const number = new Intl.NumberFormat("es-PY", { maximumFractionDigits: 1 });
const pct = (value: number, base: number) => base ? number.format(value * 100 / base) + " %" : "—";
const date = (iso: string) => iso.split("-").reverse().join("/");
const stateLabel = { both: "Ambos rubros", parts: "Ofrecer servicio", service: "Ofrecer repuestos",
  neither: "Sin actividad", unverified: "Sin verificar" };

function priority(row: Customer) {
  if (row.segment === "unverified") return null;
  if (row.segment === "neither") return 0;
  if (row.segment === "both") return 1;
  return (row.days ?? 0) >= 90 ? 3 : 2;
}

const signals = {
  high: { label: "Prioridad alta", icon: CircleAlert, color: "text-destructive", title: "90 días o más con actividad en un solo rubro" },
  pending: { label: "Pendiente", icon: Clock3, color: "text-amber-700 dark:text-amber-400", title: "Menos de 90 días con actividad en un solo rubro" },
  both: { label: "Ambos rubros", icon: CircleCheck, color: "text-emerald-700 dark:text-emerald-400", title: "Compró repuestos y recibió servicio en el período" },
  neither: { label: "Sin actividad", icon: CircleMinus, color: "text-muted-foreground", title: "Sin compras netas positivas ni servicio registrado" },
  unverified: { label: "Sin verificar", icon: CircleHelp, color: "text-muted-foreground", title: "Cobertura insuficiente para evaluar al cliente" },
} as const;

function signal(row: Customer) {
  if (row.segment === "parts" || row.segment === "service") return priority(row) === 3 ? signals.high : signals.pending;
  return signals[row.segment];
}

function activityDays(row: Customer, field: "parts" | "service") {
  return row.segment === "unverified" ? null : row[field]?.days ?? 0;
}

function nextStep(row: Customer) {
  return row.segment === "parts" || row.segment === "service" ? stateLabel[row.segment] : null;
}

const columns: CompactListColumn<Customer>[] = [
  { key: "name", label: "Cliente", kind: "text", width: "", value: row => row.name },
  { key: "priority", label: "Estado", kind: "number", width: "", widthPx: 130, value: priority,
    title: row => signal(row).title, render: row => {
      const { label, icon: Icon, color } = signal(row);
      return <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap font-medium", color)}>
        <Icon aria-hidden className="size-3.5 shrink-0" />{label}
      </span>;
    } },
  { key: "step", label: "Próximo paso", kind: "text", width: "", widthPx: 155, value: nextStep,
    render: row => {
      const step = nextStep(row);
      return step ? <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <ArrowRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />{step}
      </span> : <span className="text-muted-foreground">—</span>;
    } },
  { key: "days", label: "Días", kind: "number", width: "", widthPx: 72, align: "right", value: row => row.days,
    title: row => row.days == null ? "—" : row.segment === "both" ? `Cruce en ${row.days} días` : `${row.days} días en un solo rubro` },
  { key: "branch", label: "Sucursal", kind: "text", width: "", widthPx: 110, value: row => row.branch },
  { key: "machines", label: "Máq.", kind: "number", width: "", widthPx: 72, align: "right", value: row => row.machines },
  { key: "partsDays", label: "Días rep.", kind: "number", width: "", widthPx: 85, align: "right", value: row => activityDays(row, "parts") },
  { key: "partsDate", label: "Últ. compra", kind: "date", width: "", widthPx: 112, align: "right", value: row => row.parts?.last,
    render: row => row.parts ? date(row.parts.last) : "—" },
  { key: "serviceDays", label: "Días serv.", kind: "number", width: "", widthPx: 88, align: "right", value: row => activityDays(row, "service") },
  { key: "serviceDate", label: "Últ. servicio", kind: "date", width: "", widthPx: 112, align: "right", value: row => row.service?.last,
    render: row => row.service ? date(row.service.last) : "—" },
];

function Conversion({ label, current, previous, year }: { label: string; current: Cohort; previous?: Cohort; year: string }) {
  const rate = current.eligible ? current.converted[2] / current.eligible : null;
  const prior = previous?.eligible ? previous.converted[2] / previous.eligible : null;
  const change = rate == null || prior == null ? null : (rate - prior) * 100;
  return <span className="inline-flex items-center gap-2 whitespace-nowrap"
    title={`${current.converted[2]} de ${current.eligible} clientes con 90 días observables · 30 d: ${pct(current.converted[0], current.eligible)} · 60 d: ${pct(current.converted[1], current.eligible)}`}>
    <span>{label}</span><strong>{pct(current.converted[2], current.eligible)}</strong>
    {previous && <span className="text-muted-foreground">{year} · {pct(previous.converted[2], previous.eligible)}</span>}
    {change != null && <span className={cn("font-semibold tabular-nums", change > 0 ? "text-emerald-700 dark:text-emerald-400" : change < 0 && "text-destructive")}>
      {change > 0 ? "+" : ""}{number.format(change)} p. p.
    </span>}
  </span>;
}

function CustomerTable({ report, comparison, previous, priorYear }: { report: Report; comparison?: Report; previous?: Report; priorYear: string }) {
  const byAge = useMemo(() => [...report.customers].sort((a, b) => (b.days ?? -1) - (a.days ?? -1)
    || b.machines - a.machines || a.name.localeCompare(b.name, "es")), [report.customers]);
  const { ordered, sort, toggleSort } = useSalesTableSort(byAge, columns, { key: "priority", direction: "desc" });
  const open = report.counts.parts + report.counts.service;
  const urgent = report.customers.filter(row => priority(row) === 3).length;
  const withActivity = report.total - report.counts.neither;
  return <CompactListTable rows={ordered} columns={columns} id={row => row.id}
    label="Venta cruzada por cliente" sort={sort} onSort={toggleSort}
    className="min-w-[1120px] max-sm:[&_td>div]:whitespace-nowrap"
    footer={<TableFooter className="whitespace-nowrap bg-muted text-xs md:sticky md:bottom-0 md:z-[1]">
      <TableRow className="h-9">
        <TableCell colSpan={10}>
          {number.format(report.customers.length)} clientes · {number.format(report.counts.both)} en ambos rubros ({pct(report.counts.both, withActivity)} de quienes tuvieron actividad) · {number.format(open)} oportunidades · <span className={cn(urgent > 0 && "text-destructive")}>{number.format(urgent)} de prioridad alta</span>
          {report.excluded > 0 && " · " + number.format(report.excluded) + " sin verificar"}
        </TableCell>
      </TableRow>
      {comparison && <TableRow className="h-9">
        <TableCell colSpan={10}>
          <div className="inline-flex items-center gap-4">
            <span className="text-muted-foreground">Conversión a 90 días</span>
            <Conversion label="Repuestos → Servicio" current={comparison.cohorts.parts} previous={previous?.cohorts.parts} year={priorYear} />
            <Conversion label="Servicio → Repuestos" current={comparison.cohorts.service} previous={previous?.cohorts.service} year={priorYear} />
          </div>
        </TableCell>
      </TableRow>}
    </TableFooter>}
  />;
}

type CustomerPark = ReturnType<typeof crossSellPark>;
type CustomerFilters = { branch: string; search: string; state: string };

export function CustomerReportFilters({ park, filters, onChange }: {
  park?: CustomerPark; filters: CustomerFilters; onChange: (value: CustomerFilters) => void;
}) {
  const branches = [...new Set(park?.map(row => row.branch))].sort((a, b) => a.localeCompare(b, "es"));
  return <>
    <FilterCustom label="Buscar cliente">
      <Input type="search" aria-label="Buscar cliente" placeholder="Nombre del cliente" value={filters.search}
        onChange={event => onChange({ ...filters, search: event.target.value })} />
    </FilterCustom>
    <FilterSelect label="Sucursal" value={filters.branch} onChange={branch => onChange({ ...filters, branch })}
      placeholder="Sucursal" options={[{ value: "all", label: "Todas las sucursales" }, ...branches.map(label => ({ label, value: label }))]} />
    <FilterSelect label="Estado" value={filters.state} onChange={state => onChange({ ...filters, state })}
      placeholder="Estado" options={[
        { value: "all", label: "Todos los estados" }, { value: "high", label: "Prioridad alta" },
        ...Object.entries(stateLabel).map(([value, label]) => ({ value, label })),
      ]} />
  </>;
}

export function CustomersTab({ userId, current, previous, park, parkError, retryPark, filters: { branch, search, state } }: {
  userId?: string; current: ReportWindow; previous: ReportWindow; park?: CustomerPark;
  parkError: boolean; retryPark: () => void; filters: CustomerFilters;
}) {
  const currentQuery = useQuery({ queryKey: ["oportunidades-repuestos-servicio", userId, current.from, current.to],
    queryFn: ({ signal }) => loadUnifiedCoverage(current.from, current.to, signal), enabled: !!userId, staleTime: 60_000 });
  const priorQuery = useQuery({ queryKey: ["oportunidades-repuestos-servicio", userId, previous.from, previous.to],
    queryFn: ({ signal }) => loadUnifiedCoverage(previous.from, previous.to, signal), enabled: !!userId, staleTime: 60_000 });
  const reports = useMemo(() => {
    if (!park || !currentQuery.data) return;
    const needle = search.trim().toLocaleUpperCase("es");
    const scoped = park.filter(row => (branch === "all" || row.branch === branch) && row.name.toLocaleUpperCase("es").includes(needle));
    const activity = crossSellReport(currentQuery.data, scoped);
    const allowed = new Set(activity.customers.filter(row => state === "high" ? priority(row) === 3 : row.segment === state).map(row => row.id));
    const selected = state === "all" ? scoped : scoped.filter(row => allowed.has(row.id));
    const current = state === "all" ? activity : crossSellReport(currentQuery.data, selected);
    if (state !== "all") return { current };
    if (!priorQuery.data) return { current, comparison: current };
    const currentOwners = verifiedCustomers(currentQuery.data);
    const priorOwners = verifiedCustomers(priorQuery.data);
    const comparable = selected.filter(row => currentOwners.has(row.id) && priorOwners.has(row.id));
    return { current, comparison: crossSellReport(currentQuery.data, comparable),
      previous: crossSellReport(priorQuery.data, comparable) };
  }, [park, currentQuery.data, priorQuery.data, branch, search, state]);
  const error = currentQuery.isError || parkError;
  return <Panel>
    <SectionHeader title="Venta cruzada por cliente" />
    {reports ? reports.current.customers.length ? <CustomerTable report={reports.current} comparison={reports.comparison}
      previous={reports.previous} priorYear={previous.from.slice(0, 4)} />
      : <p className="py-6 text-center text-sm text-muted-foreground">Sin clientes para este filtro.</p>
      : <div className="space-y-2 py-6 text-center text-sm">
        <p role={error ? "alert" : "status"}>{error ? "No se pudieron cargar los datos de clientes." : "Cargando clientes…"}</p>
        {error && <Button size="sm" variant="outline" onClick={() => { void currentQuery.refetch(); retryPark(); }}>Reintentar</Button>}
      </div>}
  </Panel>;
}
