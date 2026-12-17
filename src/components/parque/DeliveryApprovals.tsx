import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { deliveryTaskDate, deliveryTaskRpc } from "@/lib/machineDeliveryTasks";

const stages = {
  comercial: "Comercial", administracion: "Administración",
  servicios: "Servicios", gerencia: "Gerencia de Operaciones",
};
type Stage = keyof typeof stages;
type Action = "configurar" | "proponer" | "documentos" | "servicios" | "aprobar" | "devolver";
type Unit = { id: string; label: string };
type Approval = {
  flujo: null | (Record<`${Stage}_id`, string> & {
    version: number; fecha_propuesta: string | null; propuesta_en: string | null;
    documentos_en: string | null; servicios_en: string | null; aprobada_en: string | null;
  });
  activa: boolean; configura: boolean; vigente: boolean; autorizada: boolean; chasis: string | null;
  os: { total: number; bloqueantes: { numero: string; estado: string }[] };
  responsables: Partial<Record<Stage, { nombre: string; mio: boolean }>>;
  historial: { id: number; actor_nombre: string; accion: Action; motivo: string | null; registrado_en: string }[];
};
const deliveryApprovalRpc = supabase.rpc.bind(supabase) as unknown as
  (name: "maquinaria_ver_aprobacion_entrega" | "maquinaria_guardar_aprobacion_entrega",
    args: Record<string, unknown>) => PromiseLike<{ data: Approval | null; error: Error | null }>;
const actionLabels: Record<Action, string> = {
  configurar: "Asignó responsables", proponer: "Propuso fecha", documentos: "Aprobó documentación",
  servicios: "Confirmó máquina lista", aprobar: "Autorizó la entrega", devolver: "Devolvió para corrección",
};
const selectStyle = "h-9 w-full rounded-md border bg-background px-2 text-sm";
const nextStages = ["comercial", "administracion", "servicios"] as const;

function ApprovalSteps({ state, busy, save }: {
  state: Approval; busy: boolean; save: (action: Action, datos?: Record<string, string>) => void;
}) {
  const { flujo, responsables, os } = state;
  const people = useQuery({
    queryKey: ["machine-delivery-approval-people"],
    enabled: state.configura && state.activa,
    queryFn: async () => {
      const { data, error } = await deliveryTaskRpc("maquinaria_pendientes_responsables_v2");
      if (error) throw error;
      return (data ?? []).filter(person => person.tiene_cuenta);
    },
  });
  const [date, setDate] = useState(flujo?.fecha_propuesta ?? "");
  const [assigned, setAssigned] = useState({
    comercial: flujo?.comercial_id ?? "", administracion: flujo?.administracion_id ?? "",
    servicios: flujo?.servicios_id ?? "", gerencia: flujo?.gerencia_id ?? "",
  });
  const [returnedStage, setReturnedStage] = useState<(typeof nextStages)[number] | "">("");
  const [reason, setReason] = useState("");
  const owns = (stage: Stage) => state.activa && responsables[stage]?.mio;
  const stageTitle = (stage: Stage, done: boolean) => (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h4 className="text-sm font-medium">{stages[stage]}</h4>
        <p className="text-xs text-muted-foreground">{responsables[stage]?.nombre ?? "Sin asignar"}</p></div>
      <Badge variant={done ? "secondary" : "outline"}>{done ? "Conforme" : "Pendiente"}</Badge>
    </div>
  );
  const canApprove = Boolean(flujo?.fecha_propuesta && flujo.documentos_en && state.vigente);
  return <div className="space-y-3">
    {state.configura && state.activa && <details open={flujo ? undefined : true} className="rounded-lg border p-3">
      <summary className="cursor-pointer text-sm font-medium">Responsables por etapa</summary>
      {people.isError && <p role="alert" className="mt-2 text-sm text-destructive">No se pudieron cargar los responsables.</p>}
      <div className="my-3 grid gap-2 sm:grid-cols-2">
        {(Object.keys(stages) as Stage[]).map(stage => <label key={stage} className="space-y-1 text-xs">
          <span>{stages[stage]}</span>
          <select className={selectStyle} value={assigned[stage]} disabled={people.isPending || busy}
            onChange={e => setAssigned(current => ({ ...current, [stage]: e.target.value }))}>
            <option value="">Seleccionar</option>
            {people.data?.map(person => <option key={person.id} value={person.id}>{person.nombre}{person.sucursal ? ` · ${person.sucursal}` : ""}</option>)}
          </select>
        </label>)}
      </div>
      <Button size="sm" disabled={busy || Object.values(assigned).some(value => !value)}
        onClick={() => save("configurar", assigned)}>Guardar responsables</Button>
    </details>}
    {flujo ? <div className="grid gap-3 sm:grid-cols-2">
      <section className="space-y-2 rounded-lg border p-3">
        {stageTitle("comercial", Boolean(flujo.fecha_propuesta))}
        <p className="text-xs">Fecha propuesta · {flujo.fecha_propuesta ? deliveryTaskDate(flujo.fecha_propuesta) : "Sin fecha"}</p>
        {owns("comercial") && <div className="flex flex-wrap gap-2">
          <Input aria-label="Fecha propuesta de entrega" type="date" value={date} onChange={e => setDate(e.target.value)} className="w-auto" />
          <Button size="sm" disabled={busy || !date || date === flujo.fecha_propuesta} onClick={() => save("proponer", { fecha: date })}>Guardar fecha</Button>
        </div>}
      </section>
      <section className="space-y-2 rounded-lg border p-3">
        {stageTitle("administracion", Boolean(flujo.documentos_en))}
        {owns("administracion") && !flujo.documentos_en && <Button size="sm" disabled={busy || !flujo.fecha_propuesta}
          onClick={() => save("documentos")}>Aprobar documentación</Button>}
      </section>
      <section className="space-y-2 rounded-lg border p-3">
        {stageTitle("servicios", state.vigente)}
        <p className="text-xs">{state.chasis ? `${os.total} OS registradas para este chasis` : "Falta identificar el chasis"}</p>
        {os.bloqueantes.length > 0 && <ul className="space-y-1 text-xs text-destructive">
          {os.bloqueantes.map(o => <li key={o.numero}>OS {o.numero} · {o.estado}</li>)}
        </ul>}
        {flujo.servicios_en && !state.vigente && <p className="text-xs text-destructive">Volvé a validar Servicios. Cambió el chasis o el estado de sus OS.</p>}
        {owns("servicios") && !state.vigente && <Button size="sm" disabled={busy || !flujo.fecha_propuesta || !state.chasis || os.bloqueantes.length > 0}
          onClick={() => save("servicios")}>Confirmar máquina lista</Button>}
      </section>
      <section className="space-y-2 rounded-lg border p-3">
        {stageTitle("gerencia", state.autorizada)}
        {owns("gerencia") && !state.autorizada && <Button size="sm" disabled={busy || !canApprove}
          onClick={() => save("aprobar")}>Autorizar entrega</Button>}
        {owns("gerencia") && flujo.fecha_propuesta && <details className="space-y-2">
          <summary className="cursor-pointer text-xs">Devolver para corrección</summary>
          <select className={selectStyle} aria-label="Etapa a corregir" value={returnedStage}
            onChange={e => setReturnedStage(e.target.value as typeof returnedStage)}>
            <option value="">Elegir etapa</option>
            {nextStages.map(stage => <option key={stage} value={stage}>{stages[stage]}</option>)}
          </select>
          <Input aria-label="Motivo de devolución" value={reason} onChange={e => setReason(e.target.value)} />
          <Button variant="outline" size="sm" disabled={busy || !returnedStage || !reason.trim()}
            onClick={() => save("devolver", { etapa: returnedStage, motivo: reason.trim() })}>Devolver</Button>
        </details>}
      </section>
    </div> : <p className="text-sm text-muted-foreground">Flujo de aprobación sin iniciar.</p>}
    {!!state.historial.length && <details className="rounded-lg border p-3">
      <summary className="cursor-pointer text-sm font-medium">Historial</summary>
      <ul className="mt-2 space-y-2 text-xs">
        {state.historial.map(h => <li key={h.id}>
          {actionLabels[h.accion]} · {h.actor_nombre} · {new Date(h.registrado_en).toLocaleString("es-PY", { timeZone: "America/Asuncion" })}
          {h.motivo && <p className="text-muted-foreground">{h.motivo}</p>}
        </li>)}
      </ul>
    </details>}
  </div>;
}

