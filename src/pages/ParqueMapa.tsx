import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, MapPin, MapPinOff, Tractor, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ClientePanel } from "@/components/parque/ClientePanel";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FiltersBar, FilterSelect } from "@/components/filters/FiltersBar";
import { KpiItem, KpiStrip, PageHeader, PageShell, Panel, SectionHeader } from "@/components/layout/AppPrimitives";
import { cargarTodo } from "@/hooks/useCatalogos";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import {
  ALL, UNKNOWN_ZONE, ageOptions, departments, districts, filterParkMap, groupParkMap, parkMapTotals, prepareParkMap, zoneId,
  type MappedMachine, type ParkMapClient, type ParkMapMachine,
} from "@/features/park-map/model";

const number = new Intl.NumberFormat("es-PY");
const percent = new Intl.NumberFormat("es-PY", { style: "percent", maximumFractionDigits: 1 });
const year = () => Number(new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "America/Asuncion" }).format());
const colors = ["#d9e5c8", "#b7cd96", "#90b16e", "#6a9457", "#426c43"];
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

function GeographyMap({ zones, maximum, bounds, selected, onSelect, onBack, title }: {
  zones: Zone[]; maximum: number; bounds: number[]; selected: string | null;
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
          const count = zone.clients;
          const index = count ? Math.ceil(count / maximum * colors.length) - 1 : 0;
          return <path key={zone.id} d={zone.path} fillRule="evenodd" vectorEffect="non-scaling-stroke"
            fill={count ? colors[index] : "hsl(var(--muted))"}
            stroke={hovered === zone.id || selected === zone.id ? "hsl(var(--foreground))" : "hsl(var(--border))"}
            strokeWidth={hovered === zone.id || selected === zone.id ? 1.6 : 0.9}
            className="cursor-pointer focus-visible:outline-none focus-visible:stroke-foreground focus-visible:[stroke-width:2]"
            tabIndex={0} role="button" aria-pressed={selected === zone.id}
            aria-label={zone.name + " · " + number.format(count) + " clientes"}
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
        <span className="ml-2 tabular-nums text-muted-foreground">{number.format(hoverZone.clients)} clientes</span>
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

function ZoneRanking({ rows, total, selected, onSelect }: {
  rows: RankedZone[]; total: number; selected: string | null; onSelect: (id: string) => void;
}) {
  return <Panel className="flex min-h-0 flex-col">
    <SectionHeader title="Concentración por zona" />
    <div className="mt-2 max-h-[444px] overflow-auto">
      <table className="w-full text-xs tabular-nums">
        <thead className="sticky top-0 z-[1] bg-muted text-muted-foreground">
          <tr><th scope="col" className="px-2 py-2 text-left">Zona</th><th scope="col" className="px-1 text-right">Clientes</th>
            <th scope="col" className="px-1 text-right">Máquinas</th><th scope="col" className="px-2 text-right"
              title="Cuota del total de clientes únicos. Un cliente puede aparecer en varias zonas.">Cuota</th></tr>
        </thead>
        <tbody>{rows.map(row => <tr key={row.id} className={cn("border-b last:border-0", selected === row.id && "bg-primary/10")}>
          <th scope="row" className="px-1 text-left font-medium">
            <button type="button" className="flex min-h-9 w-full items-center justify-between gap-1 rounded px-1 text-left hover:bg-primary/10 max-sm:min-h-11"
              aria-pressed={selected === row.id} onClick={() => onSelect(row.id)}>
              {row.name}<ChevronRight className="size-3 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          </th>
          <td className="px-1 text-right font-semibold">{number.format(row.clients)}</td>
          <td className="px-1 text-right">{number.format(row.machines)}</td>
          <td className="whitespace-nowrap px-2 text-right text-muted-foreground">{total ? percent.format(row.clients / total) : "—"}</td>
        </tr>)}</tbody>
      </table>
      {!rows.length && <p className="p-5 text-center text-sm text-muted-foreground">Sin registros para estos filtros.</p>}
    </div>
  </Panel>;
}

function LocationReview({ machines, onSelect }: { machines: MappedMachine[]; onSelect: (id: string) => void }) {
  const [open,setOpen] = useState(false);
  const clients = new Map<string,{ name: string; machines: string[] }>();
  for (const machine of machines) {
    if (!machine.sourceClientId || !machine.client) continue;
    const entry = clients.get(machine.sourceClientId) ?? { name: machine.client.name, machines: [] };
    entry.machines.push([machine.model,machine.serial].filter(Boolean).join(" · "));
    clients.set(machine.sourceClientId,entry);
  }
  if (!clients.size) return null;
  const rows = [...clients].sort(([,a],[,b]) => a.name.localeCompare(b.name,"es"));
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild><Button size="sm" variant="outline"><MapPin className="mr-1.5 size-4" aria-hidden />Revisar ubicaciones</Button></PopoverTrigger>
    <PopoverContent align="end" className="w-[min(22rem,calc(100vw-2rem))] p-0">
      <Command label="Clientes con máquinas sin ubicación completa">
        <CommandInput placeholder="Buscar cliente, modelo o chasis" />
        <CommandList>
          <CommandEmpty>Sin coincidencias.</CommandEmpty>
          {rows.map(([id,client]) => <CommandItem key={id} value={id} keywords={[client.name,...client.machines]} onSelect={()=>{
            setOpen(false);
            onSelect(id);
          }}>
            <span className="min-w-0">
              <span className="block truncate">{client.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{client.machines[0]}{client.machines.length > 1 && ` · +${client.machines.length - 1}`}</span>
            </span>
          </CommandItem>)}
        </CommandList>
      </Command>
    </PopoverContent>
  </Popover>;
}

export default function ParqueMapa() {
  const { user,can,hasSectionAccess } = useAuth();
  const query = useParkMapData(user?.id);
  const [brand, setBrand] = useState(ALL);
  const [type, setType] = useState(ALL);
  const [age, setAge] = useState(ALL);
  const [department, setDepartment] = useState<string | null>(null);
  const [district, setDistrict] = useState<string | null>(null);
  const [clientId,setClientId] = useState<string | null>(null);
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
    .sort((a, b) => b.clients - a.clients || b.machines - a.machines || a.name.localeCompare(b.name, "es"));
  const unknownMachines = groups.get(UNKNOWN_ZONE) ?? [];
  const unknown = parkMapTotals(unknownMachines);
  const ranking: RankedZone[] = unknown.machines ? [...ranked, { id: UNKNOWN_ZONE, name: unknownName, ...unknown }] : ranked;
  const clientsInScope = parkMapTotals(scoped).clients;
  const selectedZone = district ?? (department === UNKNOWN_ZONE ? UNKNOWN_ZONE : null);
  const selectedMachines = selectedZone ? groups.get(selectedZone) ?? [] : scoped;
  const scopeName = district === UNKNOWN_ZONE || department === UNKNOWN_ZONE ? unknownName
    : (district && districtName.get(district)) || selectedDepartment?.name || "Paraguay";
  const selectZone = (id: string) => {
    if (selectedDepartment) setDistrict(previous => previous === id ? null : id);
    else { setDepartment(previous => previous === id ? null : id); setDistrict(null); }
  };
  const resetZone = () => { setDepartment(null); setDistrict(null); };
  const filterCount = [brand, type, age].filter(value => value !== ALL).length;
  return <PageShell>
    <PageHeader title="Mapa del parque" actions={can("parque:gestionar") && hasSectionAccess("parque.clientes") &&
      <LocationReview machines={unknownMachines} onSelect={setClientId} />} />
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
        <KpiItem label="Clientes únicos" value={number.format(parkMapTotals(selectedMachines).clients)} icon={<Users />} />
        <KpiItem label="Máquinas activas" value={number.format(selectedMachines.length)} icon={<Tractor />} />
        <KpiItem label="Máquinas con ubicación estimada" value={number.format(selectedMachines.filter(row => row.location?.source === "client").length)} icon={<MapPin />} />
        <KpiItem label={selectedDepartment ? "Máquinas sin distrito" : "Máquinas sin ubicación"}
          value={number.format(selectedMachines.filter(row => zoneId(row, selectedDepartment?.id ?? null) === UNKNOWN_ZONE).length)} icon={<MapPinOff />} />
      </KpiStrip>
      <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1.45fr)_minmax(20rem,1fr)]">
        <GeographyMap key={selectedDepartment?.id ?? "country"} zones={zones} maximum={Math.max(0, ...zones.map(zone => zone.clients))}
          bounds={selectedDepartment?.bounds ?? countryBounds} selected={district ?? department}
          title={selectedDepartment?.name ?? "Paraguay"} onSelect={selectZone} onBack={department ? resetZone : undefined} />
        <ZoneRanking rows={ranking} total={clientsInScope} selected={district ?? department} onSelect={selectZone} />
      </div>
    </>}
    {clientId && <ClientePanel clienteId={clientId} open onOpenChange={open=>{if (!open) setClientId(null);}} onChanged={()=>{}} />}
  </PageShell>;
}
