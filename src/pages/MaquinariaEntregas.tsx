import { useDeferredValue, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Eye, FileText, MoreVertical, Settings2, Tractor, Truck } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { FiltersBar, FilterSelect } from "@/components/filters/FiltersBar";
import { PageHeader, PageShell } from "@/components/layout/AppPrimitives";
import { CompactListTable, type CompactListColumn } from "@/components/lists/CompactListTable";
import { DeliveryApprovals, DeliveryProgress, getDeliveryProgress, type DeliveryChecks, type DeliveryOrder } from "@/components/parque/DeliveryApprovals";
import { PendingIndicators, type DeliveryPendingOrigin, type DeliveryPendingSummary } from "@/components/parque/PendingIndicators";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ResponsiveDrawer, ResponsiveDrawerBody, ResponsiveDrawerHeader } from "@/components/ui/responsive-drawer";
import { useAuth } from "@/hooks/useAuth";
import { useIsMobile } from "@/hooks/use-mobile";
import { supabase } from "@/integrations/supabase/client";
import { deliveryTaskDate } from "@/lib/machineDeliveryTasks";
import { operationDispatchKey } from "@/lib/machineDeliveryDispatch";
import { cn } from "@/lib/utils";

const views = [
  { value: "vigentes", label: "Por entregar" }, { value: "pendientes", label: "En aprobación" },
  { value: "mias", label: "Mis acciones" }, { value: "autorizadas", label: "Autorizadas" },
  { value: "entregadas", label: "Entregadas" }, { value: "todas", label: "Todas" },
];
const stockBadge = {
  stock: ["En stock", "border-emerald-200 bg-emerald-50 text-emerald-800"],
  sin_stock: ["Sin stock", "text-muted-foreground"],
  arribada: ["Arribada", "border-amber-200 bg-amber-50 text-amber-800"],
  transito: ["En tránsito", "border-blue-200 bg-blue-50 text-blue-800"],
  entregada: ["Entregada", "border-emerald-200 bg-emerald-50 text-emerald-800"],
  anulada: ["Anulada", "text-muted-foreground"],
} as const;
const availabilityOptions = [
  { value: "todas", label: "Todas" },
  ...Object.entries(stockBadge).map(([value, [label]]) => ({ value, label })),
];
const checkOptions = [
  { value: "todas", label: "Todos" },
  { value: "documentos", label: "Financiero pendiente" },
  { value: "servicios", label: "Posventa pendiente" },
  { value: "bloqueada", label: "Posventa en espera" },
  { value: "gerencia", label: "Operación pendiente" },
];
const dateOptions = [
  { value: "todas", label: "Cualquier fecha" },
  { value: "sin_fecha", label: "Sin fecha prevista" },
  { value: "con_fecha", label: "Con fecha prevista" },
  { value: "siete_dias", label: "Próximos 7 días" },
  { value: "vencida", label: "Fecha vencida" },
];
const defaultFilters = { brand: "todas", availability: "todas", check: "todas", date: "todas" };

type DeliveryUnit = Omit<DeliveryOrder, "etapa" | "modelos" | "unidades"> & {
  operacion_id: string; modelo: string; chasis: string | null; numero: number;
  etapa: DeliveryOrder["etapa"] | null; stock: keyof typeof stockBadge;
  facturada: boolean; entregada_en: string | null; mes_facturacion_previsto: string | null; en_circuito: boolean; controles: DeliveryChecks | null; enviado_en: string | null;
  pendingSummary?: DeliveryPendingSummary[]; pendingStatus?: "loading" | "unavailable"; pendingOrigins?: DeliveryPendingOrigin[];
};
type PhysicalDetail = DeliveryUnit & {
  registro: null | { fecha: string; mes_facturacion_previsto: string | null; version: number; retroactiva: boolean };
  puede_registrar: boolean; requiere_motivo: boolean;
};
const inboxRpc = supabase.rpc.bind(supabase) as unknown as
  (name: "maquinaria_bandeja_entrega_unidades", args: {
    p_busqueda: string; p_estado: string; p_desde: number; p_limite: number; p_operacion: string | null;
    p_unidad?: null; p_disponibilidad?: string | null; p_control?: string | null; p_fecha?: string | null; p_marca?: string | null;
  }) => PromiseLike<{ data: DeliveryUnit[] | null; error: Error | null }>;
