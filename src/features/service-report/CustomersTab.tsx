import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FilterSelect } from "@/components/filters/FiltersBar";
import { CompactToolbar, Panel, SectionHeader } from "@/components/layout/AppPrimitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { loadUnifiedCoverage } from "@/lib/unifiedCoverage";
import { cn } from "@/lib/utils";
import { crossSellPark, crossSellReport, verifiedCustomers } from "./customerCrossSell";
import type { ReportWindow } from "./model";
import { loadOpportunityPark } from "./opportunities";

type Report = ReturnType<typeof crossSellReport>;
type Customer = Report["customers"][number];
type Cohort = Report["cohorts"]["parts"];
const number = new Intl.NumberFormat("es-PY", { maximumFractionDigits: 1 });
const pct = (value: number, base: number) => base ? number.format(value * 100 / base) + " %" : "—";
const date = (iso: string) => iso.slice(5).split("-").reverse().join("/");
const stateLabel = { both: "Ambos rubros", parts: "Ofrecer servicio", service: "Ofrecer repuestos",
  neither: "Sin actividad", unverified: "Sin verificar" };
const stateOrder = { parts: 0, service: 0, both: 1, neither: 2, unverified: 3 };

function Activity({ value, unit, unverified }: { value: Customer["parts"]; unit: string; unverified: boolean }) {
  if (!value) return <span className="text-muted-foreground">{unverified ? "—" : "0"}</span>;
  return <><span className="font-medium">{number.format(value.days)} {unit}</span>
    <span className="block text-xs text-muted-foreground" title="Última actividad">{date(value.last)}</span></>;
}

function Conversion({ current, previous, year }: { current: Cohort; previous?: Cohort; year: string }) {
  return <><span className="font-medium" title={`${current.converted[2]} de ${current.eligible} clientes con 90 días observables · 30 d: ${pct(current.converted[0], current.eligible)} · 60 d: ${pct(current.converted[1], current.eligible)}`}>
    {pct(current.converted[2], current.eligible)}
  </span>{previous && <span className="block text-xs text-muted-foreground">{year} · {pct(previous.converted[2], previous.eligible)}</span>}</>;
}

function CustomerTable({ report, comparison, previous, priorYear }: { report: Report; comparison?: Report; previous?: Report; priorYear: string }) {
  const open = report.counts.parts + report.counts.service;
  const rows = [...report.customers].sort((a, b) => stateOrder[a.segment] - stateOrder[b.segment]
    || (b.days ?? -1) - (a.days ?? -1) || b.machines - a.machines || a.name.localeCompare(b.name, "es"));
  const segments = [report.counts.both + report.counts.parts, report.counts.both + report.counts.service];
  const machines = rows.reduce((sum, row) => sum + row.machines, 0);
  return <div className="max-h-[65vh] overflow-auto rounded-md border" tabIndex={0} aria-label="Venta cruzada por cliente">
    <table className="w-full text-xs max-sm:table-fixed max-sm:[overflow-wrap:anywhere] max-sm:[&_td]:px-1 max-sm:[&_th]:px-1 sm:text-sm">
      <thead className="sticky top-0 z-[1] bg-muted text-left text-xs text-muted-foreground">
        <tr>
          <th scope="col" className="px-2 py-2.5 max-sm:w-[31%]">Cliente</th>
          <th scope="col" className="hidden px-2 text-right sm:table-cell">Máq.</th>
          <th scope="col" className="px-2 text-right max-sm:w-[21%] max-sm:text-[10px]" title="Días con compras de repuestos y fecha de la última compra">Repuestos</th>
          <th scope="col" className="px-2 text-right max-sm:w-[18%] max-sm:text-[10px]" title="Días con servicio registrado y fecha de la última atención">Servicio</th>
          <th scope="col" className="px-2">Venta cruzada</th>
        </tr>
      </thead>
      <tbody className="bg-muted/40 text-xs sm:text-sm">
        <tr className="border-t align-top">
          <th scope="row" className="px-2 py-2 text-left">
            {number.format(rows.length)} clientes
            <span className="block font-normal text-muted-foreground sm:hidden">{number.format(machines)} máq.</span>
            {report.excluded > 0 && <span className="block font-normal text-muted-foreground">{number.format(report.excluded)} sin verificar</span>}
          </th>
          <td className="hidden px-2 py-2 text-right font-medium tabular-nums sm:table-cell">{number.format(machines)}</td>
          {segments.map((total, i) => <td key={i} className="px-2 py-2 text-right tabular-nums">
            <strong>{number.format(total)}</strong><span className="hidden text-muted-foreground sm:inline"> clientes</span>
          </td>)}
          <td className="px-2 py-2">
            <strong>{number.format(report.counts.both)} en ambos</strong>
            <div className="text-xs text-muted-foreground">{pct(report.counts.both, report.total - report.counts.neither)} con actividad</div>
            <div className="text-xs text-muted-foreground">{number.format(open)} oportunidades</div>
          </td>
        </tr>
        {comparison && <tr className="border-t align-top">
          <th scope="row" className="px-2 py-2 text-left font-medium">Conversión a 90 días</th>
          <td className="hidden sm:table-cell" />
          <td className="px-2 py-2 text-right tabular-nums">
            <span className="block text-xs text-muted-foreground">Desde servicio</span>
            <Conversion current={comparison.cohorts.service} previous={previous?.cohorts.service} year={priorYear} />
          </td>
          <td className="px-2 py-2 text-right tabular-nums">
            <span className="block text-xs text-muted-foreground">Desde repuestos</span>
            <Conversion current={comparison.cohorts.parts} previous={previous?.cohorts.parts} year={priorYear} />
          </td>
          <td className="px-2 py-2 text-xs text-muted-foreground">
            {number.format(rows.filter(row => (row.segment === "parts" || row.segment === "service") && (row.days ?? 0) >= 90).length)} pendientes hace 90 d o más
          </td>
        </tr>}
      </tbody>
      <tbody>{rows.map(row => <tr key={row.id} className="border-t align-middle">
        <th scope="row" className="break-words px-2 py-2 text-left font-medium [overflow-wrap:anywhere]">
          {row.name}
          <span className="block text-xs font-normal text-muted-foreground">{row.branch}</span>
          <span className="block text-xs font-normal text-muted-foreground sm:hidden">{number.format(row.machines)} máq.</span>
        </th>
        <td className="hidden px-2 text-right tabular-nums sm:table-cell">{number.format(row.machines)}</td>
        <td className="whitespace-nowrap px-2 text-right tabular-nums"><Activity value={row.parts} unit="d" unverified={row.segment === "unverified"} /></td>
        <td className="whitespace-nowrap px-2 text-right tabular-nums"><Activity value={row.service} unit="d" unverified={row.segment === "unverified"} /></td>
        <td className="px-2">
          <span className={cn(row.segment === "both" && "font-medium text-primary")}>{stateLabel[row.segment]}</span>
          {row.days !== null && <span className="block text-xs tabular-nums text-muted-foreground">
            {row.segment === "both" ? `Cruce en ${number.format(row.days)} d` : `${number.format(row.days)} d en un rubro`}
          </span>}
        </td>
      </tr>)}</tbody>
    </table>
  </div>;
}

