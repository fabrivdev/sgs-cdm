BEGIN;

CREATE OR REPLACE FUNCTION public.parque_reconstruir_indice_factura_os()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_total integer;
BEGIN
  LOCK TABLE public.parque_factura_os_cliente IN SHARE ROW EXCLUSIVE MODE;

  WITH candidatos AS (
    SELECT DISTINCT
      public.parque_normalizar_clave(token.factura) AS factura_clave,
      pm.cliente_id,
      nullif(upper(trim(pm.marca::text)), '') AS marca
    FROM public.ordenes_servicio_importadas osi
    CROSS JOIN LATERAL regexp_split_to_table(coalesce(osi.factura, ''), ';') AS token(factura)
    JOIN public.parque_maquinas pm
      ON public.parque_normalizar_clave(pm.serie) = public.parque_normalizar_clave(osi.nro_chasis)
    WHERE pm.cliente_id IS NOT NULL
      AND public.parque_normalizar_clave(pm.serie) <> ''
      AND public.parque_normalizar_clave(token.factura) <> ''
  ), atribuciones AS MATERIALIZED (
    SELECT
      factura_clave,
      min(cliente_id::text)::uuid AS cliente_id,
      CASE WHEN count(DISTINCT marca) FILTER (WHERE marca IS NOT NULL) = 1
        THEN min(marca) FILTER (WHERE marca IS NOT NULL) END AS marca
    FROM candidatos
    GROUP BY factura_clave
    HAVING count(DISTINCT cliente_id) = 1
  ), retiradas AS (
    DELETE FROM public.parque_factura_os_cliente existente
    WHERE NOT EXISTS (
      SELECT 1 FROM atribuciones actual WHERE actual.factura_clave = existente.factura_clave
    )
  ), actualizadas AS (
    INSERT INTO public.parque_factura_os_cliente AS existente (factura_clave, cliente_id, marca)
    SELECT factura_clave, cliente_id, marca FROM atribuciones
    ON CONFLICT (factura_clave) DO UPDATE
    SET cliente_id = EXCLUDED.cliente_id, marca = EXCLUDED.marca
    WHERE ROW(existente.cliente_id, existente.marca)
      IS DISTINCT FROM ROW(EXCLUDED.cliente_id, EXCLUDED.marca)
  )
  SELECT count(*) INTO v_total FROM atribuciones;

  RETURN v_total;
END;
$$;

COMMIT;
