import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { FiltersBar } from "@/components/filters/FiltersBar";
import { FilterMultiSelect } from "@/components/filters/FilterMultiSelect";
import { CompactListTable, type CompactListColumn } from "@/components/lists/CompactListTable";
import { MobileRecord } from "@/components/lists/MobileRecord";
import { DeliveryTaskOrigin } from "@/components/parque/DeliveryTaskOrigin";
import { pendingTypes } from "@/components/parque/PendingIndicators";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/useAuth";
import {
  deliveryTaskDate, deliveryTaskKey, deliveryTaskRpc, deliveryTaskStateLabel, deliveryTaskTypes, useDeliveryTasks,
  type DeliverySignal, type DeliveryTask, type DeliveryTaskState, type DeliveryTaskType,
} from "@/lib/machineDeliveryTasks";

const signals: Record<DeliverySignal, { label: string; color: string }> = {
  ROJO: { label: "En riesgo", color: "border-red-200 bg-red-50 text-red-700" },
  AMARILLO: { label: "En gestión", color: "border-amber-200 bg-amber-50 text-amber-800" },
  VERDE: { label: "Encaminado", color: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  RESUELTO: { label: "Resuelto", color: "text-muted-foreground" },
  ANULADO: { label: "NP anulada", color: "text-muted-foreground" },
};

function signalLabel(task: DeliveryTask) {
  if (task.aviso) return task.aviso;
  if (task.bloqueada && task.semaforo === "AMARILLO") return "En espera";
  if (task.estado === "SIN_INICIAR" && task.semaforo === "VERDE") return deliveryTaskStateLabel.SIN_INICIAR;
  return signals[task.semaforo].label;
}

function Signal({ task }: { task: DeliveryTask }) {
  const label = signalLabel(task);
  const color = label === deliveryTaskStateLabel.SIN_INICIAR ? "text-muted-foreground" : signals[task.semaforo].color;
  const stage = task.estado === "SIN_INICIAR" && label !== deliveryTaskStateLabel.SIN_INICIAR
    ? `${deliveryTaskStateLabel.SIN_INICIAR} · ${label}` : label;
  return <Badge variant="outline" className={color} title={stage} aria-label={stage}>{label}</Badge>;
}

const taskColumn: CompactListColumn<DeliveryTask> = {
  key: "pendiente", label: "Pendiente", width: "w-[16%]", kind: "text", value: task => task.pendiente,
};
const columns: CompactListColumn<DeliveryTask>[] = [
  { key: "np", label: "Nota de pedido", width: "w-[13%]", kind: "text",
    value: task => [task.np_numero, task.cliente_nombre].filter(Boolean).join(" · ") },
  taskColumn,
  { key: "responsable", label: "Responsable", width: "w-[15%]", kind: "text", value: task => task.responsable_nombre ?? "Sin responsable" },
  { key: "accion", label: "Próxima acción", width: "w-[20%]", kind: "text", value: task => task.proxima_accion,
    title: task => task.bloqueada ? `${task.proxima_accion} · En espera de ${task.requisitos.filter(r => r.estado !== "RESUELTO").map(r => r.pendiente).join(", ")}` : task.proxima_accion },
  { key: "vencimiento", label: "Vencimiento", width: "w-[15%]", kind: "text", value: task => deliveryTaskDate(task.vencimiento) },
  { key: "semaforo", label: "Semáforo", width: "w-[17%]", kind: "text",
    value: signalLabel, render: task => <Signal task={task} /> },
];
const personalColumns: CompactListColumn<DeliveryTask>[] = [
  { ...columns[0], width: "w-[16%]" }, { ...taskColumn, width: "w-[21%]" },
  { ...columns[3], width: "w-[22%]" }, { ...columns[4], width: "w-[12%]" },
  { key: "estado", label: "Estado", width: "w-[11%]", kind: "text", value: task => deliveryTaskStateLabel[task.estado] },
  { ...columns[5], width: "w-[14%]" },
];

type TaskMachine = { id:string; label:string };
const taskMachine = (task:DeliveryTask) =>
  [task.maquina,task.chasis].filter(Boolean).join(" · ") || (task.unidad_id ? "Máquina asignada" : "Sin máquina asignada");

function DeliveryTaskStatusDialog({ task, onClose, onEditDetails }: {
  task: DeliveryTask; onClose: () => void; onEditDetails: () => void;
}) {
  const queryClient = useQueryClient();
  const [state, setState] = useState(task.estado);
  const openRequirements = task.requisitos.filter(requirement => requirement.estado !== "RESUELTO");
  const blocked = state === "RESUELTO" && openRequirements.length > 0;
  const save = useMutation({
    mutationFn: async () => {
      const { error } = await deliveryTaskRpc("maquinaria_actualizar_estado_pendiente_entrega", {
        p_id: task.id, p_estado: state, p_version: task.actualizado_en,
      });
      if (error) throw error;
    },
    onError: () => { void queryClient.invalidateQueries({ queryKey: [deliveryTaskKey] }); },
    onSuccess: () => {
      void refreshDeliveryTaskViews(queryClient);
      toast.success("Estado actualizado");
      onClose();
    },
  });

  return <Dialog open onOpenChange={open => { if (!open && !save.isPending) onClose(); }}>
    <DialogContent className="max-w-sm" closeLabel="Cerrar">
      <DialogHeader>
        <DialogTitle>Cambiar estado</DialogTitle>
        <DialogDescription className="break-words">
          {task.np_numero} · {taskMachine(task)}
        </DialogDescription>
      </DialogHeader>
      <div className="min-w-0 space-y-1">
        <p className="break-words text-sm font-medium">{task.pendiente}</p>
        <p className="break-words text-sm text-muted-foreground">{task.proxima_accion}</p>
      </div>
      <form className="space-y-3" onSubmit={event => {
        event.preventDefault();
        if (task.editable && state !== task.estado && !blocked && !save.isPending) save.mutate();
      }}>
        <Field label="Estado">
          <Select value={state} onValueChange={(next: DeliveryTaskState) => { save.reset(); setState(next); }}
            disabled={!task.editable || save.isPending}>
            <SelectTrigger aria-label="Estado" className="max-sm:min-h-11"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(deliveryTaskStateLabel).map(([value, label]) =>
              <SelectItem key={value} value={value} disabled={value === "RESUELTO" && openRequirements.length > 0}>{label}</SelectItem>
            )}</SelectContent>
          </Select>
        </Field>
        {openRequirements.length > 0 && <p className="break-words text-xs text-muted-foreground">
          Para resolver, primero debe completarse {openRequirements.map(requirement => requirement.pendiente).join(", ")}.
        </p>}
        {!task.editable && <p role="status" className="text-xs text-muted-foreground">Este pendiente ya no está disponible para editar.</p>}
        {save.isError && <p role="alert" className="break-words text-xs text-destructive">{save.error.message}</p>}
        <DialogFooter>
          <Button type="button" size="sm" variant="ghost" className="mr-auto" disabled={save.isPending} onClick={onEditDetails}>Ver detalle</Button>
          <Button type="submit" size="sm" disabled={!task.editable || state === task.estado || blocked || save.isPending}>
            {save.isPending ? "Guardando…" : "Guardar estado"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

function refreshDeliveryTaskViews(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: [deliveryTaskKey] }),
    queryClient.invalidateQueries({ queryKey: ["machine-delivery-task-history"] }),
    queryClient.invalidateQueries({ queryKey: ["machine-delivery-pending-summary"] }),
    queryClient.invalidateQueries({ queryKey: ["machine-delivery-units-inbox"] }),
    queryClient.invalidateQueries({ queryKey: ["machine-delivery-unit-approval"] }),
  ]);
}

