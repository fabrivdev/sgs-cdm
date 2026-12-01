import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, MapPin, MapPinOff, Tractor, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FiltersBar, FilterSelect } from "@/components/filters/FiltersBar";
import { KpiItem, KpiStrip, PageHeader, PageShell, Panel, SectionHeader } from "@/components/layout/AppPrimitives";
import { ClientePanel } from "@/components/parque/ClientePanel";
import { cargarTodo } from "@/hooks/useCatalogos";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import {
  ALL, UNKNOWN_ZONE, ageOptions, departments, districts, filterParkMap, groupParkMap, parkMapTotals, prepareParkMap, zoneId,
  type MapMetric, type MappedMachine, type ParkMapClient, type ParkMapMachine,
} from "@/features/park-map/model";

const number = new Intl.NumberFormat("es-PY");
const percent = new Intl.NumberFormat("es-PY", { style: "percent", maximumFractionDigits: 1 });
const year = () => Number(new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "America/Asuncion" }).format());
const colors = ["#d9e5c8", "#b7cd96", "#90b16e", "#6a9457", "#426c43"];
const departmentName = new Map(departments.map(zone => [zone.id, zone.name]));
const districtName = new Map(districts.map(zone => [zone.id, zone.name]));
const countryBounds = [0, 1, 2, 3].map(index =>
  (index < 2 ? Math.min : Math.max)(...departments.map(zone => zone.bounds[index])));

function viewBox([left, top, right, bottom]: number[]) {
  const padding = Math.max(right - left, bottom - top) * 0.035;
  return [left - padding, top - padding, right - left + 2 * padding, bottom - top + 2 * padding].join(" ");
}

function useParkMapData(userId: string | undefined) {
  return useQuery({
    queryKey: ["park-map", userId], enabled: Boolean(userId), staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const [machines, clients] = await Promise.all([
        cargarTodo<ParkMapMachine>(supabase.from("parque_maquinas")
          .select("id,cliente_id,marca,marca_nombre,subgrupo,subgrupo_personalizado,modelo_tipo,serie,anio,localidad,activo")
          .eq("activo", true).order("id").abortSignal(signal)),
        cargarTodo<ParkMapClient>(supabase.from("clientes")
          .select("id,nombre,ruc,cod_entidad,localidad,region").order("id").abortSignal(signal)),
      ]);
      return prepareParkMap(machines, clients, year());
    },
  });
}

type Zone = { id: string; name: string; path: string; bounds: number[]; machines: number; clients: number };
type RankedZone = Pick<Zone, "id" | "name" | "machines" | "clients">;

function GeographyMap({ zones, maximum, bounds, metric, selected, onSelect, onBack, title }: {
  zones: Zone[]; maximum: number; bounds: number[]; metric: MapMetric; selected: string | null;
  onSelect: (id: string) => void; onBack?: () => void; title: string;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const hoverZone = zones.find(zone => zone.id === hovered);
  return <Panel className="flex min-h-0 flex-col">
    <SectionHeader title={title} actions={onBack && <Button size="sm" variant="outline" onClick={onBack}>
      <ArrowLeft className="mr-1.5 size-3.5" aria-hidden /> Paraguay
    </Button>} />
    <div className="relative mt-2 grid min-h-[310px] flex-1 place-items-center overflow-hidden rounded-lg border bg-muted/35 sm:min-h-[440px]">
      <svg className="h-[310px] w-full p-3 sm:h-[440px]" role="group" viewBox={viewBox(bounds)} aria-label={"Mapa de " + title}>
        {zones.map(zone => {
          const count = zone[metric];
          const index = count ? Math.ceil(count / maximum * colors.length) - 1 : 0;
          return <path key={zone.id} d={zone.path} fillRule="evenodd" vectorEffect="non-scaling-stroke"
            fill={count ? colors[index] : "hsl(var(--muted))"}
            stroke={hovered === zone.id || selected === zone.id ? "hsl(var(--foreground))" : "hsl(var(--border))"}
            strokeWidth={hovered === zone.id || selected === zone.id ? 1.6 : 0.9}
            className="cursor-pointer focus-visible:outline-none focus-visible:stroke-foreground focus-visible:[stroke-width:2]"
            tabIndex={0} role="button" aria-pressed={selected === zone.id}
            aria-label={zone.name + " · " + number.format(count) + (metric === "clients" ? " clientes" : " máquinas")}
            onMouseEnter={() => setHovered(zone.id)} onMouseLeave={() => setHovered(null)}
            onFocus={() => setHovered(zone.id)} onBlur={() => setHovered(null)}
            onClick={() => onSelect(zone.id)} onKeyDown={event => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelect(zone.id);
              }
            }}>
            <title>{zone.name} · {number.format(zone.clients)} clientes · {number.format(zone.machines)} máquinas</title>
          </path>;
        })}
      </svg>
      {hoverZone && <div aria-hidden className="pointer-events-none absolute bottom-2 left-2 rounded border bg-card/95 px-2 py-1.5 text-xs shadow-sm">
        <span className="font-semibold">{hoverZone.name}</span>
        <span className="ml-2 tabular-nums text-muted-foreground">{number.format(hoverZone[metric])} {metric === "clients" ? "clientes" : "máquinas"}</span>
      </div>}
    </div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
      <a className="underline-offset-2 hover:underline" href="https://www.ine.gov.py/microdatos/cartografia-digital-2022.php"
        target="_blank" rel="noreferrer">Cartografía INE · Censo 2022</a>
      <div className="flex items-center gap-1.5" aria-label={"Escala de concentración de 0 a " + maximum}>
        <span>0</span>
        <span className="flex overflow-hidden rounded-sm border">{["hsl(var(--muted))", ...colors].map(color =>
          <i key={color} aria-hidden className="h-2 w-4 sm:w-5" style={{ backgroundColor: color }} />)}</span>
        <span>{number.format(maximum)}</span>
      </div>
    </div>
  </Panel>;
}

