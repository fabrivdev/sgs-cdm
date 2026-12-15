import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { FiltersBar } from "@/components/filters/FiltersBar";
import { CompactListTable, type CompactListColumn } from "@/components/lists/CompactListTable";
import { MobileRecord } from "@/components/lists/MobileRecord";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/useAuth";
import {
  deliveryTaskDate, deliveryTaskKey, deliveryTaskRpc, deliveryTaskStateLabel, useDeliveryTasks,
  type DeliverySignal, type DeliveryTask, type DeliveryTaskState,
} from "@/lib/machineDeliveryTasks";

const signals: Record<DeliverySignal, { label: string; color: string }> = {
  ROJO: { label: "En riesgo", color: "border-red-200 bg-red-50 text-red-700" },
  AMARILLO: { label: "En gestión", color: "border-amber-200 bg-amber-50 text-amber-800" },
  VERDE: { label: "Cubierto", color: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  RESUELTO: { label: "Resuelto", color: "text-muted-foreground" },
  ANULADO: { label: "NP anulada", color: "text-muted-foreground" },
};

function Signal({ task }: { task: DeliveryTask }) {
  const signal = signals[task.semaforo];
  return <Badge variant="outline" className={signal.color}>{task.aviso ?? signal.label}</Badge>;
}

const taskColumn: CompactListColumn<DeliveryTask> = {
  key: "pendiente", label: "Pendiente", width: "w-[16%]", kind: "text", value: task => task.pendiente,
};
const columns: CompactListColumn<DeliveryTask>[] = [
  { key: "np", label: "Nota de pedido", width: "w-[13%]", kind: "text",
    value: task => [task.np_numero, task.cliente_nombre].filter(Boolean).join(" · ") },
  taskColumn,
  { key: "responsable", label: "Responsable", width: "w-[15%]", kind: "text", value: task => task.responsable_nombre ?? "Sin responsable" },
  { key: "accion", label: "Próxima acción", width: "w-[20%]", kind: "text", value: task => task.proxima_accion },
  { key: "vencimiento", label: "Vencimiento", width: "w-[12%]", kind: "text", value: task => deliveryTaskDate(task.vencimiento) },
  { key: "semaforo", label: "Semáforo", width: "w-[17%]", kind: "text",
    value: task => task.aviso ?? signals[task.semaforo].label, render: task => <Signal task={task} /> },
];

export function DeliveryTasks({ operationId, cancelled, focusedId, onOpenOrder }: {
  operationId?: string; cancelled?: boolean; focusedId?: string; onOpenOrder?: (task: DeliveryTask) => void;
}) {
  const { user } = useAuth();
  const query = useDeliveryTasks(user?.id, { operationId });
  const [filter, setFilter] = useState("abiertos");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<DeliveryTask | "nuevo" | null>(null);
  const openedFromAlert = useRef<string>();
  useEffect(() => {
    if (!operationId || !focusedId || openedFromAlert.current === focusedId) return;
    const focused = query.data?.find(task => task.id === focusedId);
    if (focused) {
      openedFromAlert.current = focusedId;
      setSelected(focused);
    }
  }, [focusedId, operationId, query.data]);
  const term = search.trim().toLocaleLowerCase("es");
  const rows = (query.data ?? []).filter(task => {
    if (!operationId && filter === "abiertos" && task.estado === "RESUELTO") return false;
    if (!operationId && filter === "mios" && (!task.es_mio || task.estado === "RESUELTO")) return false;
    if (!operationId && filter === "riesgo" && task.semaforo !== "ROJO") return false;
    if (!operationId && filter === "resueltos" && task.estado !== "RESUELTO") return false;
    return [task.np_numero, task.cliente_nombre, task.pendiente, task.responsable_nombre, task.proxima_accion]
      .some(value => value?.toLocaleLowerCase("es").includes(term));
  });
  const inspect = (task: DeliveryTask) => onOpenOrder ? onOpenOrder(task) : setSelected(task);
  const status = query.isError ? <div role="alert">No se pudieron cargar los pendientes. <Button variant="ghost" size="sm" onClick={() => void query.refetch()}>Reintentar</Button></div>
    : query.isPending ? "Cargando pendientes…" : rows.length === 0 ? "No hay pendientes para mostrar." : undefined;

  return <div className="space-y-3">
    {operationId ? (!cancelled && !query.isError && <div className="flex justify-end">
      <Button size="sm" onClick={() => setSelected("nuevo")}><Plus className="mr-1.5 size-4" />Nuevo pendiente</Button>
    </div>) : <FiltersBar
      search={{ value: search, onChange: setSearch, label: "Buscar", placeholder: "NP, cliente, pendiente o responsable…" }}
      activeCount={Number(filter !== "abiertos")}
      onClear={() => { setSearch(""); setFilter("abiertos"); }}
    >
      <Select value={filter} onValueChange={setFilter}>
        <SelectTrigger aria-label="Vista de pendientes" className="w-44"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="abiertos">Abiertos</SelectItem><SelectItem value="mios">Mis pendientes</SelectItem>
          <SelectItem value="riesgo">En riesgo</SelectItem><SelectItem value="resueltos">Resueltos</SelectItem>
          <SelectItem value="todos">Todos</SelectItem>
        </SelectContent>
      </Select>
    </FiltersBar>}
    {operationId && selected && <DeliveryTaskEditor key={selected === "nuevo" ? "nuevo" : selected.id}
      operationId={operationId} task={selected === "nuevo" ? undefined : selected} onClose={() => setSelected(null)} />}
    <CompactListTable
      label="Pendientes de entrega" rows={rows} id={task => task.id} status={status}
      columns={operationId ? columns.slice(1) : columns} maxVisibleRows={20}
      mobileColumns={[{ ...taskColumn, width: "w-auto", render: task => <MobileRecord
        primary={task.pendiente}
        secondary={<><span className="block">{task.proxima_accion}</span><span className="block">{[!operationId && task.np_numero, task.responsable_nombre ?? "Sin responsable", deliveryTaskDate(task.vencimiento)].filter(Boolean).join(" · ")}</span></>}
        context={<Signal task={task} />}
      /> }]}
      rowClassName={task => task.id === focusedId ? "bg-primary/10" : undefined}
      actions={{ width: "w-11", render: task => <Button type="button" variant="ghost" size="icon"
        aria-label={`${onOpenOrder ? "Ver nota de pedido" : task.editable ? "Editar pendiente" : "Ver pendiente"} · ${task.pendiente}`}
        onClick={() => inspect(task)}>
        {onOpenOrder || !task.editable ? <Eye className="size-4" /> : <Pencil className="size-4" />}
      </Button> }}
    />
  </div>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block space-y-1 text-xs"><span className="block font-medium">{label}</span>{children}</label>;
}

function DeliveryTaskEditor({ operationId, task, onClose }: { operationId: string; task?: DeliveryTask; onClose: () => void }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const canEdit = !task || task.editable;
  const [draft, setDraft] = useState({
    subject: task?.pendiente ?? "", action: task?.proxima_accion ?? "", owner: task?.responsable_id ?? "",
    due: task?.vencimiento ?? "", eta: task?.llegada_prevista ?? "", needed: task?.fecha_necesaria ?? "",
    reference: task?.referencia ?? "", state: task?.estado ?? "EN_GESTION" as DeliveryTaskState,
  });
  const owners = useQuery({
    queryKey: ["machine-delivery-task-owners", user?.id],
    enabled: canEdit && Boolean(user),
    queryFn: async () => {
      const { data, error } = await deliveryTaskRpc("maquinaria_pendientes_responsables");
      if (error) throw error;
      return data ?? [];
    },
  });
  const history = useQuery({
    queryKey: ["machine-delivery-task-history", user?.id, task?.id],
    enabled: Boolean(task && user),
    queryFn: async () => {
      const { data, error } = await deliveryTaskRpc("maquinaria_historial_pendiente_entrega", { p_id: task!.id });
      if (error) throw error;
      return data ?? [];
    },
  });
  const save = useMutation({
    mutationFn: async () => {
      const { error } = await deliveryTaskRpc("maquinaria_guardar_pendiente_entrega", {
        p_operacion_id: operationId, p_id: task?.id ?? null, p_pendiente: draft.subject.trim(),
        p_proxima_accion: draft.action.trim(), p_responsable_id: draft.owner || null, p_vencimiento: draft.due,
        p_llegada_prevista: draft.eta || null, p_fecha_necesaria: draft.needed || null,
        p_referencia: draft.reference.trim() || null, p_estado: draft.state, p_version: task?.actualizado_en ?? null,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [deliveryTaskKey] }),
        queryClient.invalidateQueries({ queryKey: ["machine-delivery-task-history"] }),
      ]);
      toast.success("Pendiente guardado");
      onClose();
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (canEdit && draft.subject.trim() && draft.action.trim() && draft.due && !save.isPending) save.mutate();
  };

  return <section className="space-y-3 rounded-lg border bg-card p-3" aria-label={task ? "Detalle del pendiente" : "Nuevo pendiente"}>
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-sm font-semibold">{task ? (canEdit ? "Editar pendiente" : task.pendiente) : "Nuevo pendiente"}</h3>
      {task && <Signal task={task} />}
    </div>
    <form onSubmit={submit} className="space-y-3">
      <fieldset disabled={!canEdit || save.isPending} className="grid min-w-0 gap-3 sm:grid-cols-2">
        <Field label="Pendiente"><Input autoFocus={canEdit} required maxLength={180} value={draft.subject} onChange={e => setDraft({ ...draft, subject: e.target.value })} /></Field>
        <Field label="Próxima acción"><Input required maxLength={320} value={draft.action} onChange={e => setDraft({ ...draft, action: e.target.value })} /></Field>
        <Field label="Responsable">
          <Select disabled={!canEdit || owners.isPending || owners.isError} value={draft.owner || "ninguno"}
            onValueChange={owner => setDraft({ ...draft, owner: owner === "ninguno" ? "" : owner })}>
            <SelectTrigger aria-label="Responsable"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ninguno">Sin responsable</SelectItem>
              {task?.responsable_id && !owners.data?.some(owner => owner.id === task.responsable_id) &&
                <SelectItem value={task.responsable_id}>{task.responsable_nombre ?? "Responsable actual"}</SelectItem>}
              {owners.data?.map(owner => <SelectItem key={owner.id} value={owner.id}>{owner.nombre}</SelectItem>)}
            </SelectContent>
          </Select>
          {canEdit && owners.isError && <Button variant="ghost" type="button" size="sm" onClick={() => void owners.refetch()}>Reintentar carga de responsables</Button>}
        </Field>
        <Field label="Vencimiento"><Input type="date" required value={draft.due} onChange={e => setDraft({ ...draft, due: e.target.value })} /></Field>
        <Field label="Llegada prevista"><Input type="date" value={draft.eta} onChange={e => setDraft({ ...draft, eta: e.target.value })} /></Field>
        <Field label="Fecha necesaria para taller"><Input type="date" value={draft.needed} onChange={e => setDraft({ ...draft, needed: e.target.value })} /></Field>
        <Field label="Referencia de reserva o compra"><Input maxLength={120} value={draft.reference} onChange={e => setDraft({ ...draft, reference: e.target.value })} /></Field>
        <Field label="Estado">
          <Select disabled={!canEdit} value={draft.state} onValueChange={(state: DeliveryTaskState) => setDraft({ ...draft, state })}>
            <SelectTrigger aria-label="Estado"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(deliveryTaskStateLabel).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
      </fieldset>
      {save.isError && <p role="alert" className="text-xs text-destructive">{save.error.message}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="outline" disabled={save.isPending} onClick={onClose}>{canEdit ? "Cancelar" : "Cerrar"}</Button>
        {canEdit && <Button type="submit" size="sm" disabled={save.isPending || !draft.subject.trim() || !draft.action.trim() || !draft.due}>
          {save.isPending ? "Guardando…" : "Guardar"}
        </Button>}
      </div>
    </form>
    {task && <div className="border-t pt-2 text-xs">
      <h4 className="font-medium">Historial</h4>
      {history.isError ? <p role="alert">No se pudo cargar el historial.</p> : history.isPending ? <p>Cargando…</p> :
        <ul className="divide-y">{history.data?.map(row => <li key={row.id} className="space-y-1 py-2">
          <p className="font-medium">{row.actor_nombre} · {new Date(row.fecha).toLocaleString("es-PY", { timeZone: "America/Asuncion" })}</p>
          <p>{deliveryTaskStateLabel[row.cambio.estado]} · {row.cambio.responsable ?? "Sin responsable"} · {deliveryTaskDate(row.cambio.vencimiento)}</p>
          <p>{row.cambio.accion}{row.cambio.referencia && ` · ${row.cambio.referencia}`}</p>
        </li>)}</ul>}
    </div>}
  </section>;
}
