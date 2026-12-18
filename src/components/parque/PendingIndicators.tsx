import { ClipboardList, FileText, ListChecks, Package, Truck, Wrench } from "lucide-react";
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

export function PendingIndicators({ summary, status }: {
  summary?: DeliveryPendingSummary[]; status?: "loading" | "unavailable";
}) {
  if (!summary?.length) {
    const label = status === "loading" ? "Cargando pendientes" : status === "unavailable" ? "Pendientes no disponibles" : "Sin pendientes abiertos";
    const symbol = status === "loading" ? "…" : status === "unavailable" ? "?" : "—";
    return <span className="text-xs text-muted-foreground" title={label} aria-label={label}>{symbol}</span>;
  }
  const total = summary.reduce((sum, item) => sum + item.cantidad, 0);
  const overdue = summary.some(item => item.vencidos > 0);
  const label = total === 1 ? "1 pendiente de la máquina" : total + " pendientes de la máquina";
  return <Popover>
    <PopoverTrigger asChild>
      <Button variant="outline" size="sm" className={cn("h-7 gap-1 px-1.5 text-amber-800 dark:text-amber-300",
        overdue && "border-red-200 text-red-700 dark:text-red-300")} aria-label={label}
        title={label} onClick={event => event.stopPropagation()}>
        <ListChecks className="size-3.5 lg:hidden" aria-hidden />
        {summary.map(item => {
          const { icon: Icon } = pendingTypes[item.tipo];
          return <Icon key={item.tipo} className={cn("hidden size-3.5 lg:block",item.vencidos > 0 && "text-red-700 dark:text-red-300")}
            aria-hidden />;
        })}
        <span className="text-[11px] tabular-nums">{total}</span>
      </Button>
    </PopoverTrigger>
    <PopoverContent className="w-64 space-y-2 p-3" onClick={event => event.stopPropagation()}>
      <p className="text-sm font-semibold">Pendientes abiertos de la máquina</p>
      <ul className="divide-y">
        {summary.map(item => {
          const { icon: Icon, label: type } = pendingTypes[item.tipo];
          return <li key={item.tipo} className="flex items-center justify-between gap-2 py-1.5 text-xs">
            <span className="flex min-w-0 items-center gap-2"><Icon className="size-4 shrink-0" aria-hidden />{type}</span>
            <span className="flex items-center gap-1.5">
              {item.vencidos > 0 && <Badge variant="outline" className="border-red-200 text-red-700 dark:text-red-300">{item.vencidos} {item.vencidos === 1 ? "vencido" : "vencidos"}</Badge>}
              <span className="tabular-nums">{item.cantidad}</span>
            </span>
          </li>;
        })}
      </ul>
    </PopoverContent>
  </Popover>;
}