function ZoneRanking({ rows, metric, total, selected, onSelect }: {
  rows: RankedZone[]; metric: MapMetric; total: number; selected: string | null; onSelect: (id: string) => void;
}) {
  return <Panel className="flex min-h-0 flex-col">
    <SectionHeader title="Concentración por zona" />
    <div className="mt-2 max-h-[444px] overflow-auto">
      <table className="w-full text-xs tabular-nums">
        <thead className="sticky top-0 z-[1] bg-muted text-muted-foreground">
          <tr><th scope="col" className="px-2 py-2 text-left">Zona</th><th scope="col" className="px-1 text-right">Clientes</th>
            <th scope="col" className="px-1 text-right">Máquinas</th><th scope="col" className="px-2 text-right"
              title={metric === "clients" ? "Cuota del total de clientes únicos. Un cliente puede aparecer en varias zonas." : "Cuota del total de máquinas filtradas."}>Cuota</th></tr>
        </thead>
        <tbody>{rows.map(row => <tr key={row.id} className={cn("border-b last:border-0", selected === row.id && "bg-primary/10")}>
          <th scope="row" className="px-1 text-left font-medium">
            <button type="button" className="flex min-h-9 w-full items-center justify-between gap-1 rounded px-1 text-left hover:bg-primary/10 max-sm:min-h-11"
              aria-pressed={selected === row.id} onClick={() => onSelect(row.id)}>
              {row.name}<ChevronRight className="size-3 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          </th>
          <td className={cn("px-1 text-right", metric === "clients" && "font-semibold")}>{number.format(row.clients)}</td>
          <td className={cn("px-1 text-right", metric === "machines" && "font-semibold")}>{number.format(row.machines)}</td>
          <td className="whitespace-nowrap px-2 text-right text-muted-foreground">{total ? percent.format(row[metric] / total) : "—"}</td>
        </tr>)}</tbody>
      </table>
      {!rows.length && <p className="p-5 text-center text-sm text-muted-foreground">Sin registros para estos filtros.</p>}
    </div>
  </Panel>;
}

function locationLabel(machine: MappedMachine) {
  const location = machine.location;
  if (!location) return "Sin ubicación";
  const name = (location.districtId && districtName.get(location.districtId)) || departmentName.get(location.departmentId);
  return name + (location.source === "client" ? " · Estimada" : "");
}

