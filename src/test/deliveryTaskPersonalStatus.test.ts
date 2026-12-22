// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";

const db = new PGlite();
const fixture = "00000000-0000-0000-0000-0000000000";
const task = fixture + "01", owner = fixture + "02", login = fixture + "03", other = fixture + "04", order = fixture + "05";
const dependency = fixture + "06", unit = fixture + "07";
const version = "2026-12-21T12:00:00Z";
const base = readFileSync("supabase/migrations/20261218150000_machine_delivery_tasks_by_unit.sql", "utf8");
const start = base.indexOf("CREATE FUNCTION public.maquinaria_guardar_pendiente_entrega_v3(");
const end = base.indexOf("CREATE OR REPLACE FUNCTION public.maquinaria_guardar_pendiente_entrega_v2(");
const statusRpc = readFileSync("supabase/migrations/20261221150000_delivery_task_personal_status.sql", "utf8");
const update = (state: string, stamp = version) =>
  db.query("SELECT public.maquinaria_actualizar_estado_pendiente_entrega($1,$2,$3)", [task, state, stamp]);

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE authenticated;
    CREATE ROLE anon;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.usuario')::uuid $$;
    CREATE FUNCTION public.maquinaria_acceso_pendientes_entrega() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE FUNCTION public.maquinaria_puede_gestionar_flujo() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE TABLE public.profiles (id uuid, auth_user_id uuid, nombre text, activo boolean);
    CREATE TABLE public.maquinaria_operaciones (id uuid PRIMARY KEY, estado text);
    CREATE TABLE public.maquinaria_operacion_lineas (id uuid, operacion_id uuid);
    CREATE TABLE public.maquinaria_unidades_operacion (id uuid, linea_id uuid, estado text);
    CREATE TABLE public.maquinaria_pendientes_entrega (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), operacion_id uuid, pendiente text, proxima_accion text,
      responsable_id uuid, vencimiento date, llegada_prevista date, fecha_necesaria date, referencia text,
      estado text, creado_por uuid, tipo text, resuelto_en timestamptz, unidad_id uuid, actualizado_en timestamptz
    );
    CREATE TABLE public.maquinaria_dependencias_entrega (pendiente_id uuid, requisito_id uuid);
    CREATE TABLE public.maquinaria_pendientes_entrega_historial (pendiente_id uuid, actor_nombre text, cambio jsonb);
    INSERT INTO public.profiles VALUES ('${owner}','${login}','Técnica asignada',true);
    INSERT INTO public.maquinaria_operaciones VALUES ('${order}','ACTIVA');
    INSERT INTO public.maquinaria_pendientes_entrega
      (id,operacion_id,pendiente,proxima_accion,responsable_id,vencimiento,estado,tipo,unidad_id,actualizado_en)
    VALUES ('${task}','${order}','Coordinar entrega','Confirmar horario','${owner}','2026-12-28','SIN_INICIAR','LOGISTICA','${unit}','${version}'),
           ('${dependency}','${order}','Preparar máquina','Revisar','${owner}','2026-12-27','EN_GESTION','SERVICIOS','${unit}','${version}');
    INSERT INTO public.maquinaria_dependencias_entrega VALUES ('${task}','${dependency}');
  `);
  await db.exec(base.slice(start,end));
  await db.exec(statusRpc);
});

afterAll(() => db.close());

it("allows the active owner without Operations to update and audits the change without altering planning", async () => {
  await db.exec(`SET test.usuario = '${other}'; SET ROLE authenticated`);
  await expect(update("EN_GESTION")).rejects.toMatchObject({ code: "42501" });
  await db.exec(`SET test.usuario = '${login}'`);
  await expect(update("RESUELTO")).rejects.toThrow("Completá los requisitos");
  await update("EN_GESTION");
  await expect(update("CUBIERTO")).rejects.toMatchObject({ code: "40001" });
  await db.exec("RESET ROLE");
  const result = await db.query("SELECT estado, proxima_accion, responsable_id, unidad_id FROM public.maquinaria_pendientes_entrega WHERE id=$1", [task]);
  expect(result.rows).toEqual([{ estado: "EN_GESTION", proxima_accion: "Confirmar horario", responsable_id: owner, unidad_id: unit }]);
  const history = await db.query("SELECT actor_nombre, cambio->>'estado' AS estado FROM public.maquinaria_pendientes_entrega_historial");
  expect(history.rows).toEqual([{ actor_nombre: "Técnica asignada", estado: "EN_GESTION" }]);
});
