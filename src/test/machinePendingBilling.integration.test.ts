// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("counts only pending units, preserves their agreed USD and requires both sections", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated;
      CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT '10000000-0000-0000-0000-000000000001'::uuid
      $$;
      CREATE FUNCTION has_section_access(uuid, text) RETURNS boolean LANGUAGE sql STABLE AS $$
        SELECT $2 = 'parque.ventas' OR current_setting('test.orders', true) = 'allowed'
      $$;
      CREATE FUNCTION ventas_normalizar_vendedor_maquinas(text) RETURNS text LANGUAGE sql AS $$
        SELECT nullif(upper(btrim($1)), '')
      $$;
      CREATE FUNCTION maquinaria_normalizar_marca(text) RETURNS text LANGUAGE sql AS $$ SELECT upper($1) $$;
      CREATE TABLE clientes(id int, nombre text);
      CREATE TABLE maquinaria_operaciones(id int, cliente_id int, cliente_nombre text, comercial text,
        np_fecha date, np_numero text, estado text);
      CREATE TABLE maquinaria_operacion_lineas(id int, operacion_id int, cantidad int, modelo text,
        condicion text, producto text, subgrupo text, marca_nombre text, marca text,
        datos_extraidos jsonb, valor_acordado_unitario numeric, moneda_acordada text);
      CREATE TABLE maquinaria_unidades_operacion(id uuid, linea_id int, estado text, chasis text);
      CREATE FUNCTION maquinaria_unidades_facturadas_confirmadas(uuid[]) RETURNS TABLE(unidad_id uuid)
      LANGUAGE sql AS $$ SELECT id FROM maquinaria_unidades_operacion WHERE id = ANY($1) AND chasis = 'FACTURADA-TOTVS' $$;
      INSERT INTO maquinaria_operaciones VALUES
        (1, NULL, 'Cliente A', 'Carlos', '2025-10-03', 'NP0101', 'FACTURADA'),
        (2, NULL, 'Cliente B', 'Carlos', '2025-10-04', 'NP0102', 'NP_VALIDADA'),
        (3, NULL, 'Cliente C', 'Bruno', '2025-10-04', 'NP0103', 'CANCELADA'),
        (4, NULL, 'Cliente D', 'Bruno', '2025-10-05', 'NP0104', 'NP_VALIDADA'),
        (5, NULL, 'Cliente E', 'Carlos', '2025-09-30', 'NP0105', 'NP_VALIDADA'),
        (6, NULL, 'Cliente F', 'Carlos', '2025-10-04', 'NP0106', 'BORRADOR'),
        (7, NULL, 'Cliente G', 'Carlos', '2025-10-04', 'NP0107', 'NP_VALIDADA');
      INSERT INTO maquinaria_operacion_lineas
        SELECT id, id, CASE WHEN id = 1 THEN 3 ELSE 1 END, 'MAESTRO', 'NUEVA', 'Plantadora', 'OTRO',
          'HORSCH', 'HORSCH', CASE WHEN id = 7 THEN '{"historico_pedido":{"factura_numero":"001"}}'::jsonb ELSE '{}'::jsonb END,
          CASE WHEN id = 4 THEN NULL ELSE 110000.52 END, CASE WHEN id = 2 THEN 'PYG' ELSE 'USD' END
        FROM maquinaria_operaciones;
      INSERT INTO maquinaria_unidades_operacion VALUES
        ('20000000-0000-0000-0000-000000000001', 1, 'PENDIENTE', 'FACTURADA-TOTVS'),
        ('20000000-0000-0000-0000-000000000002', 1, 'DISPONIBLE', 'PENDIENTE'),
        ('20000000-0000-0000-0000-000000000003', 1, 'CANCELADA', NULL);
    `);
    await db.exec(readFileSync("supabase/migrations/20261204120000_machine_sales_pending_billing.sql", "utf8"));
    const query = "SELECT * FROM ventas_maquinas_pendientes_v1('2025-10-01','2025-10-31'";
    await expect(db.query(query + ")")).rejects.toMatchObject({ code: "42501" });
    await db.exec("SET test.orders = 'allowed'");
    expect((await db.query(query + ") ORDER BY comercial")).rows).toEqual([
      { comercial: "BRUNO", unidades: 1, unidades_valoradas_usd: 0, monto_usd: null },
      { comercial: "CARLOS", unidades: 2, unidades_valoradas_usd: 1, monto_usd: "110000.52" },
    ]);
    expect((await db.query(query + ", 'NP0101', 'HORSCH', 'SEMBRADORAS', 'CARLOS')")).rows).toEqual([
      { comercial: "CARLOS", unidades: 1, unidades_valoradas_usd: 1, monto_usd: "110000.52" },
    ]);
    expect((await db.query(query + ", NULL, 'CLAAS')")).rows).toEqual([]);
  } finally {
    await db.close();
  }
});