function OrderPendingCard({ task, focused, onOpen }: {task:DeliveryTask; focused:boolean; onOpen:()=>void}) {
  const {icon:Icon,label:type} = pendingTypes[task.tipo];
  const ActionIcon = task.editable ? Pencil : Eye;
  return <Card className={focused ? "border-primary/60 bg-primary/5" : undefined}>
    <CardHeader className="flex-row items-start justify-between gap-3 space-y-0 pb-2">
      <div className="min-w-0 space-y-0.5">
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="size-3.5 shrink-0" aria-hidden />{type}</span>
        <CardTitle className="break-words">{task.pendiente}</CardTitle>
        <p className="break-words text-xs text-muted-foreground">{taskMachine(task)}</p>
      </div>
      <Button type="button" variant="ghost" size="icon" className="size-9 shrink-0"
        aria-label={(task.editable ? "Editar pendiente" : "Ver pendiente")+" · "+task.pendiente} onClick={onOpen}>
        <ActionIcon className="size-4" />
      </Button>
    </CardHeader>
    <CardContent>
      <dl className="space-y-2 text-sm">
        <div><dt className="text-xs text-muted-foreground">Próxima acción</dt>
          <dd className="whitespace-pre-wrap break-words">{task.proxima_accion}</dd>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-t pt-2">
          <div className="min-w-0"><dt className="text-xs text-muted-foreground">Responsable</dt>
            <dd className="break-words">{task.responsable_nombre ?? "Sin responsable"}</dd>
          </div>
          <div><dt className="text-xs text-muted-foreground">Vencimiento</dt>
            <dd className="whitespace-nowrap tabular-nums">{deliveryTaskDate(task.vencimiento)}</dd>
          </div>
          <div><dt className="sr-only">Semáforo</dt><dd><Signal task={task} /></dd></div>
        </div>
      </dl>
    </CardContent>
  </Card>;
}

