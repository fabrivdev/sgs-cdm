# Aprobación de entrega de máquinas

En **Entregas → Aprobaciones** se gestionan las aprobaciones por unidad de la nota de pedido. El acceso se concede en Administración mediante la sección `entregas.aprobaciones`, independiente del módulo Parque. Los responsables ven sus unidades asignadas. Los perfiles con rol Administración, Superadministrador o Jefatura y permiso de Entregas pueden configurar responsables. Quien además puede acceder a [[04-Parque-y-operaciones|Parque → Operaciones]] dispone de un enlace entre ambas fichas.

Los responsables se eligen entre cuentas activas con permiso de Entregas. Comercial propone la fecha, Administración aprueba la documentación, Servicios confirma la preparación y la persona asignada a Gerencia de Operaciones autoriza la entrega. Esta última requiere el rol Gerencia en SIG.

El control de Servicios identifica las OS importadas por chasis normalizado. Una OS abierta o con estado desconocido bloquea la aprobación. Las OS cerradas y anuladas se consideran terminadas. Si cambia el chasis o el conjunto de OS y sus estados de cierre, la conformidad de Servicios requiere revisión. El servidor revalida el control al aprobar y al consultar la autorización.

Gerencia puede devolver el trámite a la etapa que corresponda con un motivo. El historial conserva actor, fecha y estado al guardar. La fecha propuesta y la autorización son datos del flujo de entrega. La facturación y el alta en Parque conservan sus propios registros.

La bandeja abre en **En curso** y permite consultar **Mis acciones**, **Por iniciar** para gestores y **Autorizadas**. El estado, los responsables pendientes y las OS que impiden el avance se calculan en el servidor antes de paginar. La vista **Por iniciar** omite las líneas identificadas como históricas. El detalle se abre en el panel lateral estándar de SIG y se mantiene el enlace directo por unidad.

Código en `src/pages/MaquinariaEntregas.tsx`, `src/components/parque/DeliveryApprovals.tsx`, `src/pages/MaquinariaOperaciones.tsx` y `supabase/migrations/20261217140000_machine_delivery_approvals.sql`. El listado y las acciones validan el permiso, el rol y la asignación en el servidor. La puesta en producción requiere aplicar el SQL.
