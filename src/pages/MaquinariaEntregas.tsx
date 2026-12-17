import { useDeferredValue, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, ClipboardList, Eye, FileText, Layers, MoreVertical, Package, Settings2, Tractor, Truck, X } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { FiltersBar, FilterSelect } from "@/components/filters/FiltersBar";
import { PageHeader, PageShell } from "@/components/layout/AppPrimitives";
import { CompactListTable, type CompactListColumn } from "@/components/lists/CompactListTable";
import { MobileRecord } from "@/components/lists/MobileRecord";
import { DeliveryApprovals, DeliveryProgress, deliveryStageLabel, type DeliveryOrder } from "@/components/parque/DeliveryApprovals";
import { SaleInvoiceButton, type SaleInvoiceLink } from "@/components/parque/SaleInvoiceButton";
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
type DeliveryUnit = Omit<DeliveryOrder, "etapa" | "modelos" | "unidades"> & {
  operacion_id: string; modelo: string; chasis: string | null; numero: number;
  etapa: DeliveryOrder["etapa"] | null; stock: keyof typeof stockBadge;
  facturada: boolean; entregada_en: string | null; mes_facturacion_previsto: string | null; en_circuito: boolean;
};
type PhysicalDetail = DeliveryUnit & {
  registro: null | { fecha: string; mes_facturacion_previsto: string | null; version: number; retroactiva: boolean };
  puede_registrar: boolean; requiere_motivo: boolean;
};
const inboxRpc = supabase.rpc.bind(supabase) as unknown as
  (name: "maquinaria_bandeja_entrega_unidades", args: {
    p_busqueda: string; p_estado: string; p_desde: number; p_limite: number; p_operacion?: string;
  }) => PromiseLike<{ data: DeliveryUnit[] | null; error: Error | null }>;
const unitRpc = supabase.rpc.bind(supabase) as unknown as
  (name: "maquinaria_ver_entrega_fisica" | "maquinaria_guardar_entrega_fisica", args: Record<string, unknown>) =>
    PromiseLike<{ data: PhysicalDetail | null; error: Error | null }>;

const pageSize = 20;
const dateLabel = (date: string | null) => date ? deliveryTaskDate(date) : "—";
const monthLabel = (month: string) => new Intl.DateTimeFormat("es-PY",{month:"short",year:"numeric",timeZone:"UTC"}).format(new Date(month+"T00:00:00Z"));
const stageLabel = (row: DeliveryUnit) => {
  if (row.stock === "entregada" || row.stock === "anulada") return "—";
  if (!row.etapa) return "Espera disponibilidad";
  if (row.bloqueada && row.etapa === "servicios") return "Servicios bloqueado";
  if (row.etapa === "gerencia") return "Falta autorización";
  return deliveryStageLabel({ etapa: row.etapa });
};

