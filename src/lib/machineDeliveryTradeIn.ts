import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

export type TradeInAlert = {
  pendiente_id:string; origen_np:string; origen_modelo:string; destino_np:string; destino_unidad:string;
  pendiente:string; hitos:{fecha:string|null; documentos:string|null; autorizada:string|null};
};
const key = ["machine-delivery-trade-in-alerts"];
const rpc = supabase.rpc.bind(supabase) as unknown as
  (name:"maquinaria_avisos_logistica_origen"|"maquinaria_marcar_aviso_logistica_origen",args?:Record<string,unknown>)=>
    PromiseLike<{data:TradeInAlert[] | null;error:Error | null}>;

export function useTradeInAlerts(userId: string | undefined) {
  const client = useQueryClient();
  const refresh = ()=>void client.invalidateQueries({queryKey:key});
  useEffect(()=>{
    if (!userId) return;
    const update = ()=>void client.invalidateQueries({queryKey:key});
    const channel = supabase.channel("delivery-origin-"+userId)
      .on("postgres_changes",{event:"*",schema:"public",table:"maquinaria_avisos_entrega_origen",filter:"destinatario_id=eq."+userId},update)
      .subscribe(status=>{if(status==="SUBSCRIBED") update();});
    return ()=>{void supabase.removeChannel(channel);};
  },[client,userId]);
  const query = useQuery({
    queryKey:[...key,userId],enabled:Boolean(userId),refetchInterval:30_000,
    queryFn:async()=>{
      const {data,error}=await rpc("maquinaria_avisos_logistica_origen");
      if (error && "code" in error && error.code==="PGRST202") return [];
      if(error) throw error;
      return data ?? [];
    },
  });
  const seen = useMutation({
    mutationFn:async(alert:TradeInAlert)=>{
      const {error}=await rpc("maquinaria_marcar_aviso_logistica_origen",{p_id:alert.pendiente_id,p_hitos:alert.hitos});
      if(error) throw error;
    },
    onError:error=>toast.error(error.message),
    onSuccess:refresh,
  });
  return {query,seen};
}
