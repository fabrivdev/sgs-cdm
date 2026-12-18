import { useDeferredValue, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { deliveryTaskKey, type DeliveryTask } from "@/lib/machineDeliveryTasks";

type Origin = { id:string; np:string; cliente:string | null; modelo:string; chasis:string | null };
const rpc = supabase.rpc.bind(supabase) as unknown as
  (name:"maquinaria_buscar_entrega_origen"|"maquinaria_entrega_origen_pendiente"|"maquinaria_vincular_entrega_origen",
    params:Record<string, unknown>)=>PromiseLike<{data:Origin[] | null;error:Error | null}>;
const label = (origin:Origin) => [origin.np,origin.cliente,origin.modelo,origin.chasis].filter(Boolean).join(" · ");

export function DeliveryTaskOrigin({ task, canPlan, onSaved }: {task:DeliveryTask; canPlan:boolean; onSaved:()=>void}) {
  const [search,setSearch] = useState("");
  const [choice,setChoice] = useState<Origin|null|undefined>(undefined);
  const term = useDeferredValue(search.trim());
  const client = useQueryClient();
  const current = useQuery({
    queryKey:["machine-delivery-task-origin",task.id,task.actualizado_en],
    queryFn:async()=>{
      const {data,error}=await rpc("maquinaria_entrega_origen_pendiente",{p_id:task.id});
      if(error) throw error;
      return data?.[0] ?? null;
    },
    retry:false,
  });
  const options = useQuery({
    queryKey:["machine-delivery-origin-choices",task.operacion_id,term],
    enabled:canPlan && term.length>=2 && choice===undefined,
    queryFn:async()=>{
      const {data,error}=await rpc("maquinaria_buscar_entrega_origen",{p_operacion:task.operacion_id,p_busqueda:term});
      if(error) throw error;
      return data ?? [];
    },
  });
  const save = useMutation({
    mutationFn:async()=>{
      const {error}=await rpc("maquinaria_vincular_entrega_origen",{p_id:task.id,p_unidad_origen:choice?.id ?? null,p_version:task.actualizado_en});
      if(error) throw error;
    },
    onSuccess:()=>{
      void client.invalidateQueries({queryKey:[deliveryTaskKey]});
      void client.invalidateQueries({queryKey:["machine-delivery-trade-in-alerts"]});
      void client.invalidateQueries({queryKey:["machine-delivery-pending-origins"]});
      onSaved();
    },
  });
  if (!canPlan && !current.data) return null;
  const selected = choice === undefined ? current.data : choice;
  return <section className="space-y-2 rounded-lg border p-3 text-sm" aria-label="Pedido de origen de la retoma">
    <h4 className="font-medium">Pedido de origen de la retoma</h4>
    {selected && <p className="break-words">{label(selected)}</p>}
    {canPlan && <>
      <Input aria-label="Buscar pedido de origen" placeholder="Buscar NP, cliente, modelo o chasis" value={search}
        onChange={event=>{setChoice(undefined);setSearch(event.target.value);}} />
      {term.length>=2 && choice===undefined && options.data && <ul className="max-h-48 space-y-1 overflow-auto">
        {options.data.map(origin=><li key={origin.id}>
          <Button type="button" size="sm" variant="outline" className="h-auto w-full justify-start whitespace-normal text-left"
            onClick={()=>setChoice(origin)}>{label(origin)}</Button>
        </li>)}
        {!options.data.length && <li className="text-xs text-muted-foreground">Sin pedidos coincidentes</li>}
      </ul>}
      {(current.isError || options.isError || save.isError) && <p role="alert" className="text-xs text-destructive">
        {save.error?.message ?? "No se pudo consultar el pedido de origen"}
      </p>}
      <div className="flex flex-wrap gap-2">
        {current.data && <Button type="button" size="sm" variant="ghost" onClick={()=>setChoice(null)}>Quitar vínculo</Button>}
        <Button type="button" size="sm" variant="outline" disabled={choice===undefined || save.isPending} onClick={()=>save.mutate()}>
          Guardar vínculo
        </Button>
      </div>
    </>}
  </section>;
}