const brandsRpc = supabase.rpc.bind(supabase) as unknown as
  (name: "maquinaria_marcas_bandeja_entregas", args: { p_operacion: string | null }) =>
    PromiseLike<{ data: { marca: string }[] | null; error: Error | null }>;
const pendingRpc = supabase.rpc.bind(supabase) as unknown as
  (name: "maquinaria_resumen_pendientes_maquina", args: { p_unidades: string[] }) =>
    PromiseLike<{ data: DeliveryPendingSummary[] | null; error: Error | null }>;
const originRpc = supabase.rpc.bind(supabase) as unknown as
  (name: "maquinaria_origenes_pendientes_maquina", args: { p_unidades: string[] }) =>
    PromiseLike<{ data: DeliveryPendingOrigin[] | null; error: Error | null }>;
const unitRpc = supabase.rpc.bind(supabase) as unknown as
  (name: "maquinaria_ver_entrega_fisica" | "maquinaria_guardar_entrega_fisica", args: Record<string, unknown>) =>
    PromiseLike<{ data: PhysicalDetail | null; error: Error | null }>;

const pageSize = 20;
const dateLabel = (date: string | null) => date ? deliveryTaskDate(date) : "—";
const monthLabel = (month: string) => new Intl.DateTimeFormat("es-PY",{month:"short",year:"numeric",timeZone:"UTC"}).format(new Date(month+"T00:00:00Z"));
function statusLabel(row: DeliveryUnit) {
  if (row.stock === "entregada" || row.stock === "anulada") return stockBadge[row.stock][0];
  if (row.enviado_en) return "Enviada";
  if (row.etapa === "autorizada") return "Autorizada";
  return stockBadge[row.stock][0];
}

