import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type DeliveryTaskState = "EN_GESTION" | "CUBIERTO" | "RESUELTO";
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
};

type TaskInput = {
  p_operacion_id: string; p_id: string | null; p_pendiente: string;
  p_proxima_accion: string; p_responsable_id: string | null; p_vencimiento: string;
  p_llegada_prevista: string | null; p_fecha_necesaria: string | null;
  p_referencia: string | null; p_estado: DeliveryTaskState; p_version: string | null;
};

type TaskHistory = {
  id: number;
  actor_nombre: string;
  fecha: string;
  cambio: { estado: DeliveryTaskState; accion: string; responsable: string | null; vencimiento: string; referencia: string | null };
};

// Las firmas se conservan aquí hasta regenerar los tipos con la migración aplicada.
type TaskRpc = {
  (name: "maquinaria_listar_pendientes_entrega", args: { p_operacion_id: string | null; p_avisos: boolean }): {
    range: (from: number, to: number) => PromiseLike<{ data: DeliveryTask[] | null; error: Error | null }>;
  };
  (name: "maquinaria_pendientes_responsables"): PromiseLike<{ data: { id: string; nombre: string }[] | null; error: Error | null }>;
  (name: "maquinaria_guardar_pendiente_entrega", args: TaskInput): PromiseLike<{ data: string | null; error: Error | null }>;
  (name: "maquinaria_historial_pendiente_entrega", args: { p_id: string }): PromiseLike<{ data: TaskHistory[] | null; error: Error | null }>;
};
export const deliveryTaskRpc = supabase.rpc.bind(supabase) as unknown as TaskRpc;
export const deliveryTaskKey = "machine-delivery-tasks";

export function useDeliveryTasks(userId?: string, options: { operationId?: string; alerts?: boolean } = {}) {
  return useQuery({
    queryKey: [deliveryTaskKey, userId, options.operationId ?? null, Boolean(options.alerts)],
    enabled: Boolean(userId),
    refetchInterval: 60_000,
    queryFn: async () => {
      const rows: DeliveryTask[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await deliveryTaskRpc("maquinaria_listar_pendientes_entrega", {
          p_operacion_id: options.operationId ?? null,
          p_avisos: Boolean(options.alerts),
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
  EN_GESTION: "En gestión", CUBIERTO: "Cubierto", RESUELTO: "Resuelto",
};