function Availability({ row }: { row: DeliveryUnit }) {
  const [label,tone] = stockBadge[row.stock];
  return <Badge className={`whitespace-nowrap text-[10px] ${tone}`} variant="outline">{label}</Badge>;
}
function Billing({ row }: { row: DeliveryUnit }) {
  return <Badge className={row.facturada ? "text-[10px] text-emerald-800" : "text-[10px] text-muted-foreground"} variant="outline">
    {row.facturada ? "Facturada" : "Pendiente"}
  </Badge>;
}
const columns: CompactListColumn<DeliveryUnit>[] = [
  { key:"np",label:"NP",kind:"text",width:"w-[7%]",value:r=>r.np },
  { key:"maquina",label:"Cliente / Máquina",kind:"text",width:"w-[22%]",value:r=>r.modelo,
    title:r=>[r.cliente,r.modelo].filter(Boolean).join(" · "), render:r=><div className="leading-5">
      <div className="truncate text-[13px] font-medium">{r.cliente ?? "—"}</div>
      <div className="truncate text-xs text-muted-foreground">{r.modelo}</div>
    </div> },
  { key:"chasis",label:"Chasis",kind:"text",width:"w-[10%]",hiddenBelow:"xl",value:r=>r.chasis },
  { key:"stock",label:"Disponibilidad",kind:"text",width:"w-[11%]",value:r=>stockBadge[r.stock][0],render:r=><Availability row={r}/> },
  { key:"pasos",label:"Progreso",kind:"text",width:"w-[12%]",hiddenBelow:"lg",value:stageLabel,
    render:r=><DeliveryProgress row={{etapa:r.etapa,bloqueada:r.bloqueada}}/> },
  { key:"etapa",label:"Estado actual",kind:"text",width:"w-[13%]",value:stageLabel },
  { key:"responsable",label:"Responsable",kind:"text",width:"w-[13%]",value:r=>r.responsable },
  { key:"factura",label:"Facturación",kind:"text",width:"w-[10%]",hiddenBelow:"xl",value:r=>r.facturada?"Facturada":"Pendiente",render:r=><Billing row={r}/> },
];
const mobileColumns: CompactListColumn<DeliveryUnit>[] = [
  { ...columns[1],width:"w-[59%]",render:row=><MobileRecord primary={row.modelo} secondary={[row.np,row.cliente,row.chasis].filter(Boolean).join(" · ")} /> },
  { ...columns[3],width:"w-[41%]",render:row=><MobileRecord primary={<Availability row={row} />}
    secondary={row.stock === "entregada" ? (row.facturada ? "Facturada" : "Facturación pendiente")
      : [stageLabel(row),row.responsable].filter(Boolean).join(" · ")} /> },
];

export function PhysicalDelivery({ detail }: {detail: PhysicalDetail}) {
  const { user } = useAuth();
  const client = useQueryClient();
  const [editing,setEditing] = useState(false);
  const [date,setDate] = useState(detail.registro?.fecha ?? "");
  const [month,setMonth] = useState(detail.registro?.mes_facturacion_previsto?.slice(0,7) ?? "");
  const [reason,setReason] = useState("");
  const mutation = useMutation({
    mutationFn:async()=>{
      const {error}=await unitRpc("maquinaria_guardar_entrega_fisica",{
        p_unidad:detail.id,p_fecha:date,p_mes_facturacion:month ? month+"-01" : null,
        p_motivo:reason,p_version:detail.registro?.version ?? null,
      });
      if(error) throw error;
    },
    onSuccess:()=>{
      setEditing(false);
      void client.invalidateQueries({queryKey:["machine-delivery-physical-unit",user?.id,detail.id]});
      void client.invalidateQueries({queryKey:["machine-delivery-units-inbox"]});
      void client.invalidateQueries({queryKey:["machine-delivery-np"]});
      toast.success("Entrega física registrada");
    },
    onError:error=>toast.error(error.message),
  });
  return <section className="space-y-2">
      {detail.puede_registrar && !editing && <Button className="w-full" variant="outline" onClick={()=>setEditing(true)}>
        <Truck className="mr-1 size-4"/>{detail.registro ? "Corregir entrega registrada" : "Registrar entrega realizada"}
      </Button>}
    {(detail.registro || detail.stock==="entregada") && <div className="flex flex-wrap items-center gap-2 text-xs">
      <span>{detail.registro ? dateLabel(detail.registro.fecha)
        : "Entregada por facturación · sin fecha real registrada"}</span>
      {!detail.facturada && detail.mes_facturacion_previsto && <span className="text-muted-foreground">Prevista para {monthLabel(detail.mes_facturacion_previsto)}</span>}
    </div>}
    {editing && <form className="space-y-2 rounded-lg border bg-card p-3" onSubmit={event=>{event.preventDefault();mutation.mutate();}}>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="space-y-1 text-xs"><span>Fecha real de entrega</span><Input type="date" required value={date} onChange={e=>setDate(e.target.value)}/></label>
        <label className="space-y-1 text-xs"><span>Mes previsto de facturación</span><Input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>
      </div>
      <Textarea aria-label="Motivo del registro" placeholder={detail.requiere_motivo ? "Motivo del registro o corrección" : "Motivo, si corresponde"} rows={2}
        value={reason} onChange={e=>setReason(e.target.value)} required={detail.requiere_motivo} />
      <div className="flex justify-end gap-2"><Button type="button" variant="outline" size="sm" disabled={mutation.isPending} onClick={()=>setEditing(false)}>Cancelar</Button>
        <Button size="sm" disabled={mutation.isPending || !date || detail.requiere_motivo && !reason.trim()}>Guardar entrega</Button></div>
    </form>}
  </section>;
}