function Availability({ row, highlightMissing }: { row: DeliveryUnit; highlightMissing?: boolean }) {
  const label = statusLabel(row);
  const tone = label === "Enviada" || label === "Autorizada" ? stockBadge.entregada[1] : stockBadge[row.stock][1];
  return <Badge className={cn("whitespace-nowrap text-[10px]", tone,
    highlightMissing && row.stock === "sin_stock" && "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300")}
    variant="outline">{label}</Badge>;
}
function Billing({ row }: { row: DeliveryUnit }) {
  return <Badge className={row.facturada ? "text-[10px] text-emerald-800" : "text-[10px] text-muted-foreground"} variant="outline">
    {row.facturada ? "Facturada" : "Facturación pendiente"}
  </Badge>;
}
const rightCell = "sm:border-l sm:border-border/60 sm:px-3";
const columns: CompactListColumn<DeliveryUnit>[] = [
  { key:"np",label:"NP",kind:"text",width:"w-[90px]",value:r=>r.np,className:"font-medium tabular-nums" },
  { key:"cliente",label:"Cliente",kind:"text",width:"w-[25%]",hiddenBelow:"lg",value:r=>r.cliente },
  { key:"maquina",label:"Máquina",kind:"text",width:"w-auto",value:r=>r.modelo,className:"font-medium" },
  { key:"chasis",label:"Chasis",kind:"text",width:"w-[130px]",hiddenBelow:"xl",value:r=>r.chasis },
  { key:"pendientes",label:"Pendientes",kind:"text",width:"w-[84px] lg:w-[144px]",align:"center",
    className:rightCell,headerClassName:rightCell,
    value:r=>(r.pendingSummary?.reduce((sum,item)=>sum+item.cantidad,0) ?? 0)>0 ? "Con pendientes" : "—",
    render:r=><PendingIndicators summary={r.pendingSummary} status={r.pendingStatus} origins={r.pendingOrigins}/> },
  { key:"estado",label:"Estado",kind:"text",width:"w-[122px]",align:"center",className:rightCell,headerClassName:rightCell,value:statusLabel,render:r=><Availability row={r}/> },
  { key:"pasos",label:"Progreso",kind:"text",width:"w-[188px]",align:"center",className:rightCell,headerClassName:rightCell,
    value:r=>{
      if (!r.controles) return "—";
      const { done, total } = getDeliveryProgress(r.controles, r.enviado_en);
      return `${done}/${total}`;
    },
    render:r=><div className="mx-auto max-w-[148px]"><DeliveryProgress checks={r.controles} sentAt={r.enviado_en} delivered={r.stock==="entregada"}/></div> },
  { key:"fecha",label:"Entrega prevista",kind:"text",width:"w-[140px]",hiddenBelow:"xl",align:"center",headerClassName:rightCell,value:r=>dateLabel(r.fecha),className:rightCell+" tabular-nums" },
];
function DeliveryCard({ row, selected, open }: { row: DeliveryUnit; selected: boolean; open: (trigger: HTMLElement) => void }) {
  const pending = Boolean(row.pendingSummary?.length || row.pendingOrigins?.length || row.pendingStatus === "unavailable");
  return <li className={cn(
    "relative grid h-[88px] grid-cols-[minmax(0,1fr)_auto_1rem] grid-rows-[2.25rem_1fr] items-start gap-x-2 gap-y-1 rounded-xl border bg-card px-3 py-2 shadow-sm",
    row.stock === "sin_stock" && "border-red-200 bg-red-50/35 dark:border-red-900/60 dark:bg-red-950/15",
    selected && "border-primary ring-1 ring-primary/30",
  )}>
    <button type="button" id={`delivery-open-${row.id}`} aria-label={`Abrir ${row.np} ${row.modelo} unidad ${row.numero}`}
      className="absolute inset-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      onClick={event=>open(event.currentTarget)} />
    <div className="pointer-events-none col-start-1 row-start-1 min-w-0">
      <p className="truncate text-sm font-semibold leading-5" title={row.modelo}>{row.modelo}</p>
      <p className="truncate text-xs leading-4 text-muted-foreground"><span className="font-medium tabular-nums">{row.np}</span>{row.cliente && <> · {row.cliente}</>}</p>
    </div>
    <div className="pointer-events-none col-start-2 row-start-1 justify-self-end">
      <Availability row={row} highlightMissing/>
    </div>
    {row.controles && <div className="pointer-events-none col-start-1 row-start-2 w-full max-w-40 self-center">
      <DeliveryProgress checks={row.controles} sentAt={row.enviado_en} delivered={row.stock==="entregada"} strip/>
    </div>}
    {pending && <div className="relative col-start-2 row-start-2 self-center justify-self-end [&_button]:min-h-9 [&_button]:min-w-11">
      <PendingIndicators summary={row.pendingSummary} status={row.pendingStatus} origins={row.pendingOrigins}/>
    </div>}
    <ChevronRight aria-hidden="true" className="pointer-events-none col-start-3 row-span-2 row-start-1 size-4 self-center text-muted-foreground"/>
  </li>;
}

