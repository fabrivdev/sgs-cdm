import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, Circle, ClipboardCheck, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

export const deliverySteps = [
  { id: "comercial", label: "Fecha de entrega", action: "Guardar fecha" },
  { id: "documentos", label: "Documentación", action: "Aprobar documentación" },
  { id: "servicios", label: "Máquina lista", action: "Confirmar máquina lista" },
  { id: "gerencia", label: "Autorización", action: "Autorizar entrega" },
] as const;
type Step = typeof deliverySteps[number]["id"];
type Action = Step | "devolver" | "responsable";
export type DeliveryOrder = {
  id: string; np: string; cliente: string | null; modelos: string; unidades: number;
  fecha: string | null; etapa: Step | "autorizada"; bloqueada: boolean; accion_mia: boolean; responsable: string | null;
};
type Owner = { id: string | null; nombre: string | null; mio: boolean };
type DeliveryDetail = DeliveryOrder & {
  version: number | null; disponible: boolean;
  personas: Record<Step,Owner> & { admin: boolean };
  control: {
    bloqueada: boolean;
    maquinas: { id: string; modelo: string; chasis: string | null; os: { numero: string; estado: string }[] }[];
    pendientes: { id: string; pendiente: string; tipo: string; estado: string }[];
  };
  historial: { id: number; actor: string; accion: Action; motivo: string | null; fecha: string }[];
};
const rpc = supabase.rpc.bind(supabase) as unknown as
  (name: "maquinaria_ver_entrega_np" | "maquinaria_guardar_entrega_np", args: Record<string, unknown>) =>
    PromiseLike<{ data: DeliveryDetail | null; error: Error | null }>;
const listPeople = supabase.rpc.bind(supabase) as unknown as
  (name: "maquinaria_responsables_entrega_np") => PromiseLike<{ data: { id: string; nombre: string }[] | null; error: Error | null }>;
const actionNames: Record<Action, string> = {
  comercial: "Fecha propuesta", documentos: "Documentación aprobada", servicios: "Máquina lista",
  gerencia: "Entrega autorizada", devolver: "Etapa devuelta", responsable: "Responsable modificado",
};
const pendingTypes: Record<string, string> = {
  REPUESTOS: "Repuestos", SERVICIOS: "Servicios", ADMINISTRACION: "Administración", LOGISTICA: "Logística", OTROS: "Otros",
};

function Sequence({ stage, blocked, owners }: { stage: DeliveryOrder["etapa"]; blocked?: boolean; owners?: DeliveryDetail["personas"] }) {
  const current = stage === "autorizada" ? deliverySteps.length : deliverySteps.findIndex(step => step.id === stage);
  return <ol className={cn("flex min-w-0 items-center",owners && "grid gap-1 sm:grid-cols-4")} aria-label="Secuencia de aprobación">
    {deliverySteps.map((step, index) => {
      const complete = index < current, active = index === current;
      return <li key={step.id} aria-current={active ? "step" : undefined} title={step.label} className={cn(
        "relative flex min-w-0 items-start gap-2", owners ? "rounded-md px-2 py-2 sm:block" : "flex-1 last:flex-none",
        owners && active && (blocked ? "bg-red-50/70 dark:bg-red-950/30" : "bg-primary/10"),
      )}>
        <span className={cn("relative z-10 flex shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold",
          owners ? "size-7" : "size-5",
          complete ? "border-emerald-200 bg-emerald-50 text-emerald-700"
            : active ? blocked ? "border-red-200 bg-red-50 text-red-700" : "border-primary/40 bg-primary/10 text-primary"
            : "border-border bg-muted text-muted-foreground")}>
          {complete ? <Check className="size-3" aria-label="Completa" /> : index+1}
        </span>
        {!owners && index < deliverySteps.length-1 && <span className="mr-2 mt-2.5 h-px min-w-1 flex-1 bg-border" aria-hidden />}
        {owners && <div className="min-w-0 sm:mt-1">
          <p className="text-[12px] font-medium">{step.label}</p>
          <p className="break-words text-[11px] text-muted-foreground">{owners[step.id].nombre || "Sin responsable"}</p>
        </div>}
      </li>;
    })}
  </ol>;
}
export function DeliveryProgress({ row }: { row: Pick<DeliveryOrder,"etapa" | "bloqueada"> }) {
  return <Sequence stage={row.etapa} blocked={row.bloqueada} />;
}
export const deliveryStageLabel = (row: Pick<DeliveryOrder, "etapa">) =>
  row.etapa === "autorizada" ? "Autorizada" : deliverySteps.find(step => step.id === row.etapa)?.label ?? "";

