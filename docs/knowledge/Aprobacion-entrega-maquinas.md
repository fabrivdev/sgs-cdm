# Aprobación de entrega de máquinas

En [[04-Parque-y-operaciones|Parque → Operaciones]], la pestaña **Entrega** de la nota de pedido registra aprobaciones por unidad. Un gestor de Operaciones asigna perfiles activos. Comercial propone la fecha, Administración aprueba la documentación, Servicios confirma la preparación y la persona asignada a Gerencia de Operaciones autoriza la entrega. Esta última requiere el rol Gerencia en SIG.

El control de Servicios identifica las OS importadas por chasis normalizado. Una OS abierta o con estado desconocido bloquea la aprobación. Las OS cerradas y anuladas se consideran terminadas. Si cambia el chasis o el conjunto de OS y sus estados de cierre, la conformidad de Servicios requiere revisión. El servidor revalida el control al aprobar y al consultar la autorización.

Gerencia puede devolver el trámite a la etapa que corresponda con un motivo. El historial conserva actor, fecha y estado al guardar. La fecha propuesta y la autorización son datos del flujo de entrega. La facturación y el alta en Parque conservan sus propios registros.

Código en `src/components/parque/DeliveryApprovals.tsx`, `src/pages/MaquinariaOperaciones.tsx` y `supabase/migrations/20261217140000_machine_delivery_approvals.sql`. Validación local de permisos, versión, OS abiertas, vigencia de la autorización y devolución. La puesta en producción requiere aplicar el SQL.
