-- Aggregate the service cost center without exposing journal entries.
CREATE OR REPLACE FUNCTION public.servicios_resultado_operativo_v1(p_desde date, p_hasta date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce((
    (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'gerencia'::public.app_role))
    AND public.has_section_access(auth.uid(), 'servicios.ordenes')
    AND public.has_section_access(auth.uid(), 'servicios.ventas')
  ), false) THEN RAISE EXCEPTION 'Sin acceso al resultado operativo de Servicios' USING ERRCODE = '42501'; END IF;

  IF p_desde IS NULL OR p_hasta IS NULL OR p_hasta < p_desde OR p_hasta > p_desde + interval '2 years' THEN
    RAISE EXCEPTION 'Período inválido para el resultado operativo' USING ERRCODE = '22023';
  END IF;

  WITH corte AS (
    SELECT id, fecha_desde, fecha_hasta FROM public.totvs_mayor_cargas
    WHERE estado = 'COMPLETA'
    ORDER BY completado_en DESC NULLS LAST, id DESC LIMIT 1
  ), movimientos AS (
    SELECT date_trunc('month', m.fecha_movimiento)::date AS mes,
      m.cuenta_codigo AS cuenta, m.cuenta_descripcion AS descripcion,
      translate(upper(coalesce(m.historial, '')), 'ÁÉÍÓÚÑÜ', 'AEIOUNU') AS historial,
      -round(m.importe_usd, 2) AS impacto
    FROM corte c
    JOIN public.totvs_mayor_carga_movimientos cm ON cm.carga_id = c.id
    JOIN public.totvs_mayor_movimientos m ON m.id = cm.movimiento_id
    WHERE m.centro_costo = '101002' AND m.tipo_saldo = '1' AND NOT m.es_apertura
      AND m.fecha_movimiento BETWEEN p_desde AND p_hasta
      AND (left(m.cuenta_codigo, 1) = '4' OR left(m.cuenta_codigo, 3) IN ('511', '513'))
      AND NOT EXISTS (SELECT FROM public.totvs_mayor_cuarentena q WHERE q.movimiento_id = m.id AND NOT q.resuelta)
  ), clasificados AS (
    SELECT *, CASE
      WHEN cuenta = '41111002' AND historial LIKE '%CAMPOS DEL MANANA%' THEN 'interno'
      WHEN cuenta IN ('41111002', '41112001') AND (historial LIKE '%MANO DE OBRA%' OR historial ~ '[[:<:]](KM|KILOMETRAJE)[[:>:]]') THEN 'mo_km'
      WHEN cuenta IN ('41111002', '41112001') THEN 'externo_otro'
      WHEN left(cuenta, 1) = '4' THEN 'ajustes'
      WHEN left(cuenta, 5) = '51311' THEN 'nomina'
      WHEN left(cuenta, 5) IN ('51313', '51316') OR cuenta = '51322002' THEN 'movilidad'
      WHEN left(cuenta, 3) = '511' THEN 'otros_costos'
      ELSE 'gastos'
    END AS grupo FROM movimientos
  ), cuentas AS (
    SELECT mes, grupo, cuenta, max(descripcion) AS descripcion, sum(impacto) AS impacto
    FROM clasificados GROUP BY mes, grupo, cuenta
  ), meses AS (
    SELECT a.mes, coalesce(pe.estado, 'SIN_CONFIRMAR') AS estado,
      greatest(a.mes, p_desde, c.fecha_desde) AS desde,
      least((a.mes + interval '1 month - 1 day')::date, p_hasta, c.fecha_hasta) AS hasta,
      jsonb_agg(jsonb_build_object('grupo', a.grupo, 'cuenta', a.cuenta,
        'descripcion', a.descripcion, 'impacto', a.impacto) ORDER BY a.grupo, a.cuenta) AS cuentas
    FROM cuentas a CROSS JOIN corte c LEFT JOIN public.totvs_mayor_periodos_estado pe ON pe.periodo = a.mes
    GROUP BY a.mes, pe.estado, c.fecha_desde, c.fecha_hasta
  )
  SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.mes), '[]'::jsonb) INTO v_result FROM meses m;
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.servicios_resultado_operativo_v1(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.servicios_resultado_operativo_v1(date, date) TO authenticated;
NOTIFY pgrst, 'reload schema';
