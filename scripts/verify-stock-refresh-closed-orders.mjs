import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const readMigration = (name) => readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8");
const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

try {
  await db.exec(`
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT null::uuid';
    CREATE TYPE app_role AS ENUM ('admin','superadmin');
    CREATE TYPE sucursal AS ENUM ('Santa Rita');
    CREATE FUNCTION has_role(uuid,app_role) RETURNS boolean LANGUAGE sql AS 'SELECT true';
    CREATE FUNCTION normalizar_chasis_notificacion(text) RETURNS text LANGUAGE sql IMMUTABLE AS
      $$ SELECT nullif(regexp_replace(upper($1),'[^A-Z0-9]','','g'),'') $$;
    CREATE FUNCTION parque_normalizar_clave(text) RETURNS text LANGUAGE sql IMMUTABLE AS 'SELECT upper($1)';
    CREATE FUNCTION generar_notificaciones_stock_en_parque(uuid) RETURNS integer LANGUAGE sql AS 'SELECT 0';
    CREATE TABLE maquinaria_operaciones (id uuid PRIMARY KEY, estado text NOT NULL);
    CREATE TABLE maquinaria_operacion_lineas (id uuid PRIMARY KEY, operacion_id uuid NOT NULL, abastecimiento text);
    CREATE TABLE maquinaria_unidades_operacion (id uuid PRIMARY KEY, linea_id uuid NOT NULL, chasis text);
    CREATE TABLE maquinaria_importacion_unidades (unidad_id uuid, chasis text, activa boolean, vinculo_manual boolean, ata date);
    CREATE TABLE parque_stock_maquinas (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), producto_codigo text NOT NULL, stock_key text NOT NULL,
      source_row integer, sucursal sucursal, filial_original text, deposito text, tipo text, marca text, modelo text,
      estado text, chasis text, saldo_actual numeric, carga_id uuid, datos_fuente jsonb NOT NULL DEFAULT '{}',
      unidad_operacion_id uuid, parque_origen_id uuid, importado_en timestamptz
    );
    INSERT INTO maquinaria_operaciones VALUES
      ('${id(1)}','FACTURADA'), ('${id(2)}','CERRADA'), ('${id(3)}','PENDIENTE');
    INSERT INTO maquinaria_operacion_lineas VALUES
      ('${id(11)}','${id(1)}','STOCK'), ('${id(12)}','${id(2)}','IMPORTAR'),
      ('${id(13)}','${id(3)}','STOCK'), ('${id(14)}','${id(3)}','IMPORTAR');
    INSERT INTO maquinaria_unidades_operacion VALUES
      ('${id(21)}','${id(11)}','SOLD001'), ('${id(22)}','${id(12)}','CLOSED001'),
      ('${id(23)}','${id(13)}','ACTIVE001'), ('${id(24)}','${id(14)}','ACTIVE002'),
      ('${id(25)}','${id(11)}','REMOVED001');
    INSERT INTO maquinaria_importacion_unidades VALUES
      ('${id(22)}','CLOSED001',true,true,DATE '2026-11-15'),
      ('${id(24)}','ACTIVE002',true,true,DATE '2026-11-15');
    INSERT INTO parque_stock_maquinas(producto_codigo,stock_key,chasis,saldo_actual,unidad_operacion_id,datos_fuente) VALUES
      ('SOLD','CHASIS:SOLD001','SOLD001',1,'${id(21)}','{"anterior":true}'),
      ('ACTIVE','CHASIS:ACTIVE001','ACTIVE001',1,'${id(23)}','{}'),
      ('REMOVED','CHASIS:REMOVED001','REMOVED001',1,'${id(25)}','{}');
  `);
  const guard = await readMigration("20260831110000_trace_closed_machine_orders.sql");
  await db.exec(guard.split("CREATE OR REPLACE FUNCTION public.maquinaria_validar_importacion_asignable")[0]);
  const originalAutomatic = await readMigration("20260828200000_complete_manual_machine_flow.sql");
  await db.exec(originalAutomatic.slice(
    originalAutomatic.indexOf("CREATE OR REPLACE FUNCTION public.maquinaria_vincular_stock_importado_recibido()"),
    originalAutomatic.indexOf("-- El pedido pasa a disponible recien"),
  ));
  const originalRefresh = await readMigration("20260922200000_authorize_stock_returns_from_park.sql");
  await db.exec(originalRefresh.slice(
    originalRefresh.indexOf("CREATE OR REPLACE FUNCTION public.parque_reemplazar_stock_maquinas("),
    originalRefresh.indexOf("REVOKE ALL ON FUNCTION public.generar_notificaciones_stock_en_parque("),
  ));
  const refresh = (chassis) => db.query("SELECT public.parque_reemplazar_stock_maquinas($1,$2) AS carga", [
    id(100), JSON.stringify(chassis.map(chasis => ({ producto_codigo: chasis, chasis, saldo_actual: 1 }))),
  ]);
  const closedError = /Un pedido facturado o cerrado no admite nuevas reservas de stock/;
  await assert.rejects(refresh(["SOLD001"]), closedError);
  await assert.rejects(refresh(["CLOSED001"]), closedError);
  assert.equal((await db.query("SELECT count(*)::int AS total FROM parque_stock_maquinas")).rows[0].total, 3);

  await db.exec(await readMigration("20261221110000_fix_stock_refresh_closed_orders.sql"));
  const source = ["SOLD001", "CLOSED001", "ACTIVE001", "ACTIVE002"];
  await refresh(source);
  const firstRefresh = await db.query("SELECT datos_fuente FROM parque_stock_maquinas WHERE chasis='SOLD001'");
  assert.equal(firstRefresh.rows[0].datos_fuente.anterior, true);
  await refresh(source);
  const { rows } = await db.query("SELECT chasis,unidad_operacion_id,saldo_actual::integer,datos_fuente FROM parque_stock_maquinas ORDER BY chasis");
  assert.deepEqual(rows.map(row => [row.chasis, row.unidad_operacion_id, row.saldo_actual]), [
    ["ACTIVE001", id(23), 1], ["ACTIVE002", id(24), 1], ["CLOSED001", null, 1], ["SOLD001", null, 1],
  ]);
  for (const [chasis, unit] of [["SOLD001", id(21)], ["CLOSED001", id(22)]]) {
    await assert.rejects(db.query(
      "INSERT INTO parque_stock_maquinas(producto_codigo,stock_key,chasis,unidad_operacion_id) VALUES($1,$1,$1,$2)",
      [chasis, unit],
    ), closedError);
  }
  assert.equal((await db.query("SELECT count(*)::int AS total FROM maquinaria_unidades_operacion")).rows[0].total, 5);
  console.log("Verificados ambos bloqueos originales, el reemplazo repetido y la protección de reservas explícitas.");
} finally {
  await db.close();
}
