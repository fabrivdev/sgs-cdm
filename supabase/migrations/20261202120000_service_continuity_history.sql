BEGIN;

CREATE FUNCTION public.servicios_continuidad_ultima_atencion_v1(p_inicio_actual date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO pg_catalog, public, pg_temp
SET timezone TO 'UTC'
AS $function$
DECLARE resultado jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce((
    (public.has_role(auth.uid(),'superadmin'::public.app_role)
      OR public.has_role(auth.uid(),'admin'::public.app_role)
      OR public.has_role(auth.uid(),'gerencia'::public.app_role))
    AND (public.has_role(auth.uid(),'superadmin'::public.app_role) OR public.has_module_access(auth.uid(),'parque'))
    AND public.has_section_access(auth.uid(),'parque.maquinas')
    AND public.has_section_access(auth.uid(),'parque.clientes')
    AND public.has_section_access(auth.uid(),'servicios.ordenes')
  ), false) THEN
    RAISE EXCEPTION 'Sin acceso al historial de continuidad' USING ERRCODE='42501';
  END IF;

  IF p_inicio_actual IS NULL OR NOT isfinite(p_inicio_actual) THEN
    RAISE EXCEPTION 'Fecha de inicio inválida' USING ERRCODE='22023';
  END IF;

  -- Misma atribución y evidencia que parque_cobertura_unificada_v1, sin facturación.
  WITH maquinas AS MATERIALIZED (
    SELECT cliente_id, public.parque_normalizar_clave(serie) AS chasis
    FROM public.parque_maquinas
    WHERE activo IS TRUE AND cliente_id IS NOT NULL
  ),
  unicas AS (
    SELECT o.os_numero, min(m.cliente_id::text)::uuid AS cliente_id
    FROM public.ordenes_servicio_importadas o
    JOIN maquinas m ON m.chasis <> '' AND m.chasis = public.parque_normalizar_clave(o.nro_chasis)
    WHERE public.parque_normalizar_clave(o.situacion_os) NOT IN ('ANULADA','ANULADO','CANCELADA','CANCELADO')
    GROUP BY o.os_numero
    HAVING count(DISTINCT m.cliente_id) = 1
  ),
  ordenes AS MATERIALIZED (
    SELECT o.os_numero, o.trabajo_id, o.fecha_cierre_os, o.fecha_abierta_os, u.cliente_id,
      lower(trim(coalesce(o.situacion_os,''))) AS situacion
    FROM public.ordenes_servicio_importadas o JOIN unicas u USING (os_numero)
  ),
  eventos AS (
    SELECT cliente_id, coalesce(fecha_cierre_os::date, fecha_abierta_os::date) AS fecha
    FROM ordenes
    WHERE situacion LIKE '%cerrad%'
      AND (fecha_cierre_os IS NULL OR fecha_abierta_os IS NULL OR fecha_cierre_os >= fecha_abierta_os)
    UNION ALL
    SELECT o.cliente_id, j.fecha::date
    FROM ordenes o JOIN public.trabajos t ON t.id = o.trabajo_id
    JOIN public.servicio_jornadas j ON j.servicio_id = t.legacy_servicio_id
    WHERE o.situacion LIKE '%abiert%' AND j.estado::text = 'Completado'
  ),
  ultima_atencion AS (
    SELECT cliente_id, max(fecha) AS fecha
    FROM eventos
    WHERE fecha < p_inicio_actual
    GROUP BY cliente_id
  )
  SELECT coalesce(jsonb_object_agg(cliente_id, fecha), '{}'::jsonb)
  INTO resultado FROM ultima_atencion;

  RETURN resultado;
END;
$function$;

REVOKE ALL ON FUNCTION public.servicios_continuidad_ultima_atencion_v1(date) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.servicios_continuidad_ultima_atencion_v1(date) TO authenticated;

COMMIT;