function UnitInvoice({ detail }: { detail: PhysicalDetail }) {
  const client = useQueryClient();
  const links = useQuery({
    queryKey: ["machine-delivery-invoice-link", detail.id],
    queryFn: async (): Promise<SaleInvoiceLink[]> => {
      const { data, error } = await supabase.from("maquinaria_facturas_venta_unidades")
        .select("documento_id,unidad_operacion_id").eq("unidad_operacion_id",detail.id);
      if (error) throw error;
      return data ?? [];
    },
  });
  if (links.isError) return <Button size="sm" variant="outline" onClick={() => void links.refetch()}>Reintentar consulta de factura</Button>;
  if (links.isPending || links.data.length) return null;
  return <SaleInvoiceButton singleUnit operationId={detail.operacion_id} links={links.data}
    units={[{id:detail.id,linea_id:detail.id,numero_unidad:detail.numero,chasis:detail.chasis}]}
    lines={[{id:detail.id,modelo:detail.modelo}]} onSaved={() => {
      void links.refetch();
      void client.invalidateQueries({queryKey:["machine-delivery-physical-unit"]});
      void client.invalidateQueries({queryKey:["machine-delivery-units-inbox"]});
      void client.invalidateQueries({queryKey:["machine-operations"]});
      void client.invalidateQueries({queryKey:["machine-operation-detail",detail.operacion_id]});
    }} />;
}

