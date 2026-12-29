import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const id = n => "00000000-0000-0000-0000-" + String(n).padStart(12, "0");
const admin = id(1), seller = id(2), service = id(3), manager = id(4), mentioned = id(5), logistics = id(6), outsider = id(7);
const ready = id(101), transit = id(102), historical = id(103), ambiguous = id(104), ambiguousSibling = id(105);
const as = user => db.query("SELECT set_config('test.user_id',$1,false)", [user]);
const rows = async (sql, params) => (await db.query(sql, params)).rows;
const stage = async unit => (await rows("SELECT public.maquinaria_ver_aprobacion_maquina($1) AS status", [unit]))[0].status;
const save = async (unit, action, data = {}) => {
  const current = await stage(unit);
  return (await rows("SELECT public.maquinaria_guardar_aprobacion_maquina($1,$2,$3,$4) AS status",
    [unit, action, current.version, JSON.stringify(data)]))[0].status;
};

try {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE TABLE public.modulos(id text PRIMARY KEY,nombre text,activo boolean);
    CREATE TABLE public.app_secciones(id text PRIMARY KEY,modulo_id text,nombre text,orden integer,activo boolean);
    CREATE TYPE public.app_role AS ENUM ('admin','superadmin','jefatura','gerencia');
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$SELECT nullif(current_setting('test.user_id',true),'')::uuid$$;
    CREATE FUNCTION public.has_section_access(uuid,text) RETURNS boolean LANGUAGE sql STABLE AS
      $$SELECT EXISTS (SELECT 1 FROM auth.users u WHERE u.id=$1 AND u.id NOT IN ('${logistics}','${outsider}'))$$;
    CREATE FUNCTION public.has_module_access(uuid,text) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT true$$;
    CREATE FUNCTION public.has_role(uuid,public.app_role) RETURNS boolean LANGUAGE sql STABLE AS
      $$SELECT $1='${admin}' AND $2='admin'$$;
    CREATE FUNCTION public.normalizar_chasis_notificacion(text) RETURNS text LANGUAGE sql IMMUTABLE AS
      $$SELECT nullif(regexp_replace(upper($1),'[^A-Z0-9]','','g'),'')$$;
    CREATE FUNCTION public.extraer_chasis_venta_maquina(text,jsonb,text) RETURNS text LANGUAGE sql IMMUTABLE AS
      $$SELECT $2->>'chasis'$$;
    CREATE TABLE public.profiles(id uuid PRIMARY KEY,auth_user_id uuid,nombre text,sucursal text,activo boolean);
    CREATE TABLE public.maquinaria_operaciones(id uuid PRIMARY KEY,np_numero text,cliente_nombre text,np_fecha date,
      comercial text,creado_por uuid,estado text);
    CREATE TABLE public.maquinaria_operacion_lineas(id uuid PRIMARY KEY,operacion_id uuid,modelo text,producto text,datos_extraidos jsonb,marca_nombre text,marca text);
    CREATE TABLE public.maquinaria_unidades_operacion(id uuid PRIMARY KEY,linea_id uuid,numero_unidad integer,chasis text,estado text);
    CREATE TABLE public.maquinaria_documentos(id uuid PRIMARY KEY,operacion_id uuid,tipo text);
    CREATE TABLE public.maquinaria_facturas_venta_unidades(documento_id uuid,unidad_operacion_id uuid);
    CREATE TABLE public.maquinaria_pendientes_entrega(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),operacion_id uuid,pendiente text,tipo text,estado text,resuelto_en timestamptz,vencimiento date, responsable_id uuid, proxima_accion text, llegada_prevista date, fecha_necesaria date, referencia text, creado_por uuid, actualizado_en timestamptz DEFAULT now());
    CREATE TABLE public.maquinaria_pendientes_entrega_historial(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,pendiente_id uuid,actor_nombre text,cambio jsonb,fecha timestamptz DEFAULT now());
    CREATE FUNCTION public.maquinaria_puede_gestionar_flujo() RETURNS boolean LANGUAGE sql STABLE AS $$SELECT true$$;
    CREATE TABLE public.ordenes_servicio_importadas(nro_chasis text,os_numero text,situacion_os text,fecha_cierre_os date);
    CREATE TABLE public.parque_stock_maquinas(chasis text,saldo_actual integer,unidad_operacion_id uuid,importado_en timestamptz);
    CREATE TABLE public.maquinaria_importacion_unidades(unidad_id uuid,activa boolean,ata date,estado_fuente text,chasis text,actualizado_en timestamptz);
    CREATE TABLE public.maquinaria_importacion_lineas(unidad_id uuid,operacion_id uuid,factura_venta text);
    CREATE TABLE public.facturacion_lineas_importadas(cantidad numeric,total_venta numeric,raw_data jsonb,grupo_normalizado text,
      cod_mercaderia text,mercaderia text,observacion text,subgrupo_original text,fecha_factura date);
    CREATE VIEW public.maquinaria_bandeja_operaciones_v2 AS SELECT id AS unidad_id, estado AS estado_disponibilidad FROM public.maquinaria_unidades_operacion;
    CREATE FUNCTION public.maquinaria_unidades_facturadas_confirmadas(uuid[]) RETURNS TABLE(unidad_id uuid) LANGUAGE sql AS $$SELECT unnest($1)$$;
  `);
  const dependencySql = await readFile(new URL("../supabase/migrations/20261215130000_machine_delivery_task_dependencies.sql",import.meta.url),"utf8");
  await db.exec("BEGIN; "+dependencySql.slice(dependencySql.indexOf("CREATE TABLE public.maquinaria_dependencias_entrega")));
  for (const name of [
    "20261217140000_machine_delivery_approvals.sql", "20261217150000_machine_delivery_approval_inbox.sql",
    "20261217160000_machine_delivery_order_sequence.sql", "20261217170000_machine_delivery_physical_units.sql",
    "20261217180000_machine_delivery_hide_invoiced_inbox.sql", "20261218100000_machine_delivery_unit_approval_flow.sql",
    "20261218110000_machine_delivery_parallel_checks_dispatch.sql",
    "20261218120000_machine_delivery_inbox_filters.sql",
    "20261218130000_machine_delivery_pending_indicators.sql",
    "20261218140000_machine_delivery_assignment_alerts.sql",
  ]) await db.exec(await readFile(new URL("../supabase/migrations/" + name, import.meta.url), "utf8"));

  await db.exec(`
    INSERT INTO auth.users(id) VALUES ('${admin}'),('${seller}'),('${service}'),('${manager}'),('${mentioned}'),('${logistics}'),('${outsider}');
    INSERT INTO public.profiles VALUES
      ('${admin}',NULL,'Administrador',NULL,true),('${seller}',NULL,'Comercial',NULL,true),
      ('${service}',NULL,'Juliana Beck',NULL,true),('${manager}',NULL,'Diego Barreiro',NULL,true),
      ('${mentioned}',NULL,'Persona mencionada',NULL,true),
      ('${logistics}',NULL,'Ángela María Knorst',NULL,true),('${outsider}',NULL,'Otra persona',NULL,true);
    INSERT INTO public.maquinaria_operaciones VALUES
      ('${id(10)}','NP0010','Cliente A',current_date,'Comercial','${seller}','ABASTECIMIENTO'),
      ('${id(11)}','NP0011','Cliente B',current_date,'Comercial','${seller}','ABASTECIMIENTO');
    INSERT INTO public.maquinaria_operacion_lineas(id,operacion_id,modelo,producto,datos_extraidos) VALUES
      ('${id(20)}','${id(10)}','LEXION',NULL,'{}'),('${id(21)}','${id(10)}','CONVIO',NULL,'{}'),
      ('${id(22)}','${id(11)}','PRINCESA TOP',NULL,'{"historico_pedido":{"factura_numero":"001-001-0001234"}}'),
      ('${id(23)}','${id(11)}','OTRO MODELO',NULL,'{"historico_pedido":{"factura_numero":"001-001-0001111"}}');
    UPDATE public.maquinaria_operacion_lineas SET marca='CLAAS' WHERE modelo='LEXION';
    UPDATE public.maquinaria_operacion_lineas SET marca='OTROS',marca_nombre=' Horsch ' WHERE modelo='CONVIO';
    UPDATE public.maquinaria_operacion_lineas SET marca='STARA' WHERE modelo='PRINCESA TOP';
    INSERT INTO public.maquinaria_unidades_operacion VALUES
      ('${ready}','${id(20)}',1,'READY-01','DISPONIBLE'), ('${transit}','${id(21)}',1,'TRANSIT-01','EN_TRANSITO'),
      ('${historical}','${id(22)}',1,NULL,'DISPONIBLE'),
      ('${ambiguous}','${id(23)}',1,'MULTI-01','DISPONIBLE'), ('${ambiguousSibling}','${id(23)}',2,'MULTI-02','DISPONIBLE');
    INSERT INTO public.ordenes_servicio_importadas VALUES ('TRANSIT-01','OS-02','Abierta',NULL);
  `);

  const legacySingle = id(33), legacyMultiple = id(34);
  await db.query("INSERT INTO public.maquinaria_operaciones VALUES($1,'NP0099','Cliente único',current_date,'Comercial',NULL,'ABASTECIMIENTO')",[id(90)]);
  await db.query("INSERT INTO public.maquinaria_operacion_lineas(id,operacion_id,modelo) VALUES($1,$2,'AXION')",[id(91),id(90)]);
  await db.query("INSERT INTO public.maquinaria_unidades_operacion VALUES($1,$2,1,'AXION-01','DISPONIBLE')",[id(92),id(91)]);
  await db.query("INSERT INTO public.maquinaria_pendientes_entrega(id,operacion_id,pendiente,tipo,estado,vencimiento) VALUES ($1,$2,'Existente NP única','REPUESTOS','RESUELTO',current_date),($3,$4,'Pendiente sin asignar','SERVICIOS','SIN_INICIAR',current_date)",
    [legacySingle,id(90),legacyMultiple,id(10)]);
  await db.exec(await readFile(new URL("../supabase/migrations/20261218150000_machine_delivery_tasks_by_unit.sql",import.meta.url),"utf8"));
  const legacy = await rows("SELECT id,unidad_id FROM public.maquinaria_pendientes_entrega ORDER BY id");
  assert.deepEqual(legacy,[{id:legacySingle,unidad_id:id(92)},{id:legacyMultiple,unidad_id:null}]);
  const inbox = (view = "vigentes") => rows("SELECT * FROM public.maquinaria_bandeja_entrega_unidades('', $1)", [view]);
  const filtered = (availability = null, check = null, date = null, offset = 0, limit = 21, brand = null) =>
    rows("SELECT * FROM public.maquinaria_bandeja_entrega_unidades('', 'vigentes', $1, $2, NULL, NULL, $3, $4, $5, $6)",
      [offset, limit, availability, check, date, brand]);
  await as(seller);
  await assert.rejects(save(ready, "comercial", { fecha: "2099-01-01" }), /Solo el responsable/);
  await as(admin);
  assert.equal((await inbox()).some(r => r.id === historical), false);
  assert.equal((await inbox("entregadas")).find(r => r.id === historical)?.facturada, true);
  assert.equal((await inbox()).find(r => r.id === ambiguous)?.facturada, false);
  await db.query("INSERT INTO public.maquinaria_importacion_lineas VALUES ($1,$2,'001-001-0005678')", [ambiguousSibling,id(11)]);
  assert.equal((await inbox("entregadas")).find(r => r.id === ambiguousSibling)?.facturada, true);
  assert.equal((await inbox()).find(r => r.id === ambiguous)?.facturada, false);
  await assert.rejects(save(historical, "comercial", { fecha: "2099-01-01" }), /entregada/);
  assert.equal((await inbox()).find(r => r.id === transit)?.controles.servicios, "bloqueado");
  assert.equal((await save(transit, "documentos")).controles.documentos, "listo");
  assert.equal((await stage(transit)).fecha, null);
  assert.deepEqual((await filtered("transito", "bloqueada", "sin_fecha", 0, 1)).map(r => r.id), [transit]);
  assert.deepEqual(await filtered("transito", "bloqueada", "sin_fecha", 1, 1), []);
  assert.deepEqual(await filtered("transito", "documentos"), []);
  assert.deepEqual((await filtered("transito","bloqueada","sin_fecha",0,1,"horsch")).map(r => r.id), [transit]);
  assert.deepEqual(await filtered("transito",null,null,0,1,"CLAAS"), []);
  assert.deepEqual((await rows("SELECT marca FROM public.maquinaria_marcas_bandeja_entregas($1)", [id(10)])).map(r => r.marca),
    ["CLAAS","HORSCH"]);
  await assert.rejects(save(transit, "servicios", { motivo: "Prueba" }), /no está disponible/);
  await assert.rejects(save(ready, "gerencia", { motivo: "Prueba" }), /requisitos pendientes/);
  assert.equal((await save(ready, "comercial", { fecha: "2099-01-01" })).etapa, "documentos");
  assert.deepEqual((await filtered("stock", "documentos", "con_fecha")).map(r => r.id), [ready]);
  assert.deepEqual(await filtered("stock", "documentos", "siete_dias"), []);
  const mentionable = await rows("SELECT * FROM public.maquinaria_menciones_aprobacion_maquina($1)", [ready]);
  assert.ok(mentionable.some(p => p.id === outsider));
  const comment = await save(ready, "comentario", { etapa: "servicios", motivo: "Revisado", menciones: [mentioned, outsider] });
  assert.deepEqual(comment.historial[0].menciones, ["Otra persona", "Persona mencionada"]);
  assert.equal(comment.etapa, "documentos");

  await as(mentioned);
  assert.deepEqual((await inbox()).map(r => r.id), [ready]);
  assert.deepEqual(await filtered("transito"), []);
  assert.deepEqual((await rows("SELECT marca FROM public.maquinaria_marcas_bandeja_entregas()")).map(r => r.marca), ["CLAAS"]);
  await assert.rejects(stage(transit), /Sin acceso/);
  await assert.rejects(save(ready, "servicios"), /Solo el responsable/);

  await db.exec(`INSERT INTO public.maquinaria_pendientes_entrega(id,operacion_id,pendiente,tipo,estado,resuelto_en,vencimiento,unidad_id) VALUES ('${id(30)}','${id(10)}','Falta pieza','REPUESTOS','PENDIENTE',NULL,current_date-2,'${ready}'),
    ('${id(31)}','${id(10)}','Cerrado','SERVICIOS','RESUELTO',now(),current_date,'${ready}'),
    ('${id(32)}','${id(11)}','Otro pedido','LOGISTICA','PENDIENTE',NULL,current_date,'${ambiguous}')`);
  const pendingSummary = units => rows("SELECT * FROM public.maquinaria_resumen_pendientes_maquina($1::uuid[])", [units]);
  await as(mentioned);
  assert.deepEqual(await pendingSummary([ready,transit,ambiguous]), [
    { unidad_id: ready, tipo: "REPUESTOS", cantidad: 1, vencidos: 1 },
  ]);
  await as(admin);
  assert.equal((await pendingSummary([ready,transit])).length, 1);
  assert.deepEqual(await pendingSummary([transit]), []);
  assert.deepEqual((await stage(transit)).control.pendientes, []);
  const planTask = unit => rows("SELECT public.maquinaria_guardar_pendiente_entrega_v3($1,NULL,'Instalar accesorio','Revisar',$2,current_date,NULL,NULL,NULL,'SIN_INICIAR',NULL,'SERVICIOS',NULL,$3) AS id",[id(10),outsider,unit]);
  await assert.rejects(planTask(null), /Elegí la máquina/);
  await assert.rejects(planTask(ambiguous), /pertenecer a la nota/);
  const newTask = (await planTask(ready))[0].id;
  await as(outsider);
  assert.equal((await rows("SELECT unidad_id FROM public.maquinaria_listar_pendientes_entrega_v3(NULL,false,true) WHERE id=$1",[newTask]))[0].unidad_id,ready);
  await assert.rejects(rows("SELECT public.maquinaria_guardar_pendiente_entrega_v3($1,m.id,m.pendiente,m.proxima_accion,m.responsable_id,m.vencimiento,NULL,NULL,NULL,'EN_GESTION',m.actualizado_en,m.tipo,NULL,$3) FROM public.maquinaria_pendientes_entrega m WHERE m.id=$2",[id(10),newTask,transit]),/Solo Operaciones puede cambiar la máquina/);
  await as(service);
  await assert.rejects(save(ready, "servicios"), /pendientes de la NP/);
  await db.exec("UPDATE public.maquinaria_pendientes_entrega SET estado='RESUELTO',resuelto_en=now()");
  assert.deepEqual(await pendingSummary([ready,transit]), []);
  await db.exec("INSERT INTO public.ordenes_servicio_importadas VALUES ('READY-01','OS-01','Abierta',NULL)");
  await assert.rejects(save(ready, "servicios"), /OS de esta máquina/);
  await db.exec("UPDATE public.ordenes_servicio_importadas SET situacion_os='Cerrada' WHERE os_numero='OS-01'");
  const serviceFirst = await save(ready, "servicios");
  assert.equal(serviceFirst.controles.servicios, "listo");
  assert.equal(serviceFirst.controles.documentos, "pendiente");
  await as(admin);
  assert.equal((await save(ready, "documentos")).controles.servicios, "listo");
  const reopened = await save(ready, "devolver", { etapa: "documentos", motivo: "Prueba" });
  assert.equal(reopened.controles.documentos, "pendiente");
  assert.equal(reopened.controles.servicios, "listo");
  await save(ready, "documentos");

  await as(manager);
  assert.equal((await save(ready, "gerencia")).etapa, "autorizada");
  await assert.rejects(rows("SELECT public.maquinaria_marcar_entrega_enviada($1)", [ready]), /no está asignado/);
  assert.deepEqual(await rows("SELECT * FROM public.maquinaria_avisos_logistica_entrega()"), []);
  await as(logistics);
  assert.deepEqual((await rows("SELECT * FROM public.maquinaria_avisos_logistica_entrega()")).map(r=>r.unidad_id), [ready]);
  await rows("SELECT public.maquinaria_marcar_entrega_enviada($1)", [ready]);
  await rows("SELECT public.maquinaria_marcar_entrega_enviada($1)", [ready]);
  assert.deepEqual(await rows("SELECT * FROM public.maquinaria_avisos_logistica_entrega()"), []);
  await as(manager);
  assert.equal((await stage(ready)).historial.filter(h=>h.accion==="enviada").length, 1);
  assert.ok((await inbox()).find(r=>r.id===ready)?.enviado_en);
  const authorizedDetail = await rows("SELECT public.maquinaria_ver_entrega_fisica($1) AS info", [ready]);
  assert.equal(authorizedDetail[0].info.puede_registrar, true);
  await rows("SELECT public.maquinaria_guardar_entrega_fisica($1,(now() AT TIME ZONE 'America/Asuncion')::date,NULL,NULL,NULL)", [ready]);
  assert.equal((await inbox("entregadas")).find(r => r.id === ready)?.facturada, false);
  assert.equal((await inbox()).find(r => r.id === transit)?.stock, "transito");
  const assignedTask = id(40);
  const assignmentAlerts = () => rows("SELECT * FROM public.maquinaria_listar_avisos_asignacion_entrega()");
  await db.query(
    "INSERT INTO public.maquinaria_pendientes_entrega(id,operacion_id,pendiente,tipo,estado,vencimiento,responsable_id,proxima_accion,unidad_id) VALUES($1,$2,'Preparar retiro','LOGISTICA','SIN_INICIAR',current_date+15,$3,'Coordinar transporte',$4)",
    [assignedTask,id(10),outsider,ready],
  );
  await as(outsider);
  assert.equal((await rows("SELECT public.has_section_access(auth.uid(),'parque.operaciones') AS acceso"))[0].acceso,false);
  assert.deepEqual(await inbox(), []);
  assert.deepEqual((await assignmentAlerts()).map(alert=>alert.pendiente_id), [assignedTask]);
  const firstAlert = (await assignmentAlerts())[0];
  await as(seller);
  await rows("SELECT public.maquinaria_marcar_aviso_asignacion_entrega_visto($1)", [firstAlert.id]);
  assert.deepEqual(await assignmentAlerts(), []);
  await as(outsider);
  assert.equal((await assignmentAlerts())[0]?.id,firstAlert.id);
  await db.query("UPDATE public.maquinaria_pendientes_entrega SET proxima_accion='Confirmar hora',estado='EN_GESTION' WHERE id=$1",[assignedTask]);
  assert.equal((await assignmentAlerts())[0]?.id,firstAlert.id);
  await db.query("UPDATE public.maquinaria_pendientes_entrega SET responsable_id=$1 WHERE id=$2",[logistics,assignedTask]);
  assert.deepEqual(await assignmentAlerts(), []);
  assert.ok((await rows("SELECT retirado_en FROM public.maquinaria_avisos_asignacion_entrega WHERE id=$1",[firstAlert.id]))[0].retirado_en);
  await as(logistics);
  const nextAlert = (await assignmentAlerts())[0];
  assert.equal(nextAlert.pendiente_id,assignedTask);
  assert.notEqual(nextAlert.id,firstAlert.id);
  await rows("SELECT public.maquinaria_marcar_aviso_asignacion_entrega_visto($1)", [nextAlert.id]);
  assert.deepEqual(await assignmentAlerts(), []);
  await db.query("UPDATE public.maquinaria_pendientes_entrega SET estado='RESUELTO' WHERE id=$1",[assignedTask]);
  await db.query("UPDATE public.maquinaria_pendientes_entrega SET estado='EN_GESTION' WHERE id=$1",[assignedTask]);
  assert.notEqual((await assignmentAlerts())[0]?.id,nextAlert.id);
  await db.exec(await readFile(new URL("../supabase/migrations/20261218160000_machine_delivery_trade_in_alerts.sql",import.meta.url),"utf8"));
  const notices = ()=>rows("SELECT * FROM public.maquinaria_avisos_logistica_origen()");
  await as(admin);
  const oldVersion = (await rows("SELECT actualizado_en::text AS version FROM public.maquinaria_pendientes_entrega WHERE id=$1",[assignedTask]))[0].version;
  assert.deepEqual((await rows("SELECT id FROM public.maquinaria_buscar_entrega_origen($1,'Cliente único')",[id(10)])).map(r=>r.id),[id(92)]);
  await assert.rejects(rows("SELECT public.maquinaria_vincular_entrega_origen($1,$2,$3)",[assignedTask,transit,oldVersion]),/otro pedido activo/);
  await rows("SELECT public.maquinaria_vincular_entrega_origen($1,$2,$3)",[assignedTask,id(92),oldVersion]);
  await assert.rejects(rows("UPDATE public.maquinaria_pendientes_entrega SET estado='RESUELTO' WHERE id=$1",[assignedTask]),/Falta la autorización/);
  await save(id(92),"documentos");
  assert.deepEqual(await notices(),[]);
  await as(logistics);
  const firstOrigin = (await notices())[0];
  assert.equal(firstOrigin.destino_np,"NP0010");
  assert.equal(firstOrigin.origen_np,"NP0099");
  assert.ok(firstOrigin.hitos.documentos);
  await rows("SELECT public.maquinaria_marcar_aviso_logistica_origen($1,$2)",[assignedTask,JSON.stringify(firstOrigin.hitos)]);
  assert.deepEqual(await notices(),[]);
  await as(admin);
  await save(id(92),"comercial",{fecha:"2099-04-02"});
  await as(logistics);
  assert.equal((await notices())[0].hitos.fecha,"2099-04-02");
  await db.exec("CREATE OR REPLACE FUNCTION public.has_section_access(uuid,text) RETURNS boolean LANGUAGE sql STABLE AS 'SELECT true'");
  const logisticsRows=await inbox();
  assert.ok(logisticsRows.some(r=>r.id===transit));
  assert.equal((await stage(transit)).acciones.documentos,false);
  await db.exec(await readFile(new URL("../supabase/migrations/20261218170000_machine_delivery_origin_indicators.sql",import.meta.url),"utf8"));
  const origins = ()=>rows("SELECT unidad_id,origen_id,np FROM public.maquinaria_origenes_pendientes_maquina($1::uuid[])",[[ready,transit]]);
  assert.deepEqual(await origins(),[{unidad_id:ready,origen_id:id(92),np:"NP0099"}]);
  await as(outsider);
  assert.deepEqual(await origins(),[]);
  await db.exec(await readFile(new URL("../supabase/migrations/20261221120000_regularize_previous_machine_deliveries.sql",import.meta.url),"utf8"));
  const regularize = async (unit,dates) => (await rows(
    "SELECT public.maquinaria_regularizar_entrega_anterior($1,$2,$3) AS status",
    [unit,JSON.stringify(dates),"Acta revisada"],
  ))[0].status;
  await assert.rejects(regularize(historical,{ documentos:"2026-06-10" }),/Solo administradores/);
  await as(admin);
  await assert.rejects(regularize(historical,{ documentos:"2026-06-10" }),/Registrá primero/);
  await rows("SELECT public.maquinaria_guardar_entrega_fisica($1,DATE '2026-06-15',NULL,'Entrega histórica',NULL)",[historical]);
  assert.equal((await stage(historical)).regularizar_hasta,"2026-06-15");
  await assert.rejects(regularize(historical,{ documentos:"2026-06-10",servicios:"2026-06-16" }),/igual o anterior/);
  assert.deepEqual((await stage(historical)).regularizaciones,{});
  const partial = await regularize(historical,{ documentos:"2026-06-10",servicios:"2026-06-11" });
  assert.deepEqual(partial.controles,{ comercial:"pendiente",documentos:"listo",servicios:"listo",gerencia:"pendiente" });
  assert.equal(partial.historial[0].accion,"regularizacion");
  assert.equal(partial.historial.find(entry=>entry.etapa==="documentos").fecha_control,"2026-06-10");
  assert.equal(partial.historial[0].actor,"Administrador");
  assert.deepEqual((await inbox("entregadas")).find(row=>row.id===historical).controles,partial.controles);
  assert.deepEqual((await stage(ambiguousSibling)).regularizaciones,undefined);
  await assert.rejects(regularize(historical,{ documentos:"2026-06-11" }),/ya está completo/);
  const complete = await regularize(historical,{ comercial:"2026-06-12",gerencia:"2026-06-15" });
  assert.ok(Object.values(complete.controles).every(control=>control==="listo"));
  assert.equal((await rows("SELECT count(*)::int AS total FROM public.maquinaria_entrega_aprobacion_unidad WHERE unidad_id=$1",[historical]))[0].total,0);
  assert.equal((await rows("SELECT count(*)::int AS total FROM public.maquinaria_envios_entrega WHERE unidad_id=$1",[historical]))[0].total,0);
  await as(logistics);
  assert.equal((await stage(historical)).regularizar_hasta,null);
  assert.equal((await stage(historical)).controles.gerencia,"listo");
  assert.equal((await notices()).some(notice=>notice.hitos.unidad===historical),false);

  await db.exec(await readFile(new URL("../supabase/migrations/20261222170000_fix_machine_delivery_partial_billing.sql",import.meta.url),"utf8"));
  const partiallyBilledOrder = id(93), billedUnit = id(94), pendingUnit = id(95);
  await db.exec(`
    INSERT INTO public.maquinaria_operaciones VALUES
      ('${partiallyBilledOrder}','NP0930','Cliente histórico',current_date,'Comercial',NULL,'FACTURADA');
    INSERT INTO public.maquinaria_operacion_lineas(id,operacion_id,modelo,datos_extraidos) VALUES
      ('${id(96)}','${partiallyBilledOrder}','LEXION 7600','{"historico_pedido":{"factura_numero":"001-001-0005359"}}'),
      ('${id(97)}','${partiallyBilledOrder}','CONVIO 1230','{"historico_pedido":{"valor_factura":126000}}');
    INSERT INTO public.maquinaria_unidades_operacion VALUES
      ('${billedUnit}','${id(96)}',1,'LEXION-01','FACTURADA'),
      ('${pendingUnit}','${id(97)}',1,'CONVIO-01','DISPONIBLE');
  `);
  await as(admin);
  assert.equal((await inbox()).find(row=>row.id===billedUnit),undefined);
  assert.equal((await inbox("entregadas")).find(row=>row.id===billedUnit)?.facturada,true);
  assert.equal((await inbox("pendientes")).find(row=>row.id===pendingUnit)?.en_circuito,true);
  const pendingDetail = (await rows("SELECT public.maquinaria_ver_entrega_fisica($1) AS info",[pendingUnit]))[0].info;
  assert.equal(pendingDetail.controles.comercial,"pendiente");
  assert.equal(pendingDetail.facturada,false);
  assert.equal((await save(pendingUnit,"comercial",{fecha:"2099-05-01"})).controles.comercial,"listo");
  await assert.rejects(save(billedUnit,"comercial",{fecha:"2099-05-01"}),/entregada/);

  await db.query("UPDATE public.maquinaria_operaciones SET estado='CERRADA' WHERE id=$1",[partiallyBilledOrder]);
  assert.equal((await save(pendingUnit,"documentos")).controles.documentos,"listo");
  await as(service);
  assert.equal((await save(pendingUnit,"servicios")).controles.servicios,"listo");
  await as(manager);
  assert.equal((await save(pendingUnit,"gerencia")).etapa,"autorizada");
  await as(admin);
  await db.query("UPDATE public.maquinaria_unidades_operacion SET estado='CANCELADA' WHERE id=$1",[pendingUnit]);
  assert.equal((await inbox()).find(row=>row.id===pendingUnit),undefined);
  await assert.rejects(save(pendingUnit,"comercial",{fecha:"2099-05-02"}),/anulada/);

  await db.exec(await readFile(new URL("../supabase/migrations/20261222180000_assign_delivery_documentation_to_blanca.sql",import.meta.url),"utf8"));
  const coordinatorUser = id(8), coordinatorProfile = id(9);
  await db.query("INSERT INTO auth.users(id,email) VALUES($1,'BLANCA.SILVA@CDM.COM.PY')",[coordinatorUser]);
  await db.query("INSERT INTO public.profiles VALUES($1,$2,'Blanca Silva',NULL,true)",[coordinatorProfile,coordinatorUser]);
  await db.exec(`
    CREATE OR REPLACE FUNCTION public.has_section_access(uuid,text) RETURNS boolean LANGUAGE sql STABLE AS
      $$SELECT $1<>'${coordinatorUser}' OR $2='entregas.aprobaciones'$$;
  `);
  await as(coordinatorUser);
  assert.deepEqual((await stage(transit)).personas.documentos,{nombre:"Blanca Silva",mio:true});
  assert.equal((await stage(transit)).acciones.comercial,false);
  assert.ok((await inbox()).some(row=>row.id===id(92)));
  assert.equal((await stage(ambiguous)).acciones.documentos,true);
  assert.equal((await save(ambiguous,"documentos")).controles.documentos,"listo");
  await assert.rejects(save(ambiguous,"comercial",{fecha:"2099-05-01"}),/Solo el responsable/);
  await as(admin);
  const reassigned = await save(ambiguous,"responsable",{etapa:"documentos",cuenta:mentioned,motivo:"Reemplazo"});
  assert.equal(reassigned.personas.documentos.nombre,"Persona mencionada");
  await as(coordinatorUser);
  await assert.rejects(stage(ambiguous),/Sin acceso/);
  await db.query("UPDATE public.profiles SET activo=false WHERE id=$1",[coordinatorProfile]);
  await as(admin);
  assert.equal((await stage(transit)).personas.documentos.nombre,"Administración");

  await db.exec(`
    CREATE TABLE public.user_seccion_acceso(user_id uuid,seccion_id text,PRIMARY KEY(user_id,seccion_id));
    ALTER TABLE public.maquinaria_operacion_lineas
      ADD COLUMN valor_acordado_unitario numeric(16,2),ADD COLUMN moneda_acordada text NOT NULL DEFAULT 'USD';
    UPDATE public.profiles SET activo=true WHERE id='${coordinatorProfile}';
    UPDATE public.maquinaria_operacion_lineas SET valor_acordado_unitario=100 WHERE id='${id(97)}';
    UPDATE public.maquinaria_unidades_operacion SET estado='DISPONIBLE' WHERE id='${pendingUnit}';
  `);
  await db.exec(await readFile(new URL("../supabase/migrations/20261222190000_machine_delivery_documentation_checklist.sql",import.meta.url),"utf8"));
  await db.exec(await readFile(new URL("../supabase/migrations/20261223120000_simplify_delivery_bank_review.sql",import.meta.url),"utf8"));
  assert.deepEqual(await rows("SELECT * FROM public.user_seccion_acceso"),[{user_id:coordinatorUser,seccion_id:"entregas.aprobaciones"}]);
  assert.ok((await inbox("todas")).some(row=>row.id===historical && row.entregada_en));
  assert.equal((await inbox("todas")).some(row=>row.id===billedUnit),false);
  assert.equal((await inbox("entregadas")).some(row=>row.id===billedUnit),false);
  assert.ok((await inbox("todas")).some(row=>row.id===pendingUnit));
  await save(pendingUnit,"devolver",{etapa:"documentos",motivo:"Validar tramos"});
  await as(coordinatorUser);
  assert.equal((await stage(pendingUnit)).personas.documentos.nombre,"Blanca Silva");
  await assert.rejects(save(pendingUnit,"documentos"),/Completá y confirmá/);
  const cash={modalidad:"contado",importe:"25",momento:"antes_factura",cobro:"recibido",medio:"transferencia",referencia:"REC-01"};
  const bank={modalidad:"banco",importe:"35",desembolso:"pendiente"};
  const credit={modalidad:"credito",importe:"40",riesgos:true,contrato:true,pagare:true};
  const approve = (partes,mes_facturacion="2099-06")=>save(pendingUnit,"documentos",{documentacion:{revisado:true,partes,mes_facturacion}});
  await assert.rejects(approve([cash,{...bank,desembolso:""},credit]),/estado del cobro/);
  await assert.rejects(approve([cash,bank,{...credit,pagare:false}]),/contrato y pagaré/);
  await assert.rejects(approve([cash,bank,{...credit,importe:"39.99"}]),/deben sumar/);
  await assert.rejects(approve([cash,bank,credit],"2099-04"),/igual o posterior/);
  assert.equal((await stage(pendingUnit)).controles.documentos,"pendiente");
  await as(admin);
  await assert.rejects(rows("SELECT public.maquinaria_guardar_entrega_fisica($1,current_date,NULL,'Entrega registrada',NULL)",[pendingUnit]),/Completá Documentación/);
  await as(coordinatorUser);
  const reviewed = await approve([cash,bank,credit]);
  assert.equal(reviewed.controles.documentos,"listo");
  assert.equal(reviewed.documentacion.partes[1].registro_como,"contado");
  assert.equal(reviewed.documentacion.mes_facturacion,"2099-06-01");
  const billingMonth = unit => rows("SELECT mes_facturacion_previsto::text AS mes FROM public.maquinaria_bandeja_entrega_unidades('', 'todas', 0, 1, $1, NULL)",[unit]);
  assert.equal((await billingMonth(pendingUnit))[0].mes,"2099-06-01");
  await as(service);
  assert.equal((await stage(pendingUnit)).documentacion,undefined);
  await as(admin);
  await rows("SELECT public.maquinaria_guardar_entrega_fisica($1,(now() AT TIME ZONE 'America/Asuncion')::date,NULL,'Entrega registrada',NULL)",[pendingUnit]);
  const delivered = (await inbox("entregadas")).find(row=>row.id===pendingUnit);
  assert.equal(delivered.facturada,false);
  assert.equal((await billingMonth(pendingUnit))[0].mes,"2099-06-01");
  assert.equal((await rows("SELECT count(*)::int AS total FROM public.maquinaria_entrega_interaccion WHERE unidad_id=$1 AND documentacion IS NOT NULL",[pendingUnit]))[0].total,1);
  await db.exec(await readFile(new URL("../supabase/migrations/20261223130000_machine_operations_dispatch_confirmation.sql",import.meta.url),"utf8"));
  const operationsDispatch = (units) => rows("SELECT * FROM public.maquinaria_unidades_despachadas_operaciones($1)", [units]);
  assert.deepEqual(await operationsDispatch([ready,transit,pendingUnit]),[{unidad_id:ready,regularizado:false}]);
  assert.deepEqual(await operationsDispatch([transit,pendingUnit]),[]);
  assert.equal((await stage(historical)).controles.logistica,"pendiente");
  await assert.rejects(regularize(historical,{logistica:"2026-06-16"}),/igual o anterior/);
  const historicalDispatch = await regularize(historical,{logistica:"2026-06-14"});
  assert.ok(Object.values(historicalDispatch.controles).every(control=>control==="listo"));
  assert.equal(historicalDispatch.enviado_en,null);
  assert.equal(historicalDispatch.regularizaciones.logistica,"2026-06-14");
  assert.equal((await inbox("entregadas")).find(row=>row.id===historical).controles.logistica,"listo");
  assert.deepEqual(await operationsDispatch([historical]),[{unidad_id:historical,regularizado:true}]);
  await assert.rejects(regularize(historical,{logistica:"2026-06-14"}),/ya está completo/);
  await as(coordinatorUser);
  await assert.rejects(operationsDispatch([ready]),/Sin acceso a Operaciones/);

  const invoicedBeforeDelivery = id(110);
  await db.exec(`
    ALTER TABLE public.maquinaria_unidades_operacion ADD COLUMN valor_facturado numeric, ADD COLUMN moneda text;
    UPDATE public.maquinaria_operacion_lineas SET datos_extraidos=
      '{"historico_pedido":{"factura_numero":"001-001-0005359","factura_fecha":"2026-12-16"}}' WHERE id='${id(96)}';
    INSERT INTO public.maquinaria_operaciones VALUES
      ('${id(111)}','NP0999','Cliente prueba',DATE '2026-12-28','Comercial',NULL,'CERRADA');
    INSERT INTO public.maquinaria_operacion_lineas(id,operacion_id,modelo,datos_extraidos)
      VALUES ('${id(112)}','${id(111)}','Cabezal usado','{}');
    INSERT INTO public.maquinaria_unidades_operacion
      VALUES ('${invoicedBeforeDelivery}','${id(112)}',1,'PRE-FACT-01','EN_PARQUE',100,'USD');
    INSERT INTO public.maquinaria_documentos VALUES ('${id(113)}','${id(111)}','FACTURA_VENTA');
    INSERT INTO public.maquinaria_facturas_venta_unidades VALUES ('${id(113)}','${invoicedBeforeDelivery}');
  `);
  await db.exec(await readFile(new URL("../supabase/migrations/20261223150000_keep_invoiced_machines_in_delivery_flow.sql",import.meta.url),"utf8"));
  const deliveryStatus = units => rows("SELECT * FROM public.maquinaria_estados_entrega_operaciones($1)",[units]);
  await assert.rejects(deliveryStatus([invoicedBeforeDelivery]),/Sin acceso a Operaciones/);
  await as(admin);
  const initial = (await inbox()).find(row=>row.id===invoicedBeforeDelivery);
  assert.equal(initial.facturada,true);
  assert.equal(initial.stock,"stock");
  assert.equal(initial.entregada_en,null);
  assert.equal((await inbox("todas")).some(row=>row.id===billedUnit),false);
  assert.ok((await inbox("entregadas")).some(row=>row.id===historical));
  assert.equal((await deliveryStatus([invoicedBeforeDelivery]))[0].entregada,false);
  assert.equal((await stage(invoicedBeforeDelivery)).venta_documentacion.importe,"100.00");
  await save(invoicedBeforeDelivery,"comercial",{fecha:"2099-05-01"});
  await assert.rejects(rows("SELECT public.maquinaria_guardar_entrega_fisica($1,current_date,NULL,'Entrega',NULL)",[invoicedBeforeDelivery]),/Completá Documentación/);
  await as(coordinatorUser);
  const financial = await save(invoicedBeforeDelivery,"documentos",{documentacion:{revisado:true,partes:[cash,bank,credit],mes_facturacion:"2099-06"}});
  assert.equal(financial.controles.documentos,"listo");
  assert.equal(financial.documentacion.mes_facturacion,null);
  await as(service);
  assert.equal((await save(invoicedBeforeDelivery,"servicios")).controles.servicios,"listo");
  await as(manager);
  assert.equal((await save(invoicedBeforeDelivery,"gerencia")).etapa,"autorizada");
  await as(logistics);
  assert.ok((await rows("SELECT * FROM public.maquinaria_avisos_logistica_entrega()")).some(row=>row.unidad_id===invoicedBeforeDelivery));
  await rows("SELECT public.maquinaria_marcar_entrega_enviada($1)",[invoicedBeforeDelivery]);
  await as(manager);
  assert.ok((await inbox()).some(row=>row.id===invoicedBeforeDelivery && row.enviado_en));
  await rows("SELECT public.maquinaria_guardar_entrega_fisica($1,(now() AT TIME ZONE 'America/Asuncion')::date,NULL,NULL,NULL)",[invoicedBeforeDelivery]);
  assert.ok((await inbox("entregadas")).some(row=>row.id===invoicedBeforeDelivery && row.facturada));
  assert.equal((await inbox()).some(row=>row.id===invoicedBeforeDelivery),false);
  assert.deepEqual((await deliveryStatus([invoicedBeforeDelivery]))[0],{
    unidad_id:invoicedBeforeDelivery,entregada:true,despachada:true,regularizado:false,factura_historica:false,
  });
  console.log("Verificados los controles por unidad y la facturación anterior y posterior a la entrega.");
} catch (error) {
  console.error(error.message, error.code ?? '', error.where ?? '', error.position ?? '');
  process.exitCode = 1;
} finally {
  await db.close();
}
