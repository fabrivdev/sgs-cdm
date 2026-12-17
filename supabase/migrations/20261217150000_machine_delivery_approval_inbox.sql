BEGIN;

CREATE INDEX IF NOT EXISTS ordenes_servicio_entrega_chasis_idx
  ON public.ordenes_servicio_importadas (public.normalizar_chasis_notificacion(nro_chasis));

CREATE FUNCTION public.maquinaria_bandeja_aprobaciones_entrega(
  p_busqueda text DEFAULT '', p_vista text DEFAULT 'curso', p_unidad uuid DEFAULT NULL
)
RETURNS TABLE (
  id uuid, operacion_id uuid, np_numero text, cliente text, modelo text, chasis text, fecha date,
  estado text, responsables text, os_abiertas integer, accion_mia boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH acceso AS (
    SELECT public.maquinaria_gestiona_aprobaciones_entrega() AS gestiona,
      (now() AT TIME ZONE 'America/Asuncion')::date AS hoy
    WHERE public.maquinaria_acceso_aprobaciones_entrega()
  ), propias AS (
    SELECT p.id FROM public.profiles p
    WHERE p.activo AND coalesce(p.auth_user_id,p.id)=auth.uid()
  ), unidades AS MATERIALIZED (
    SELECT u.id,o.id AS operacion_id,o.np_numero::text,o.np_fecha,o.cliente_nombre,l.modelo,u.chasis,
      f.fecha_propuesta,f.documentos_en,f.servicios_en,f.firma_os,f.aprobada_en,f.comercial_id,
      f.administracion_id,f.servicios_id,f.gerencia_id,f.unidad_id IS NOT NULL AS configurada,
      (o.estado='CANCELADA' OR u.estado='CANCELADA') AS anulada,
      a.gestiona,a.hoy,
      CASE WHEN f.fecha_propuesta IS NOT NULL AND o.estado<>'CANCELADA' AND u.estado<>'CANCELADA'
        THEN public.maquinaria_control_os_entrega(u.chasis) END AS control_os
    FROM acceso a CROSS JOIN public.maquinaria_unidades_operacion u
    JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
    JOIN public.maquinaria_operaciones o ON o.id=l.operacion_id
    LEFT JOIN public.maquinaria_aprobaciones_entrega f ON f.unidad_id=u.id
    WHERE (p_unidad IS NULL OR u.id=p_unidad)
      AND (a.gestiona OR EXISTS (SELECT 1 FROM propias p WHERE p.id IN (f.comercial_id,f.administracion_id,f.servicios_id,f.gerencia_id)))
      AND (f.unidad_id IS NOT NULL OR (o.estado<>'CANCELADA' AND u.estado<>'CANCELADA'
        AND (p_unidad IS NOT NULL OR nullif(l.datos_extraidos->>'historico_pedido','') IS NULL)))
      AND (p_unidad IS NOT NULL OR
        ((p_vista <> 'iniciar' OR f.unidad_id IS NULL)
          AND (p_vista NOT IN ('curso','mias','autorizadas') OR f.unidad_id IS NOT NULL)))
      AND strpos(lower(concat_ws(' ',o.np_numero,o.cliente_nombre,l.modelo,u.chasis)),lower(coalesce(btrim(p_busqueda),''))) > 0
  ), control AS (
    SELECT u.*,
      coalesce(jsonb_array_length(u.control_os->'bloqueantes'),0) AS abiertas,
      coalesce(u.servicios_en IS NOT NULL AND u.firma_os=u.control_os->>'firma'
        AND jsonb_array_length(u.control_os->'bloqueantes')=0,false) AS servicios_ok
    FROM unidades u
  ), etapas AS (
    SELECT u.*,
      CASE
        WHEN u.anulada THEN 'anulada'
        WHEN NOT u.configurada THEN 'sin_iniciar'
        WHEN u.aprobada_en IS NOT NULL AND u.servicios_ok THEN 'autorizada'
        WHEN u.fecha_propuesta IS NULL THEN 'fecha'
        WHEN u.fecha_propuesta<u.hoy THEN 'reprogramar'
        WHEN u.documentos_en IS NULL AND NOT u.servicios_ok THEN 'documentos_servicios'
        WHEN u.documentos_en IS NULL THEN 'documentos'
        WHEN NOT u.servicios_ok THEN 'servicios'
        ELSE 'gerencia'
      END AS paso
    FROM control u
  ), bandeja AS (
    SELECT e.*, r.nombres, coalesce(r.mia,false) OR (e.paso='sin_iniciar' AND e.gestiona) AS mia
    FROM etapas e
    LEFT JOIN LATERAL (
      SELECT string_agg(DISTINCT p.nombre, ' · ' ORDER BY p.nombre) AS nombres,
        bool_or(p.id IN (SELECT id FROM propias) AND x.disponible) AS mia
      FROM (VALUES
        (e.comercial_id,e.paso IN ('fecha','reprogramar'),true),
        (e.administracion_id,e.paso IN ('documentos','documentos_servicios'),true),
        (e.servicios_id,e.paso IN ('servicios','documentos_servicios'),e.abiertas=0 AND nullif(btrim(e.chasis),'') IS NOT NULL),
        (e.gerencia_id,e.paso='gerencia',true)
      ) x(id,pendiente,disponible)
      JOIN public.profiles p ON p.id=x.id
      WHERE x.pendiente
    ) r ON true
  )
  SELECT b.id,b.operacion_id,b.np_numero,b.cliente_nombre,b.modelo,b.chasis,b.fecha_propuesta,
    b.paso,b.nombres,b.abiertas,b.mia
  FROM bandeja b
  WHERE p_unidad IS NOT NULL OR CASE p_vista
    WHEN 'curso' THEN b.paso NOT IN ('sin_iniciar','anulada','autorizada')
    WHEN 'mias' THEN b.mia AND b.paso<>'sin_iniciar'
    WHEN 'iniciar' THEN b.paso='sin_iniciar'
    WHEN 'autorizadas' THEN b.paso='autorizada'
    WHEN 'todas' THEN true ELSE false END
  ORDER BY CASE b.paso WHEN 'reprogramar' THEN 0 ELSE 1 END,
    b.fecha_propuesta ASC NULLS LAST,b.np_fecha DESC NULLS LAST,b.id;
$$;

REVOKE ALL ON FUNCTION public.maquinaria_bandeja_aprobaciones_entrega(text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.maquinaria_bandeja_aprobaciones_entrega(text,text,uuid) TO authenticated;

COMMIT;
