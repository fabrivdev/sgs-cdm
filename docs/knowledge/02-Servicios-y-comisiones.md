# Servicios y comisiones

## Informe

`/servicios/informe` reúne Servicios, Órdenes, Atención, Oportunidades y Clientes. Usa el acceso gerencial de Órdenes de servicio. La pestaña financiera requiere el permiso de Ventas de Servicios. Cobertura consulta el parque activo según los permisos de Parque y Repuestos.

El menú de tres puntos del informe permite imprimir en PDF la pestaña visible o todas las pestañas autorizadas en un solo documento. Mantiene el período y los filtros aplicados, espera los datos y abre el diálogo nativo de impresión. El PDF incluye tablas completas y repite sus encabezados en las páginas siguientes. La impresión reutiliza la infraestructura de Mercado.

Clientes cruza evidencia de servicio y compras netas positivas de repuestos para los titulares del parque activo, deduplicado por chasis. Requiere Parque Máquinas, Parque Clientes y Ventas de Repuestos. Usa CompactListTable con columnas ordenables, una sola línea por cliente incluso en teléfono, sin resumen al pie. El scroll vertical empieza después de 20 clientes completos. Estado y próximo paso tienen columnas propias. El semáforo muestra verde al registrar ambos rubros, ámbar para oportunidades de un solo rubro con menos de 90 días y rojo desde 90 días de la primera actividad del año. Sin actividad y sin cobertura verificable tienen símbolos grises diferentes. Los días de actividad y fechas de última compra o atención tienen columnas separadas. Días mide el tiempo entre rubros para clientes convertidos y la espera para oportunidades. La búsqueda por nombre, la sucursal del cliente y el estado actual usan la barra de filtros del informe. En pantallas angostas la búsqueda sigue visible y los selectores que no entran se consultan en Más filtros. El año y el corte son comunes al informe. Los importes del contrato de cobertura sirven para identificar compradores. Fuentes `CustomersTab.tsx`, `customerCrossSell.ts` y `unifiedCoverage.ts`.

Oportunidades usa la cobertura compartida y el parque activo actual. Continuidad del servicio compara al mismo corte los clientes con y sin servicio el año anterior. El flujo separa el primer servicio registrado, los recuperados con última atención anterior al año previo y los atendidos después del corte de ese año. Los porcentajes se calculan sobre cada grupo de origen. Usa propietarios con cobertura verificable en ambos cortes y el historial disponible por chasis del parque activo. La migración 20261202120000 agrega la consulta de última atención previa sin leer facturación. Si falla, el flujo conserva el total de atendidos sin clasificarlo como primer servicio o recuperado. La fuente reconoce la apertura histórica de OS cerradas cuando falta la fecha de cierre y las jornadas completadas admitidas por el contrato de cobertura.

Máquinas atendidas por tipo compara los chasis activos con cobertura verificable. Las OS de la cobertura compartida se consultan por su número para atribuir la atención a cada chasis en el período. La cuota divide máquinas atendidas por las máquinas del tipo. Las plataformas y cabezales, los implementos de suelo y los tipos personalizados del parque se muestran con su nombre. Los chasis con tipo ausente o contradictorio se agrupan en Sin tipo confirmado. Se excluyen chasis sin propietario inequívoco y clientes con cobertura incierta. Las compras no forman parte de este cálculo. El gráfico combinado compara los compradores acumulados de repuestos con los compradores acumulados sin servicio en el año al corte de cada mes. Enero es el primer corte del año. La línea de compradores sin servicio usa el eje derecho invertido para subir cuando baja la cantidad de clientes sin atención. Las barras de compradores usan el eje izquierdo. Desde febrero, las velas muestran el cambio neto frente al corte anterior, en verde si la línea sube y en rojo si baja. El detalle indica cuántos compradores seguían sin servicio y el cambio neto respecto al corte anterior. Oportunidad por sucursal muestra todos los clientes con máquinas activas, incluso si no compraron, y calcula el porcentaje sin servicio solo sobre los compradores del parque con cobertura verificable. Se excluyen chasis sin propietario inequívoco y se deduplican las unidades por chasis. Los paneles se ajustan al contenido y muestran solo el título, sin subtítulos, scroll interno, enlaces ni acciones. La sección usa los permisos de Parque y Ventas de Repuestos. Fuentes `OpportunitiesTab.tsx`, `OpportunityCharts.tsx`, `opportunities.ts` y `unifiedCoverage.ts`.
Órdenes consulta las OS importadas con el permiso de la sección. Aperturas y cierres usan sus fechas respectivas. Los pendientes al corte incluyen órdenes abiertas y órdenes con un cierre registrado posterior al corte. La matriz agrupa cierres por sucursal y días desde la apertura e incluye las seis sucursales. El porcentaje de cierre usa el grupo de aperturas del período con cierre registrado hasta el corte, sobre las aperturas sin anular ni cancelar. Mediana y percentil 90 usan pares de fechas válidos.

