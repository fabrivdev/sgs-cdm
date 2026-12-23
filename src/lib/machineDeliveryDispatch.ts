import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

export type DeliveryDispatchAlert = { unidad_id: string; np: string; modelo: string; chasis: string | null; fecha: string | null };

const rpc = supabase.rpc.bind(supabase) as unknown as
  (name: "maquinaria_avisos_logistica_entrega" | "maquinaria_marcar_entrega_enviada", args?: { p_unidad: string }) =>
    PromiseLike<{ data: DeliveryDispatchAlert[] | null; error: Error | null }>;

const alertKey = ["machine-delivery-dispatch-alerts"];
export const operationDispatchKey = ["machine-operations-confirmed-dispatch"] as const;

export function useDeliveryDispatchAlerts(userId: string | undefined) {
  const client = useQueryClient();
  useEffect(() => {
    if (!userId) return;
    const channel = supabase.channel(`delivery-dispatch-${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "maquinaria_envios_entrega", filter: `destinatario=eq.${userId}` },
        () => void client.invalidateQueries({ queryKey: alertKey }))
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [client, userId]);
  return useQuery({
    queryKey: [...alertKey, userId], enabled: Boolean(userId), refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await rpc("maquinaria_avisos_logistica_entrega");
      if (error && "code" in error && error.code === "PGRST202") return [];
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useConfirmDeliveryDispatch() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (unitId: string) => {
      const { error } = await rpc("maquinaria_marcar_entrega_enviada", { p_unidad: unitId });
      if (error) throw error;
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: alertKey });
      void client.invalidateQueries({ queryKey: ["machine-delivery-unit-approval"] });
      void client.invalidateQueries({ queryKey: ["machine-delivery-units-inbox"] });
      void client.invalidateQueries({ queryKey: ["machine-delivery-physical-unit"] });
      void client.invalidateQueries({ queryKey: operationDispatchKey });
      toast.success("Envío registrado");
    },
    onError: error => toast.error(error.message),
  });
}