function ZoneDetail({ rows, name, metric, onClient }: {
  rows: MappedMachine[]; name: string; metric: MapMetric; onClient?: (id: string) => void;
}) {
  const [search, setSearch] = useState("");
  const grouped = useMemo(() => {
    const groups = new Map<string, { id: string; name: string; machines: number; estimated: number }>();
    for (const row of rows) {
      if (!row.client) continue;
      const group = groups.get(row.client.id) ?? { ...row.client, machines: 0, estimated: 0 };
      group.machines++;
      if (row.location?.source === "client") group.estimated++;
      groups.set(row.client.id, group);
    }
    return [...groups.values()].sort((a, b) => b.machines - a.machines || a.name.localeCompare(b.name, "es"));
  }, [rows]);
  const needle = search.trim().toLocaleLowerCase("es");
  const filteredClients = grouped.filter(row => row.name.toLocaleLowerCase("es").includes(needle));
  const filteredMachines = rows.filter(row => [row.model, row.brand, row.serial, row.client?.name]
    .some(value => value?.toLocaleLowerCase("es").includes(needle)) || !needle);
  return <Panel>
    <SectionHeader title={(metric === "clients" ? "Clientes" : "Máquinas") + " · " + name} actions={
      <input type="search" aria-label="Buscar en el detalle" placeholder={metric === "clients" ? "Buscar cliente" : "Buscar máquina"}
        value={search} onChange={event => setSearch(event.target.value)}
        className="h-8 w-32 rounded-md border bg-background px-2 text-sm sm:w-48" />
    } />
    <div className="mt-2 max-h-80 overflow-auto">
      {metric === "clients" ? <table className="w-full text-xs tabular-nums">
        <thead className="sticky top-0 bg-muted text-muted-foreground"><tr>
          <th scope="col" className="px-2 py-2 text-left">Cliente</th><th scope="col" className="px-2 text-right">Máquinas</th>
          <th scope="col" className="px-2 text-right">Ubicación estimada</th>
        </tr></thead>
        <tbody>{filteredClients.map(row => <tr key={row.id} className="border-b last:border-0">
          <th scope="row" className="px-2 py-2 text-left font-medium">{onClient
            ? <button type="button" className="text-left hover:underline" onClick={() => onClient(row.id)}>{row.name}</button> : row.name}</th>
          <td className="px-2 text-right">{number.format(row.machines)}</td>
          <td className="px-2 text-right">{number.format(row.estimated)}</td>
        </tr>)}</tbody>
      </table> : <table className="w-full min-w-[540px] text-xs tabular-nums">
        <thead className="sticky top-0 bg-muted text-muted-foreground"><tr>
          <th scope="col" className="px-2 py-2 text-left">Máquina</th><th scope="col" className="px-2 text-left">Cliente</th>
          <th scope="col" className="px-2 text-left">Ubicación</th><th scope="col" className="px-2 text-right">Edad</th>
        </tr></thead>
        <tbody>{filteredMachines.map(row => <tr key={row.id} className="border-b last:border-0">
          <th scope="row" className="px-2 py-2 text-left font-medium">{row.brand} {row.model ?? row.type}
            <span className="block font-normal text-muted-foreground">{row.serial}</span></th>
          <td className="px-2">{row.client?.name ?? "Sin titular informado"}</td>
          <td className="px-2">{locationLabel(row)}</td>
          <td className="px-2 text-right">{row.age === null ? "—" : number.format(row.age) + " años"}</td>
        </tr>)}</tbody>
      </table>}
      {!(metric === "clients" ? filteredClients.length : filteredMachines.length)
        && <p className="p-4 text-center text-sm text-muted-foreground">Sin coincidencias.</p>}
    </div>
  </Panel>;
}

