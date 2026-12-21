BEGIN;

-- Un reemplazo de la foto de TOTVS vuelve a insertar las filas. Las reservas
-- de pedidos facturados/cerrados son historia y no se vuelven a crear.
-- Los disparadores que protegen reservas explícitas se mantienen instalados.

CREATE OR REPLACE FUNCTION public.parque_reemplazar_stock_maquinas(
  p_carga_id uuid,
  p_filas jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_fila jsonb;
  v_insertadas integer := 0;
  v_con_chasis integer := 0;
  v_avisos integer := 0;
  v_unidad_id uuid;
  v_parque_origen_id uuid;
  v_datos_anteriores jsonb;
  v_vinculo_temporal_id bigint;
  v_stock_key text;
  v_chasis_normalizado text;
BEGIN
  IF auth.uid() IS NOT NULL
     AND NOT public.has_role(auth.uid(), 'admin'::public.app_role)
     AND NOT public.has_role(auth.uid(), 'superadmin'::public.app_role) THEN
    RAISE EXCEPTION 'Solo administradores pueden reemplazar el stock de maquinas'
      USING ERRCODE = '42501';
  END IF;

  IF p_carga_id IS NULL OR jsonb_typeof(p_filas) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'La carga y las filas de stock son obligatorias';
  END IF;

  CREATE TEMP TABLE IF NOT EXISTS maquinaria_stock_vinculos_anteriores (
    id bigserial PRIMARY KEY,
    stock_key text,
    chasis_normalizado text,
    unidad_operacion_id uuid,
    parque_origen_id uuid,
    datos_fuente jsonb
  ) ON COMMIT DROP;
  TRUNCATE pg_temp.maquinaria_stock_vinculos_anteriores;

  INSERT INTO pg_temp.maquinaria_stock_vinculos_anteriores (
    stock_key, chasis_normalizado, unidad_operacion_id, parque_origen_id, datos_fuente
  )
  SELECT
    s.stock_key,
    public.normalizar_chasis_notificacion(s.chasis),
    s.unidad_operacion_id,
    s.parque_origen_id,
    s.datos_fuente
  FROM public.parque_stock_maquinas s
  WHERE s.unidad_operacion_id IS NOT NULL
     OR s.parque_origen_id IS NOT NULL;

  DELETE FROM public.parque_stock_maquinas
  WHERE id IS NOT NULL;

  FOR v_fila IN SELECT value FROM jsonb_array_elements(p_filas)
  LOOP
    IF nullif(btrim(v_fila->>'producto_codigo'), '') IS NULL THEN
      CONTINUE;
    END IF;

    v_chasis_normalizado := public.normalizar_chasis_notificacion(v_fila->>'chasis');
    v_stock_key := coalesce(
      nullif(btrim(v_fila->>'stock_key'), ''),
      CASE
        WHEN v_chasis_normalizado IS NOT NULL THEN 'CHASIS:' || v_chasis_normalizado
        ELSE concat_ws(':',
          'PRODUCTO',
          public.parque_normalizar_clave(v_fila->>'producto_codigo'),
          public.parque_normalizar_clave(v_fila->>'sucursal'),
          public.parque_normalizar_clave(v_fila->>'deposito'),
          coalesce(v_fila->>'source_row', '0')
        )
      END
    );

    v_unidad_id := NULL;
    v_parque_origen_id := NULL;
    v_datos_anteriores := '{}'::jsonb;
    v_vinculo_temporal_id := NULL;
    -- La foto de stock conserva el saldo y el origen, pero solo restaura
    -- una reserva operativa si el pedido admite reservas.
    SELECT va.id,
      CASE WHEN o.estado NOT IN ('FACTURADA', 'CERRADA', 'CANCELADA') THEN va.unidad_operacion_id END,
      va.parque_origen_id, va.datos_fuente
      INTO v_vinculo_temporal_id, v_unidad_id, v_parque_origen_id, v_datos_anteriores
    FROM pg_temp.maquinaria_stock_vinculos_anteriores va
    LEFT JOIN public.maquinaria_unidades_operacion u ON u.id = va.unidad_operacion_id
    LEFT JOIN public.maquinaria_operacion_lineas l ON l.id = u.linea_id
    LEFT JOIN public.maquinaria_operaciones o ON o.id = l.operacion_id
    WHERE (va.unidad_operacion_id IS NOT NULL
       OR va.parque_origen_id IS NOT NULL)
      AND (
        va.stock_key = v_stock_key
        OR (
          v_chasis_normalizado IS NOT NULL
          AND va.chasis_normalizado = v_chasis_normalizado
        )
      )
    ORDER BY (va.stock_key = v_stock_key) DESC, va.id
    LIMIT 1;

    INSERT INTO public.parque_stock_maquinas (
      producto_codigo, stock_key, source_row, sucursal, filial_original,
      deposito, tipo, marca, modelo, estado, chasis, saldo_actual, carga_id,
      datos_fuente, unidad_operacion_id, parque_origen_id, importado_en
    ) VALUES (
      btrim(v_fila->>'producto_codigo'), v_stock_key,
      nullif(v_fila->>'source_row', '')::integer,
      nullif(v_fila->>'sucursal', '')::public.sucursal,
      nullif(btrim(v_fila->>'filial_original'), ''),
      nullif(btrim(v_fila->>'deposito'), ''),
      nullif(btrim(v_fila->>'tipo'), ''),
      nullif(btrim(v_fila->>'marca'), ''),
      nullif(btrim(v_fila->>'modelo'), ''),
      CASE WHEN v_fila->>'estado' IN ('Nuevo', 'Usado') THEN v_fila->>'estado' END,
      nullif(btrim(v_fila->>'chasis'), ''),
      coalesce(nullif(v_fila->>'saldo_actual', '')::numeric, 0),
      p_carga_id,
      coalesce(v_datos_anteriores, '{}'::jsonb) || coalesce(v_fila->'datos_fuente', '{}'::jsonb),
      v_unidad_id, v_parque_origen_id, now()
    );

    IF v_vinculo_temporal_id IS NOT NULL THEN
      UPDATE pg_temp.maquinaria_stock_vinculos_anteriores
      SET unidad_operacion_id = NULL,
          parque_origen_id = NULL
      WHERE id = v_vinculo_temporal_id;
    END IF;

    v_insertadas := v_insertadas + 1;
    IF v_chasis_normalizado IS NOT NULL THEN
      v_con_chasis := v_con_chasis + 1;
    END IF;
  END LOOP;

  v_avisos := public.generar_notificaciones_stock_en_parque(p_carga_id);

  RETURN jsonb_build_object(
    'filas_insertadas', v_insertadas,
    'filas_con_chasis', v_con_chasis,
    'filas_sin_chasis', v_insertadas - v_con_chasis,
    'reservas_conservadas', (
      SELECT count(*) FROM public.parque_stock_maquinas
      WHERE unidad_operacion_id IS NOT NULL
    ),
    'transferencias_conservadas', (
      SELECT count(*) FROM public.parque_stock_maquinas
      WHERE parque_origen_id IS NOT NULL
    ),
    'avisos_parque', v_avisos
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.maquinaria_vincular_stock_importado_recibido()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_unidad_id uuid;
  v_coincidencias integer;
  v_abastecimiento text;
  v_pedido_estado text;
  v_reservable boolean;
BEGIN
  IF public.normalizar_chasis_notificacion(NEW.chasis) IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.unidad_operacion_id IS NOT NULL THEN
    SELECT l.abastecimiento, o.estado INTO v_abastecimiento, v_pedido_estado
    FROM public.maquinaria_unidades_operacion u
    JOIN public.maquinaria_operacion_lineas l ON l.id = u.linea_id
    JOIN public.maquinaria_operaciones o ON o.id = l.operacion_id
    WHERE u.id = NEW.unidad_operacion_id;
    -- Una asignación explícita a un pedido finalizado pasa al validador
    -- existente, que la rechaza. No se transforma en una reserva automática.
    IF v_abastecimiento IS DISTINCT FROM 'IMPORTAR'
       OR v_pedido_estado IN ('FACTURADA', 'CERRADA', 'CANCELADA') THEN
      RETURN NEW;
    END IF;
    -- Las reservas IMPORTAR preservadas por el reemplazo de stock tambien
    -- deben volver a demostrar que el chasis es unico y exacto.
    NEW.unidad_operacion_id := NULL;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.parque_stock_maquinas s
    WHERE s.id IS DISTINCT FROM NEW.id
      AND public.normalizar_chasis_notificacion(s.chasis)
        = public.normalizar_chasis_notificacion(NEW.chasis)
  ) THEN
    UPDATE public.parque_stock_maquinas
    SET unidad_operacion_id = NULL
    WHERE id IS DISTINCT FROM NEW.id
      AND public.normalizar_chasis_notificacion(chasis)
        = public.normalizar_chasis_notificacion(NEW.chasis)
      AND unidad_operacion_id IS NOT NULL;
    NEW.unidad_operacion_id := NULL;
    RETURN NEW;
  END IF;

  SELECT count(*), min(iu.unidad_id::text)::uuid,
    bool_and(o.estado NOT IN ('FACTURADA', 'CERRADA'))
  INTO v_coincidencias, v_unidad_id, v_reservable
  FROM public.maquinaria_importacion_unidades iu
  JOIN public.maquinaria_unidades_operacion u ON u.id = iu.unidad_id
  JOIN public.maquinaria_operacion_lineas l ON l.id = u.linea_id
  JOIN public.maquinaria_operaciones o ON o.id = l.operacion_id
  WHERE iu.activa
    AND iu.vinculo_manual
    AND iu.ata IS NOT NULL
    AND l.abastecimiento = 'IMPORTAR'
    AND o.estado <> 'CANCELADA'
    AND public.normalizar_chasis_notificacion(iu.chasis)
      = public.normalizar_chasis_notificacion(NEW.chasis);

  IF v_coincidencias = 1 AND v_reservable AND NOT EXISTS (
    SELECT 1 FROM public.parque_stock_maquinas s
    WHERE s.unidad_operacion_id = v_unidad_id
      AND s.id IS DISTINCT FROM NEW.id
  ) THEN
    NEW.unidad_operacion_id := v_unidad_id;
  END IF;
  RETURN NEW;
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
