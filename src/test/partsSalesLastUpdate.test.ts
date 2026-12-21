// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";

const db = new PGlite();
const migration = readFileSync("supabase/migrations/20261221130000_parts_sales_last_update.sql", "utf8");
const lookup = "SELECT public.ventas_repuestos_ultima_actualizacion_v1()::text AS stamp";

beforeAll(async () => {
  await db.exec(`
    SET TIME ZONE 'UTC';
    CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('test.user_id', true), '')::uuid
    $$;
    CREATE FUNCTION public.has_section_access(uid uuid, section text) RETURNS boolean LANGUAGE sql STABLE AS $$
      SELECT uid = '00000000-0000-0000-0000-000000000001'::uuid AND section = 'repuestos.ventas'
    $$;
    CREATE FUNCTION public.ventas_es_otro_comercial(text, text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
      SELECT false
    $$;
    CREATE TABLE public.importaciones (
      id integer PRIMARY KEY, tipo text, origen_sistema text, insertados int, creado_en timestamptz
    );
    CREATE TABLE public.facturacion_lineas_importadas (
      id integer PRIMARY KEY, importacion_id integer, origen_sistema text, fecha_factura timestamptz,
      moneda text, grupo_normalizado text, subgrupo_original text, raw_data jsonb, mercaderia text, observacion text
    );
    CREATE TABLE public.facturacion_totvs_carga_lineas (importacion_id integer, linea_id integer);
    INSERT INTO public.importaciones VALUES
      (1, 'facturacion','new_xml_facturacion',1,'2026-12-18 12:00Z'),
      (2, 'facturacion','new_xml_facturacion',1,'2026-12-19 14:36Z'),
      (3, 'facturacion','new_xml_facturacion',1,'2026-12-20 14:00Z'),
      (4, 'facturacion','new_xml_facturacion',0,'2026-12-21 14:00Z'),
      (5, 'facturacion','new_xml_ordenes_servicio',1,'2026-12-22 14:00Z');
    INSERT INTO public.facturacion_lineas_importadas VALUES
      (1,1,'new_xml_facturacion_directa','2026-10-01','USD','Repuestos',null,'{}',null,null),
      (2,3,'new_xml_facturacion_directa','2026-11-01','USD','Maquinarias',null,'{}',null,null),
      (3,3,'new_xml_facturacion_os','2026-11-01','USD','Repuestos',null,'{"linked_service_order":"01-1"}',null,null);
    INSERT INTO public.facturacion_totvs_carga_lineas VALUES (2,1),(4,1),(5,1);
  `);
  await db.exec(migration);
});

afterAll(() => db.close());

it("uses the newest qualifying import, including reconfirmed lines, instead of the invoice date", async () => {
  await db.exec("SET ROLE authenticated; SET test.user_id = '00000000-0000-0000-0000-000000000001'");
  expect((await db.query(lookup)).rows).toEqual([{ stamp: "2026-12-19 14:36:00+00" }]);
  await db.exec("RESET ROLE; DELETE FROM public.facturacion_totvs_carga_lineas WHERE importacion_id=2; SET ROLE authenticated");
  expect((await db.query(lookup)).rows).toEqual([{ stamp: "2026-12-18 12:00:00+00" }]);
  await db.exec("RESET ROLE; DELETE FROM public.facturacion_lineas_importadas; SET ROLE authenticated");
  expect((await db.query(lookup)).rows).toEqual([{ stamp: null }]);
});

it("requires the Repuestos sales section, not generic access to the app", async () => {
  await db.exec("SET ROLE authenticated; SET test.user_id = '00000000-0000-0000-0000-000000000002'");
  await expect(db.query(lookup)).rejects.toMatchObject({ code: "42501" });
  await db.exec("SET ROLE anon");
  await expect(db.query(lookup)).rejects.toMatchObject({ code: "42501" });
});