export function PhysicalDelivery({ detail }: {detail: PhysicalDetail}) {
  const { user } = useAuth();
  const client = useQueryClient();
  const [editing,setEditing] = useState(false);
  const [date,setDate] = useState(detail.registro?.fecha ?? "");
  const [month,setMonth] = useState(detail.mes_facturacion_previsto?.slice(0,7) ?? "");
  const [reason,setReason] = useState("");
  const mutation = useMutation({
    mutationFn:async()=>{
      const {error}=await unitRpc("maquinaria_guardar_entrega_fisica",{
        p_unidad:detail.id,p_fecha:date,p_mes_facturacion:!detail.facturada && month ? month+"-01" : null,
        p_motivo:reason,p_version:detail.registro?.version ?? null,
      });
      if(error) throw error;
    },
    onSuccess:()=>{
      setEditing(false);
      void client.invalidateQueries({queryKey:["machine-delivery-physical-unit",user?.id,detail.id]});
      void client.invalidateQueries({queryKey:["machine-delivery-units-inbox"]});
      void client.invalidateQueries({queryKey:["machine-delivery-unit-approval"]});
      void client.invalidateQueries({queryKey:operationDispatchKey});
      toast.success("Entrega física registrada");
    },
    onError:error=>toast.error(error.message),
  });
  return <section className="space-y-2">
      {detail.puede_registrar && !editing && <Button size="sm" variant="outline" className="max-sm:min-h-11 max-sm:w-full" onClick={()=>setEditing(true)}>
        <Truck className="mr-1 size-4"/>{detail.registro ? "Corregir entrega registrada" : "Registrar entrega realizada"}
      </Button>}
    {(detail.registro || detail.stock==="entregada" || !detail.facturada && detail.mes_facturacion_previsto) && <div className="flex flex-wrap items-center gap-2 text-xs">
      {detail.registro && <span>Entregada el {dateLabel(detail.registro.fecha)}</span>}
      {detail.stock==="entregada" && !detail.registro && <span>Venta histórica · sin fecha de entrega registrada</span>}
      {!detail.facturada && detail.mes_facturacion_previsto && <span className="text-muted-foreground">Facturación prevista · {monthLabel(detail.mes_facturacion_previsto)}</span>}
    </div>}
    {editing && <form className="space-y-2 rounded-lg border bg-card p-3" onSubmit={event=>{event.preventDefault();mutation.mutate();}}>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="space-y-1 text-xs"><span>Fecha real de entrega</span><Input type="date" required value={date} onChange={e=>setDate(e.target.value)}/></label>
        {!detail.facturada && <label className="space-y-1 text-xs"><span>Mes previsto de facturación</span><Input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>}
      </div>
      <Textarea aria-label="Motivo del registro" placeholder={detail.requiere_motivo ? "Motivo del registro o corrección" : "Motivo, si corresponde"} rows={2}
        value={reason} onChange={e=>setReason(e.target.value)} required={detail.requiere_motivo} />
      <div className="flex justify-end gap-2"><Button type="button" variant="outline" size="sm" disabled={mutation.isPending} onClick={()=>setEditing(false)}>Cancelar</Button>
        <Button size="sm" disabled={mutation.isPending || !date || detail.requiere_motivo && !reason.trim()}>Guardar entrega</Button></div>
    </form>}
  </section>;
}