export default function MaquinariaEntregas() {
  const [params,setParams] = useSearchParams();
  const [search,setSearch] = useState("");
  const [view,setView] = useState("vigentes");
  const [page,setPage] = useState(0);
  const trigger = useRef<HTMLElement | null>(null);
  const term = useDeferredValue(search.trim());
  const orderParam = params.get("pedido");
  const unit = params.get("unidad");
  const { user,isAdmin,roles,hasSectionAccess,hasModuloAccess } = useAuth();
  const narrow = useIsMobile(1280);
  const [settings,setSettings] = useState(false);
  const selected = useQuery({
    queryKey:["machine-delivery-physical-unit",user?.id,unit],enabled:Boolean(unit),refetchInterval:30_000,
    queryFn:async()=>{
      const {data,error}=await unitRpc("maquinaria_ver_entrega_fisica",{p_unidad:unit});
      if(error || !data) throw error ?? new Error("Entrega no disponible");
      return data;
    },
  });
  const list = useQuery({
    queryKey:["machine-delivery-units-inbox",user?.id,view,term,page,orderParam],refetchInterval:30_000,
    queryFn:async()=>{
      const {data,error}=await inboxRpc("maquinaria_bandeja_entrega_unidades",{
        p_busqueda:term,p_estado:view,p_desde:page*pageSize,p_limite:pageSize+1,p_operacion:orderParam ?? undefined,
      });
      if(error) throw error;
      return data ?? [];
    },
  });
  const detail = selected.data;
  const mayOpenOrder = hasModuloAccess("parque") && hasSectionAccess("parque.operaciones");
  const canAttachInvoice = mayOpenOrder && (isAdmin || roles.includes("jefatura"));
  const open = (row:DeliveryUnit,source?:HTMLElement)=>{
    trigger.current=source ?? document.getElementById(`delivery-open-${row.id}`);
    setSettings(false);
    setParams(current=>{const next=new URLSearchParams(current);next.set("unidad",row.id);return next;});
  };
  const close = ()=>{
    setSettings(false);
    if (!narrow && trigger.current?.isConnected) trigger.current.focus();
    setParams(current=>{const next=new URLSearchParams(current);next.delete("unidad");return next;},{replace:true});
  };
  const rows = list.data?.slice(0,pageSize) ?? [];
  const panelHeader = <>
    <div className="min-w-0">
      <h2 className="truncate text-[17px] font-semibold">{detail ? `${detail.np} · ${detail.modelo}` : "Entrega de máquina"}</h2>
      {detail && <p className="mt-0.5 truncate text-xs text-muted-foreground">{[detail.cliente,detail.chasis].filter(Boolean).join(" · ")}</p>}
    </div>
    {detail && <DropdownMenu>
      <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" aria-label="Opciones de la entrega"><MoreVertical className="size-4" /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {isAdmin && detail.en_circuito && detail.stock!=="entregada" && detail.stock!=="anulada" &&
          <DropdownMenuItem onSelect={()=>setSettings(true)}><Settings2 className="mr-2 size-4"/>Ajustes</DropdownMenuItem>}
        <DropdownMenuItem onSelect={()=>{
          setPage(0);setSearch("");setView("todas");setSettings(false);
          setParams({pedido:detail.operacion_id});
        }}><Tractor className="mr-2 size-4"/>Máquinas de la NP</DropdownMenuItem>
        {mayOpenOrder && <DropdownMenuItem asChild><Link to={`/parque-operaciones?operacion=${detail.operacion_id}`}>
          <FileText className="mr-2 size-4"/>Nota de pedido
        </Link></DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>}
  </>;
  const panelContent = <>
    {selected.isPending && <p role="status" className="text-sm text-muted-foreground">Cargando entrega…</p>}
    {selected.isError && <p role="alert" className="text-sm text-destructive">{selected.error.message}</p>}
    {detail && <>
      {settings ? <Button variant="outline" size="sm" onClick={()=>setSettings(false)}><ChevronLeft className="mr-1 size-4"/>Volver a la entrega</Button> : <>
        <div className="flex flex-wrap items-center gap-2">
          <Availability row={detail}/><Billing row={detail}/>
          {detail.fecha && !detail.entregada_en && <span className="text-xs text-muted-foreground">Entrega prevista · {dateLabel(detail.fecha)}</span>}
        </div>
        <PhysicalDelivery key={`${detail.id}:${detail.registro?.version}`} detail={detail}/>
        {canAttachInvoice && (detail.stock==="stock" || detail.stock==="entregada" || detail.facturada) && detail.stock!=="anulada" &&
          <UnitInvoice key={detail.id} detail={detail}/>}
      </>}
      {detail.en_circuito && detail.stock!=="entregada" && detail.stock!=="anulada" &&
        <DeliveryApprovals key={detail.operacion_id} operationId={detail.operacion_id}
          editingSettings={settings} onSettingsSaved={()=>setSettings(false)}/>}
      {!detail.en_circuito && detail.stock!=="entregada" && detail.stock!=="anulada" &&
        <div className="space-y-2"><DeliveryProgress row={{etapa:null,bloqueada:false}}/>
          <p className="text-xs text-muted-foreground">Secuencia de aprobación pendiente de disponibilidad de la NP.</p>
        </div>}
    </>}
  </>;
  return <PageShell className={cn(unit && !narrow && "xl:grid xl:grid-cols-[minmax(0,1fr)_390px] xl:items-start xl:gap-4 xl:space-y-0 2xl:grid-cols-[minmax(0,1fr)_435px]")}>
    <div className="min-w-0 space-y-3">
    <PageHeader title="Aprobaciones de entrega" actions={orderParam && <Button size="sm" variant="outline" asChild><Link to="/entregas">Todas las NP</Link></Button>} />
    <FiltersBar search={{value:search,onChange:value=>{setPage(0);setSearch(value);},placeholder:"NP, cliente, máquina o chasis",ariaLabel:"Buscar entregas"}}
      actions={<div className="hidden items-center gap-1 min-[1450px]:flex" aria-label="Totales de esta página" title="Totales de esta página">
        <Badge variant="outline" className="gap-1"><ClipboardList className="size-3.5"/>{rows.filter(r=>r.stock!=="entregada"&&r.stock!=="anulada").length} Por entregar</Badge>
        <Badge variant="outline" className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-800"><Package className="size-3.5"/>{rows.filter(r=>r.stock==="stock").length} En stock</Badge>
        <Badge variant="outline" className="gap-1"><Layers className="size-3.5"/>{rows.filter(r=>r.stock==="sin_stock").length} Sin stock</Badge>
      </div>}>
      <FilterSelect label="Estado" value={view} options={views} placeholder="Estado" onChange={value=>{setPage(0);setView(value);}}/>
    </FiltersBar>
    <CompactListTable rows={rows} id={row=>row.id} label="Entregas de máquinas"
      columns={columns} mobileColumns={mobileColumns} onSelect={open}
      rowClassName={row=>row.id===unit ? "bg-primary/10 hover:bg-primary/15 [&>td:first-child]:border-l-2 [&>td:first-child]:border-l-primary" : ""}
      status={list.isPending ? <span role="status">Cargando entregas…</span> :
        list.isError ? <div role="alert" className="space-y-2"><p>{list.error.message}</p>
          <Button variant="outline" size="sm" onClick={()=>void list.refetch()}>Reintentar</Button></div> :
          !list.data?.length ? "No hay máquinas para este filtro." : undefined}
      actions={{width:"w-11",render:row=><Button id={`delivery-open-${row.id}`} variant="ghost" size="icon"
        aria-label={`Abrir ${row.np} ${row.modelo} unidad ${row.numero}`} onClick={event=>{event.stopPropagation();open(row,event.currentTarget);}}>
        <Eye className="size-4"/></Button>}}/>
    {(page>0 || (list.data?.length ?? 0)>pageSize) && <div className="flex items-center justify-end gap-2">
      <Button variant="outline" size="icon" aria-label="Página anterior" disabled={!page} onClick={()=>setPage(p=>p-1)}><ChevronLeft className="size-4"/></Button>
      <span className="text-xs text-muted-foreground">Página {page+1}</span>
      <Button variant="outline" size="icon" aria-label="Página siguiente" disabled={(list.data?.length ?? 0)<=pageSize} onClick={()=>setPage(p=>p+1)}><ChevronRight className="size-4"/></Button>
    </div>}
    </div>
    {unit && !narrow && <aside aria-label="Detalle de entrega" className="sticky top-3 flex max-h-[calc(100dvh-5.25rem)] min-w-0 flex-col overflow-hidden rounded-xl border bg-card">
      <div className="flex shrink-0 items-center gap-1 border-b p-4 [&>div:first-child]:flex-1">
        {panelHeader}
        <Button variant="ghost" size="icon" aria-label="Cerrar detalle" onClick={close}><X className="size-4"/></Button>
      </div>
      <div className="min-h-0 space-y-4 overflow-y-auto p-4">{panelContent}</div>
    </aside>}
    {narrow && <ResponsiveDrawer open={Boolean(unit)} onOpenChange={opened=>{if(!opened)close();}} title="Entrega de máquina"
      onCloseAutoFocus={event=>{if(trigger.current?.isConnected){event.preventDefault();trigger.current.focus();}}}>
      <ResponsiveDrawerHeader className="flex items-center gap-1 pr-14 [&>div:first-child]:flex-1">{panelHeader}</ResponsiveDrawerHeader>
      <ResponsiveDrawerBody className="space-y-4">{panelContent}</ResponsiveDrawerBody>
    </ResponsiveDrawer>}
  </PageShell>;
}
