import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CircleAlert, CircleCheck, CircleHelp, CircleMinus, Clock3 } from "lucide-react";
import { FilterSelect } from "@/components/filters/FiltersBar";
import { Panel, SectionHeader } from "@/components/layout/AppPrimitives";
import { CompactListTable, type CompactListColumn } from "@/components/lists/CompactListTable";
import { Button } from "@/components/ui/button";
import { useSalesTableSort } from "@/components/ventas/salesTableInteraction";
import { loadUnifiedCoverage } from "@/lib/unifiedCoverage";
import { cn } from "@/lib/utils";
import { crossSellCustomers, type crossSellPark } from "./customerCrossSell";
import type { ReportWindow } from "./model";
import { reportPrintState } from "./serviceReportPrint";

type Customer = ReturnType<typeof crossSellCustomers>[number];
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
  { key: "partsDays", label: "Días con compra", kind: "number", width: "", widthPx: 135, align: "right", value: row => activityDays(row, "parts"),
    title: () => "Cantidad de fechas con compras de repuestos en el período" },
  { key: "partsDate", label: "Últ. compra", kind: "date", width: "", widthPx: 112, align: "right", value: row => row.parts?.last,
    render: row => row.parts ? date(row.parts.last) : "—" },
  { key: "serviceDays", label: "Días con servicio", kind: "number", width: "", widthPx: 137, align: "right", value: row => activityDays(row, "service"),
    title: () => "Cantidad de fechas con servicios registrados en el período" },
  { key: "serviceDate", label: "Últ. servicio", kind: "date", width: "", widthPx: 112, align: "right", value: row => row.service?.last,
    render: row => row.service ? date(row.service.last) : "—" },
];

function CustomerTable({ customers }: { customers: Customer[] }) {
  const byAge = useMemo(() => [...customers].sort((a, b) => (b.days ?? -1) - (a.days ?? -1)
    || b.machines - a.machines || a.name.localeCompare(b.name, "es")), [customers]);
  const { ordered, sort, toggleSort } = useSalesTableSort(byAge, columns, { key: "priority", direction: "desc" });
  return <CompactListTable rows={ordered} columns={columns} id={row => row.id} maxVisibleRows={20}
    label="Venta cruzada por cliente" sort={sort} onSort={toggleSort}
    className="min-w-[1120px] max-sm:[&_td>div]:whitespace-nowrap" />;
}

type CustomerPark = ReturnType<typeof crossSellPark>;
type CustomerFilters = { branch: string; search: string; state: string };

export function customerPrintFilters({ branch, search, state }: CustomerFilters) {
  return [
    branch === "all" ? "" : branch,
    search.trim() ? "Búsqueda · " + search.trim() : "",
    state === "high" ? "Prioridad alta" : stateLabel[state as keyof typeof stateLabel],
  ].filter(Boolean).join(" · ");
}

export function CustomerReportFilters({ park, filters, onChange }: {
  park?: CustomerPark; filters: CustomerFilters; onChange: (value: CustomerFilters) => void;
}) {
  const branches = [...new Set(park?.map(row => row.branch))].sort((a, b) => a.localeCompare(b, "es"));
  return <>
    <FilterSelect label="Sucursal" value={filters.branch} onChange={branch => onChange({ ...filters, branch })}
      placeholder="Sucursal" options={[{ value: "all", label: "Todas las sucursales" }, ...branches.map(label => ({ label, value: label }))]} />
    <FilterSelect label="Estado" value={filters.state} onChange={state => onChange({ ...filters, state })}
      placeholder="Estado" options={[
        { value: "all", label: "Todos los estados" }, { value: "high", label: "Prioridad alta" },
        ...Object.entries(stateLabel).map(([value, label]) => ({ value, label })),
      ]} />
  </>;
}

export function CustomersTab({ userId, current, park, parkError, retryPark, filters: { branch, search, state } }: {
  userId?: string; current: ReportWindow; park?: CustomerPark;
  parkError: boolean; retryPark: () => void; filters: CustomerFilters;
}) {
  const currentQuery = useQuery({ queryKey: ["oportunidades-repuestos-servicio", userId, current.from, current.to],
    queryFn: ({ signal }) => loadUnifiedCoverage(current.from, current.to, signal), enabled: !!userId, staleTime: 60_000 });
  const customers = useMemo(() => {
    if (!park || !currentQuery.data) return;
    const needle = search.trim().toLocaleUpperCase("es");
    const scoped = park.filter(row => (branch === "all" || row.branch === branch) && row.name.toLocaleUpperCase("es").includes(needle));
    const rows = crossSellCustomers(currentQuery.data, scoped);
    return state === "all" ? rows : rows.filter(row => state === "high" ? priority(row) === 3 : row.segment === state);
  }, [park, currentQuery.data, branch, search, state]);
  const error = currentQuery.isError || parkError;
  return <Panel>
    <span hidden data-service-print-state={reportPrintState([currentQuery, { data: park, isError: parkError }])} />
    <SectionHeader title="Venta cruzada por cliente" />
    {customers ? customers.length ? <CustomerTable customers={customers} />
      : <p className="py-6 text-center text-sm text-muted-foreground">Sin clientes para este filtro.</p>
      : <div className="space-y-2 py-6 text-center text-sm">
        <p role={error ? "alert" : "status"}>{error ? "No se pudieron cargar los datos de clientes." : "Cargando clientes…"}</p>
        {error && <Button size="sm" variant="outline" onClick={() => { void currentQuery.refetch(); retryPark(); }}>Reintentar</Button>}
      </div>}
  </Panel>;
}