export function DeliveryApprovals({ units }: { units: Unit[] }) {
  const [selected, setSelected] = useState<string>();
  const unit = units.find(item => item.id === selected) ?? units[0];
  const client = useQueryClient();
  const key = ["machine-delivery-approval", unit?.id] as const;
  const query = useQuery({
    queryKey: key, enabled: Boolean(unit), refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await deliveryApprovalRpc("maquinaria_ver_aprobacion_entrega", { p_unidad: unit.id });
      if (error || !data) throw error ?? new Error("No se pudo cargar la entrega");
      return data;
    },
  });
  const mutation = useMutation({
    mutationFn: async ({ action, datos, unitId, version }: { action: Action; datos?: Record<string, string>; unitId: string; version: number | null }) => {
      const { data, error } = await deliveryApprovalRpc("maquinaria_guardar_aprobacion_entrega", {
        p_unidad: unitId, p_accion: action, p_version: version, p_datos: datos ?? {},
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (data, input) => {
      client.setQueryData(["machine-delivery-approval", input.unitId], data);
      toast.success("Entrega actualizada");
    },
    onError: (error, input) => {
      toast.error(error.message);
      void client.invalidateQueries({ queryKey: ["machine-delivery-approval", input.unitId] });
    },
  });
  if (!unit) return <p className="text-sm text-muted-foreground">El pedido todavía no tiene unidades.</p>;
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <select aria-label="Unidad para aprobación de entrega" className={`${selectStyle} max-w-sm`} value={unit.id} onChange={e => setSelected(e.target.value)}>
        {units.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
      {query.data && <Badge variant={query.data.autorizada ? "secondary" : "outline"}>
        {!query.data.activa ? "Anulada" : query.data.autorizada ? "Entrega autorizada" : "Entrega pendiente de autorización"}
      </Badge>}
    </div>
    {query.isPending && <p role="status" className="text-sm text-muted-foreground">Cargando aprobación…</p>}
    {query.isError && <div role="alert" className="space-y-2 text-sm text-destructive">
      <p>{query.error.message}</p><Button size="sm" variant="outline" onClick={() => void query.refetch()}>Reintentar</Button>
    </div>}
    {query.data && !query.isError && <ApprovalSteps key={`${unit.id}:${query.data.flujo?.version}`} state={query.data}
      busy={mutation.isPending} save={(action, datos) => mutation.mutate({ action, datos, unitId: unit.id, version: query.data.flujo?.version ?? null })} />}
  </div>;
}
