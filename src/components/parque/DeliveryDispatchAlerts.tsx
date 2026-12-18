import { Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { deliveryTaskDate } from "@/lib/machineDeliveryTasks";

import type { DeliveryDispatchAlert } from "@/lib/machineDeliveryDispatch";

export function DeliveryDispatchAlerts({ alerts, confirm, busy }: {
  alerts: DeliveryDispatchAlert[]; confirm: (id: string) => void; busy: boolean;
}) {
  if (!alerts.length) return null;
  return <ul className="max-h-[min(32dvh,15rem)] divide-y overflow-y-auto border-y">
    {alerts.map(alert => <li key={alert.unidad_id} className="flex flex-wrap items-center gap-2 px-2 py-2">
      <Truck className="size-4 shrink-0 text-primary" />
      <div className="min-w-0 flex-1 text-xs">
        <p className="font-medium">Entrega autorizada</p>
        <p className="break-words">{alert.np} · {alert.modelo}</p>
        <p className="break-words text-muted-foreground">
          {[alert.chasis, alert.fecha && deliveryTaskDate(alert.fecha)].filter(Boolean).join(" · ")}
        </p>
      </div>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => confirm(alert.unidad_id)}>Marcar enviado</Button>
    </li>)}
  </ul>;
}