La sucursal toma el trabajo vinculado, la información de la orden y su número calificado. En el campo histórico «Cod. Sucursal» de Dolphin, los originales contrastados identifican 2 Katuete, 4 Misiones, 5 Loma Plata y 7 Santa Rosa. «Central» puede corresponder a distintas sedes y necesita otra evidencia. Sucursal y marca filtran todos los paneles.

Los primeros tramos de cierre son de 0 a 15 y de 16 a 30 días calendario. Seleccionar un tramo de una sucursal, una familia de retorno o un cliente cambia los dos gráficos de horas. En una familia se suman únicamente las OS de retorno cerradas al corte y se agrupan por mes de apertura del retorno. La leyenda de la torta filtra la evolución mensual por tipo de tiempo.

Las horas se toman de OS cerradas con fecha. La torta usa horas positivas por tipo de tiempo. La reincidencia por familia cuenta chasis únicos desde su primer cierre seleccionado, con 90 días hasta la última actividad observada al corte. Una apertura posterior del mismo chasis puede registrarse en otra sucursal. Se excluyen anulaciones, preentregas y entregas identificadas. Se muestran hasta siete familias por cantidad de máquinas que volvieron, con el tamaño de la base. La concentración compara las cuotas de horas y de máquinas en un mismo eje para los ocho clientes externos con más horas. La fila «Otros» agrupa a los clientes restantes con los mismos denominadores. El último cierre atribuible identifica al cliente de cada máquina, con exclusión ante un empate entre clientes.

Los acumulados comparan los mismos meses. La facturación usa las RPC de Ventas y el trabajo interno anterior a julio de 2026 se suma al total como valorización de OS cerradas. La garantía valorizada figura aparte. Las horas de OS se agrupan por apertura y se desglosan con los totales importados por tipo cuando existen. Máquinas y clientes se cuentan una vez por acumulado. Clientes nuevos son los atendidos sin OS cerrada en el año anterior disponible. La cobertura mantiene el denominador de clientes con máquinas activas y aplica la unión de servicio y repuestos cuando ambos rubros están autorizados.

El filtro abre el mes en curso con el día local de corte. Si el mes es parcial, Ventas y OS de los años anteriores se recortan al mismo día. La participación de Cliente se presenta al final y divide su facturación por el facturado más el interno valorizado. Evolución anual comparte panel con los responsables principales únicos de OS con horas, con abreviaturas unificadas solamente cuando hay una coincidencia completa e inequívoca. La variación del gráfico se omite cuando las barras tienen distinta cobertura de valorización.

AGR (Agregar repuestos) y AGS (Agregar servicios) se reconocen como Agrega al costo en importación, OS y Ventas. En Comisiones se transforman a Garantia antes de construir las claves estables de jornada y agrupar bloques, para conservar la identidad y el tratamiento previo. No se modifica la valorización de máquinas.

La columna tipo_tiempo de facturacion histórica es opcional. El SQL comprueba su existencia antes de ampliar su restricción. Validado en PostgreSQL aislado con y sin esa columna, incluida una segunda ejecución.

`20261119120000_add_machine_cost_time_type.sql` amplía los tipos financieros, actualiza el normalizador y corrige OS de tipo único acreditadas por TIPTEM original y sus líneas de facturación vinculadas. Las OS mixtas requieren reimportar el XML de OS y facturas para recuperar la clasificación por línea. El SQL no cambia jornadas ni liquidaciones.

## Puesta a punto

El listado muestra el badge de marca compartido, casillas centradas y la situación del chasis. La migración `20261116220000_machine_check_chassis_status.sql` prioriza Parque activo, después un pedido vigente y después saldo positivo de stock. Sin evidencia o con conflicto queda sin situación.

La sección conserva su ruta y permiso. Permite buscar por chasis, modelo u OS y combinar marca, etapa y estado de la misma etapa. Más filtros incluye situación del equipo y rango de arribo. `20261116210000_rename_machine_checks.sql` actualiza el nombre en Administración.