export default function ParqueMapa() {
  const { user, hasSectionAccess } = useAuth();
  const query = useParkMapData(user?.id);
  const [metric, setMetric] = useState<MapMetric>("clients");
  const [brand, setBrand] = useState(ALL);
  const [type, setType] = useState(ALL);
  const [age, setAge] = useState(ALL);
  const [department, setDepartment] = useState<string | null>(null);
  const [district, setDistrict] = useState<string | null>(null);
  const [clientId, setClientId] = useState<string | null>(null);
  const options = (field: "brand" | "type", label: string) => [{ value: ALL, label },
    ...[...new Set(query.data?.map(row => row[field]))].sort((a, b) => a.localeCompare(b, "es")).map(value => ({ label: value, value }))];
  const filtered = useMemo(() => filterParkMap(query.data ?? [], brand, type, age), [query.data, brand, type, age]);
  const selectedDepartment = departments.find(zone => zone.id === department);
  const scoped = selectedDepartment ? filtered.filter(row => zoneId(row, null) === department) : filtered;
  const groups = groupParkMap(scoped, selectedDepartment?.id ?? null);
  const zones = (selectedDepartment ? districts.filter(zone => zone.departmentId === department) : departments)
    .map(zone => ({ ...zone, ...parkMapTotals(groups.get(zone.id) ?? []) }));
  const unknownName = selectedDepartment ? "Sin distrito" : "Sin ubicación";
  const ranked = zones.filter(zone => zone.machines > 0)
    .sort((a, b) => b[metric] - a[metric] || b.machines - a.machines || a.name.localeCompare(b.name, "es"));
  const unknown = parkMapTotals(groups.get(UNKNOWN_ZONE) ?? []);
  const ranking: RankedZone[] = unknown.machines ? [...ranked, { id: UNKNOWN_ZONE, name: unknownName, ...unknown }] : ranked;
  const scopeTotals = parkMapTotals(scoped);
  const detailZone = district ?? (department === UNKNOWN_ZONE ? UNKNOWN_ZONE : null);
  const detailed = detailZone ? groups.get(detailZone) ?? [] : scoped;
  const scopeName = district === UNKNOWN_ZONE || department === UNKNOWN_ZONE ? unknownName
    : (district && districtName.get(district)) || selectedDepartment?.name || "Paraguay";
  const selectZone = (id: string) => {
    if (selectedDepartment) setDistrict(previous => previous === id ? null : id);
    else { setDepartment(previous => previous === id ? null : id); setDistrict(null); }
  };
  const resetZone = () => { setDepartment(null); setDistrict(null); };
  const canOpenClient = hasSectionAccess("parque.clientes");
  const filterCount = [brand, type, age].filter(value => value !== ALL).length;
  return <PageShell>
    <PageHeader title="Mapa del parque" actions={
      <div className="flex items-center rounded-md border bg-card p-0.5" role="group" aria-label="Indicador del mapa">
        {([["clients", "Clientes"], ["machines", "Máquinas"]] as const).map(([value, label]) =>
          <Button key={value} size="sm" variant={metric === value ? "secondary" : "ghost"}
            aria-pressed={metric === value} onClick={() => setMetric(value)}>{label}</Button>)}
      </div>
    } />
    <FiltersBar mobileContext={scopeName} activeCount={filterCount} onClear={() => { setBrand(ALL); setType(ALL); setAge(ALL); }}>
      <FilterSelect label="Marca" options={options("brand", "Todas")} value={brand} onChange={setBrand} placeholder="Todas" />
      <FilterSelect label="Tipo de máquina" options={options("type", "Todos")} value={type} onChange={setType} placeholder="Todos" />
      <FilterSelect label="Antigüedad" options={ageOptions} value={age} onChange={setAge} placeholder="Todas las edades" />
    </FiltersBar>
    {!query.data ? <Panel className="py-12 text-center text-sm text-muted-foreground">
      {query.isError ? <><p role="alert">No se pudo cargar el parque.</p><Button className="mt-2" variant="outline" onClick={() => void query.refetch()}>Reintentar</Button></>
        : <p role="status">Cargando mapa del parque…</p>}
    </Panel> : <>
      <KpiStrip>
        <KpiItem label="Clientes únicos" value={number.format(parkMapTotals(detailed).clients)} icon={<Users />} />
        <KpiItem label="Máquinas activas" value={number.format(detailed.length)} icon={<Tractor />} />
        <KpiItem label="Máquinas con ubicación estimada" value={number.format(detailed.filter(row => row.location?.source === "client").length)} icon={<MapPin />} />
        <KpiItem label={selectedDepartment ? "Máquinas sin distrito" : "Máquinas sin ubicación"}
          value={number.format(detailed.filter(row => zoneId(row, selectedDepartment?.id ?? null) === UNKNOWN_ZONE).length)} icon={<MapPinOff />} />
      </KpiStrip>
      <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1.45fr)_minmax(20rem,1fr)]">
        <GeographyMap key={selectedDepartment?.id ?? "country"} zones={zones} maximum={Math.max(0, ...zones.map(zone => zone[metric]))}
          bounds={selectedDepartment?.bounds ?? countryBounds} metric={metric} selected={district ?? department}
          title={selectedDepartment?.name ?? "Paraguay"} onSelect={selectZone} onBack={department ? resetZone : undefined} />
        <ZoneRanking rows={ranking} metric={metric} total={scopeTotals[metric]} selected={district ?? department} onSelect={selectZone} />
      </div>
      <ZoneDetail key={scopeName + metric} rows={detailed} name={scopeName} metric={metric} onClient={canOpenClient ? setClientId : undefined} />
    </>}
    {clientId && canOpenClient && <ClientePanel clienteId={clientId} open onOpenChange={open => { if (!open) setClientId(null); }}
      onChanged={() => void query.refetch()} />}
  </PageShell>;
}
