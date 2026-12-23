import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AtSign, CalendarDays, Check, ChevronLeft, ChevronRight, ClipboardCheck, FileCheck2, History, MessageSquarePlus, Truck, Wrench, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { useIsMobile } from "@/hooks/use-mobile";
import { supabase } from "@/integrations/supabase/client";
import { deliveryTaskDate } from "@/lib/machineDeliveryTasks";
import { operationDispatchKey, useConfirmDeliveryDispatch } from "@/lib/machineDeliveryDispatch";
import { cn } from "@/lib/utils";
import { DeliveryDocumentation, DocumentationSummary, type ApprovedDocumentation, type DeliveryDocumentationData, type DeliverySale } from "./DeliveryDocumentation";

export const deliverySteps = [
  { id: "comercial", label: "Entrega", action: "Guardar fecha", icon: CalendarDays },
  { id: "documentos", label: "Financiero", action: "Dar OK financiero", icon: FileCheck2 },
  { id: "servicios", label: "Posventa", action: "Confirmar máquina lista", icon: Wrench },
  { id: "gerencia", label: "Operación", action: "Autorizar entrega", icon: ClipboardCheck },
] as const;
const logisticsStep = { id: "logistica", label: "Logística", icon: Truck } as const;
const progressSteps = [...deliverySteps, logisticsStep];
type Step = typeof deliverySteps[number]["id"];
type Action = Step | "devolver" | "responsable" | "comentario" | "enviada" | "regularizacion";
type CheckStatus = "listo" | "pendiente" | "bloqueado";
export type DeliveryChecks = Record<Step, CheckStatus> & { logistica?: CheckStatus };
type ControlDates = Partial<Record<Step | "logistica",string>>;
type ActionData = Record<string, string | string[] | ControlDates | DeliveryDocumentationData>;
export type DeliveryOrder = {
  id: string; np: string; cliente: string | null; modelos: string; unidades: number;
  fecha: string | null; etapa: Step | "autorizada"; bloqueada: boolean; accion_mia: boolean; responsable: string | null;
};
type Owner = { nombre: string | null; mio: boolean };
type DeliveryDetail = DeliveryOrder & {
  version: number | null; disponible: boolean;
  venta_documentacion?: DeliverySale;
  documentacion?: ApprovedDocumentation | null;
  controles: DeliveryChecks; acciones: Record<Step, boolean>; enviado_en: string | null; puede_enviar: boolean;
  regularizar_hasta?: string | null;
  regularizaciones?: ControlDates;
  personas: Record<Step,Owner> & { admin: boolean };
  control: {
    bloqueada: boolean;
    maquinas: { id: string; chasis: string | null; os: { numero: string; estado: string }[] }[];
    pendientes: { id: string; pendiente: string; tipo: string; estado: string }[];
  };
  historial: { id: number; actor: string; accion: Action; etapa: Step | "autorizada" | "logistica"; motivo: string | null; fecha: string; fecha_control?: string | null; menciones: string[] }[];
};
const rpc = supabase.rpc.bind(supabase) as unknown as
  (name: "maquinaria_ver_aprobacion_maquina" | "maquinaria_guardar_aprobacion_maquina" | "maquinaria_regularizar_entrega_anterior", args: Record<string, unknown>) =>
    PromiseLike<{ data: DeliveryDetail | null; error: Error | null }>;
const listPeople = supabase.rpc.bind(supabase) as unknown as
  (name: "maquinaria_personas_aprobacion_maquina" | "maquinaria_menciones_aprobacion_maquina", args: { p_unidad: string }) => PromiseLike<{ data: { id: string; nombre: string }[] | null; error: Error | null }>;
