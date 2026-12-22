import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type DeliveryTaskState = "SIN_INICIAR" | "EN_GESTION" | "CUBIERTO" | "RESUELTO";
export const deliveryTaskTypes = {
  SERVICIOS: "Servicios / Taller", REPUESTOS: "Repuestos / Compras",
  ADMINISTRACION: "Documentación y administración", LOGISTICA: "Logística", OTROS: "Otros",
};
export type DeliveryTaskType = keyof typeof deliveryTaskTypes;
export type DeliverySignal = "ROJO" | "AMARILLO" | "VERDE" | "RESUELTO" | "ANULADO";
export type DeliveryTask = {
  id: string;
  operacion_id: string;
  np_numero: string;
  cliente_nombre: string | null;
  pendiente: string;
  proxima_accion: string;
  responsable_id: string | null;
  responsable_nombre: string | null;
  es_mio: boolean;
  vencimiento: string;
  llegada_prevista: string | null;
  fecha_necesaria: string | null;
  referencia: string | null;
  estado: DeliveryTaskState;
  semaforo: DeliverySignal;
  aviso: string | null;
  editable: boolean;
  actualizado_en: string;
  tipo: DeliveryTaskType;
  bloqueada: boolean;
  requisitos: { id: string; pendiente: string; estado: DeliveryTaskState }[];
  puede_planificar: boolean;
  unidad_id: string | null;
  maquina: string | null;
  chasis: string | null;
};

type TaskInput = {
  p_operacion_id: string; p_id: string | null; p_pendiente: string;
  p_proxima_accion: string; p_responsable_id: string | null; p_vencimiento: string;
  p_llegada_prevista: string | null; p_fecha_necesaria: string | null;
  p_referencia: string | null; p_estado: DeliveryTaskState; p_version: string | null;
  p_tipo: DeliveryTaskType; p_requisitos: string[]; p_unidad_id: string | null;
};

type TaskHistory = {
  id: number;
  actor_nombre: string;
  fecha: string;
  cambio: { estado: DeliveryTaskState; accion: string; responsable: string | null; vencimiento: string; referencia: string | null;
    requisitos?: { id: string; pendiente: string }[] };
};

type DeliveryAssignmentAlert = Pick<DeliveryTask, "id" | "operacion_id" | "np_numero" | "pendiente" | "proxima_accion" | "vencimiento"> & {
  pendiente_id: string;
};

// Las firmas se conservan aquí hasta regenerar los tipos con la migración aplicada.
type TaskRpc = {
  (name: "maquinaria_listar_avisos_asignacion_entrega"): {
    range: (from: number, to: number) => PromiseLike<{ data: DeliveryAssignmentAlert[] | null; error: Error | null }>;
  };
  (name: "maquinaria_marcar_aviso_asignacion_entrega_visto", args: { p_id: string }): PromiseLike<{ error: Error | null }>;
  (name: "maquinaria_listar_pendientes_entrega_v3", args: { p_operacion_id: string | null; p_avisos: boolean; p_personales: boolean }): {
    range: (from: number, to: number) => PromiseLike<{ data: DeliveryTask[] | null; error: Error | null }>;
  };
  (name: "maquinaria_pendientes_responsables_v2"): PromiseLike<{ data: { id: string; nombre: string; sucursal: string | null; tiene_cuenta: boolean }[] | null; error: Error | null }>;
  (name: "maquinaria_guardar_pendiente_entrega_v3", args: TaskInput): PromiseLike<{ data: string | null; error: Error | null }>;
  (name: "maquinaria_actualizar_estado_pendiente_entrega", args: { p_id: string; p_estado: DeliveryTaskState; p_version: string }):
    PromiseLike<{ data: string | null; error: Error | null }>;
  (name: "maquinaria_historial_pendiente_entrega", args: { p_id: string }): PromiseLike<{ data: TaskHistory[] | null; error: Error | null }>;
};
export const deliveryTaskRpc = supabase.rpc.bind(supabase) as unknown as TaskRpc;
export const deliveryTaskKey = "machine-delivery-tasks";

export function useDeliveryAssignmentAlerts(userId?: string) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!userId) return;
    const refresh = () => void queryClient.invalidateQueries({ queryKey: [deliveryTaskKey, userId] });
    const assignmentChanges = {
      schema: "public", table: "maquinaria_avisos_asignacion_entrega", filter: `destinatario_id=eq.${userId}`,
    };
    const channel = supabase.channel(`delivery-assignments:${userId}`)
      .on("postgres_changes", { ...assignmentChanges, event: "INSERT" }, refresh)
      .on("postgres_changes", { ...assignmentChanges, event: "UPDATE" }, refresh)
      .subscribe(status => { if (status === "SUBSCRIBED") refresh(); });
    return () => { void supabase.removeChannel(channel); };
  }, [queryClient, userId]);

  return useQuery({
    queryKey: [deliveryTaskKey, userId, "assignment-alerts"],
    enabled: Boolean(userId),
    refetchInterval: 60_000,
    queryFn: async () => {
      const alerts: DeliveryAssignmentAlert[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await deliveryTaskRpc("maquinaria_listar_avisos_asignacion_entrega").range(offset, offset + 999);
        if (error && "code" in error && error.code === "PGRST202") return [];
        if (error) throw error;
        alerts.push(...(data ?? []));
        if (!data || data.length < 1000) return alerts;
      }
    },
  });
}

export function useDeliveryTasks(userId?: string, options: { operationId?: string; alerts?: boolean; personal?: boolean } = {}) {
  return useQuery({
    queryKey: [deliveryTaskKey, userId, options.operationId ?? null, Boolean(options.alerts), Boolean(options.personal)],
    enabled: Boolean(userId),
    refetchInterval: 60_000,
    queryFn: async () => {
      const rows: DeliveryTask[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await deliveryTaskRpc("maquinaria_listar_pendientes_entrega_v3", {
          p_operacion_id: options.operationId ?? null,
          p_avisos: Boolean(options.alerts),
          p_personales: Boolean(options.personal),
        }).range(offset, offset + 999);
        if (error) throw error;
        rows.push(...(data ?? []));
        if (!data || data.length < 1000) return rows;
      }
    },
  });
}

export function deliveryTaskDate(date: string) {
  const [year, month, day] = date.split("-");
  return `${day}/${month}/${year}`;
}

export const deliveryTaskStateLabel: Record<DeliveryTaskState, string> = {
  SIN_INICIAR: "Sin iniciar", EN_GESTION: "En gestión", CUBIERTO: "Encaminado", RESUELTO: "Resuelto",
};
