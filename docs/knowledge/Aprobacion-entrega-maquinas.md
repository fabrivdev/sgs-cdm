# Aprobación de entrega de máquinas

En **Entregas → Aprobaciones**, la vista inicial **Todas** presenta una fila por unidad de las NP visibles para la cuenta. Disponibilidad distingue stock físico, tránsito, arribo, falta de stock, anulación y entrega registrada. La secuencia se registra por NP y verifica todas sus unidades. Si una unidad pendiente pierde disponibilidad, la bandeja bloquea el avance. Las ventas históricas concluidas permanecen fuera del inicio automático de aprobaciones.

El acceso se concede en Administración mediante `entregas.aprobaciones`, independiente del módulo Parque. Los responsables ven las NP en las que participan. Quien también tiene acceso a [[04-Parque-y-operaciones|Parque → Operaciones]] puede pasar de una ficha a la otra mediante el enlace de la NP.

- Comercial propone la fecha. SIG toma el nombre de la NP y lo concilia con una cuenta activa de Entregas. Cuando la NP carece de nombre comercial, se usa su creador si tiene una cuenta identificable. Un nombre ambiguo requiere intervención del administrador.
- Administración revisa los documentos. Por defecto, la etapa está a cargo de administradores con acceso a Entregas. Puede asignarse una excepción por NP.
- Servicios está a cargo de Juliana Beck. Para confirmar que la máquina está lista, todas las unidades deben tener chasis, las OS importadas de esos chasis deben estar cerradas o anuladas y los pendientes de entrega de la NP deben estar resueltos, incluidos los de Repuestos. La ficha muestra los bloqueos.
- Diego Barreiro autoriza la entrega. El servidor vuelve a verificar los requisitos de Servicios. Si cambian las unidades, las OS o los pendientes, se recalcula la vigencia de la autorización.

Un administrador puede avanzar por la etapa vigente, devolver el trámite a una etapa, corregir la fecha o cambiar un responsable por excepción. Cada intervención administrativa fuera de su etapa asignada requiere motivo. La autorización no equivale a confirmar el despacho de la máquina.

**Entrega física** guarda la fecha real por unidad y, si corresponde, el mes de facturación previsto. Gerencia puede registrar una entrega autorizada. El administrador puede ingresar una entrega anterior con motivo y corregir el registro con auditoría. El dato no genera facturas, movimientos de Stock o altas en Parque. Facturación muestra evidencia TOTVS por chasis posterior a la NP o un documento de venta enlazado a la unidad. Una fecha prevista no es evidencia de factura.

La migración conserva las aprobaciones anteriores por unidad en sus tablas de origen y traspasa los controles compatibles cuando todas las unidades activas comparten fecha y hay evidencia suficiente. El circuito actual utiliza las migraciones de aprobaciones, bandeja y secuencia en orden. Se comprobó localmente el ingreso automático, la separación de permisos, el bloqueo por pendientes y OS, la aprobación final y la devolución.
