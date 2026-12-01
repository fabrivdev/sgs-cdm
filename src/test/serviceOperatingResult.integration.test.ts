// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("returns service aggregates from the active ledger cut only to authorized accounts", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated;
      CREATE SCHEMA auth;
      CREATE TYPE app_role AS ENUM ('admin', 'gerencia');
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.actor', true), '')::uuid $$;
      CREATE FUNCTION has_role(uuid, app_role) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT $2 = 'gerencia' $$;
      CREATE FUNCTION has_section_access(uuid, text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT $2 = 'servicios.ordenes' OR current_setting('test.allowed', true) = 'yes' $$;
      CREATE TABLE totvs_mayor_cargas(id int, estado text, fecha_desde date, fecha_hasta date, completado_en date);
      CREATE TABLE totvs_mayor_carga_movimientos(carga_id int, movimiento_id int);
      CREATE TABLE totvs_mayor_movimientos(id int, fecha_movimiento date, cuenta_codigo text, cuenta_descripcion text, historial text,
          importe_usd numeric, centro_costo text, tipo_saldo text, es_apertura boolean);
      CREATE TABLE totvs_mayor_cuarentena(movimiento_id int, resuelta boolean);
      CREATE TABLE totvs_mayor_periodos_estado(periodo date, estado text);
      INSERT INTO totvs_mayor_cargas VALUES
        (1, 'SUPERADA', '2026-07-01', '2026-07-31', '2026-08-01'), (2, 'COMPLETA', '2026-07-01', '2026-08-28', '2026-08-28');
      INSERT INTO totvs_mayor_movimientos VALUES
        (1, '2026-07-15', '41111002', 'Locales', 'Factura KM', -120, '101002', '1', false),
        (2, '2026-07-15', '41111002', 'Locales', 'Factura CAMPOS DEL MAÑANA', -20, '101002', '1', false),
        (3, '2026-07-15', '51311001', 'Nómina', 'Nómina', 130, '101002', '1', false),
        (4, '2026-07-15', '51311001', 'Nómina', 'Nómina', 99, '101002', '9', false),
        (5, '2026-07-15', '41111002', 'Locales', 'Factura KM', -300, '101003', '1', false),
        (6, '2026-07-15', '41111002', 'Locales', 'Factura KM', -400, '101002', '1', true),
        (7, '2026-07-15', '41111002', 'Locales', 'Factura KM', -500, '101002', '1', false),
        (8, '2026-08-06', '51316001', 'Combustible', 'Combustible', 20, '101002', '1', false),
        (9, '2026-07-15', '41111002', 'Locales', 'Factura KM', -600, '101002', '1', false);
      INSERT INTO totvs_mayor_carga_movimientos SELECT 2, id FROM totvs_mayor_movimientos WHERE id <> 9;
      INSERT INTO totvs_mayor_carga_movimientos VALUES (1, 1), (1, 9);
      INSERT INTO totvs_mayor_cuarentena VALUES (7, false);
      INSERT INTO totvs_mayor_periodos_estado VALUES ('2026-07-01', 'CERRADO');
    `);
    await db.exec(readFileSync("supabase/migrations/20261201160000_service_report_operating_result.sql", "utf8"));
    const select = "SELECT servicios_resultado_operativo_v1('2026-07-01', '2026-08-10') AS result";
    await expect(db.query(select)).rejects.toMatchObject({ code: "42501" });
    await db.exec("SELECT set_config('test.actor', '00000000-0000-0000-0000-000000000001', false)");
    await expect(db.query(select)).rejects.toMatchObject({ code: "42501" });
    await db.exec("SELECT set_config('test.allowed', 'yes', false)");
    expect((await db.query(select)).rows).toMatchObject([{ result: [
      { mes: "2026-07-01", desde: "2026-07-01", hasta: "2026-07-31", estado: "CERRADO", cuentas: [
        { grupo: "interno", impacto: 20 }, { grupo: "mo_km", impacto: 120 }, { grupo: "nomina", impacto: -130 },
      ] },
      { mes: "2026-08-01", hasta: "2026-08-10", estado: "SIN_CONFIRMAR", cuentas: [{ grupo: "movilidad", impacto: -20 }] },
    ] }]);
  } finally {
    await db.close();
  }
}, 20_000);
