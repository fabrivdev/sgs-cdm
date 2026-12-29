# Aprobación de entrega de máquinas

**Entregas → Aprobaciones** muestra una fila por máquina y un indicador de cinco controles. Cada control tiene su propio estado. El panel de detalle es lateral en escritorio y se abre desde abajo en el teléfono. Los responsables aparecen en mayúsculas dentro del detalle. El menú de tres puntos contiene Ajustes, Máquinas de la NP y el enlace a la Nota de pedido para quienes tienen permiso de Parque → Operaciones. La barra combina vista, disponibilidad, marca, control pendiente y fecha prevista. Los filtros se aplican antes de paginar. Los vencimientos y los próximos siete días usan la fecha local de Paraguay.

En el teléfono, las tarjetas tienen la misma altura. Cada una reúne el modelo en una línea, la NP, el cliente, el estado y los cinco segmentos de avance. El indicador de pendientes aparece cuando hay una tarea, un vínculo o un error de consulta. El detalle mantiene el modelo completo, los estados y la fecha prevista en el encabezado. Cada control editable abre una vista de trabajo con regreso a los controles y el botón de confirmación visible al desplazarse.

- **Entrega.** Un administrador de SIG con acceso a Entregas registra la fecha prevista.
- **Financiero.** Blanca Silva es la responsable habitual, identificada por su correo de inicio de sesión y el permiso **Entregas → Aprobaciones**. Puede aprobar mientras la máquina está en tránsito. Los administradores pueden actuar con motivo y reasignar el control. Si la cuenta habitual no está habilitada, Administración puede aprobar.
- **Posventa.** Juliana Beck confirma que la máquina está lista cuando esté disponible y se hayan resuelto sus OS y los pendientes asociados a esa unidad. Financiero puede seguir pendiente.
- **Operación.** Diego Barreiro autoriza cuando hay fecha, revisión financiera y preparación confirmadas para esa máquina. SIG comprueba la disponibilidad y que los controles de Posventa sigan vigentes.
- **Logística.** Ángela Knorst confirma el envío con un botón después de la autorización. Para una entrega anterior, un administrador puede completar Logística en **Regularizar entrega anterior** con la fecha real de envío y su respaldo. Queda marcado como **Regularizado** y cuenta en el avance de cinco controles. Mientras falte ese dato, la ficha indica **Sin registro**.

Financiero registra los tramos de contado, financiación bancaria y crédito directo. Deben sumar el importe de la máquina en la nota de pedido. El contado deja la referencia de transferencia o cheque, o la fecha de cobro. Para la financiación bancaria se registra si el pago se recibió o sigue pendiente. Ese importe cuenta como contado. El crédito directo exige aprobación de Riesgos, contrato y pagaré firmados. La persona responsable confirma la revisión y el historial conserva los datos registrados. Si se factura después de entregar, el mes previsto queda en la ficha y se propone al registrar la entrega física.

Al agregar una modalidad, se propone el importe pendiente de asignar. Cada tramo muestra su importe y estado, y se edita de a uno. El total y la diferencia figuran encima de los tramos.

La casilla **Pendientes**, junto a Chasis, muestra los pendientes abiertos de esa máquina por tipo y resalta los vencidos. Cada pendiente nuevo se vincula a una máquina de la NP. Si la NP tiene una sola unidad activa, SIG la propone. En la ficha de la NP, cada pendiente identifica la máquina y muestra la próxima acción, el responsable, el vencimiento y el semáforo.

La migración vincula automáticamente los pendientes anteriores cuando la NP tenía una única máquina y esa unidad sigue activa. Si hay más de una máquina, el pendiente queda visible como **Sin máquina asignada** en la NP. En ese caso, Operaciones elige la máquina al editar el pendiente. La bandeja y el bloqueo de Servicios aplican el pendiente a la unidad una vez asociada.

Los ajustes de administrador permiten reabrir un control con motivo. Al reabrirlo se invalida la autorización y se conservan los demás controles. El panel muestra el avance y una fila por control. El botón **Agregar observación** abre el formulario del historial con el control seleccionado. Las observaciones y menciones quedan en el historial de la máquina. El selector de menciones incluye cuentas activas de SIG.

Al asignar un pendiente a una cuenta activa de SIG, la campana muestra el aviso al responsable. Si su cuenta carece del permiso de Operaciones, el aviso abre **Mis pendientes de entrega** con su tarea. La reasignación retira el aviso anterior y notifica al nuevo responsable.

Ángela Knorst puede consultar la bandeja completa desde que tiene acceso a **Entregas → Aprobaciones**. La migración recupera los avisos de pendientes abiertos asignados a cuentas activas que aún carecen de un aviso vigente.

Para coordinar una retoma, editá el pendiente de la máquina receptora y elegí **Pedido de origen de la retoma**. Seleccioná la unidad del otro pedido por NP, cliente, modelo o chasis y guardá el vínculo. Ángela recibe un aviso con ambos pedidos cuando el origen tiene fecha prevista, Documentación aprobada o autorización final. Los cambios de esos controles actualizan el aviso. Resolver el pendiente exige la autorización de entrega de la unidad de origen.

La columna **Pendientes** muestra un ícono de cadena si un pendiente abierto de esa máquina tiene una retoma vinculada. Al abrirlo, se puede ir a la aprobación de la máquina de origen desde la lista de pedidos vinculados visibles para la cuenta.

La autorización genera un aviso en la campana de Ángela Knorst para que marque **Enviado**. Puede registrar el despacho desde ese aviso. SIG verifica que la autorización siga vigente y guarda el envío por unidad. La autorización solo se confirma si se reconoce una cuenta activa única de Ángela. Para unidades ya autorizadas y sin evidencia de entrega o facturación, la migración crea el aviso si encuentra esa cuenta.

El despacho, el registro de fecha física y la facturación se registran por unidad. Las facturas se adjuntan en **Parque → Operaciones**. Una máquina ya facturada aparece en **Por entregar** y puede completar los cinco controles hasta que se registra su entrega física. En Financiero se revisan los tramos del pago de una máquina ya facturada y se omite el mes previsto de facturación.

Las ventas identificadas como históricas con factura anterior al 17/12/2026 quedan fuera de la bandeja activa salvo que tengan entrega registrada. Si falta la fecha de una factura identificada como histórica, se usa la fecha de la NP. Se pueden abrir esas fichas por unidad para regularizar una entrega anterior. Una entrega registrada ya no muestra el aviso de despacho pendiente. La migración `20261223150000_keep_invoiced_machines_in_delivery_flow.sql` implementa la regla y permite que Operaciones use la entrega física registrada para el estado Entregado.

Si una NP histórica figura como **Facturada** o **Cerrada**, cada máquina que sigue pendiente conserva sus propios controles. La disponibilidad de esa unidad habilita el control de Servicios. La bandeja y el guardado comprueban la evidencia de facturación y el registro físico por unidad. Ver `20261222170000_fix_machine_delivery_partial_billing.sql`.

En una máquina con fecha física registrada, **Regularizar entrega anterior** permite a administradores cargar las fechas de los controles realizados fuera de SIG y su respaldo. Los controles registrados y los regularizados cuentan en el progreso de la bandeja. El historial conserva la fecha del control y la cuenta y fecha del registro. La regularización es por unidad y no genera autorización operativa, aviso de despacho ni cambios de factura.

Verificación local con `node scripts/verify-delivery-unit-approval.mjs` y pruebas de la bandeja a 390 y 1440 píxeles.