function AdminControl({ order, busy, save }: {
  order: DeliveryDetail; busy: boolean; save: (action: Action, data: Record<string,string>) => void;
}) {
  const [mode,setMode] = useState<"devolver" | "responsable" | "fecha">("devolver");
  const [stage,setStage] = useState<Step>("comercial");
  const [account,setAccount] = useState("default");
  const [reason,setReason] = useState("");
  const [date,setDate] = useState(order.fecha ?? "");
  const people = useQuery({
    queryKey: ["machine-delivery-np-people"], enabled: mode === "responsable",
    queryFn: async () => {
      const {data,error} = await listPeople("maquinaria_responsables_entrega_np");
      if (error) throw error;
      return data ?? [];
    },
  });
  return <details className="rounded-lg border bg-card px-3 py-2">
    <summary className="cursor-pointer text-xs font-medium"><Settings2 className="mr-1 inline size-4" />Ajustes de administrador</summary>
    <form className="mt-3 space-y-2" onSubmit={event => {
      event.preventDefault();
      save(mode === "fecha" ? "comercial" : mode, { etapa: stage, cuenta: account === "default" ? "" : account, motivo: reason, fecha: date });
    }}>
      <div className="grid gap-2 sm:grid-cols-2">
        <Select value={mode} onValueChange={value => setMode(value as typeof mode)}>
          <SelectTrigger aria-label="Cambio administrativo"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="devolver">Volver a una etapa</SelectItem>
            <SelectItem value="responsable">Cambiar responsable</SelectItem>
            <SelectItem value="fecha">Cambiar fecha</SelectItem>
          </SelectContent>
        </Select>
        {mode === "fecha" ? <Input aria-label="Nueva fecha de entrega" type="date" value={date} onChange={e => setDate(e.target.value)} required /> :
          <Select value={stage} onValueChange={value => setStage(value as Step)}>
            <SelectTrigger aria-label="Etapa"><SelectValue /></SelectTrigger>
            <SelectContent>{deliverySteps.map(step => <SelectItem key={step.id} value={step.id}>{step.label}</SelectItem>)}</SelectContent>
          </Select>}
      </div>
      {mode === "responsable" && <Select value={account} onValueChange={setAccount}>
        <SelectTrigger aria-label="Responsable"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="default">Responsable habitual</SelectItem>
          {people.data?.map(person => <SelectItem key={person.id} value={person.id}>{person.nombre}</SelectItem>)}
        </SelectContent>
      </Select>}
      {people.isError && mode === "responsable" && <p role="alert" className="text-xs text-destructive">No se pudieron cargar los responsables.</p>}
      <Textarea rows={2} aria-label="Motivo del cambio" placeholder="Motivo del cambio" value={reason} required onChange={e => setReason(e.target.value)} />
      <Button size="sm" variant="outline" disabled={busy || !reason.trim() || mode === "fecha" && (!date || !order.disponible)}>Guardar cambio</Button>
    </form>
  </details>;
}