La OS se escribe en un solo campo, con ejemplo `01-00000034`. Se valida el número completo contra las órdenes del mismo chasis antes de guardar. Las casillas sin evidencia de finalización quedan vacías y el detalle identifica los equipos históricos de solo consulta.

La lista usa el contenedor y los encabezados compartidos. El chasis o su casilla abre una ficha con las tres etapas siempre visibles. Cada etapa tiene una casilla y se guarda de forma independiente. Marcar guarda la situación Finalizado si no había otra situación. Desmarcar quita fecha de finalización y situación al guardar, conservando el vínculo con la OS y la comunicación a fábrica. El filtro Etapa pendiente muestra equipos habilitados que todavía no registraron su finalización o situación. La búsqueda de OS filtra por número dentro de las órdenes del mismo chasis. La migración `20261116200000_machine_check_conflicts.sql` muestra los chasis por conciliar y las filas históricas repetidas, manteniendo la validación original de edición.

La sección `servicios.controles_maquinas` reúne recibimiento, preentrega y entrega técnica de CLAAS y HORSCH. Consulta por permiso de sección y edición para Jefatura, Administración y Gerencia. Las unidades se habilitan por ATA vigente o confirmación física de Importaciones, con chasis único y sin cancelación. Una etapa admite guardado sin OS. Las OS elegibles se buscan por chasis exacto normalizado y los técnicos provienen de jornadas vigentes. El histórico HORSCH se carga por separado y no sobrescribe controles operativos. El chasis histórico repetido conserva ambas filas originales y no se proyecta automáticamente.

Fuentes: `MachineChecks.tsx` y `20261116190000_service_machine_checks.sql`. El despliegue y la aplicación de SQL están pendientes de verificación en Cloud.

La semántica de servicios_cantidad para eficiencia sigue pendiente de verificar. Consultar [[26-Ordenes-servicio-y-productividad]] antes de llamarlo horas trabajadas acreditadas; horas OS, horas-persona y horas cobradas no se intercambian.

La sección activa de Órdenes de servicio reúne Órdenes, Productividad y Cumplimiento; ver [[26-Ordenes-servicio-y-productividad]] para sus fuentes, cálculos, incidencias y límites. Esta vista operativa no reemplaza la población financiera de Ventas ni los estados de validación/liquidación de Comisiones.

Para revisar con TI las anomalías de extracción del sistema nuevo, reparaciones puntuales y ajustes que deben sobrevivir a reimportaciones, ver [[31-Calidad-XML-sistema-nuevo-reunion-TI]].

## Conceptos que no deben confundirse

Una OS identifica una orden; un trabajo puede agrupar actividad; una jornada registra participación operativa de un técnico. Horas OS y horas-persona no son intercambiables. La fecha de apertura, la fecha del trabajo y la fecha de factura responden preguntas distintas.

Cantidad de MO en el detalle de Ventas: usar el campo operativo `ordenes_servicio_importadas.servicios_cantidad` (bloques de trabajo deduplicados), no el 1 de la línea de factura ni sumar participantes. Cantidad de Km: `km_cantidad`. Son referencias de la OS completa que pueden repetirse por línea; no reemplazan horas-persona, reparto técnico ni desglose por tiempo. Fuente: `docs/ventas-servicios-busqueda.md` y migración `20260917160000_service_invoice_line_operational_quantity.sql`, de aplicación manual.

Ventas de Servicios representa facturación emitida en el período, aunque el trabajo sea de un mes anterior. Medir lo efectivamente trabajado en el mes es otra perspectiva, no un cambio de fecha silencioso en Ventas.

## Tipos de tiempo

Cliente, Garantía e Interno pueden coexistir en una OS. No reducir una OS mixta al primer tipo encontrado. `No informado` representa falta de evidencia, no un nuevo tipo de tiempo comercial.

Las correcciones manuales de Comisiones deben conservarse por identidad estable y participar en las fuentes de Ventas que las utilizan; no depender únicamente del ID de una fila reimportada.

Fuente: migración `20260825190000_persist_commission_time_type_overrides_by_identity.sql`, `docs/ventas-servicios-busqueda.md`, `src/components/ventas/ServiciosTecnicos.tsx`.

## Participación y pago

Interacción del 18/09: Comisiones permite ordenar Resumen, OS y Liquidaciones, conservando población y selecciones liquidables. En el panel de una OS, Fecha ordena grupos de días y los otros encabezados ordenan jornadas dentro de cada día; Excel sigue ese orden, sin deduplicar jornadas ni convertir horas-persona en horas-reloj. Buscar/filtrar en ese panel solo afecta tabla y descarga; no altera las filas de pago, correcciones manuales ni KPIs de la OS. Mantener subtotales operativos deduplicados por bloque mediante helpers originales. Fuente: `src/pages/Comisiones.tsx`, `docs/tablas-orden-exportacion.md`; validación local, no liquidaciones reales.

