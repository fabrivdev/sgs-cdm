# Aprobación de entrega de máquinas

**Entregas → Aprobaciones** presenta una fila por máquina. La vista inicial **Por entregar** incluye unidades en stock, en tránsito y sin stock. La secuencia indica la etapa vigente. El detalle abre el panel de SIG, lateral en escritorio y desde abajo en el teléfono. Los responsables aparecen en el detalle. El menú de tres puntos contiene Ajustes, Máquinas de la NP y Nota de pedido.

La fecha, la revisión documental, la confirmación de Servicios y la autorización final se registran por unidad. Si una máquina está disponible, puede avanzar y entregarse aunque otra de la misma NP siga en tránsito. Los permisos de acceso a Entregas se gestionan con la sección `entregas.aprobaciones`. El acceso a la Nota de pedido requiere el permiso independiente de Parque → Operaciones.

- **Fecha de entrega.** La registra un administrador de SIG con acceso a Entregas.
- **Documentación.** Se asigna a Administración. Por defecto, aprueba un administrador con acceso a Entregas.
- **Máquina lista.** Juliana Beck confirma la preparación. Debe estar identificado el chasis, sus OS deben estar cerradas o anuladas y los pendientes compartidos de la NP, incluidos Repuestos, deben resolverse.
- **Autorización.** Diego Barreiro autoriza. SIG vuelve a comprobar las OS de esa máquina y los pendientes compartidos.

El historial guarda etapa, autor, fecha, observación y personas mencionadas. Cada etapa admite observaciones al aprobar o mediante el historial. Las menciones están disponibles para cuentas activas con permiso de Entregas, y dan acceso a la máquina mencionada. Un administrador puede intervenir con motivo, devolver la unidad a una etapa anterior y cambiar responsables de documentación, servicios o gerencia para esa máquina.

**Entrega física** guarda la fecha real por unidad y, si corresponde, el mes de facturación previsto. Gerencia confirma entregas autorizadas. El administrador puede registrar entregas anteriores o corregir fechas con motivo. Las facturas se emiten en TOTVS y se pueden documentar desde SIG para la unidad correspondiente aunque otra de la NP siga pendiente.

Una venta confirmada por chasis, una factura vinculada por unidad o un número de factura histórico atribuible a una sola máquina la clasifica como **Entregada** en la bandeja. El número histórico puede provenir de la línea de pedido de una sola unidad o de una ficha de importación vinculada directamente a la unidad y su NP. Una factura acreditada no genera una fecha física. Las unidades facturadas siguen visibles en **Entregadas** y **Todas**.

La migración conserva las fechas, aprobaciones vigentes e historial del circuito anterior por NP. Las confirmaciones de Servicios y Gerencia conservadas se vuelven a asociar al control de cada máquina. Verificación local con `node scripts/verify-delivery-unit-approval.mjs`.