const actionNames: Record<Action, string> = {
  enviada: "Envío registrado", comentario: "Observación", comercial: "Fecha registrada", documentos: "Revisión financiera aprobada", servicios: "Máquina lista",
  gerencia: "Entrega autorizada", devolver: "Etapa devuelta", responsable: "Responsable modificado",
  regularizacion: "Confirmado fuera de SIG",
};
const pendingTypes: Record<string, string> = {
  REPUESTOS: "Repuestos", SERVICIOS: "Servicios", ADMINISTRACION: "Administración", LOGISTICA: "Logística", OTROS: "Otros",
};

const checkNames = { listo: "Listo", pendiente: "Pendiente", bloqueado: "En espera" };
const checkTone = {
  listo: "border-emerald-600 bg-emerald-600 text-white",
  pendiente: "border-border bg-muted text-muted-foreground",
  bloqueado: "border-amber-400/60 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
};

function logisticsStatus(checks: DeliveryChecks, sentAt: string | null, delivered: boolean) {
  if (sentAt || checks.logistica === "listo") return "listo";
  if (delivered) return "sin_registro";
  return checks.gerencia === "listo" ? "pendiente" : "bloqueado";
}

export function getDeliveryProgress(checks: DeliveryChecks, sentAt: string | null) {
  const done = deliverySteps.filter(step => checks[step.id] === "listo").length + Number(Boolean(sentAt) || checks.logistica === "listo");
  return { done, total: progressSteps.length };
}

export function DeliveryProgress({ checks, sentAt, delivered, strip }: {
  checks: DeliveryChecks | null; sentAt: string | null; delivered: boolean; strip?: boolean;
}) {
  if (!checks) return <span className="text-muted-foreground">—</span>;
  const { done, total } = getDeliveryProgress(checks, sentAt);
  return <div className={cn("flex min-w-0 items-center gap-1.5", strip && "w-full flex-row-reverse justify-end gap-2")}
    aria-label={`${done} de ${total} controles listos`}>
    <div className="grid flex-1 grid-cols-5 gap-0.5 max-sm:w-full sm:gap-1">
      {progressSteps.map(({id, label, icon: Icon}) => {
        const status = id === "logistica" ? logisticsStatus(checks, sentAt, delivered) : checks[id];
        const statusLabel = status === "sin_registro" ? "Sin registro de envío" :
          id === "logistica" && status === "listo" && !sentAt ? "Regularizado" : checkNames[status];
        return <span key={id} title={label + " · " + statusLabel}
          className={cn("grid h-1.5 place-items-center rounded-sm border sm:h-6",
            checkTone[status === "sin_registro" || strip && status === "bloqueado" ? "pendiente" : status],
            strip && "h-2 rounded-full sm:h-2")}>
          {status === "listo" ? <Check className="hidden size-3.5 sm:block" /> : <Icon className="hidden size-3 sm:block" />}
        </span>;
      })}
    </div>
    <span className="shrink-0 font-semibold tabular-nums text-[11px]">{done}/{total}</span>
  </div>;
}
const deliveryStageLabel = (stage: DeliveryDetail["historial"][number]["etapa"]) =>
  progressSteps.find(step => step.id === (stage === "autorizada" ? "gerencia" : stage))?.label;

function useDeliveryPeople(unitId: string, enabled: boolean, purpose: "mention" | "assign") {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["machine-delivery-unit-people", user?.id, unitId, purpose], enabled,
    queryFn: async () => {
      const endpoint = purpose === "mention" ? "maquinaria_menciones_aprobacion_maquina" : "maquinaria_personas_aprobacion_maquina";
      const { data, error } = await listPeople(endpoint, { p_unidad: unitId });
      if (error) throw error;
      return data ?? [];
    },
  });
}


