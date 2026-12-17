import { useDeferredValue, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Eye, FileText } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { FiltersBar, FilterSelect } from "@/components/filters/FiltersBar";
import { PageHeader, PageShell } from "@/components/layout/AppPrimitives";
import { CompactListTable, type CompactListColumn } from "@/components/lists/CompactListTable";
import { MobileRecord } from "@/components/lists/MobileRecord";
import { DeliveryApprovals, DeliveryProgress, deliveryStageLabel, type DeliveryOrder } from "@/components/parque/DeliveryApprovals";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ResponsiveDrawer, ResponsiveDrawerBody, ResponsiveDrawerHeader } from "@/components/ui/responsive-drawer";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { deliveryTaskDate } from "@/lib/machineDeliveryTasks";

const views = [
  {value:"pendientes",label:"Pendientes"}, {value:"mias",label:"Mis acciones"},
  {value:"autorizadas",label:"Autorizadas"}, {value:"todas",label:"Todas"},
];
const inboxRpc = supabase.rpc.bind(supabase) as unknown as
  (name: "maquinaria_bandeja_entrega_np", args: { p_busqueda: string; p_estado: string }) => {
    range: (from: number, to: number) => PromiseLike<{ data: DeliveryOrder[] | null; error: Error | null }>;
  };
const resolveOrder = supabase.rpc.bind(supabase) as unknown as
  (name: "maquinaria_resolver_entrega_np", args: { p_unidad: string }) => PromiseLike<{data: string | null; error: Error | null}>;
const pageSize = 20;
const dateLabel = (row: DeliveryOrder) => row.fecha ? deliveryTaskDate(row.fecha) : null;

function StageBadge({ row }: { row: DeliveryOrder }) {
  const tone = row.etapa === "autorizada" ? "border-emerald-200 bg-emerald-50 text-emerald-800"
    : row.bloqueada ? "border-red-200 bg-red-50 text-red-800" : "border-primary/30 bg-primary/10 text-primary";
  return <Badge variant="outline" className={`max-w-full whitespace-normal text-[10px] ${tone}`}>
    {row.bloqueada ? "Bloqueada" : deliveryStageLabel(row)}
  </Badge>;
}
const columns: CompactListColumn<DeliveryOrder>[] = [
  { key: "np", label: "NP", kind: "text", width: "w-[10%]", value: row => row.np },
  { key: "cliente", label: "Cliente", kind: "text", width: "w-[22%]", value: row => row.cliente },
  { key: "modelos", label: "Máquinas", kind: "text", width: "w-[19%]", hiddenBelow: "lg",
    value: row => row.unidades>1 ? `${row.unidades} · ${row.modelos}` : row.modelos },
  { key: "fecha", label: "Fecha prevista", kind: "text", width: "w-[12%]", value: dateLabel },
  { key: "secuencia", label: "Secuencia", kind: "text", width: "w-[13%]", hiddenBelow: "xl", value: deliveryStageLabel,
    render: row => <DeliveryProgress row={row} /> },
  { key: "estado", label: "Etapa", kind: "text", width: "w-[12%]", value: deliveryStageLabel, render: row => <StageBadge row={row} /> },
  { key: "responsable", label: "Responsable", kind: "text", width: "w-[14%]", value: row => row.responsable },
];
const mobileColumns: CompactListColumn<DeliveryOrder>[] = [
  { ...columns[0], label: "NP", width: "w-[59%]", render: row => <MobileRecord primary={row.cliente ?? row.np}
    secondary={[row.np,dateLabel(row)].filter(Boolean).join(" · ")} /> },
  { ...columns[5], width: "w-[41%]", render: row => <MobileRecord primary={<StageBadge row={row} />} secondary={row.responsable} /> },
];

