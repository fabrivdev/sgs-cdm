import { ClipboardList, FileText, Link2, ListChecks, Package, Truck, Wrench } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { DeliveryTaskType } from "@/lib/machineDeliveryTasks";
import { cn } from "@/lib/utils";

export const pendingTypes = {
  SERVICIOS: { label: "Servicios", icon: Wrench },
  REPUESTOS: { label: "Repuestos", icon: Package },
  ADMINISTRACION: { label: "Administración", icon: FileText },
  LOGISTICA: { label: "Logística", icon: Truck },
  OTROS: { label: "Otros", icon: ClipboardList },
} satisfies Record<DeliveryTaskType, {label: string; icon: typeof Wrench}>;

export type DeliveryPendingSummary = {
  unidad_id: string; tipo: DeliveryTaskType; cantidad: number; vencidos: number;
};

export type DeliveryPendingOrigin = {
  unidad_id: string; origen_id: string; np: string; modelo: string; chasis: string | null;
};

export function PendingIndicators({ summary, status, origins = [] }: {
  summary?: DeliveryPendingSummary[]; status?: "loading" | "unavailable";
  origins?: DeliveryPendingOrigin[];
}) {
  const [params,setParams] = useSearchParams();
  const [open,setOpen] = useState(false);
  const pending = summary ?? [];
  const linked = origins.length > 0;
  if (!pending.length && !linked) {
    const label = status === "loading" ? "Cargando pendientes" : status === "unavailable" ? "Pendientes no disponibles" : "Sin pendientes abiertos";
    const symbol = status === "loading" ? "…" : status === "unavailable" ? "?" : "—";
    return <span className="text-xs text-muted-foreground" title={label} aria-label={label}>{symbol}</span>;
  }
  const total = pending.reduce((sum, item) => sum + item.cantidad, 0);
  const overdue = pending.some(item => item.vencidos > 0);
  const pendingLabel = total === 1 ? "1 pendiente de la máquina" : total + " pendientes de la máquina";
  const originLabel = origins.length === 1 ? `Vínculo a ${origins[0].np}` : `${origins.length} máquinas de origen vinculadas`;
  const label = [total > 0 && pendingLabel, linked && originLabel].filter(Boolean).join(" · ");
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild>
      <Button variant="outline" size="sm" className={cn("h-7 gap-1 px-1.5 text-amber-800 dark:text-amber-300",
        overdue && "border-red-200 text-red-700 dark:text-red-300")} aria-label={label}
        title={label} onClick={event => event.stopPropagation()}>
        {linked ? <Link2 className="size-3.5 shrink-0 text-primary" aria-hidden /> :
          <ListChecks className="size-3.5 lg:hidden" aria-hidden />}
        {!linked && pending.map(item => {
          const { icon: Icon } = pendingTypes[item.tipo];
          return <Icon key={item.tipo} className={cn("hidden size-3.5 lg:block",item.vencidos > 0 && "text-red-700 dark:text-red-300")}
            aria-hidden />;
        })}
        {total > 0 && <span className="text-[11px] tabular-nums">{total}</span>}
      </Button>
    </PopoverTrigger>
    <PopoverContent className="w-64 space-y-2 p-3" onClick={event => event.stopPropagation()}>
      {pending.length > 0 && <><p className="text-sm font-semibold">Pendientes abiertos de la máquina</p>
      <ul className="divide-y">
        {pending.map(item => {
          const { icon: Icon, label: type } = pendingTypes[item.tipo];
          return <li key={item.tipo} className="flex items-center justify-between gap-2 py-1.5 text-xs">
            <span className="flex min-w-0 items-center gap-2"><Icon className="size-4 shrink-0" aria-hidden />{type}</span>
            <span className="flex items-center gap-1.5">
              {item.vencidos > 0 && <Badge variant="outline" className="border-red-200 text-red-700 dark:text-red-300">{item.vencidos} {item.vencidos === 1 ? "vencido" : "vencidos"}</Badge>}
              <span className="tabular-nums">{item.cantidad}</span>
            </span>
          </li>;
        })}
      </ul></>}
      {linked && <ul className={cn("space-y-1",pending.length > 0 && "border-t pt-2")}>
        {origins.map(origin => {
          const next = new URLSearchParams(params);
          next.set("unidad",origin.origen_id);
          return <li key={origin.origen_id}>
            <Button type="button" variant="ghost" size="sm"
              onClick={event=>{event.stopPropagation();setOpen(false);setParams(next);}}
              className="h-auto w-full justify-start gap-2 whitespace-normal px-1 py-1.5 text-left text-xs">
              <Link2 className="size-3.5 shrink-0 text-primary" aria-hidden />
              <span>{[origin.np,origin.modelo,origin.chasis].filter(Boolean).join(" · ")}</span>
            </Button>
          </li>;
        })}
      </ul>}
    </PopoverContent>
  </Popover>;
}