function MentionPicker({ unitId, selected, onChange }: {
  unitId: string; selected: string[]; onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const people = useDeliveryPeople(unitId, open, "mention");
  return <div className="flex flex-wrap items-center gap-2">
    <Select value="" open={open} onOpenChange={setOpen} onValueChange={id => onChange([...selected, id])}>
      <SelectTrigger className="h-8 w-auto max-w-full gap-2" aria-label="Mencionar a alguien" disabled={selected.length >= 8}>
        <AtSign className="size-3.5 shrink-0" /><SelectValue placeholder="Mencionar" />
      </SelectTrigger>
      <SelectContent>
        {people.isPending && <p className="p-2 text-xs">Cargando personas…</p>}
        {people.isError && <p className="p-2 text-xs text-destructive">No se pudieron cargar las personas.</p>}
        {people.data?.filter(p => !selected.includes(p.id)).map(p =>
          <SelectItem key={p.id} value={p.id}>{p.nombre}</SelectItem>)}
      </SelectContent>
    </Select>
    {selected.map(id => <Button type="button" key={id} size="sm" variant="outline" className="h-auto max-w-full gap-1 whitespace-normal"
      onClick={() => onChange(selected.filter(value => value !== id))}>
      @{people.data?.find(p => p.id === id)?.nombre}<X className="size-3 shrink-0" aria-label="Quitar mención" />
    </Button>)}
  </div>;
}

function AdminControl({ order, busy, save }: {
  order: DeliveryDetail; busy: boolean; save: (action: Action, data: ActionData) => void;
}) {
  const [mode,setMode] = useState<"devolver" | "responsable" | "fecha">("devolver");
  const [stage,setStage] = useState<Step>("comercial");
  const [account,setAccount] = useState("default");
  const [reason,setReason] = useState("");
  const [date,setDate] = useState(order.fecha ?? "");
  const people = useDeliveryPeople(order.id, mode === "responsable", "assign");
  return <section className="space-y-3 rounded-lg border bg-card p-3">
    <h3 className="text-sm font-semibold">Ajustes de la entrega</h3>
    <form className="space-y-2" onSubmit={event => {
      event.preventDefault();
      save(mode === "fecha" ? "comercial" : mode, { etapa: stage, cuenta: account === "default" ? "" : account, motivo: reason, fecha: date });
    }}>
      <div className="grid gap-2 sm:grid-cols-2">
        <Select value={mode} onValueChange={value => { setMode(value as typeof mode); setStage(value === "responsable" ? "documentos" : "comercial"); }}>
          <SelectTrigger aria-label="Cambio administrativo"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="devolver">Reabrir un control</SelectItem>
            <SelectItem value="responsable">Cambiar responsable</SelectItem>
            <SelectItem value="fecha">Cambiar fecha</SelectItem>
          </SelectContent>
        </Select>
        {mode === "fecha" ? <Input aria-label="Nueva fecha de entrega" type="date" value={date} onChange={e => setDate(e.target.value)} required /> :
          <Select value={stage} onValueChange={value => setStage(value as Step)}>
            <SelectTrigger aria-label="Control"><SelectValue /></SelectTrigger>
            <SelectContent>{deliverySteps.filter(step => mode !== "responsable" || step.id !== "comercial").map(step => <SelectItem key={step.id} value={step.id}>{step.label}</SelectItem>)}</SelectContent>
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
  </section>;
}

function RegularizePreviousDelivery({ checks, sentAt, deliveredOn, busy, save }: {
  checks: DeliveryChecks; sentAt: string | null; deliveredOn: string; busy: boolean; save: (action: Action,data: ActionData) => void;
}) {
  const [dates,setDates] = useState<ControlDates>({});
  const [reason,setReason] = useState("");
  const missing = progressSteps.filter(step=>checks[step.id]!=="listo" && (step.id!=="logistica" || !sentAt));
  if (!missing.length) return null;
  const selectedDates = Object.fromEntries(missing.flatMap(({id})=>dates[id] ? [[id,dates[id]]] : []));
  return <Collapsible className="rounded-lg border bg-card p-3">
    <CollapsibleTrigger asChild>
      <Button type="button" size="sm" variant="outline"><ClipboardCheck aria-hidden="true" />Regularizar entrega anterior</Button>
    </CollapsibleTrigger>
    <CollapsibleContent>
    <form className="mt-3 space-y-3" onSubmit={event=>{
      event.preventDefault();
      save("regularizacion",{fechas:selectedDates,motivo:reason});
    }}>
      <p className="text-xs text-muted-foreground">Indicá la fecha en que se completó cada control fuera de SIG.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {missing.map(({id,label})=><label key={id} className="space-y-1 text-xs font-medium">
          <span>{id==="comercial" ? "Confirmación de la fecha de entrega" : id==="logistica" ? "Fecha real de envío (Logística)" : label}</span>
          <Input type="date" className="min-w-0" max={deliveredOn} value={dates[id] ?? ""}
            onChange={event=>setDates(previous=>({...previous,[id]:event.target.value}))} />
        </label>)}
      </div>
      <label className="block space-y-1 text-xs font-medium">
        <span>Respaldo de los controles</span>
        <Textarea rows={2} maxLength={2000} required value={reason} onChange={event=>setReason(event.target.value)} />
      </label>
      <Button size="sm" disabled={busy || !reason.trim() || !Object.keys(selectedDates).length}>Guardar regularización</Button>
    </form>
    </CollapsibleContent>
  </Collapsible>;
}

function CurrentDelivery({ order, busy, save, editingSettings, readOnly, onMobileEditingChange }: {
  order: DeliveryDetail; busy: boolean; save: (action: Action,data: ActionData) => void; editingSettings: boolean; readOnly: boolean;
  onMobileEditingChange?: (editing: boolean) => void;
}) {
  const phone = useIsMobile(640);
  const [selectedStep, setChosen] = useState<Step>();
  const [editingStep, setEditingStep] = useState(false);
  const overviewRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const chosen = selectedStep ?? (!phone ? deliverySteps.find(step => order.acciones[step.id])?.id : undefined);
  const active = deliverySteps.find(step => step.id === chosen);
  const dispatch = useConfirmDeliveryDispatch();
  const [date,setDate] = useState(order.fecha ?? "");
  const [reason,setReason] = useState("");
  const [mentions, setMentions] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [commentStep, setCommentStep] = useState<Step | "logistica">("comercial");
  const [commentMentions, setCommentMentions] = useState<string[]>([]);
  const substitute = Boolean(active && order.personas.admin && !order.personas[active.id].mio);
  const note = <Textarea rows={phone ? 1 : 2} className="max-sm:min-h-11" maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} required={substitute}
    aria-label="Observación del control" placeholder={substitute ? "Motivo de la intervención administrativa" : "Observación (opcional)"} />;
  const mentionPicker = <MentionPicker unitId={order.id} selected={mentions} onChange={setMentions} />;
  const documentationNote = <>{note}{mentionPicker}</>;
  const { done, total } = getDeliveryProgress(order.controles, order.enviado_en);
  const dispatchStatus = logisticsStatus(order.controles, order.enviado_en, readOnly);
  const regularizedDispatch = order.regularizaciones?.logistica;
  const phoneEditorOpen = Boolean(phone && editingStep && !readOnly && !editingSettings && active && order.acciones[active.id]);
  useEffect(() => {
    onMobileEditingChange?.(phoneEditorOpen);
    return () => onMobileEditingChange?.(false);
  }, [onMobileEditingChange, phoneEditorOpen]);
  const showMobileView = (edit: boolean) => {
    setEditingStep(edit);
    requestAnimationFrame(() => {
      const target = (edit ? editorRef : overviewRef).current;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView?.({ block: "start" });
    });
  };
  const controlForm = !readOnly && active && order.acciones[active.id] && (active.id === "documentos"
    ? <DeliveryDocumentation sale={order.venta_documentacion} deliveryDate={order.fecha}
        disabled={busy || substitute && !reason.trim()}
        save={documentacion => save("documentos", { documentacion, motivo: reason, menciones: mentions })}>
        {substitute ? <div className="space-y-2">{documentationNote}</div> : <Collapsible>
          <CollapsibleTrigger asChild>
            <Button type="button" size="sm" variant="ghost"><MessageSquarePlus aria-hidden="true" />Nota o mención</Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="space-y-2 pt-2">{documentationNote}</CollapsibleContent>
        </Collapsible>}
      </DeliveryDocumentation>
    : <form className="space-y-3 rounded-lg border bg-card p-3 max-sm:border-0 max-sm:bg-transparent max-sm:p-2" onSubmit={event => {
        event.preventDefault(); save(active.id, { fecha: date, motivo: reason, menciones: mentions });
      }}>
      <h3 className="text-sm font-semibold">{active.id === "comercial" ? "Fecha de entrega" : active.label}</h3>
      {active.id === "comercial" && <Input aria-label="Fecha de entrega" type="date"
        className="max-sm:min-h-11 sm:max-w-56" value={date} onChange={e => setDate(e.target.value)} required />}
      {note}
      <div className="flex flex-wrap items-start justify-between gap-3 max-sm:sticky max-sm:bottom-0 max-sm:z-10 max-sm:border-t max-sm:bg-background max-sm:py-2">
        {mentionPicker}
        <Button size="sm" className="max-sm:min-h-11" disabled={busy || active.id === "comercial" && !date || substitute && !reason.trim()}>
          {active.action}
        </Button>
      </div>
    </form>);
  if (editingSettings && order.personas.admin) return <AdminControl order={order} busy={busy} save={save} />;
  return <div>
    <div ref={overviewRef} tabIndex={-1} className="space-y-4 outline-none" hidden={Boolean(phoneEditorOpen)}>
    <section className="overflow-hidden rounded-lg border bg-card" aria-label="Controles de entrega">
      <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2">
        <h3 className="text-sm font-semibold">Controles de entrega</h3>
        <span className="text-xs tabular-nums text-muted-foreground">{done} de {total} listos</span>
      </div>
      <div className="divide-y">
      {deliverySteps.map(({id, label, icon: Icon}) => {
        const status = order.controles[id];
        const actionable = !readOnly && order.acciones[id];
        const contents = <>
          <span className={cn("grid size-8 shrink-0 place-items-center rounded-md border",checkTone[status])}>
            {status === "listo" ? <Check className="size-4" aria-hidden="true" /> : <Icon className="size-4" aria-hidden="true" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block break-words text-sm font-medium">{label}</span>
            <span className="block break-words text-xs text-muted-foreground">
              {(order.personas[id].nombre || "Sin responsable").toLocaleUpperCase("es-PY")}
              {order.regularizaciones?.[id] && ` · Fuera de SIG · ${deliveryTaskDate(order.regularizaciones[id])}`}
            </span>
          </span>
          <Badge variant="outline" className={cn("shrink-0 text-[11px]",checkTone[status])}>{checkNames[status]}</Badge>
        </>;
        const style = "flex min-h-12 w-full items-center gap-2.5 border-l-2 border-l-transparent px-3 py-2 text-left";
        if (!actionable) return <div key={id} className={style}>{contents}</div>;
        return <div key={id}>
          <button type="button" aria-pressed={phone ? undefined : chosen === id}
            className={cn(style,
            "hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            !phone && chosen === id && "border-l-primary bg-primary/10")}
            onClick={() => {
              if (chosen !== id) {
                setChosen(id); setReason(""); setMentions([]);
              }
              if (phone) showMobileView(true);
            }}>
              {contents}<ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground sm:hidden"/>
          </button>
        </div>;
      })}
      <div className="flex min-h-12 items-center gap-2.5 border-l-2 border-l-transparent px-3 py-2">
        <span className={cn("grid size-8 shrink-0 place-items-center rounded-md border",checkTone[dispatchStatus === "sin_registro" ? "pendiente" : dispatchStatus])}>
          {dispatchStatus === "listo" ? <Check className="size-4" aria-hidden="true" /> : <Truck className="size-4" aria-hidden="true" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">Logística</span>
          <span className="block break-words text-xs text-muted-foreground">
            ÁNGELA KNORST{regularizedDispatch && ` · Fuera de SIG · ${deliveryTaskDate(regularizedDispatch)}`}
          </span>
        </span>
        {!readOnly && order.puede_enviar && dispatchStatus === "pendiente"
          ? <Button type="button" size="sm" className="max-sm:min-h-11" onClick={() => dispatch.mutate(order.id)} disabled={dispatch.isPending}>
              <Check aria-hidden="true" />Confirmar envío
            </Button>
          : <Badge variant="outline" className={cn("shrink-0 text-[11px]", checkTone[dispatchStatus === "sin_registro" ? "pendiente" : dispatchStatus])}>
              {dispatchStatus === "listo" ? (regularizedDispatch ? "Regularizado" : "Enviado") :
                dispatchStatus === "sin_registro" ? "Sin registro" : checkNames[dispatchStatus]}
            </Badge>}
      </div>
      </div>
    </section>
    {!readOnly && order.disponible && order.control.bloqueada && <div className="space-y-2 rounded-lg border border-red-200 bg-card p-3">
      <h3 className="text-sm font-semibold text-destructive">Bloqueos de Posventa</h3>
      <ul className="space-y-1 text-xs">
        {order.control.pendientes.map(p => <li key={p.id}>{pendingTypes[p.tipo] ?? p.tipo} · {p.pendiente}</li>)}
        {order.control.maquinas.flatMap(m => m.chasis
          ? m.os.map(o => <li key={`${m.id}:${o.numero}`}>{m.chasis} · OS {o.numero} · {o.estado}</li>)
          : [<li key={m.id}>Falta identificar el chasis</li>])}
      </ul>
    </div>}
    {!phone && controlForm}
    {readOnly && order.personas.admin && order.regularizar_hasta &&
      <RegularizePreviousDelivery checks={order.controles} sentAt={order.enviado_en} deliveredOn={order.regularizar_hasta} busy={busy} save={save} />}
    {order.documentacion && <DocumentationSummary documentation={order.documentacion} />}
    <Collapsible className="rounded-lg border bg-card" onOpenChange={open => {
      if (open) setCommentStep(chosen ?? (order.etapa === "autorizada" ? "logistica" : order.etapa));
    }}>
      <div className="flex flex-wrap items-center justify-between gap-2 p-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><History className="size-4 text-muted-foreground" aria-hidden="true" />Historial</h3>
        <CollapsibleTrigger asChild>
          <Button type="button" size="sm" variant="outline"><MessageSquarePlus aria-hidden="true" />Agregar observación</Button>
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent>
        <form className="space-y-3 border-t p-3" onSubmit={event => {
          event.preventDefault();
          save("comentario", { etapa: commentStep, motivo: comment, menciones: commentMentions });
        }}>
          <Select value={commentStep} onValueChange={value => setCommentStep(value as typeof commentStep)}>
            <SelectTrigger className="sm:max-w-64" aria-label="Etapa de la observación"><SelectValue /></SelectTrigger>
            <SelectContent>
              {progressSteps.map(step => <SelectItem key={step.id} value={step.id}>{step.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Textarea aria-label="Observación del historial" placeholder="Escribí una observación…" rows={2} required maxLength={2000}
            value={comment} onChange={event => setComment(event.target.value)} />
          <div className="flex flex-wrap items-start justify-between gap-3">
            <MentionPicker unitId={order.id} selected={commentMentions} onChange={setCommentMentions} />
            <Button size="sm" disabled={busy || !comment.trim()}>Guardar observación</Button>
          </div>
        </form>
      </CollapsibleContent>
      {order.historial.length > 0 && <ul className="divide-y border-t px-3 text-xs">{order.historial.map(h => <li key={h.id} className="space-y-1 py-2.5">
        <p className="break-words">{actionNames[h.accion]} · {deliveryStageLabel(h.etapa)} · {h.actor}</p>
        {h.fecha_control && <p>Fecha del control · {deliveryTaskDate(h.fecha_control)}</p>}
        <p className="text-muted-foreground">{h.fecha_control && "Registrado en SIG · "}{new Date(h.fecha).toLocaleString("es-PY", { timeZone: "America/Asuncion" })}</p>
        {h.motivo && <p className="whitespace-pre-wrap break-words">{h.motivo}</p>}
        {!!h.menciones.length && <p className="break-words text-primary">{h.menciones.map(name => `@${name}`).join(" · ")}</p>}
      </li>)}</ul>}
    </Collapsible>
    </div>
    {phone && active && <div ref={editorRef} tabIndex={-1} hidden={!phoneEditorOpen} className="space-y-2 outline-none">
      <div className="sticky top-0 z-10 border-b bg-background">
        <Button type="button" variant="ghost" className="min-h-11 px-2" onClick={()=>showMobileView(false)}>
          <ChevronLeft aria-hidden="true" />Volver a controles
        </Button>
      </div>
      {controlForm}
    </div>}
  </div>;
}

export function DeliveryApprovals({ unitId, editingSettings = false, readOnly = false, onSettingsSaved, onMobileEditingChange }: {
  unitId: string; editingSettings?: boolean; readOnly?: boolean; onSettingsSaved?: () => void; onMobileEditingChange?: (editing: boolean) => void;
}) {
  const { user } = useAuth();
  const client = useQueryClient();
  const key = ["machine-delivery-unit-approval",user?.id,unitId] as const;
  const order = useQuery({
    queryKey: key, refetchInterval: 30_000,
    queryFn: async () => {
      const {data,error} = await rpc("maquinaria_ver_aprobacion_maquina", {p_unidad: unitId});
      if (error || !data) throw error ?? new Error("No se pudo cargar la entrega");
      return data;
    },
  });
  const mutation = useMutation({
    mutationFn: async ({action,data,version}: {action: Action; data: ActionData; version: number | null}) => {
      const {data: updated,error} = action === "regularizacion"
        ? await rpc("maquinaria_regularizar_entrega_anterior",{p_unidad:unitId,p_fechas:data.fechas,p_motivo:data.motivo})
        : await rpc("maquinaria_guardar_aprobacion_maquina",{p_unidad:unitId,p_accion:action,p_version:version,p_datos:data});
      if (error || !updated) throw error ?? new Error("No se pudo guardar la entrega");
      return updated;
    },
    onSuccess: (updated, input) => {
      client.setQueryData(key,updated);
      void client.invalidateQueries({queryKey:["machine-delivery-physical-unit"]});
      void client.invalidateQueries({queryKey:["machine-delivery-units-inbox"]});
      if (input.action === "regularizacion") void client.invalidateQueries({queryKey:operationDispatchKey});
      toast.success(input.action === "comentario" ? "Observación guardada" : input.action === "gerencia" ? "Entrega autorizada · Logística avisada"
        : input.action === "regularizacion" ? "Entrega regularizada" : "Control actualizado");
      if (editingSettings) onSettingsSaved?.();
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
  if (!order.data.controles || !order.data.acciones) return <p role="status" className="text-sm text-muted-foreground">Pendiente de actualizar los controles de entrega en SIG.</p>;
  return <CurrentDelivery key={`${order.data.version}:${order.data.etapa}:${order.data.historial[0]?.id}`} order={order.data} busy={mutation.isPending}
    editingSettings={editingSettings} readOnly={readOnly} onMobileEditingChange={onMobileEditingChange}
    save={(action,data) => mutation.mutate({action,data,version:order.data.version})} />;
}