export default function MaquinariaEntregas() {
  const [params,setParams] = useSearchParams();
  const [search,setSearch] = useState("");
  const [view,setView] = useState("pendientes");
  const [page,setPage] = useState(0);
  const trigger = useRef<HTMLElement | null>(null);
  const term = useDeferredValue(search.trim());
  const orderParam = params.get("pedido");
  const legacyUnit = params.get("unidad");
  const { user,hasSectionAccess,hasModuloAccess } = useAuth();
  const legacy = useQuery({
    queryKey: ["machine-delivery-np-legacy", user?.id, legacyUnit],
    enabled: Boolean(legacyUnit && !orderParam),
    queryFn: async () => {
      const {data,error} = await resolveOrder("maquinaria_resolver_entrega_np",{p_unidad:legacyUnit!});
      if (error) throw error;
      return data;
    },
  });
  const operationId = orderParam ?? legacy.data;
  const list = useQuery({
    queryKey: ["machine-delivery-np-inbox",user?.id,view,term,page],refetchInterval:30_000,
    queryFn: async () => {
      const {data,error}=await inboxRpc("maquinaria_bandeja_entrega_np",{p_busqueda:term,p_estado:view}).range(page*pageSize,(page+1)*pageSize);
      if (error) throw error;
      return data ?? [];
    },
  });
  const open = (row: DeliveryOrder, source?: HTMLElement) => {
    trigger.current = source ?? document.getElementById(`delivery-open-${row.id}`);
    setParams(current => {
      const next=new URLSearchParams(current); next.delete("unidad"); next.set("pedido",row.id); return next;
    });
  };
  const close = () => setParams(current => {
    const next=new URLSearchParams(current); next.delete("pedido"); next.delete("unidad"); return next;
  },{replace:true});
  return <PageShell>
    <PageHeader title="Aprobaciones de entrega" />
    <FiltersBar search={{value:search,onChange:value=>{setPage(0);setSearch(value);},placeholder:"NP, cliente, máquina o chasis",ariaLabel:"Buscar entregas"}}>
      <FilterSelect label="Estado" value={view} options={views} placeholder="Estado" onChange={value=>{setPage(0);setView(value);}} />
    </FiltersBar>
    <CompactListTable rows={list.data?.slice(0,pageSize) ?? []} id={row=>row.id} label="Entregas de máquinas"
      columns={columns} mobileColumns={mobileColumns} onSelect={open}
      status={list.isPending ? <span role="status">Cargando entregas…</span> :
        list.isError ? <div role="alert" className="space-y-2"><p>{list.error.message}</p>
          <Button variant="outline" size="sm" onClick={()=>void list.refetch()}>Reintentar</Button></div>
          : !list.data?.length ? "No hay entregas para este filtro." : undefined}
      actions={{width:"w-11",render:row=><Button id={`delivery-open-${row.id}`} variant="ghost" size="icon"
        aria-label={`Abrir entrega ${row.np}`} onClick={event=>{event.stopPropagation();open(row,event.currentTarget);}}>
        <Eye className="size-4" /></Button>}} />
    {(page>0 || (list.data?.length ?? 0)>pageSize) && <div className="flex items-center justify-end gap-2">
      <Button variant="outline" size="icon" aria-label="Página anterior" disabled={!page} onClick={()=>setPage(p=>p-1)}><ChevronLeft className="size-4" /></Button>
      <span className="text-xs text-muted-foreground">Página {page+1}</span>
      <Button variant="outline" size="icon" aria-label="Página siguiente" disabled={(list.data?.length ?? 0)<=pageSize} onClick={()=>setPage(p=>p+1)}><ChevronRight className="size-4" /></Button>
    </div>}
    <ResponsiveDrawer open={Boolean(orderParam || legacyUnit)} onOpenChange={opened=>{if (!opened) close();}} title="Aprobación de entrega"
      onCloseAutoFocus={event=>{if(trigger.current?.isConnected){event.preventDefault();trigger.current.focus();}}}>
      <ResponsiveDrawerHeader><h2 className="text-base font-semibold">Aprobación de entrega</h2></ResponsiveDrawerHeader>
      <ResponsiveDrawerBody className="space-y-3">
        {operationId ? <DeliveryApprovals key={operationId} operationId={operationId} /> :
          <p className="text-sm text-muted-foreground">{legacy.isPending ? "Cargando entrega…" : "Entrega no disponible."}</p>}
        {operationId && hasModuloAccess("parque") && hasSectionAccess("parque.operaciones") &&
          <Button variant="outline" size="sm" asChild><Link to={`/parque-operaciones?operacion=${operationId}`}><FileText className="mr-1 size-4" />Abrir nota de pedido</Link></Button>}
      </ResponsiveDrawerBody>
    </ResponsiveDrawer>
  </PageShell>;
}