export function DeliveryTasks({ operationId, cancelled, focusedId, onOpenOrder, personal = false, machines = [] }: {
  operationId?: string; cancelled?: boolean; focusedId?: string; onOpenOrder?: (task: DeliveryTask) => void; personal?: boolean; machines?: TaskMachine[];
}) {
  const { user } = useAuth();
  const query = useDeliveryTasks(user?.id, { operationId, personal });
  const [filter, setFilter] = useState("abiertos");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<DeliveryTask | "nuevo" | null>(null);
  const [statusTaskId, setStatusTaskId] = useState<string | null>(null);
  const statusTask = query.data?.find(task => task.id === statusTaskId && task.es_mio);
  const openedFromAlert = useRef<string>();
  const editorPanel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) editorPanel.current?.scrollIntoView?.({block:"nearest"});
  }, [selected]);
  useEffect(() => {
    if ((!operationId && !personal) || !focusedId || openedFromAlert.current === focusedId) return;
    const focused = query.data?.find(task => task.id === focusedId);
    if (focused) {
      openedFromAlert.current = focusedId;
      if (personal && focused.editable && focused.es_mio) setStatusTaskId(focused.id);
      else setSelected(focused);
    }
  }, [focusedId, operationId, personal, query.data]);
  const term = search.trim().toLocaleLowerCase("es");
  const rows = (query.data ?? []).filter(task => {
    if (!operationId && filter === "abiertos" && task.estado === "RESUELTO") return false;
    if (!operationId && filter === "mios" && (!task.es_mio || task.estado === "RESUELTO")) return false;
    if (!operationId && filter === "sin-iniciar" && task.estado !== "SIN_INICIAR") return false;
    if (!operationId && filter === "riesgo" && task.semaforo !== "ROJO") return false;
    if (!operationId && filter === "espera" && (!task.bloqueada || task.estado === "RESUELTO")) return false;
    if (!operationId && filter === "resueltos" && task.estado !== "RESUELTO") return false;
    return [task.np_numero, task.cliente_nombre, task.pendiente, task.responsable_nombre, task.proxima_accion, task.maquina, task.chasis, deliveryTaskTypes[task.tipo]]
      .some(value => value?.toLocaleLowerCase("es").includes(term));
  });
  const inspect = (task: DeliveryTask) => {
    if (onOpenOrder) onOpenOrder(task);
    else if (personal && task.editable && task.es_mio) setStatusTaskId(task.id);
    else setSelected(task);
  };
  const status = query.isError ? <div role="alert">No se pudieron cargar los pendientes. <Button variant="ghost" size="sm" onClick={() => void query.refetch()}>Reintentar</Button></div>
    : query.isPending ? "Cargando pendientes…" : rows.length === 0 ? "No hay pendientes para mostrar." : undefined;

  return <div className="space-y-3">
    {operationId ? (!cancelled && !query.isError && <div className="flex justify-end">
      <Button size="sm" disabled={!machines.length} onClick={() => setSelected("nuevo")}><Plus className="mr-1.5 size-4" />Nuevo pendiente</Button>
    </div>) : <FiltersBar
      search={{ value: search, onChange: setSearch, label: "Buscar", placeholder: "NP, cliente, pendiente o responsable…" }}
      activeCount={Number(filter !== "abiertos")}
      onClear={() => { setSearch(""); setFilter("abiertos"); }}
    >
      <Select value={filter} onValueChange={setFilter}>
        <SelectTrigger aria-label="Vista de pendientes" className="w-44"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="abiertos">Abiertos</SelectItem>{!personal && <SelectItem value="mios">Mis pendientes</SelectItem>}
          <SelectItem value="sin-iniciar">Sin iniciar</SelectItem>
          <SelectItem value="riesgo">En riesgo</SelectItem><SelectItem value="resueltos">Resueltos</SelectItem>
          <SelectItem value="espera">En espera</SelectItem>
          <SelectItem value="todos">Todos</SelectItem>
        </SelectContent>
      </Select>
    </FiltersBar>}
    {personal && focusedId && query.isSuccess && !query.data.some(task => task.id === focusedId) &&
      <p role="status" className="text-sm text-muted-foreground">Este pendiente ya no está disponible para tu cuenta.</p>}
    {statusTask && <DeliveryTaskStatusDialog key={statusTask.id} task={statusTask} onClose={() => setStatusTaskId(null)}
      onEditDetails={() => { setStatusTaskId(null); setSelected(statusTask); }} />}
    {selected && (selected !== "nuevo" || operationId) && <div ref={editorPanel}><DeliveryTaskEditor key={selected === "nuevo" ? "nuevo" : selected.id}
      operationId={selected === "nuevo" ? operationId! : selected.operacion_id}
      machines={machines} task={selected === "nuevo" ? undefined : selected} candidates={operationId ? query.data ?? [] : []}
      onClose={() => setSelected(null)} /></div>}
    {operationId ? (status ? <Card className="p-4 text-sm text-muted-foreground">{status}</Card> :
      <ul className="space-y-2" aria-label="Pendientes de la nota de pedido">
        {rows.map(task => <li key={task.id}><OrderPendingCard task={task} focused={task.id===focusedId} onOpen={()=>inspect(task)} /></li>)}
      </ul>) : <CompactListTable
      label="Pendientes de entrega" rows={rows} id={task => task.id} status={status}
      columns={personal ? personalColumns : columns} maxVisibleRows={20}
      mobileColumns={[{ ...taskColumn, width: "w-auto", render: task => <MobileRecord
        primary={task.pendiente}
        secondary={<><span className="block">{taskMachine(task)}</span><span className="block">{task.proxima_accion}</span><span className="block">{[!operationId && task.np_numero, task.responsable_nombre ?? "Sin responsable", deliveryTaskDate(task.vencimiento)].filter(Boolean).join(" · ")}</span></>}
        context={personal ? <span className="text-xs font-medium">{deliveryTaskStateLabel[task.estado]}</span> : <Signal task={task} />}
      /> }]}
      rowClassName={task => task.id === focusedId ? "bg-primary/10" : undefined}
      actions={{ width: personal ? "w-36" : "w-11", render: task => personal && task.editable && task.es_mio
        ? <Button type="button" variant="outline" size="sm" className="max-sm:min-h-11" onClick={() => inspect(task)}>
          Cambiar estado<span className="sr-only"> · {task.pendiente}</span>
        </Button>
        : <Button type="button" variant="ghost" size="icon"
        aria-label={`${onOpenOrder ? "Ver nota de pedido" : task.editable ? "Editar pendiente" : "Ver pendiente"} · ${task.pendiente}`}
        onClick={() => inspect(task)}>
        {onOpenOrder || !task.editable ? <Eye className="size-4" /> : <Pencil className="size-4" />}
      </Button> }}
    />}
  </div>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block space-y-1 text-xs"><span className="block font-medium">{label}</span>{children}</label>;
}