La atribución de MO no debe duplicar la MO completa por cada participante. En la última definición localizada de `ventas_servicios_tecnicos_v1`, el reparto es por OS y tipo de tiempo:

`MO técnico = MO facturada de esa OS/tipo × horas computables del técnico / horas computables de todos los participantes de esa OS/tipo`.

Horas computables: priorizar `horas_validas`, luego `horas_calculadas`, luego `horas_reportadas`; mínimo cero. Incluir jornadas vigentes, no INVALIDA, con nombre de técnico; atribuir únicamente participación positiva. Priorizar `tipo_tiempo` corregido sobre `tipo_tiempo_importado`. Si no hay participación compatible, conservar MO como `Sin técnico atribuido`, no repartirla arbitrariamente.

La selección empieza por las OS facturadas en el período. Las jornadas asociadas NO se recortan por fecha de trabajo en esa RPC: pueden ser de julio si la OS se facturó en agosto. Esto explica por qué esas horas no equivalen a “trabajado en agosto”. La suma atribuida más el importe sin atribuir debe conciliar con la MO facturada seleccionada.

Fuente SQL comprobada localmente: `supabase/migrations/20260915100000_unify_service_sales_identity_and_search.sql`, función `ventas_servicios_tecnicos_v1`. Confirmar definición aplicada para afirmar lo mismo de producción.

Las jornadas vigentes, la validación y las liquidaciones son estados separados. Una OS reemplazada/anulada requiere exclusión persistente y trazabilidad para no reaparecer al importar ni producir doble pago. Conservar auditoría y no borrar una liquidación pagada sin un proceso autorizado.

## Nómina, acceso y presentación de técnicos

Registrar un operativo sin correo/contraseña crea un perfil activo sin cuenta; no genera roles ni permisos. La definición consolidada `servicios_es_tecnico_activo` acepta perfiles sin cuenta, pero exige Operativo y módulo Servicios cuando tienen cuenta, además de excluir inactivos, pasantes y niveles administrativos. `servicios_listar_tecnicos_activos` usa esa condición y valida acceso de quien consulta. El alta administrativa invalida la caché `servicios/tecnicos-activos`, cuya vigencia es de cinco minutos. Fuentes: `src/lib/admin-create-person.ts`, `src/pages/Admin.tsx`, `src/hooks/useServicioTecnicos.ts`, `20260821150000_consolidate_active_commission_technicians.sql`. Riesgo al asociar acceso posteriormente: ver [[07-Accesos-y-asistente]].

Ventas de Técnicos muestra nueve columnas y exporta las mismas: Técnico; Horas Cliente/Garantía/Interno; Total horas; MO Cliente/Garantía/Interno; MO total. No usar “asociada” ni columnas “sin clasificar”. `horas_otros`/`mo_otros` siguen en la respuesta y en sus totales originales: retirarlas visualmente no valida ni borra esos datos. Si hay valores pendientes de clasificación en filas filtradas, se muestra alerta. El filtro por nombre solo recorta presentación/exportación; no redistribuye MO ni recorta jornadas por mes trabajado. Fuente: `src/components/ventas/ServiciosTecnicos.tsx` y sus pruebas; implementación local, no validación productiva.

## Historial de máquina

Historial completo por chasis en una sola lista, sin pestañas: cada tipo de tiempo con evidencia en `totales_por_tipo` ocupa una fila de Servicio y cada repuesto facturado conserva su propia fila e ID financiero. Kilometraje y Terceros aparecen como ítems independientes solo cuando la fuente trae cantidad o importe real. Órdenes antiguas sin factura vinculada siguen visibles; la ausencia de vínculo no prueba que nunca se facturó. No inventar asociaciones por coincidencia de importe, cliente o fechas próximas. En el tramo legado, una OS sin tipo cuyo cliente informado sea externo se clasifica como `Cliente`; CAMPOS DEL MAÑANA, nombres ausentes y valores explícitos no reconocidos quedan `Por confirmar`. Es una clasificación de reporte y no modifica OS ni jornadas.

Fuente: `MachineHistorySheet.tsx`, RPC `ventas_servicios_historial`, `docs/pendientes-postventa.md`.

