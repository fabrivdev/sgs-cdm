BEGIN;

-- Mantiene las rutas de venta directa y reutiliza sus reglas para el alcance
-- opcional. La misma fila fiscal entra por solo una de las dos clasificaciones.
DO $migracion$
DECLARE
  paso record;
  definicion text;
  actualizacion text;
BEGIN
  FOR paso IN
    SELECT * FROM (VALUES
      ('ventas_repuestos_movimientos_v1', 'date,date,text,text',
       'ventas_repuestos_movimientos_con_os_v1',
       $antes$m.area_calculada='repuestos'$antes$,
       $despues$(m.area_calculada='repuestos' OR (m.area_calculada='servicios' AND m.concepto='Repuestos' AND m.vinculada_os))$despues$),
      ('ventas_repuestos_movimientos_v2', 'date,date,text,text',
       'ventas_repuestos_movimientos_con_os_v2',
       'public.ventas_repuestos_movimientos_v1(', 'public.ventas_repuestos_movimientos_con_os_v1('),
      ('ventas_repuestos_movimientos_filtrados_v1', 'date,date,text,text,text,text',
       'ventas_repuestos_movimientos_filtrados_con_os_v1',
       'public.ventas_repuestos_movimientos_v2(', 'public.ventas_repuestos_movimientos_con_os_v2('),
      ('ventas_repuestos_panorama_filtros_v1', 'date,date,text,text,text,text,text',
       'ventas_repuestos_panorama_con_os_v1',
       'public.ventas_repuestos_movimientos_filtrados_v1(', 'public.ventas_repuestos_movimientos_filtrados_con_os_v1('),
      ('ventas_repuestos_listado_filtros_v1', 'date,date,text,text,text,text,text,integer,integer,text,text,boolean',
       'ventas_repuestos_listado_con_os_v1',
       'public.ventas_repuestos_movimientos_filtrados_v1(', 'public.ventas_repuestos_movimientos_filtrados_con_os_v1(')
    ) AS pasos(original, argumentos, nuevo, antes, despues)
  LOOP
    SELECT pg_get_functiondef(to_regprocedure(format('public.%I(%s)', paso.original, paso.argumentos)))
      INTO definicion;
    IF definicion IS NULL OR strpos(definicion, 'public.' || paso.original || '(') = 0
      OR length(definicion) - length(replace(definicion, paso.antes, '')) <> length(paso.antes) THEN
      RAISE EXCEPTION 'La definición de % no coincide con la versión de Ventas esperada', paso.original;
    END IF;
    IF paso.original IN ('ventas_repuestos_panorama_filtros_v1','ventas_repuestos_listado_filtros_v1')
      AND strpos(definicion, 'has_section_access') = 0 THEN
      RAISE EXCEPTION 'Falta el control de accesos de %', paso.original;
    END IF;
    actualizacion := replace(definicion, 'public.' || paso.original || '(', 'public.' || paso.nuevo || '(');
    EXECUTE replace(actualizacion, paso.antes, paso.despues);
    EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', paso.nuevo, paso.argumentos);
  END LOOP;
END $migracion$;

GRANT EXECUTE ON FUNCTION public.ventas_repuestos_panorama_con_os_v1(date,date,text,text,text,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ventas_repuestos_listado_con_os_v1(date,date,text,text,text,text,text,integer,integer,text,text,boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
