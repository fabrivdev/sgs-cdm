import { useDeferredValue, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Eye, FileText } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { FiltersBar } from "@/components/filters/FiltersBar";
import { PageHeader, PageShell } from "@/components/layout/AppPrimitives";
import { CompactListTable, type CompactListColumn } from "@/components/lists/CompactListTable";
import { MobileRecord } from "@/components/lists/MobileRecord";
import { DeliveryApprovals } from "@/components/parque/DeliveryApprovals";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ResponsiveDrawer, ResponsiveDrawerBody, ResponsiveDrawerHeader } from "@/components/ui/responsive-drawer";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { deliveryTaskDate } from "@/lib/machineDeliveryTasks";

const states = {
  sin_iniciar: ["Sin iniciar", "border-border text-muted-foreground"],
  fecha: ["Fecha pendiente", "border-blue-200 bg-blue-50 text-blue-800"],
  reprogramar: ["Reprogramar", "border-red-200 bg-red-50 text-red-800"],
  documentos_servicios: ["Documentos y Servicios", "border-amber-200 bg-amber-50 text-amber-800"],
  documentos: ["Documentación", "border-amber-200 bg-amber-50 text-amber-800"],
  servicios: ["Servicios", "border-amber-200 bg-amber-50 text-amber-800"],
  gerencia: ["Aprobación final", "border-blue-200 bg-blue-50 text-blue-800"],
  autorizada: ["Autorizada", "border-emerald-200 bg-emerald-50 text-emerald-800"],
  anulada: ["Anulada", "border-border text-muted-foreground"],
} as const;
const views = { curso: "En curso", mias: "Mis acciones", iniciar: "Por iniciar", autorizadas: "Autorizadas", todas: "Todas" };
type View = keyof typeof views;
type DeliveryOrder = {
  id: string; operacion_id: string; np_numero: string | null; cliente: string | null;
  modelo: string | null; chasis: string | null; fecha: string | null; estado: keyof typeof states;
  responsables: string | null; os_abiertas: number; accion_mia: boolean;
};
const inboxRpc = supabase.rpc.bind(supabase) as unknown as
  (name: "maquinaria_bandeja_aprobaciones_entrega", args: { p_busqueda: string; p_vista: View; p_unidad: string | null }) => {
    range: (from: number, to: number) => PromiseLike<{ data: DeliveryOrder[] | null; error: Error | null }>;
  };
const pageSize = 20;
const dateLabel = (row: DeliveryOrder) => row.fecha ? deliveryTaskDate(row.fecha) : null;
function DeliveryStatus({ row }: { row: DeliveryOrder }) {
  const [label, color] = states[row.estado];
  const blocked = row.os_abiertas > 0 && ["servicios", "documentos_servicios"].includes(row.estado);
  return <Badge variant="outline" className={`max-w-full whitespace-normal px-1.5 text-[10px] ${blocked ? "border-red-200 bg-red-50 text-red-800" : color}`}>
    {blocked ? `${row.os_abiertas} OS sin cerrar` : label}
  </Badge>;
}
const columns: CompactListColumn<DeliveryOrder>[] = [
  { key: "np", label: "NP", kind: "text", width: "w-[10%]", value: r => r.np_numero },
  { key: "cliente", label: "Cliente", kind: "text", width: "w-[23%]", value: r => r.cliente },
  { key: "modelo", label: "Máquina", kind: "text", width: "w-[16%]", value: r => r.modelo },
  { key: "chasis", label: "Chasis", kind: "text", width: "w-[12%]", hiddenBelow: "lg", value: r => r.chasis },
  { key: "fecha", label: "Entrega prevista", kind: "text", width: "w-[11%]", value: dateLabel },
  { key: "estado", label: "Estado", kind: "text", width: "w-[15%]", value: r => states[r.estado][0], render: row => <DeliveryStatus row={row} /> },
  { key: "responsables", label: "Responsable pendiente", kind: "text", width: "w-[17%]", value: r => r.responsables },
];
const mobileColumns: CompactListColumn<DeliveryOrder>[] = [
  { ...columns[0], label: "Entrega", width: "w-[62%]", render: row => <MobileRecord
    primary={row.cliente ?? row.np_numero ?? "Entrega"}
    secondary={[row.np_numero, row.modelo, dateLabel(row)].filter(Boolean).join(" · ")}
  /> },
  { ...columns[5], width: "w-[38%]", render: row => <MobileRecord primary={<DeliveryStatus row={row} />} secondary={row.responsables} /> },
];
async function readInbox(search: string, view: View, unit: string | null, page: number) {
  const from = page * pageSize;
  const { data, error } = await inboxRpc("maquinaria_bandeja_aprobaciones_entrega", {
    p_busqueda: search, p_vista: view, p_unidad: unit,
  }).range(from, unit ? 0 : from + pageSize);
  if (error) throw error;
  return data ?? [];
}