const referenceLabels: Record<DeliveryTaskType, string> = {
  SERVICIOS: "Orden de servicio", REPUESTOS: "Reserva u orden de compra", ADMINISTRACION: "Referencia del documento",
  LOGISTICA: "Referencia del traslado", OTROS: "Referencia",
};

function DeliveryTaskEditor({ operationId, task, candidates, machines, onClose }: {
  operationId: string; task?: DeliveryTask; candidates: DeliveryTask[]; machines: TaskMachine[]; onClose: () => void;
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const canEdit = !task || task.editable;
  const canPlan = canEdit && (!task || task.puede_planificar) && (!task || candidates.length > 0);
  const [draft, setDraft] = useState({
    unitId: task?.unidad_id ?? (!task && machines.length === 1 ? machines[0].id : ""),
    subject: task?.pendiente ?? "", action: task?.proxima_accion ?? "", owner: task?.responsable_id ?? "",
    due: task?.vencimiento ?? "", eta: task?.llegada_prevista ?? "", needed: task?.fecha_necesaria ?? "",
    reference: task?.referencia ?? "", state: task?.estado ?? "SIN_INICIAR" as DeliveryTaskState,
    type: task?.tipo ?? "OTROS" as DeliveryTaskType, requirements: task?.requisitos.map(r => r.id) ?? [],
  });
  const requirementTasks = candidates.length ? candidates.filter(candidate => candidate.id !== task?.id) : task?.requisitos ?? [];
  const openRequirements = requirementTasks.filter(r => draft.requirements.includes(r.id) && r.estado !== "RESUELTO");
  const unitRequired = !task || (canPlan && machines.length > 0);
  const closeBlocked = draft.state === "RESUELTO" && openRequirements.length > 0;
  const owners = useQuery({
    queryKey: ["machine-delivery-task-owners", user?.id],
    enabled: canPlan && Boolean(user),
    queryFn: async () => {
      const { data, error } = await deliveryTaskRpc("maquinaria_pendientes_responsables_v2");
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
      const { error } = await deliveryTaskRpc("maquinaria_guardar_pendiente_entrega_v3", {
        p_operacion_id: operationId, p_id: task?.id ?? null, p_pendiente: draft.subject.trim(),
        p_proxima_accion: draft.action.trim(), p_responsable_id: draft.owner || null, p_vencimiento: draft.due,
        p_llegada_prevista: draft.eta || null, p_fecha_necesaria: draft.needed || null,
        p_referencia: draft.reference.trim() || null, p_estado: draft.state, p_version: task?.actualizado_en ?? null,
        p_tipo: draft.type, p_requisitos: draft.requirements, p_unidad_id: draft.unitId || null,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      await refreshDeliveryTaskViews(queryClient);
      toast.success("Pendiente guardado");
      onClose();
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (canEdit && draft.subject.trim() && draft.action.trim() && draft.due && (!unitRequired || draft.unitId) && !save.isPending && !closeBlocked) save.mutate();
  };

  return <section className="space-y-3 rounded-lg border bg-card p-3" aria-label={task ? "Detalle del pendiente" : "Nuevo pendiente"}>
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-sm font-semibold">{task ? (canEdit ? "Editar pendiente" : task.pendiente) : "Nuevo pendiente"}</h3>
      {task && <Signal task={task} />}
    </div>
    <form onSubmit={submit} className="space-y-3">
      <fieldset disabled={!canEdit || save.isPending} className="grid min-w-0 gap-3 sm:grid-cols-2">
        {canPlan && machines.length > 0 ? <Field label="Máquina">
          <Select value={draft.unitId} onValueChange={unitId => setDraft({...draft,unitId})}>
            <SelectTrigger aria-label="Máquina"><SelectValue placeholder="Seleccionar máquina" /></SelectTrigger>
            <SelectContent>
              {task?.unidad_id && !machines.some(unit=>unit.id===task.unidad_id) &&
                <SelectItem value={task.unidad_id} disabled>{taskMachine(task)}</SelectItem>}
              {machines.map(unit=><SelectItem key={unit.id} value={unit.id}>{unit.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field> : task && <Field label="Máquina"><Input readOnly value={taskMachine(task)} /></Field>}
        <Field label="Tipo de trabajo"><Select disabled={!canPlan || save.isPending} value={draft.type}
          onValueChange={(type: DeliveryTaskType) => setDraft({ ...draft, type })}>
          <SelectTrigger aria-label="Tipo de trabajo"><SelectValue /></SelectTrigger>
          <SelectContent>{Object.entries(deliveryTaskTypes).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
        </Select></Field>
        <Field label="Pendiente"><Input readOnly={!canPlan} required maxLength={180} value={draft.subject} onChange={e => setDraft({ ...draft, subject: e.target.value })} /></Field>
        <Field label="Próxima acción"><Input required maxLength={320} value={draft.action} onChange={e => setDraft({ ...draft, action: e.target.value })} /></Field>
        <Field label="Responsable">
          <Select disabled={!canPlan || owners.isPending || owners.isError || save.isPending} value={draft.owner || "ninguno"}
            onValueChange={owner => setDraft({ ...draft, owner: owner === "ninguno" ? "" : owner })}>
            <SelectTrigger aria-label="Responsable"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ninguno">Sin responsable</SelectItem>
              {task?.responsable_id && !owners.data?.some(owner => owner.id === task.responsable_id) &&
                <SelectItem value={task.responsable_id}>{task.responsable_nombre ?? "Responsable actual"}</SelectItem>}
              {owners.data?.map(owner => <SelectItem key={owner.id} value={owner.id}>
                {[owner.nombre, owner.sucursal, !owner.tiene_cuenta && "Sin cuenta SIG"].filter(Boolean).join(" · ")}
              </SelectItem>)}
            </SelectContent>
          </Select>
          {canPlan && owners.isError && <Button variant="ghost" type="button" size="sm" onClick={() => void owners.refetch()}>Reintentar carga de responsables</Button>}
        </Field>
        <Field label="Vencimiento"><Input type="date" required value={draft.due} onChange={e => setDraft({ ...draft, due: e.target.value })} /></Field>
        {draft.type === "REPUESTOS" && <>
          <Field label="Llegada prevista"><Input type="date" value={draft.eta} onChange={e => setDraft({ ...draft, eta: e.target.value })} /></Field>
          <Field label="Fecha necesaria para taller"><Input type="date" value={draft.needed} onChange={e => setDraft({ ...draft, needed: e.target.value })} /></Field>
        </>}
        <Field label={referenceLabels[draft.type]}><Input maxLength={120} value={draft.reference} onChange={e => setDraft({ ...draft, reference: e.target.value })} /></Field>
        <Field label="Estado">
          <Select disabled={!canEdit} value={draft.state} onValueChange={(state: DeliveryTaskState) => setDraft({ ...draft, state })}>
            <SelectTrigger aria-label="Estado"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(deliveryTaskStateLabel).map(([value, label]) =>
              <SelectItem key={value} value={value} disabled={value === "RESUELTO" && openRequirements.length > 0}>{label}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
      </fieldset>
      {canPlan && requirementTasks.length > 0 && !save.isPending && <FilterMultiSelect label="Depende de"
        placeholder="Sin dependencias" width="w-full" values={draft.requirements}
        options={requirementTasks.map(r => ({ value: r.id, label: `${r.pendiente} · ${deliveryTaskStateLabel[r.estado]}` }))}
        onChange={requirements => setDraft({ ...draft, requirements })} />}
      {openRequirements.length > 0 && <p className="text-xs text-amber-800">En espera de {openRequirements.map(r => r.pendiente).join(", ")}.</p>}
      {save.isError && <p role="alert" className="text-xs text-destructive">{save.error.message}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="outline" disabled={save.isPending} onClick={onClose}>{canEdit ? "Cancelar" : "Cerrar"}</Button>
        {canEdit && <Button type="submit" size="sm" disabled={save.isPending || !draft.subject.trim() || !draft.action.trim() || !draft.due || (unitRequired && !draft.unitId) || closeBlocked}>
          {save.isPending ? "Guardando…" : "Guardar"}
        </Button>}
      </div>
    </form>
    {task && <DeliveryTaskOrigin task={task} canPlan={canPlan && Boolean(task.unidad_id)} onSaved={onClose} />}
    {task && <div className="border-t pt-2 text-xs">
      <h4 className="font-medium">Historial</h4>
      {history.isError ? <p role="alert">No se pudo cargar el historial.</p> : history.isPending ? <p>Cargando…</p> :
        <ul className="divide-y">{history.data?.map(row => <li key={row.id} className="space-y-1 py-2">
          <p className="font-medium">{row.actor_nombre} · {new Date(row.fecha).toLocaleString("es-PY", { timeZone: "America/Asuncion" })}</p>
          <p>{deliveryTaskStateLabel[row.cambio.estado]} · {row.cambio.responsable ?? "Sin responsable"} · {deliveryTaskDate(row.cambio.vencimiento)}</p>
          <p>{row.cambio.accion}{row.cambio.referencia && ` · ${row.cambio.referencia}`}</p>
          {!!row.cambio.requisitos?.length && <p>Depende de {row.cambio.requisitos.map(r => r.pendiente).join(", ")}</p>}
        </li>)}</ul>}
    </div>}
  </section>;
}