En el historial de máquina, las líneas cuyo importe conocido es cero se omiten. Si el importe es desconocido, se conserva la actividad solo cuando tiene cantidad real. Kilometraje usa el tipo de tiempo de la OS o su desglose, no “Kilometraje” como tipo; la descripción ya identifica el ítem.

## Listas compactas y alcance de exportación

Paso visual del 18/09: Planificador, OS vinculadas de Trabajos y los dos historiales de máquina comparten una tabla adaptable, una línea y ejes de texto/cantidad/importe. Secundarios en ficha por clic/teclado; acciones únicas `Más filtros → ⋮`. Planificador mantiene ID por jornada, aun el mismo servicio/día, cuadrilla propia y continuidad; exportador especializado de 28 campos y matriz semanal sin cambios de fórmulas. Fecha conserva texto ISO y consultas existentes: no afirmar que exporta más datos que los recibidos ni que elimina límites del servidor. Lecturas requeridas fallidas muestran error/reintento y bloquean exportación. OS vinculadas agrega factura, chasis y responsable al Excel; sus indicadores monetarios originales permanecen al retirar el subtotal duplicado de tabla.

Historial muestra horas-reloj, Km y cantidades numéricas. Una OS Cliente/Garantía/Interno se expande en filas por tipo únicamente desde el desglose real; cuando `totales_por_tipo` trae `valor_servicio`, se muestra el importe exacto de esa fila. Kilometraje hereda ese tipo de tiempo y se desglosa por tipo cuando la fuente lo permite; no usar “Kilometraje” como sustituto de Cliente/Garantía/Interno. Para una OS de un solo tipo puede usarse el total de MO de la OS; un total legado mixto queda `Sin desglose`, sin duplicarlo ni repartirlo. Si el importe de un movimiento es conocido y vale cero, no mostrar la línea aunque tenga cantidad; si el importe falta, conservarla únicamente con cantidad real. Facturas se presentan sin guiones ni espacios, conservando ceros iniciales y repeticiones en pantalla/Excel. Cada repuesto no excluido mantiene factura, códigos, cantidad, NC y centavos aunque se repitan factura u OS. Filtros del historial: movimiento, tipo de tiempo, estado, presencia de factura, fechas y búsqueda; no cambian la fuente. La carga requiere OS y repuestos: un fallo bloquea la lista y el Excel para no presentar un historial parcial. Encabezados breves, importe con `$` y dos decimales y archivo `.xlsx` único; otros formatos/monedas de la app no se convierten. No cambia exclusiones, validación, liquidaciones ni permisos. La RPC debe devolver los cuatro importes y completar como Cliente el legado con evidencia de facturación, salvo CAMPOS DEL MAÑANA; requiere `20260921130000_complete_machine_history_ledger.sql` y `20260921150000_refine_machine_history_time_type.sql`. La validación local no prueba producción. Fuentes: `src/components/lists/ServiceLists.test.tsx`, `MachineHistorySheet.test.tsx`, [[24-Condiciones-visuales-ventas]].

## Excel del detalle de Servicios: máquina (03/11/2026)

Implementación en `ServiciosDetalleOS.tsx`: la descarga `ventas-servicios-detalle-*.xlsx` agrega al final Marca y Modelo de la máquina (M/N), conservando las doce columnas anteriores y la misma población filtrada/ordenada. No modifica la tabla ni el cálculo financiero.

`serviceDetailMachines.ts` consulta al descargar la RPC existente `ventas_servicios_maquinas_identidad`, restringida por lotes de hasta cien chasis únicos normalizados. Usa `marca_parque` y `modelo_tipo`, cuya resolución canónica proviene de parque/stock, nunca de la marca o modelo del repuesto facturado. Ausencias y ambigüedades canónicas quedan vacías. Mapea sobre las filas originales sin multiplicarlas; errores bloquean el archivo mediante el manejo de exportación existente. No requiere SQL nuevo ni cambios de permisos/RLS.

Validación local con fixtures y serialización XLSX; no acredita sesión ni datos de producción. Integración a main autorizada por el usuario; publicación Lovable reservada al usuario.

Comprobaciones de este cambio: 34 pruebas focalizadas correctas (Detalle, identidad de máquina, exportador, tabla móvil y registro de acciones), TypeScript, ESLint de los cuatro archivos TypeScript modificados y build correctos. XLSX serializado y releído con fixtures: encabezados/celdas M/N, ausencias sin borrar filas, filtro automático, factura textual con ceros iniciales, fechas e importes numéricos/formateados. Sin descarga validada en sesión real. Build con avisos de Browserslist antiguo y paquetes grandes.