export default function MaquinariaEntregas() {
  const phone = useIsMobile(640);
  const [params,setParams] = useSearchParams();
  const [search,setSearch] = useState("");
  const [view,setView] = useState("vigentes");
  const [filters,setFilters] = useState(defaultFilters);
  const [page,setPage] = useState(0);
  const updateFilter = (key: keyof typeof defaultFilters, value: string) => {
    setPage(0);
    setFilters(current => ({...current,[key]:value}));
  };
  const trigger = useRef<HTMLElement | null>(null);
  const term = useDeferredValue(search.trim());
  const orderParam = params.get("pedido");
  const unit = params.get("unidad");
  const { user,isAdmin,hasSectionAccess,hasModuloAccess } = useAuth();
  const [settings,setSettings] = useState(false);
  const [editingMobileControl, setEditingMobileControl] = useState(false);
  const selected = useQuery({
    queryKey:["machine-delivery-physical-unit",user?.id,unit],enabled:Boolean(unit),refetchInterval:30_000,
    queryFn:async()=>{
      const {data,error}=await unitRpc("maquinaria_ver_entrega_fisica",{p_unidad:unit});
      if(error || !data) throw error ?? new Error("Entrega no disponible");
      return data;
    },
  });
  const brands = useQuery({
    queryKey: ["machine-delivery-brands",user?.id,orderParam],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const {data,error}=await brandsRpc("maquinaria_marcas_bandeja_entregas",{p_operacion:orderParam});
      if(error) throw error;
      return data ?? [];
    },
  });
  const brandOptions = [
    {value:"todas",label:"Todas"},
    ...(brands.data ?? []).map(({marca})=>({value:marca,label:marca})),
  ];
  const list = useQuery({
    queryKey:["machine-delivery-units-inbox",user?.id,view,term,page,orderParam,filters],refetchInterval:30_000,
    queryFn:async()=>{
      const hasFilters = Object.values(filters).some(value => value !== "todas");
      const {data,error}=await inboxRpc("maquinaria_bandeja_entrega_unidades",{
        p_busqueda:term,p_estado:view,p_desde:page*pageSize,p_limite:pageSize+1,p_operacion:orderParam,
        ...(hasFilters ? {
          p_unidad:null,
          p_disponibilidad:filters.availability === "todas" ? null : filters.availability,
          p_control:filters.check === "todas" ? null : filters.check,
          p_fecha:filters.date === "todas" ? null : filters.date,
          ...(filters.brand === "todas" ? {} : {p_marca:filters.brand}),
        } : {}),
      });
      if(error) throw error;
      return data ?? [];
    },
  });
  const detail = selected.data;
  const mayOpenOrder = hasModuloAccess("parque") && hasSectionAccess("parque.operaciones");
  const open = (row:DeliveryUnit,source?:HTMLElement)=>{
    trigger.current=source ?? document.getElementById(`delivery-open-${row.id}`);
    setSettings(false);
    setParams(current=>{const next=new URLSearchParams(current);next.set("unidad",row.id);return next;});
  };
  const close = ()=>{
    setSettings(false);
    setParams(current=>{const next=new URLSearchParams(current);next.delete("unidad");return next;},{replace:true});
  };
  const pageRows = list.data?.slice(0,pageSize) ?? [];
  const pageUnits = pageRows.filter(row=>row.stock!=="anulada").map(row=>row.id).sort();
  const pending = useQuery({
    queryKey:["machine-delivery-pending-summary",user?.id,pageUnits],
    enabled: Boolean(user?.id) && pageUnits.length>0,
    refetchInterval:30_000,
    queryFn:async()=>{
      const {data,error}=await pendingRpc("maquinaria_resumen_pendientes_maquina",{p_unidades:pageUnits});
      if(error) throw error;
      return data ?? [];
    },
  });
  const origins = useQuery({
    queryKey:["machine-delivery-pending-origins",user?.id,pageUnits],
    enabled:Boolean(user?.id) && pageUnits.length>0,
    refetchInterval:30_000,
    queryFn:async()=>{
      const {data,error}=await originRpc("maquinaria_origenes_pendientes_maquina",{p_unidades:pageUnits});
      if(error && (error as Error & {code?:string}).code !== "PGRST202") throw error;
      return data ?? [];
    },
  });
  const summaryByUnit = new Map<string,DeliveryPendingSummary[]>();
  for (const entry of pending.data ?? []) {
    const entries = summaryByUnit.get(entry.unidad_id) ?? [];
    entries.push(entry);
    summaryByUnit.set(entry.unidad_id,entries);
  }
  const originsByUnit = new Map<string,DeliveryPendingOrigin[]>();
  for (const entry of origins.data ?? []) {
    const entries = originsByUnit.get(entry.unidad_id) ?? [];
    entries.push(entry);
    originsByUnit.set(entry.unidad_id,entries);
  }
  const pendingStatus: DeliveryUnit["pendingStatus"] = pending.isError ? "unavailable" : pending.isPending ? "loading" : undefined;
  const rows = pageRows.map<DeliveryUnit>(row=>({
    ...row,
    pendingSummary:row.stock==="anulada" ? undefined : summaryByUnit.get(row.id),
    pendingOrigins:originsByUnit.get(row.id),
    pendingStatus:row.stock==="anulada" || pending.data ? undefined : pendingStatus,
  }));
  const detailStatus = detail && <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
    <Availability row={detail}/><Billing row={detail}/>
    {detail.fecha && !detail.entregada_en && <span className="text-xs text-muted-foreground">Entrega prevista · {dateLabel(detail.fecha)}</span>}
  </div>;
  const panelHeader = <>
    <div className="flex min-w-0 items-start gap-1 [&>div:first-child]:flex-1">
    <div className="min-w-0">
      <h2 className="break-words text-base font-semibold max-sm:leading-5">{detail ? `${detail.np} · ${detail.modelo}` : "Entrega de máquina"}</h2>
      {detail && <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">{[detail.cliente,detail.chasis].filter(Boolean).join(" · ")}</p>}
    </div>
    {detail && <DropdownMenu>
      <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" className="shrink-0 max-sm:size-11" aria-label="Opciones de la entrega"><MoreVertical className="size-4" /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {isAdmin && detail.en_circuito && detail.stock!=="entregada" && detail.stock!=="anulada" &&
          <DropdownMenuItem onSelect={()=>setSettings(true)}><Settings2 className="mr-2 size-4"/>Ajustes</DropdownMenuItem>}
        <DropdownMenuItem onSelect={()=>{
          setPage(0);setSearch("");setView("todas");setFilters(defaultFilters);setSettings(false);
          setParams({pedido:detail.operacion_id});
        }}><Tractor className="mr-2 size-4"/>Máquinas de la NP</DropdownMenuItem>
        {mayOpenOrder && <DropdownMenuItem asChild><Link to={`/parque-operaciones?operacion=${detail.operacion_id}`}>
          <FileText className="mr-2 size-4"/>Nota de pedido
        </Link></DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>}
    </div>
    {!settings && <div className="mt-2 sm:hidden">{detailStatus}</div>}
  </>;
  const panelContent = <>
    {selected.isPending && <p role="status" className="text-sm text-muted-foreground">Cargando entrega…</p>}
    {selected.isError && <p role="alert" className="text-sm text-destructive">{selected.error.message}</p>}
    {detail && <>
      {settings ? <Button variant="outline" size="sm" className="max-sm:min-h-11" onClick={()=>setSettings(false)}><ChevronLeft className="mr-1 size-4"/>Volver a la entrega</Button> :
        <div className="hidden sm:block">{detailStatus}</div>}
      {detail.stock!=="anulada" && <DeliveryApprovals key={detail.id} unitId={detail.id}
        readOnly={detail.stock==="entregada"} editingSettings={settings} onSettingsSaved={()=>setSettings(false)}
        onMobileEditingChange={setEditingMobileControl}/>}
      {!settings && <div hidden={editingMobileControl}>
        <PhysicalDelivery key={`${detail.id}:${detail.registro?.version}:${detail.mes_facturacion_previsto}`} detail={detail}/>
      </div>}
    </>}
  </>;
  const listStatus = list.isPending ? <span role="status">Cargando entregas…</span> :
    list.isError ? <div role="alert" className="space-y-2"><p>{list.error.message}</p>
      <Button variant="outline" size="sm" onClick={()=>void list.refetch()}>Reintentar</Button></div> :
      !list.data?.length ? "No hay máquinas para este filtro." : undefined;
  return <PageShell className="max-sm:px-3">
    <div className="min-w-0 space-y-3">
    <PageHeader title="Aprobaciones de entrega" actions={orderParam && <Button size="sm" variant="outline" asChild><Link to="/entregas">Todas las NP</Link></Button>} />
    <FiltersBar search={{value:search,onChange:value=>{setPage(0);setSearch(value);},placeholder:"NP, cliente, máquina o chasis",ariaLabel:"Buscar entregas"}}
      activeCount={Number(view !== "vigentes") + Object.values(filters).filter(value => value !== "todas").length}
      onClear={()=>{setPage(0);setSearch("");setView("vigentes");setFilters(defaultFilters);}}>
      <FilterSelect label="Vista" placeholder="Por entregar" value={view} options={views} onChange={value=>{setPage(0);setView(value);}}/>
      <FilterSelect label="Disponibilidad" placeholder="Todas" width="w-[164px]" value={filters.availability} options={availabilityOptions}
        onChange={value=>updateFilter("availability",value)}/>
      <FilterSelect label="Marca" placeholder="Todas" width="w-[146px]" value={filters.brand} options={brandOptions}
        onChange={value=>updateFilter("brand",value)}/>
      <FilterSelect label="Control" placeholder="Todos" width="w-[215px]" value={filters.check} options={checkOptions}
        onChange={value=>updateFilter("check",value)}/>
      <FilterSelect label="Entrega prevista" placeholder="Cualquier fecha" width="w-[174px]" value={filters.date} options={dateOptions}
        onChange={value=>updateFilter("date",value)}/>
    </FiltersBar>
    {phone ? (listStatus ? <div className="rounded-lg border bg-card p-5 text-center text-sm text-muted-foreground">{listStatus}</div> :
      <ul aria-label="Entregas de máquinas" className="space-y-2">
        {rows.map(row=><DeliveryCard key={row.id} row={row} selected={row.id===unit} open={source=>open(row,source)}/>)}
      </ul>) : <div className="overflow-hidden rounded-lg border bg-card">
    <CompactListTable className="[&_td]:py-1 [&_th]:bg-muted/55" rows={rows} id={row=>row.id} label="Entregas de máquinas"
      columns={columns} onSelect={open}
      rowClassName={row=>row.id===unit ? "bg-primary/10 hover:bg-primary/15 [&>td:first-child]:border-l-2 [&>td:first-child]:border-l-primary" : ""}
      status={listStatus}
      actions={{width:"w-11 sm:w-12",render:row=><Button className="size-11 sm:size-9" id={`delivery-open-${row.id}`} variant="ghost" size="icon"
        aria-label={`Abrir ${row.np} ${row.modelo} unidad ${row.numero}`} onClick={event=>{event.stopPropagation();open(row,event.currentTarget);}}>
        <ChevronRight className="size-4 sm:hidden" aria-hidden="true"/><Eye className="hidden size-4 sm:block" aria-hidden="true"/></Button>}}/>
    </div>}
    {(page>0 || (list.data?.length ?? 0)>pageSize) && <div className="flex items-center justify-end gap-2">
      <Button variant="outline" size="icon" aria-label="Página anterior" disabled={!page} onClick={()=>setPage(p=>p-1)}><ChevronLeft className="size-4"/></Button>
      <span className="text-xs text-muted-foreground">Página {page+1}</span>
      <Button variant="outline" size="icon" aria-label="Página siguiente" disabled={(list.data?.length ?? 0)<=pageSize} onClick={()=>setPage(p=>p+1)}><ChevronRight className="size-4"/></Button>
    </div>}
    </div>
    <ResponsiveDrawer open={Boolean(unit)} onOpenChange={opened=>{if(!opened)close();}} title="Entrega de máquina" className="max-sm:h-[96dvh]"
      onCloseAutoFocus={event=>{if(trigger.current?.isConnected){event.preventDefault();trigger.current.focus();}}}>
      <ResponsiveDrawerHeader className="pr-14">{panelHeader}</ResponsiveDrawerHeader>
      <ResponsiveDrawerBody className="space-y-3 max-sm:px-3 max-sm:pt-3 max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]">{panelContent}</ResponsiveDrawerBody>
    </ResponsiveDrawer>
  </PageShell>;
}
