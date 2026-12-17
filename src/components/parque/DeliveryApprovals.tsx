import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, Circle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { deliveryTaskDate } from "@/lib/machineDeliveryTasks";

const stages = {
  comercial: "Comercial", administracion: "Administración",
  servicios: "Servicios", gerencia: "Gerencia de Operaciones",
};
type Stage = keyof typeof stages;
type Action = "configurar" | "proponer" | "documentos" | "servicios" | "aprobar" | "devolver";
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
const approvalPeopleRpc = supabase.rpc.bind(supabase) as unknown as
  (name: "maquinaria_responsables_aprobacion_entrega") => PromiseLike<{
    data: { id: string; nombre: string; sucursal: string | null; gerencia: boolean }[] | null; error: Error | null;
  }>;
const actionLabels: Record<Action, string> = {
  configurar: "Asignó responsables", proponer: "Propuso fecha", documentos: "Aprobó documentación",
  servicios: "Confirmó máquina lista", aprobar: "Autorizó la entrega", devolver: "Devolvió para corrección",
};
const nextStages = ["comercial", "administracion", "servicios"] as const;

function ApprovalSteps({ state, busy, save }: {
  state: Approval; busy: boolean; save: (action: Action, datos?: Record<string, string>) => void;
}) {
  const { flujo, responsables, os } = state;
  const people = useQuery({
    queryKey: ["machine-delivery-approval-people"],
    enabled: state.configura && state.activa,
    queryFn: async () => {
      const { data, error } = await approvalPeopleRpc("maquinaria_responsables_aprobacion_entrega");
      if (error) throw error;
      return data ?? [];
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
    <div className="flex min-w-0 items-start gap-2 sm:w-[42%] sm:shrink-0">
      {done ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-700" aria-label="Conforme" />
        : <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Pendiente" />}
      <div className="min-w-0"><h4 className="text-[13px] font-medium">{stages[stage]}</h4>
        <p className="break-words text-xs text-muted-foreground">{responsables[stage]?.nombre ?? "Sin asignar"}</p></div>
    </div>
  );
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Asuncion", dateStyle: "short" }).format(new Date());
  const canApprove = Boolean(flujo?.fecha_propuesta && flujo.fecha_propuesta >= today && flujo.documentos_en && state.vigente);
  const stageRow = "flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-3";
  const assignment = state.configura && state.activa && <details open={flujo ? undefined : true} className="rounded-lg border bg-card p-3">
      <summary className="cursor-pointer text-sm font-medium">Responsables por etapa</summary>
      {people.isError && <p role="alert" className="mt-2 text-sm text-destructive">No se pudieron cargar los responsables.</p>}
      <div className="my-3 grid gap-2 sm:grid-cols-2">
        {(Object.keys(stages) as Stage[]).map(stage => <label key={stage} className="space-y-1 text-xs">
          <span>{stages[stage]}</span>
          <Select value={assigned[stage]} disabled={people.isPending || busy}
            onValueChange={id => setAssigned(current => ({ ...current, [stage]: id }))}>
            <SelectTrigger aria-label={stages[stage]}><SelectValue placeholder="Seleccionar" /></SelectTrigger>
            <SelectContent>{people.data?.filter(person => stage !== "gerencia" || person.gerencia).map(person =>
              <SelectItem key={person.id} value={person.id}>{person.nombre}{person.sucursal ? ` · ${person.sucursal}` : ""}</SelectItem>
            )}</SelectContent>
          </Select>
        </label>)}
      </div>
      <Button size="sm" disabled={busy || Object.values(assigned).some(value => !value)}
        onClick={() => save("configurar", assigned)}>Guardar responsables</Button>
    </details>;
  return <div className="space-y-3">
    {!flujo && assignment}
    {flujo ? <div className="divide-y rounded-lg border bg-card">
      <section className={stageRow}>
        {stageTitle("comercial", Boolean(flujo.fecha_propuesta))}
        {owns("comercial") ? <div className="flex min-w-0 flex-wrap gap-2">
          <Input aria-label="Fecha propuesta de entrega" type="date" value={date} onChange={e => setDate(e.target.value)} className="w-auto" />
          <Button size="sm" disabled={busy || !date || date === flujo.fecha_propuesta} onClick={() => save("proponer", { fecha: date })}>Guardar fecha</Button>
        </div> : <p className="text-xs text-muted-foreground">{flujo.fecha_propuesta ? deliveryTaskDate(flujo.fecha_propuesta) : "Sin fecha propuesta"}</p>}
      </section>
      <section className={stageRow}>
        {stageTitle("administracion", Boolean(flujo.documentos_en))}
        {owns("administracion") && !flujo.documentos_en && <Button size="sm" disabled={busy || !flujo.fecha_propuesta}
          onClick={() => save("documentos")}>Aprobar documentación</Button>}
      </section>
      <section className={stageRow}>
        {stageTitle("servicios", state.vigente)}
        <div className="min-w-0 space-y-2">
          <p className="text-xs text-muted-foreground">{state.chasis ? `${os.total} OS registradas para este chasis` : "Falta identificar el chasis"}</p>
          {os.bloqueantes.length > 0 && <details className="text-xs text-destructive">
            <summary className="cursor-pointer font-medium">{os.bloqueantes.length} OS sin cerrar</summary>
            <ul className="mt-1 space-y-1">{os.bloqueantes.map(o => <li key={o.numero}>OS {o.numero} · {o.estado}</li>)}</ul>
          </details>}
          {flujo.servicios_en && !state.vigente && <p className="text-xs text-destructive">Servicios requiere una nueva validación.</p>}
          {owns("servicios") && !state.vigente && <Button size="sm" disabled={busy || !flujo.fecha_propuesta || !state.chasis || os.bloqueantes.length > 0}
            onClick={() => save("servicios")}>Confirmar máquina lista</Button>}
        </div>
      </section>
      <section className={stageRow}>
        {stageTitle("gerencia", state.autorizada)}
        {owns("gerencia") && <div className="min-w-0 space-y-2">
          {!state.autorizada && <Button size="sm" disabled={busy || !canApprove} onClick={() => save("aprobar")}>Autorizar entrega</Button>}
          {flujo.fecha_propuesta && <details className="space-y-2">
          <summary className="cursor-pointer text-xs text-muted-foreground"><RotateCcw className="mr-1 inline size-3" />Devolver para corrección</summary>
          <Select value={returnedStage} onValueChange={stage => setReturnedStage(stage as typeof returnedStage)}>
            <SelectTrigger aria-label="Etapa a corregir"><SelectValue placeholder="Elegir etapa" /></SelectTrigger>
            <SelectContent>{nextStages.map(stage => <SelectItem key={stage} value={stage}>{stages[stage]}</SelectItem>)}</SelectContent>
          </Select>
          <Textarea aria-label="Motivo de devolución" placeholder="Motivo de devolución" rows={2} value={reason} onChange={e => setReason(e.target.value)} />
          <Button variant="outline" size="sm" disabled={busy || !returnedStage || !reason.trim()}
            onClick={() => save("devolver", { etapa: returnedStage, motivo: reason.trim() })}>Devolver</Button>
          </details>}
        </div>}
      </section>
    </div> : <p className="text-sm text-muted-foreground">Flujo de aprobación sin iniciar.</p>}
    {flujo && assignment}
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

export function DeliveryApprovals({ unitId }: { unitId: string }) {
  const client = useQueryClient();
  const key = ["machine-delivery-approval", unitId] as const;
  const query = useQuery({
    queryKey: key, refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await deliveryApprovalRpc("maquinaria_ver_aprobacion_entrega", { p_unidad: unitId });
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
      void client.invalidateQueries({ queryKey: ["machine-delivery-approval-orders"] });
      toast.success("Entrega actualizada");
    },
    onError: (error, input) => {
      toast.error(error.message);
      void client.invalidateQueries({ queryKey: ["machine-delivery-approval", input.unitId] });
    },
  });
  return <div className="space-y-3">
    {query.isPending && <p role="status" className="text-sm text-muted-foreground">Cargando aprobación…</p>}
    {query.isError && <div role="alert" className="space-y-2 text-sm text-destructive">
      <p>{query.error.message}</p><Button size="sm" variant="outline" onClick={() => void query.refetch()}>Reintentar</Button>
    </div>}
    {query.data && !query.isError && <ApprovalSteps key={`${unitId}:${query.data.flujo?.version}`} state={query.data}
      busy={mutation.isPending} save={(action, datos) => mutation.mutate({ action, datos, unitId, version: query.data.flujo?.version ?? null })} />}
  </div>;
}