export function CustomersTab({ userId, current, previous }: { userId?: string; current: ReportWindow; previous: ReportWindow }) {
  const [branch, setBranch] = useState("all");
  const [search, setSearch] = useState("");
  const [state, setState] = useState("all");
  const currentQuery = useQuery({ queryKey: ["oportunidades-repuestos-servicio", userId, current.from, current.to],
    queryFn: ({ signal }) => loadUnifiedCoverage(current.from, current.to, signal), enabled: !!userId, staleTime: 60_000 });
  const priorQuery = useQuery({ queryKey: ["oportunidades-repuestos-servicio", userId, previous.from, previous.to],
    queryFn: ({ signal }) => loadUnifiedCoverage(previous.from, previous.to, signal), enabled: !!userId, staleTime: 60_000 });
  const parkQuery = useQuery({ queryKey: ["oportunidades-parque-chasis", userId],
    queryFn: ({ signal }) => loadOpportunityPark(signal), enabled: !!userId, staleTime: 60_000 });
  const park = useMemo(() => crossSellPark(parkQuery.data ?? []), [parkQuery.data]);
  const branches = useMemo(() => [...new Set(park.map(row => row.branch))].sort((a, b) => a.localeCompare(b, "es")), [park]);
  const reports = useMemo(() => {
    if (!parkQuery.data || !currentQuery.data) return;
    const needle = search.trim().toLocaleUpperCase("es");
    const scoped = park.filter(row => (branch === "all" || row.branch === branch) && row.name.toLocaleUpperCase("es").includes(needle));
    const activity = crossSellReport(currentQuery.data, scoped);
    const allowed = new Set(activity.customers.filter(row => state === "all" || row.segment === state).map(row => row.id));
    const selected = state === "all" ? scoped : scoped.filter(row => allowed.has(row.id));
    const current = state === "all" ? activity : crossSellReport(currentQuery.data, selected);
    if (state !== "all") return { current };
    if (!priorQuery.data) return { current, comparison: current };
    const currentOwners = verifiedCustomers(currentQuery.data);
    const priorOwners = verifiedCustomers(priorQuery.data);
    const comparable = selected.filter(row => currentOwners.has(row.id) && priorOwners.has(row.id));
    return { current, comparison: crossSellReport(currentQuery.data, comparable),
      previous: crossSellReport(priorQuery.data, comparable) };
  }, [park, parkQuery.data, currentQuery.data, priorQuery.data, branch, search, state]);
  const error = currentQuery.isError || parkQuery.isError;
  return <Panel>
    <SectionHeader title="Venta cruzada por cliente" />
    <CompactToolbar className="mb-3 mt-1 [&_[data-filter-field]>span:first-child]:hidden">
      <Input type="search" aria-label="Buscar cliente" placeholder="Buscar cliente" value={search}
        onChange={event => setSearch(event.target.value)} className="h-11 w-full sm:h-8 sm:w-60" />
      <FilterSelect value={branch} onChange={setBranch} placeholder="Sucursal" width="w-44"
        options={[{ value: "all", label: "Todas las sucursales" }, ...branches.map(label => ({ label, value: label }))]} />
      <FilterSelect value={state} onChange={setState} placeholder="Venta cruzada" width="w-48" options={[
        { value: "all", label: "Todos los estados" }, ...Object.entries(stateLabel).map(([value, label]) => ({ value, label })),
      ]} />
    </CompactToolbar>
    {reports ? reports.current.customers.length ? <CustomerTable report={reports.current} comparison={reports.comparison}
      previous={reports.previous} priorYear={previous.from.slice(0, 4)} />
      : <p className="py-6 text-center text-sm text-muted-foreground">Sin clientes para este filtro.</p>
      : <div className="space-y-2 py-6 text-center text-sm">
        <p role={error ? "alert" : "status"}>{error ? "No se pudieron cargar los datos de clientes." : "Cargando clientes…"}</p>
        {error && <Button size="sm" variant="outline" onClick={() => { void currentQuery.refetch(); void parkQuery.refetch(); }}>Reintentar</Button>}
      </div>}
  </Panel>;
}
