// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";

const db = new PGlite();
const migration = readFileSync("supabase/migrations/20261222160000_service_machine_sales_last_update.sql", "utf8");
const lookup = "SELECT public.ventas_ultima_actualizacion_totvs_v1($1)::text AS stamp";

beforeAll(async () => {
  await db.exec(`
    SET TIME ZONE 'UTC';
    CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('test.uid', true), '')::uuid
    $$;
    CREATE FUNCTION public.has_section_access(uuid, text) RETURNS boolean LANGUAGE sql STABLE AS $$
      SELECT $2 = ANY(string_to_array(current_setting('test.sections', true), ','))
    $$;
    CREATE TABLE public.importaciones (
      id integer PRIMARY KEY, tipo text, origen_sistema text, insertados int, creado_en timestamptz
    );
    CREATE TABLE public.facturacion_lineas_importadas (
      id integer PRIMARY KEY, importacion_id integer, origen_sistema text, fecha_factura timestamptz
    );
    CREATE TABLE public.facturacion_totvs_carga_lineas (importacion_id integer, linea_id integer);
    CREATE TABLE movimientos (id integer, area text, concepto text, metodologia text);
    CREATE FUNCTION public.ventas_area_movimientos_base(p_desde date, p_hasta date, text, text)
    RETURNS TABLE(linea_id text, area_calculada text, concepto text, metodologia text)
    LANGUAGE sql STABLE AS $$
      SELECT m.id::text, m.area, m.concepto, m.metodologia
      FROM movimientos m JOIN facturacion_lineas_importadas f USING(id)
      WHERE f.fecha_factura::date BETWEEN p_desde AND p_hasta
    $$;
    INSERT INTO importaciones VALUES
      (1,'facturacion','new_xml_facturacion',2,'2026-12-18 12:00Z'),
      (2,'facturacion','new_xml_facturacion',1,'2026-12-20 14:00Z'),
      (3,'facturacion','new_xml_facturacion',1,'2026-12-21 15:45Z'),
      (4,'facturacion','new_xml_facturacion',1,'2026-12-22 17:05Z'),
      (5,'facturacion','new_xml_facturacion',0,'2026-12-22 18:00Z'),
      (6,'facturacion','new_xml_ordenes_servicio',1,'2026-12-22 19:00Z'),
      (7,'facturacion','new_xml_facturacion',1,'2026-12-22 20:00Z');
    INSERT INTO facturacion_lineas_importadas VALUES
      (1,1,'new_xml_facturacion_os','2026-11-01'),
      (2,2,'new_xml_facturacion_directa','2026-10-01'),
      (3,7,'new_xml_facturacion_directa','2026-12-01'),
      (4,7,'new_xml_facturacion_os','2026-12-01');
    INSERT INTO movimientos VALUES
      (1,'servicios','Repuestos','actual'),
      (2,'maquinas','Maquinarias','actual'),
      (3,'repuestos','Repuestos','actual'),
      (4,'servicios','Otros','actual');
    INSERT INTO facturacion_totvs_carga_lineas VALUES (3,2),(4,1),(5,1),(6,1);
    SET test.uid = '00000000-0000-0000-0000-000000000001';
    SET test.sections = 'servicios.ventas,parque.ventas';
  `);
  await db.exec(migration);
});

afterAll(() => db.close());

it("reports distinct successful billing uploads, including reconfirmed lines", async () => {
  await db.exec("SET ROLE authenticated");
  expect((await db.query(lookup, ["servicios"])).rows).toEqual([{ stamp: "2026-12-22 17:05:00+00" }]);
  expect((await db.query(lookup, ["maquinas"])).rows).toEqual([{ stamp: "2026-12-21 15:45:00+00" }]);
});

it("falls back to original line provenance and returns null for a section without a load", async () => {
  await db.exec("RESET ROLE; DELETE FROM facturacion_totvs_carga_lineas; SET ROLE authenticated");
  expect((await db.query(lookup, ["servicios"])).rows).toEqual([{ stamp: "2026-12-18 12:00:00+00" }]);
  await db.exec("RESET ROLE; DELETE FROM movimientos WHERE area='maquinas'; SET ROLE authenticated");
  expect((await db.query(lookup, ["maquinas"])).rows).toEqual([{ stamp: null }]);
});

it("checks each section separately and leaves the RPC unavailable to anonymous users", async () => {
  await db.exec("SET ROLE authenticated; SET test.sections = 'servicios.ventas'");
  await expect(db.query(lookup, ["maquinas"])).rejects.toMatchObject({ code: "42501" });
  await expect(db.query(lookup, ["repuestos"])).rejects.toMatchObject({ code: "22023" });
  await db.exec("SET ROLE anon");
  await expect(db.query(lookup, ["servicios"])).rejects.toMatchObject({ code: "42501" });
});