function CurrentDelivery({ order, busy, save }: {
  order: DeliveryDetail; busy: boolean; save: (action: Action,data: Record<string,string>) => void;
}) {
  const active = deliverySteps.find(step => step.id === order.etapa);
  const [date,setDate] = useState(order.fecha ?? "");
  const [reason,setReason] = useState("");
  const substitute = Boolean(active && order.personas.admin && !order.personas[active.id].mio);
  return <div className="space-y-4">
    <Sequence stage={order.etapa} blocked={order.bloqueada} owners={order.personas} />
    {!order.disponible && <p role="status" className="rounded-md border border-amber-200 p-3 text-sm text-amber-800">Hay unidades de la NP que aún no están disponibles para entrega.</p>}
    {order.etapa === "autorizada" && <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-800"><ClipboardCheck className="mr-1 size-4" />Entrega autorizada</Badge>}
    {order.control.bloqueada && <div className="space-y-2 rounded-lg border border-red-200 bg-card p-3">
      <h3 className="text-sm font-semibold text-destructive">Bloqueos para Servicios</h3>
      <ul className="space-y-1 text-xs">
        {order.control.pendientes.map(p => <li key={p.id}>{pendingTypes[p.tipo] ?? p.tipo} · {p.pendiente}</li>)}
        {order.control.maquinas.flatMap(m => m.chasis
          ? m.os.map(o => <li key={`${m.id}:${o.numero}`}>{m.chasis} · OS {o.numero} · {o.estado}</li>)
          : [<li key={m.id}>{m.modelo} · Falta identificar el chasis</li>])}
      </ul>
    </div>}
    {active && order.accion_mia && <form className="space-y-2 rounded-lg border bg-card p-3" onSubmit={event => {
      event.preventDefault(); save(active.id, { fecha: date, motivo: reason });
    }}>
      {active.id === "comercial" && <Input aria-label="Fecha propuesta de entrega" type="date" className="max-w-56"
        value={date} onChange={e => setDate(e.target.value)} required />}
      {substitute && <Textarea rows={2} aria-label="Motivo de la intervención administrativa" placeholder="Motivo de la intervención administrativa"
        value={reason} onChange={e => setReason(e.target.value)} required />}
      <Button size="sm" disabled={busy || active.id === "comercial" && !date || substitute && !reason.trim()}>
        {active.action}<ArrowRight className="ml-1 size-4" />
      </Button>
    </form>}
    {order.personas.admin && <AdminControl order={order} busy={busy} save={save} />}
    <details className="rounded-lg border bg-card px-3 py-2">
      <summary className="cursor-pointer text-xs font-medium">Máquinas de la NP</summary>
      <ul className="mt-2 divide-y text-xs">
        {order.control.maquinas.map(m => <li key={m.id} className="flex justify-between gap-3 py-2"><span>{m.modelo}</span><span>{m.chasis ?? "Sin chasis"}</span></li>)}
      </ul>
    </details>
    {order.historial.length > 0 && <details className="rounded-lg border bg-card px-3 py-2">
      <summary className="cursor-pointer text-xs font-medium">Historial</summary>
      <ul className="mt-2 divide-y text-xs">{order.historial.map(h => <li key={h.id} className="py-2">
        <p>{actionNames[h.accion]} · {h.actor}</p>
        <p className="text-muted-foreground">{new Date(h.fecha).toLocaleString("es-PY", { timeZone: "America/Asuncion" })}{h.motivo ? ` · ${h.motivo}` : ""}</p>
      </li>)}</ul>
    </details>}
  </div>;
}

export function DeliveryApprovals({ operationId }: { operationId: string }) {
  const { user } = useAuth();
  const client = useQueryClient();
  const key = ["machine-delivery-np",user?.id,operationId] as const;
  const order = useQuery({
    queryKey: key, refetchInterval: 30_000,
    queryFn: async () => {
      const {data,error} = await rpc("maquinaria_ver_entrega_np", {p_operacion: operationId});
      if (error || !data) throw error ?? new Error("No se pudo cargar la entrega");
      return data;
    },
  });
  const mutation = useMutation({
    mutationFn: async ({action,data,version}: {action: Action; data: Record<string,string>; version: number | null}) => {
      const {data: updated,error} = await rpc("maquinaria_guardar_entrega_np", {
        p_operacion: operationId,p_accion: action,p_version: version,p_datos: data,
      });
      if (error || !updated) throw error ?? new Error("No se pudo guardar la entrega");
      return updated;
    },
    onSuccess: updated => {
      client.setQueryData(key,updated);
      void client.invalidateQueries({queryKey:["machine-delivery-np-inbox"]});
      toast.success("Entrega actualizada");
    },
    onError: error => {
      toast.error(error.message);
      void order.refetch();
    },
  });
  if (order.isPending) return <p role="status" className="text-sm text-muted-foreground">Cargando entrega…</p>;
  if (order.isError) return <div role="alert" className="space-y-2 text-sm text-destructive">
    <p>{order.error.message}</p><Button size="sm" variant="outline" onClick={() => void order.refetch()}>Reintentar</Button>
  </div>;
  return <section className="space-y-3">
    <div><h2 className="text-base font-semibold">{order.data.np} · {order.data.cliente}</h2>
      <p className="text-xs text-muted-foreground">{order.data.modelos}</p></div>
    <CurrentDelivery key={`${order.data.version}:${order.data.etapa}`} order={order.data} busy={mutation.isPending}
      save={(action,data) => mutation.mutate({action,data,version:order.data.version})} />
  </section>;
}
