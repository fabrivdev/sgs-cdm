import { useCallback, useEffect, useState } from "react";
import { Bell, BriefcaseBusiness, ClipboardList, PackageCheck, Tractor } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import type { AppNotification } from "@/lib/notifications";
import { MachineSaleNotificationDialog } from "@/components/parque/MachineSaleNotificationDialog";
import { MachineStockReturnNotificationDialog } from "@/components/parque/MachineStockReturnNotificationDialog";
import { deliveryTaskDate, deliveryTaskRpc, useDeliveryAssignmentAlerts, useDeliveryTasks } from "@/lib/machineDeliveryTasks";

import { useTradeInAlerts } from "@/lib/machineDeliveryTradeIn";
import { DeliveryDispatchAlerts } from "@/components/parque/DeliveryDispatchAlerts";
import { useConfirmDeliveryDispatch, useDeliveryDispatchAlerts } from "@/lib/machineDeliveryDispatch";

type ServicioNotificacion = {
  id: string;
  fecha_programada: string | null;
  trabajo_descripcion: string | null;
  visto_por: string[] | null;
};

export function NotificationsPanel({ count }: { count: number }) {
  const { user, isAdmin, hasSectionAccess, hasModuloAccess } = useAuth();
  const canSeeDelivery = hasModuloAccess("parque") && hasSectionAccess("parque.operaciones");
  const delivery = useDeliveryTasks(user?.id, { alerts: true });
  const assignments = useDeliveryAssignmentAlerts(user?.id);
  const assignmentAlerts = assignments.isError ? [] : assignments.data ?? [];
  const assignmentTaskIds = new Set(assignmentAlerts.map(alert => alert.pendiente_id));
  const deliveryAlerts = [
    ...assignmentAlerts.map(task => ({
      ...task, assignmentId: task.id, id: task.pendiente_id, es_mio: true, aviso: "Pendiente de entrega asignado", semaforo: "VERDE",
    })),
    ...(delivery.isError ? [] : delivery.data ?? [])
      .filter(task => !assignmentTaskIds.has(task.id)).map(task => ({ ...task, assignmentId: null })),
  ];
  const dispatch = useDeliveryDispatchAlerts(user?.id);
  const confirmDispatch = useConfirmDeliveryDispatch();
  const dispatchAlerts = dispatch.data ?? [];
  const tradeIns = useTradeInAlerts(user?.id);
  const tradeInAlerts = tradeIns.query.data ?? [];
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [serviceItems, setServiceItems] = useState<ServicioNotificacion[]>([]);
  const [appItems, setAppItems] = useState<AppNotification[]>([]);
  const [selectedMachineAlert, setSelectedMachineAlert] = useState<AppNotification | null>(null);
  const [machineDialogOpen, setMachineDialogOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    const servicesPromise = supabase
      .from("servicios")
      .select("id, fecha_programada, trabajo_descripcion, visto_por, tecnico_responsable_id, auxiliares")
      .or(`tecnico_responsable_id.eq.${user.id},auxiliares.cs.{${user.id}}`)
      .order("fecha_programada", { ascending: true })
      .limit(12);
    const notificationsPromise = isAdmin
      ? supabase.from("notificaciones")
          .select("id, tipo, titulo, mensaje, datos, estado, visto_por, creado_en")
          .eq("estado", "pendiente")
          .order("creado_en", { ascending: false })
          .limit(12)
      : Promise.resolve({ data: [], error: null });

    const [servicesResult, notificationsResult] = await Promise.all([servicesPromise, notificationsPromise]);
    if (!servicesResult.error) {
      setServiceItems(
        ((servicesResult.data ?? []) as ServicioNotificacion[])
          .filter((service) => !(service.visto_por ?? []).includes(user.id)),
      );
    }
    if (!notificationsResult.error) {
      setAppItems((notificationsResult.data ?? []) as AppNotification[]);
    }
    setLoading(false);
  }, [isAdmin, user]);

  useEffect(() => {
    if (open) load();
  }, [load, open]);

  const openServicio = async (servicio: ServicioNotificacion) => {
    if (user && !(servicio.visto_por ?? []).includes(user.id)) {
      await supabase
        .from("servicios")
        .update({ visto_por: [...(servicio.visto_por ?? []), user.id] })
        .eq("id", servicio.id);
    }
    setOpen(false);
    navigate(`/?servicio=${servicio.id}`);
  };

  const openMachineAlert = async (notification: AppNotification) => {
    if (user && !(notification.visto_por ?? []).includes(user.id)) {
      await supabase.rpc("notificaciones_marcar_vista", {
        p_notificacion_id: notification.id,
      });
    }
    setSelectedMachineAlert(notification);
    setOpen(false);
    setMachineDialogOpen(true);
  };

  const totalItems = serviceItems.length + appItems.length + deliveryAlerts.length + dispatchAlerts.length + tradeInAlerts.length;
  const badgeCount = count + deliveryAlerts.length + dispatchAlerts.length + tradeInAlerts.length;
  const unseenAppItems = appItems.filter((item) => !(item.visto_por ?? []).includes(user?.id ?? "")).length;
  const unseenItems = serviceItems.length + unseenAppItems + assignmentAlerts.length + dispatchAlerts.length + tradeInAlerts.length;
  const isMachineSaleAlert = (notification: AppNotification | null) =>
    notification?.tipo === "venta_maquina_sin_parque"
    || notification?.tipo === "venta_maquina_reingreso";

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon" className="relative h-[44px] w-[44px] md:h-9 md:w-9 [&_svg]:size-[20px] md:[&_svg]:size-4" aria-label="Notificaciones">
            <Bell aria-hidden="true" />
            {badgeCount > 0 && (
              <Badge className="absolute right-0 top-0 h-4 min-w-4 rounded-full px-1 text-[10px] tabular-nums md:-right-1 md:-top-1 md:h-5 md:min-w-5">
                {badgeCount > 99 ? "99+" : badgeCount}
              </Badge>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" collisionPadding={8} className="w-[min(360px,calc(100vw-2rem))] p-2">
          <div className="flex items-center justify-between px-2 py-1.5">
            <span className="text-[13px] font-semibold">Notificaciones</span>
            {totalItems > 0 && (
              <span className="text-[11px] text-muted-foreground">
                {totalItems} pendientes{unseenItems > 0 ? ` · ${unseenItems} sin leer` : ""}
              </span>
            )}
          </div>
          <Button variant="ghost" size="sm" className="w-full justify-start" onClick={() => {
            setOpen(false);
            navigate("/mis-pendientes-entrega");
          }}><ClipboardList className="mr-1.5 size-4" />Mis pendientes de entrega</Button>
          {(delivery.isError || assignments.isError) && <div role="alert" className="flex items-center justify-between gap-1 px-2 text-xs text-destructive">
            Avisos de entrega no disponibles
            <Button variant="ghost" size="sm" onClick={() => { void delivery.refetch(); void assignments.refetch(); }}>Reintentar</Button>
          </div>}
          {dispatch.isError && <div role="alert" className="flex items-center justify-between gap-1 px-2 text-xs text-destructive">
            Avisos de logística no disponibles
            <Button variant="ghost" size="sm" onClick={() => void dispatch.refetch()}>Reintentar</Button>
          </div>}
          <DeliveryDispatchAlerts alerts={dispatchAlerts} confirm={confirmDispatch.mutate} busy={confirmDispatch.isPending} />
          {tradeInAlerts.length>0 && <ul className="max-h-60 divide-y overflow-y-auto border-y">
            {tradeInAlerts.map(alert=><li key={alert.pendiente_id} className="space-y-1 px-2 py-2 text-xs">
              <p className="font-semibold">Coordinar retoma</p>
              <p className="break-words">{alert.origen_np} · {alert.origen_modelo} → {alert.destino_np}</p>
              <p className="break-words text-muted-foreground">{[alert.hitos.fecha && "Fecha "+deliveryTaskDate(alert.hitos.fecha),
                alert.hitos.documentos && "Documentación aprobada", alert.hitos.autorizada && "Entrega autorizada"].filter(Boolean).join(" · ")}</p>
              <p className="break-words">{alert.pendiente}</p>
              <div className="flex flex-wrap gap-1">
                {hasSectionAccess("entregas.aprobaciones") && <Button size="sm" variant="outline" onClick={()=>{
                  tradeIns.seen.mutate(alert);setOpen(false);navigate("/entregas?unidad="+alert.destino_unidad);
                }}>Ver entrega dependiente</Button>}
                <Button size="sm" variant="ghost" disabled={tradeIns.seen.isPending} onClick={()=>tradeIns.seen.mutate(alert)}>Marcar leído</Button>
              </div>
            </li>)}
          </ul>}
          {loading ? (
            <div className="px-2 py-6 text-center text-[12px] text-muted-foreground">Cargando...</div>
          ) : totalItems === 0 ? (
            <div className="px-2 py-8 text-center text-[12px] text-muted-foreground">No hay notificaciones pendientes.</div>
          ) : (
            <div className="max-h-[420px] space-y-1 overflow-y-auto">
              {deliveryAlerts.map(task => (
                <button key={task.assignmentId ? `assignment-${task.assignmentId}` : `reminder-${task.id}`} type="button"
                  className="flex w-full gap-2.5 rounded-lg px-2 py-2.5 text-left hover:bg-accent"
                  onClick={() => {
                    if (task.assignmentId) {
                      void deliveryTaskRpc("maquinaria_marcar_aviso_asignacion_entrega_visto", { p_id: task.assignmentId })
                        .then(() => assignments.refetch());
                    }
                    setOpen(false); navigate(canSeeDelivery && !task.es_mio
                    ? `/parque-operaciones?vista=pendientes&operacion=${task.operacion_id}&pendiente=${task.id}`
                    : `/mis-pendientes-entrega?pendiente=${task.id}`); }}>
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-primary/10 text-primary"><ClipboardList className="size-3.5" /></span>
                  <span className="min-w-0">
                    <span className="block text-[12px] font-medium">{task.np_numero} · {task.pendiente}</span>
                    <span className="block text-[11px] text-muted-foreground">{task.proxima_accion}</span>
                    <span className={task.semaforo === "ROJO" ? "block text-[11px] text-red-700"
                      : task.semaforo === "VERDE" ? "block text-[11px] text-emerald-700" : "block text-[11px] text-amber-800"}>
                      {task.aviso} · {deliveryTaskDate(task.vencimiento)}
                    </span>
                    {task.es_mio && <span className="block pt-0.5 text-xs font-medium text-primary">Cambiar estado</span>}
                  </span>
                </button>
              ))}
              {appItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="flex w-full gap-2.5 rounded-lg border border-transparent px-2 py-2.5 text-left hover:border-primary/15 hover:bg-primary/5"
                  onClick={() => openMachineAlert(item)}
                >
                  <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
                    {item.tipo === "stock_chasis_en_parque" ? <PackageCheck className="h-3.5 w-3.5" /> : <Tractor className="h-3.5 w-3.5" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-[12px] font-medium">
                      {!(item.visto_por ?? []).includes(user?.id ?? "") && (
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-label="Sin leer" />
                      )}
                      <span>{item.titulo}</span>
                    </span>
                    {item.mensaje && <span className="mt-0.5 block line-clamp-2 text-[11px] text-muted-foreground">{item.mensaje}</span>}
                    <span className="mt-1 block text-[10px] font-medium uppercase tracking-wide text-primary">
                      {item.tipo === "stock_chasis_en_parque"
                        ? "Stock · Autorizar ingreso"
                        : item.tipo === "venta_maquina_reingreso"
                          ? "Parque · Revisar movimiento"
                          : "Parque · Revisar alta"}
                    </span>
                  </span>
                </button>
              ))}
              {serviceItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="flex w-full gap-2.5 rounded-lg px-2 py-2.5 text-left hover:bg-accent"
                  onClick={() => openServicio(item)}
                >
                  <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
                    <BriefcaseBusiness className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block line-clamp-2 text-[12px] font-medium">{item.trabajo_descripcion ?? "Servicio asignado"}</span>
                    {item.fecha_programada && <span className="mt-1 block text-[11px] text-muted-foreground">{item.fecha_programada}</span>}
                  </span>
                </button>
              ))}
            </div>
          )}
        </PopoverContent>
      </Popover>
      <MachineSaleNotificationDialog
        notification={isMachineSaleAlert(selectedMachineAlert) ? selectedMachineAlert : null}
        open={machineDialogOpen && isMachineSaleAlert(selectedMachineAlert)}
        onOpenChange={setMachineDialogOpen}
        onResolved={() => {
          setSelectedMachineAlert(null);
          void load();
        }}
      />
      <MachineStockReturnNotificationDialog
        notification={selectedMachineAlert?.tipo === "stock_chasis_en_parque" ? selectedMachineAlert : null}
        open={machineDialogOpen && selectedMachineAlert?.tipo === "stock_chasis_en_parque"}
        onOpenChange={setMachineDialogOpen}
        onResolved={() => {
          setSelectedMachineAlert(null);
          void load();
        }}
      />
    </>
  );
}
