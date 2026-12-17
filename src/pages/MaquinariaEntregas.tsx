import { useDeferredValue, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Eye, FileText, Truck } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { FiltersBar, FilterSelect } from "@/components/filters/FiltersBar";
import { PageHeader, PageShell } from "@/components/layout/AppPrimitives";
import { CompactListTable, type CompactListColumn } from "@/components/lists/CompactListTable";
import { MobileRecord } from "@/components/lists/MobileRecord";
import { DeliveryApprovals, DeliveryProgress, deliveryStageLabel, type DeliveryOrder } from "@/components/parque/DeliveryApprovals";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ResponsiveDrawer, ResponsiveDrawerBody, ResponsiveDrawerHeader } from "@/components/ui/responsive-drawer";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { deliveryTaskDate } from "@/lib/machineDeliveryTasks";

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
  { key:"cliente",label:"Cliente",kind:"text",width:"w-[15%]",value:r=>r.cliente },
  { key:"modelo",label:"Máquina",kind:"text",width:"w-[12%]",value:r=>r.modelo },
  { key:"chasis",label:"Chasis",kind:"text",width:"w-[9%]",hiddenBelow:"xl",value:r=>r.chasis },
  { key:"stock",label:"Disponibilidad",kind:"text",width:"w-[9%]",value:r=>stockBadge[r.stock][0],render:r=><Availability row={r}/> },
  { key:"fecha",label:"Fecha entrega",kind:"text",width:"w-[9%]",hiddenBelow:"lg",value:r=>dateLabel(r.stock==="entregada" ? r.entregada_en : r.fecha) },
  { key:"pasos",label:"Secuencia",kind:"text",width:"min-w-24 w-[10%]",hiddenBelow:"lg",value:stageLabel,
    render:r=>r.etapa ? <DeliveryProgress row={{etapa:r.etapa,bloqueada:r.bloqueada}}/> : "—" },
  { key:"etapa",label:"Aprobación",kind:"text",width:"w-[12%]",value:stageLabel },
  { key:"responsable",label:"Responsable pendiente",kind:"text",width:"w-[13%]",value:r=>r.responsable },
  { key:"factura",label:"Facturación",kind:"text",width:"w-[8%]",hiddenBelow:"xl",value:r=>r.facturada?"Facturada":"Pendiente",render:r=><Billing row={r}/> },
];
const mobileColumns: CompactListColumn<DeliveryUnit>[] = [
  { ...columns[2],width:"w-[59%]",render:row=><MobileRecord primary={row.modelo} secondary={[row.np,row.cliente,row.chasis].filter(Boolean).join(" · ")} /> },
  { ...columns[4],width:"w-[41%]",render:row=><MobileRecord primary={<Availability row={row} />}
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
  return <section className="space-y-2 rounded-lg border bg-card p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold">Entrega física</h3>
      {detail.puede_registrar && !editing && <Button size="sm" variant="outline" onClick={()=>setEditing(true)}>
        <Truck className="mr-1 size-4"/>{detail.registro ? "Corregir registro" : "Registrar entrega realizada"}
      </Button>}
    </div>
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span>{detail.registro ? dateLabel(detail.registro.fecha)
        : detail.stock==="entregada" ? "Entregada por facturación · sin fecha real registrada" : "Sin registro de entrega"}</span>
      {!detail.facturada && detail.mes_facturacion_previsto && <span className="text-muted-foreground">Prevista para {monthLabel(detail.mes_facturacion_previsto)}</span>}
    </div>
    {editing && <form className="space-y-2" onSubmit={event=>{event.preventDefault();mutation.mutate();}}>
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

export default function MaquinariaEntregas() {
  const [params,setParams] = useSearchParams();
  const [search,setSearch] = useState("");
  const [view,setView] = useState("vigentes");
  const [page,setPage] = useState(0);
  const trigger = useRef<HTMLElement | null>(null);
  const term = useDeferredValue(search.trim());
  const orderParam = params.get("pedido");
  const unit = params.get("unidad");
  const { user,hasSectionAccess,hasModuloAccess } = useAuth();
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
  const open = (row:DeliveryUnit,source?:HTMLElement)=>{
    trigger.current=source ?? document.getElementById(`delivery-open-${row.id}`);
    setParams(current=>{const next=new URLSearchParams(current);next.set("unidad",row.id);return next;});
  };
  const close = ()=>setParams(current=>{const next=new URLSearchParams(current);next.delete("unidad");return next;},{replace:true});
  return <PageShell>
    <PageHeader title="Aprobaciones de entrega" actions={orderParam && <Button size="sm" variant="outline" asChild><Link to="/entregas">Todas las NP</Link></Button>} />
    <FiltersBar search={{value:search,onChange:value=>{setPage(0);setSearch(value);},placeholder:"NP, cliente, máquina o chasis",ariaLabel:"Buscar entregas"}}>
      <FilterSelect label="Estado" value={view} options={views} placeholder="Estado" onChange={value=>{setPage(0);setView(value);}}/>
    </FiltersBar>
    <CompactListTable rows={list.data?.slice(0,pageSize) ?? []} id={row=>row.id} label="Entregas de máquinas"
      columns={columns} mobileColumns={mobileColumns} onSelect={open}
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
    <ResponsiveDrawer open={Boolean(unit)} onOpenChange={opened=>{if(!opened)close();}} title="Entrega de máquina"
      onCloseAutoFocus={event=>{if(trigger.current?.isConnected){event.preventDefault();trigger.current.focus();}}}>
      <ResponsiveDrawerHeader>
        <h2 className="text-base font-semibold">{detail ? `${detail.np} · ${detail.modelo}` : "Entrega de máquina"}</h2>
        {detail && <p className="text-xs text-muted-foreground">{[detail.cliente,detail.chasis].filter(Boolean).join(" · ")}</p>}
      </ResponsiveDrawerHeader>
      <ResponsiveDrawerBody className="space-y-3">
        {selected.isPending && <p role="status" className="text-sm text-muted-foreground">Cargando entrega…</p>}
        {selected.isError && <p role="alert" className="text-sm text-destructive">{selected.error.message}</p>}
        {detail && <>
          <div className="flex flex-wrap gap-2"><Availability row={detail}/><Billing row={detail}/></div>
          <PhysicalDelivery key={`${detail.id}:${detail.registro?.version}`} detail={detail}/>
          {detail.en_circuito && detail.stock!=="entregada" && detail.stock!=="anulada" &&
            <DeliveryApprovals key={detail.operacion_id} operationId={detail.operacion_id}/>}
          {!detail.en_circuito && detail.stock!=="entregada" && detail.stock!=="anulada" &&
            <p className="text-xs text-muted-foreground">Secuencia de aprobación pendiente de disponibilidad de la NP.</p>}
          {hasModuloAccess("parque") && hasSectionAccess("parque.operaciones") &&
            <Button variant="outline" size="sm" asChild><Link to={`/parque-operaciones?operacion=${detail.operacion_id}`}>
              <FileText className="mr-1 size-4"/>Abrir nota de pedido</Link></Button>}
        </>}
      </ResponsiveDrawerBody>
    </ResponsiveDrawer>
  </PageShell>;
}
