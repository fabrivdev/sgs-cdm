import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const id = n => "00000000-0000-0000-0000-" + String(n).padStart(12, "0");
const admin = id(1), seller = id(2), service = id(3), manager = id(4), mentioned = id(5);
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
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$SELECT nullif(current_setting('test.user_id',true),'')::uuid$$;
    CREATE FUNCTION public.has_section_access(uuid,text) RETURNS boolean LANGUAGE sql STABLE AS
      $$SELECT EXISTS (SELECT 1 FROM auth.users u WHERE u.id=$1)$$;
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
    CREATE TABLE public.maquinaria_operacion_lineas(id uuid PRIMARY KEY,operacion_id uuid,modelo text,producto text,datos_extraidos jsonb);
    CREATE TABLE public.maquinaria_unidades_operacion(id uuid PRIMARY KEY,linea_id uuid,numero_unidad integer,chasis text,estado text);
    CREATE TABLE public.maquinaria_documentos(id uuid PRIMARY KEY,operacion_id uuid,tipo text);
    CREATE TABLE public.maquinaria_facturas_venta_unidades(documento_id uuid,unidad_operacion_id uuid);
    CREATE TABLE public.maquinaria_pendientes_entrega(id uuid PRIMARY KEY,operacion_id uuid,pendiente text,tipo text,estado text,resuelto_en timestamptz);
    CREATE TABLE public.ordenes_servicio_importadas(nro_chasis text,os_numero text,situacion_os text,fecha_cierre_os date);
    CREATE TABLE public.parque_stock_maquinas(chasis text,saldo_actual integer,unidad_operacion_id uuid,importado_en timestamptz);
    CREATE TABLE public.maquinaria_importacion_unidades(unidad_id uuid,activa boolean,ata date,estado_fuente text,chasis text,actualizado_en timestamptz);
    CREATE TABLE public.maquinaria_importacion_lineas(unidad_id uuid,operacion_id uuid,factura_venta text);
    CREATE TABLE public.facturacion_lineas_importadas(cantidad numeric,total_venta numeric,raw_data jsonb,grupo_normalizado text,
      cod_mercaderia text,mercaderia text,observacion text,subgrupo_original text,fecha_factura date);
    CREATE VIEW public.maquinaria_bandeja_operaciones_v2 AS SELECT id AS unidad_id, estado AS estado_disponibilidad FROM public.maquinaria_unidades_operacion;
    CREATE FUNCTION public.maquinaria_unidades_facturadas_confirmadas(uuid[]) RETURNS TABLE(unidad_id uuid) LANGUAGE sql AS $$SELECT unnest($1)$$;
  `);
  for (const name of [
    "20261217140000_machine_delivery_approvals.sql", "20261217150000_machine_delivery_approval_inbox.sql",
    "20261217160000_machine_delivery_order_sequence.sql", "20261217170000_machine_delivery_physical_units.sql",
    "20261217180000_machine_delivery_hide_invoiced_inbox.sql", "20261218100000_machine_delivery_unit_approval_flow.sql",
  ]) await db.exec(await readFile(new URL("../supabase/migrations/" + name, import.meta.url), "utf8"));

  await db.exec(`
    INSERT INTO auth.users VALUES ('${admin}'),('${seller}'),('${service}'),('${manager}'),('${mentioned}');
    INSERT INTO public.profiles VALUES
      ('${admin}',NULL,'Administrador',NULL,true),('${seller}',NULL,'Comercial',NULL,true),
      ('${service}',NULL,'Juliana Beck',NULL,true),('${manager}',NULL,'Diego Barreiro',NULL,true),
      ('${mentioned}',NULL,'Persona mencionada',NULL,true);
    INSERT INTO public.maquinaria_operaciones VALUES
      ('${id(10)}','NP0010','Cliente A',current_date,'Comercial','${seller}','ABASTECIMIENTO'),
      ('${id(11)}','NP0011','Cliente B',current_date,'Comercial','${seller}','ABASTECIMIENTO');
    INSERT INTO public.maquinaria_operacion_lineas VALUES
      ('${id(20)}','${id(10)}','LEXION',NULL,'{}'),('${id(21)}','${id(10)}','CONVIO',NULL,'{}'),
      ('${id(22)}','${id(11)}','PRINCESA TOP',NULL,'{"historico_pedido":{"factura_numero":"001-001-0001234"}}'),
      ('${id(23)}','${id(11)}','OTRO MODELO',NULL,'{"historico_pedido":{"factura_numero":"001-001-0001111"}}');
    INSERT INTO public.maquinaria_unidades_operacion VALUES
      ('${ready}','${id(20)}',1,'READY-01','DISPONIBLE'), ('${transit}','${id(21)}',1,'TRANSIT-01','EN_TRANSITO'),
      ('${historical}','${id(22)}',1,NULL,'DISPONIBLE'),
      ('${ambiguous}','${id(23)}',1,'MULTI-01','DISPONIBLE'), ('${ambiguousSibling}','${id(23)}',2,'MULTI-02','DISPONIBLE');
    INSERT INTO public.ordenes_servicio_importadas VALUES ('TRANSIT-01','OS-02','Abierta',NULL);
  `);

  const inbox = (view = "vigentes") => rows("SELECT * FROM public.maquinaria_bandeja_entrega_unidades('', $1)", [view]);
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
  assert.equal((await inbox()).find(r => r.id === transit)?.en_circuito, false);
  await assert.rejects(save(transit, "comercial", { fecha: "2099-01-01" }), /no está disponible/);
  assert.equal((await save(ready, "comercial", { fecha: "2099-01-01" })).etapa, "documentos");
  assert.equal((await save(ready, "documentos")).etapa, "servicios");
  assert.equal((await stage(transit)).fecha, null);
  const comment = await save(ready, "comentario", { etapa: "servicios", motivo: "Revisado", menciones: [mentioned] });
  assert.deepEqual(comment.historial[0].menciones, ["Persona mencionada"]);
  assert.equal(comment.etapa, "servicios");

  await as(mentioned);
  assert.deepEqual((await inbox()).map(r => r.id), [ready]);
  await assert.rejects(stage(transit), /Sin acceso/);
  await assert.rejects(save(ready, "servicios"), /Solo el responsable/);

  await db.exec(`INSERT INTO public.maquinaria_pendientes_entrega VALUES ('${id(30)}','${id(10)}','Falta pieza','REPUESTOS','PENDIENTE',NULL)`);
  await as(service);
  await assert.rejects(save(ready, "servicios"), /pendientes de la NP/);
  await db.exec("UPDATE public.maquinaria_pendientes_entrega SET estado='RESUELTO',resuelto_en=now()");
  await db.exec("INSERT INTO public.ordenes_servicio_importadas VALUES ('READY-01','OS-01','Abierta',NULL)");
  await assert.rejects(save(ready, "servicios"), /OS de esta máquina/);
  await db.exec("UPDATE public.ordenes_servicio_importadas SET situacion_os='Cerrada' WHERE os_numero='OS-01'");
  assert.equal((await save(ready, "servicios")).etapa, "gerencia");

  await as(manager);
  assert.equal((await save(ready, "gerencia")).etapa, "autorizada");
  const authorizedDetail = await rows("SELECT public.maquinaria_ver_entrega_fisica($1) AS info", [ready]);
  assert.equal(authorizedDetail[0].info.puede_registrar, true);
  await rows("SELECT public.maquinaria_guardar_entrega_fisica($1,(now() AT TIME ZONE 'America/Asuncion')::date,NULL,NULL,NULL)", [ready]);
  assert.equal((await inbox("entregadas")).find(r => r.id === ready)?.facturada, false);
  assert.equal((await inbox()).find(r => r.id === transit)?.stock, "transito");
  console.log("Aprobación independiente, permisos, historial, bloqueos y facturación comprobados.");
} catch (error) {
  console.error(error.message, error.code ?? '', error.where ?? '', error.position ?? '');
  process.exitCode = 1;
} finally {
  await db.close();
}