export default function MaquinariaEntregas() {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const term = useDeferredValue(search.trim());
  const [view, setView] = useState<View>("curso");
  const [page, setPage] = useState(0);
  const unit = params.get("unidad");
  const trigger = useRef<HTMLElement | null>(null);
  const { user, hasSectionAccess, hasModuloAccess, roles } = useAuth();
  const canConfigure = roles.some(role => role === "admin" || role === "superadmin" || role === "jefatura");
  const list = useQuery({
    queryKey: ["machine-delivery-approval-orders", user?.id, view, term, page],
    queryFn: () => readInbox(term, view, null, page),
    refetchInterval: 30_000,
  });
  const selected = useQuery({
    queryKey: ["machine-delivery-approval-orders", user?.id, "unidad", unit],
    queryFn: () => readInbox("", "todas", unit, 0),
    enabled: Boolean(unit),
  });
  const order = selected.data?.[0];
  const mayOpenOrder = hasModuloAccess("parque") && hasSectionAccess("parque.operaciones");
  const open = (row: DeliveryOrder, source?: HTMLElement) => {
    trigger.current = source ?? document.getElementById(`delivery-open-${row.id}`);
    setParams(current => { const next = new URLSearchParams(current); next.set("unidad", row.id); return next; });
  };
  const close = () => setParams(current => {
    const next = new URLSearchParams(current); next.delete("unidad"); return next;
  }, { replace: true });
  const retry = (message: string, refetch: () => unknown) => <div role="alert" className="space-y-2 text-sm text-destructive">
    <p>{message}</p><Button size="sm" variant="outline" onClick={() => void refetch()}>Reintentar</Button>
  </div>;
  return <PageShell>
    <Tabs value={view} onValueChange={value => { setPage(0); setView(value as View); }}>
      <PageHeader title="Aprobaciones de entrega" tabs={<TabsList aria-label="Vistas de entregas" className="max-w-full overflow-x-auto">
        {(Object.keys(views) as View[]).filter(key => key !== "iniciar" || canConfigure).map(key =>
          <TabsTrigger key={key} value={key} className="shrink-0">{views[key]}</TabsTrigger>
        )}
      </TabsList>} />
    </Tabs>
    <FiltersBar search={{value: search, onChange: value => { setPage(0); setSearch(value); }, placeholder: "NP, cliente, modelo o chasis", ariaLabel: "Buscar entregas"}} />
    <CompactListTable rows={list.data?.slice(0,pageSize) ?? []} id={row => row.id} label="Entregas de máquinas"
      columns={columns} mobileColumns={mobileColumns} onSelect={open}
      status={list.isPending ? <span role="status">Cargando entregas…</span> : list.isError ? retry(list.error.message,list.refetch)
        : !list.data?.length ? "No hay entregas en esta vista." : undefined}
      actions={{ width: "w-11", render: row => <Button id={`delivery-open-${row.id}`} variant="ghost" size="icon"
        aria-label={`Abrir entrega ${row.np_numero ?? ""} ${row.chasis ?? ""}`} onClick={event => { event.stopPropagation(); open(row,event.currentTarget); }}>
        <Eye className="size-4" />
      </Button> }}
    />
    {(page > 0 || (list.data?.length ?? 0) > pageSize) && <div className="flex items-center justify-end gap-2">
      <Button variant="outline" size="icon" aria-label="Página anterior" disabled={!page} onClick={() => setPage(p => p-1)}><ChevronLeft className="size-4" /></Button>
      <span className="text-xs text-muted-foreground">Página {page+1}</span>
      <Button variant="outline" size="icon" aria-label="Página siguiente" disabled={(list.data?.length ?? 0) <= pageSize} onClick={() => setPage(p => p+1)}><ChevronRight className="size-4" /></Button>
    </div>}
    <ResponsiveDrawer open={Boolean(unit)} onOpenChange={value => { if (!value) close(); }} size="lg" title="Detalle de entrega"
      onCloseAutoFocus={event => { if (trigger.current?.isConnected) { event.preventDefault(); trigger.current.focus(); } }}>
      <ResponsiveDrawerHeader>
        <div className="flex flex-wrap justify-between gap-2">
          <div className="min-w-0"><h2 className="text-[16px] font-semibold">{order?.np_numero ?? "Entrega de máquina"}</h2>
            {order?.cliente && <p className="text-xs text-muted-foreground">{order.cliente}</p>}
          </div>
          {order && <DeliveryStatus row={order} />}
        </div>
      </ResponsiveDrawerHeader>
      <ResponsiveDrawerBody className="space-y-4">
        {selected.isPending && <p role="status" className="text-sm text-muted-foreground">Cargando entrega…</p>}
        {selected.isError && retry(selected.error.message,selected.refetch)}
        {selected.isSuccess && !order && <p className="text-sm text-muted-foreground">Esta entrega no está disponible para tu cuenta.</p>}
        {order && unit && <>
          <dl className="grid grid-cols-3 gap-3 rounded-lg border bg-card p-3 text-xs">
            <div><dt className="text-muted-foreground">Máquina</dt><dd className="mt-1 break-words font-medium">{order.modelo ?? "—"}</dd></div>
            <div><dt className="text-muted-foreground">Chasis</dt><dd className="mt-1 break-words font-medium">{order.chasis ?? "—"}</dd></div>
            <div><dt className="text-muted-foreground">Entrega prevista</dt><dd className="mt-1 font-medium">{dateLabel(order) ?? "—"}</dd></div>
          </dl>
          <DeliveryApprovals key={unit} unitId={unit} />
          {mayOpenOrder && <Button variant="outline" size="sm" asChild><Link to={`/parque-operaciones?operacion=${order.operacion_id}`}>
            <FileText className="mr-1 size-4" />Abrir nota de pedido
          </Link></Button>}
        </>}
      </ResponsiveDrawerBody>
    </ResponsiveDrawer>
  </PageShell>;
}
