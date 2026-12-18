BEGIN;

ALTER TABLE public.maquinaria_pendientes_entrega
  ADD COLUMN unidad_id uuid REFERENCES public.maquinaria_unidades_operacion(id) ON DELETE SET NULL;
CREATE INDEX maquinaria_pendientes_entrega_unidad_idx ON public.maquinaria_pendientes_entrega(unidad_id)
  WHERE unidad_id IS NOT NULL;

-- Preserve controls that still matched the previous validation before narrowing the scope.
CREATE TEMP TABLE controles_entrega_vigentes ON COMMIT DROP AS
SELECT f.unidad_id
FROM public.maquinaria_entrega_aprobacion_unidad f
WHERE f.servicios_en IS NOT NULL
  AND f.firma=public.maquinaria_control_entrega_unidad(f.unidad_id)->>'firma';

WITH unicas AS (
  SELECT l.operacion_id,(array_agg(u.id))[1] AS unidad_id
  FROM public.maquinaria_operacion_lineas l
  JOIN public.maquinaria_unidades_operacion u ON u.linea_id=l.id
  GROUP BY l.operacion_id
  HAVING count(*)=1 AND bool_and(u.estado<>'CANCELADA')
)
UPDATE public.maquinaria_pendientes_entrega t SET unidad_id=u.unidad_id
FROM unicas u WHERE u.operacion_id=t.operacion_id AND t.unidad_id IS NULL;

CREATE FUNCTION public.maquinaria_guardar_pendiente_entrega_v3(
  p_operacion_id uuid, p_id uuid, p_pendiente text, p_proxima_accion text, p_responsable_id uuid,
  p_vencimiento date, p_llegada_prevista date, p_fecha_necesaria date, p_referencia text,
  p_estado text, p_version timestamptz, p_tipo text, p_requisitos uuid[], p_unidad_id uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  usuario uuid := auth.uid();
  acceso boolean := public.maquinaria_acceso_pendientes_entrega();
  actor text;
  nombre_responsable text;
  anteriores uuid[] := ARRAY[]::uuid[];
  requisitos uuid[];
  anterior public.maquinaria_pendientes_entrega%ROWTYPE;
  guardado public.maquinaria_pendientes_entrega%ROWTYPE;
  tipo_nuevo text;
  unidad uuid;
  unidades uuid[];
BEGIN
  IF usuario IS NULL OR (NOT acceso AND NOT EXISTS (
    SELECT 1 FROM public.maquinaria_pendientes_entrega m JOIN public.profiles p ON p.id = m.responsable_id
    WHERE m.id = p_id AND m.operacion_id = p_operacion_id AND p.activo AND coalesce(p.auth_user_id, p.id) = usuario
  )) THEN RAISE EXCEPTION 'Sin permiso para modificar este pendiente' USING ERRCODE = '42501'; END IF;

  -- Todas las ediciones de una NP comparten el bloqueo, incluido el grafo.
  PERFORM 1 FROM public.maquinaria_operaciones WHERE id = p_operacion_id AND estado <> 'CANCELADA' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La nota de pedido no existe o está anulada'; END IF;

  IF p_id IS NOT NULL THEN
    SELECT * INTO STRICT anterior FROM public.maquinaria_pendientes_entrega
      WHERE id = p_id AND operacion_id = p_operacion_id FOR UPDATE;
    IF NOT ((acceso AND (public.maquinaria_puede_gestionar_flujo() IS TRUE OR anterior.creado_por = usuario))
      OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = anterior.responsable_id
        AND p.activo AND coalesce(p.auth_user_id, p.id) = usuario)) THEN
      RAISE EXCEPTION 'Sin permiso para modificar este pendiente' USING ERRCODE = '42501';
    END IF;
    IF anterior.actualizado_en IS DISTINCT FROM p_version THEN
      RAISE EXCEPTION 'El pendiente cambió. Cerrá la edición y volvé a abrirlo.';
    END IF;
    SELECT coalesce(array_agg(d.requisito_id ORDER BY d.requisito_id), ARRAY[]::uuid[]) INTO anteriores
    FROM public.maquinaria_dependencias_entrega d WHERE d.pendiente_id = p_id;
  END IF;

  unidad := coalesce(p_unidad_id,anterior.unidad_id);
  IF unidad IS NULL AND p_id IS NULL THEN
    SELECT array_agg(u.id) INTO unidades
    FROM public.maquinaria_unidades_operacion u
    JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
    WHERE l.operacion_id=p_operacion_id AND u.estado<>'CANCELADA';
    IF cardinality(unidades)=1 THEN unidad:=unidades[1]; END IF;
    IF unidad IS NULL THEN RAISE EXCEPTION 'Elegí la máquina a la que corresponde el pendiente'; END IF;
  END IF;
  IF unidad IS DISTINCT FROM anterior.unidad_id AND NOT acceso THEN
    RAISE EXCEPTION 'Solo Operaciones puede cambiar la máquina del pendiente' USING ERRCODE='42501';
  END IF;
  IF unidad IS DISTINCT FROM anterior.unidad_id AND NOT EXISTS (
    SELECT 1 FROM public.maquinaria_unidades_operacion u
    JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
    WHERE u.id=unidad AND l.operacion_id=p_operacion_id AND u.estado<>'CANCELADA'
  ) THEN RAISE EXCEPTION 'La máquina debe estar activa y pertenecer a la nota de pedido'; END IF;

  -- NULL permite que el cliente anterior conserve categoría y dependencias.
  SELECT coalesce(array_agg(DISTINCT r ORDER BY r), ARRAY[]::uuid[]) INTO requisitos
  FROM unnest(coalesce(p_requisitos, anteriores)) r;
  tipo_nuevo := coalesce(p_tipo, anterior.tipo, 'OTROS');
  IF NOT acceso AND (requisitos IS DISTINCT FROM anteriores OR tipo_nuevo IS DISTINCT FROM anterior.tipo
    OR p_responsable_id IS DISTINCT FROM anterior.responsable_id OR btrim(p_pendiente) IS DISTINCT FROM anterior.pendiente) THEN
    RAISE EXCEPTION 'Solo Operaciones puede cambiar el responsable, el tipo o las dependencias' USING ERRCODE = '42501';
  END IF;
  IF p_responsable_id IS NOT NULL THEN
    SELECT p.nombre INTO nombre_responsable FROM public.profiles p
    WHERE p.id = p_responsable_id AND (p.activo OR p.id = anterior.responsable_id);
    IF NOT FOUND THEN RAISE EXCEPTION 'Elegí una persona activa'; END IF;
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(requisitos) r LEFT JOIN public.maquinaria_pendientes_entrega m ON m.id = r
    WHERE m.operacion_id IS DISTINCT FROM p_operacion_id OR m.id = p_id
  ) THEN RAISE EXCEPTION 'Los requisitos deben ser otras tareas de la misma nota de pedido'; END IF;
  IF p_id IS NOT NULL AND EXISTS (
    WITH RECURSIVE cadena(id) AS (
      SELECT unnest(requisitos)
      UNION
      SELECT d.requisito_id FROM cadena c JOIN public.maquinaria_dependencias_entrega d ON d.pendiente_id = c.id
    ) SELECT 1 FROM cadena WHERE id = p_id
  ) THEN RAISE EXCEPTION 'La dependencia formaría un ciclo'; END IF;
  IF p_estado = 'RESUELTO' AND EXISTS (
    SELECT 1 FROM public.maquinaria_pendientes_entrega m WHERE m.id = ANY(requisitos) AND m.estado <> 'RESUELTO'
  ) THEN RAISE EXCEPTION 'Completá los requisitos antes de cerrar esta tarea'; END IF;
  IF anterior.estado = 'RESUELTO' AND p_estado <> 'RESUELTO' AND EXISTS (
    SELECT 1 FROM public.maquinaria_dependencias_entrega d
    JOIN public.maquinaria_pendientes_entrega m ON m.id = d.pendiente_id
    WHERE d.requisito_id = p_id AND m.estado = 'RESUELTO'
  ) THEN RAISE EXCEPTION 'Reabrí primero las tareas resueltas que dependen de esta'; END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.maquinaria_pendientes_entrega
      (operacion_id, pendiente, proxima_accion, responsable_id, vencimiento, llegada_prevista,
       fecha_necesaria, referencia, estado, creado_por, tipo, resuelto_en, unidad_id)
    VALUES (p_operacion_id, btrim(p_pendiente), btrim(p_proxima_accion), p_responsable_id, p_vencimiento,
      p_llegada_prevista, p_fecha_necesaria, nullif(btrim(p_referencia), ''), p_estado, usuario, tipo_nuevo,
      CASE WHEN p_estado = 'RESUELTO' THEN clock_timestamp() END, unidad)
    RETURNING * INTO guardado;
  ELSE
    UPDATE public.maquinaria_pendientes_entrega SET
      pendiente = btrim(p_pendiente), proxima_accion = btrim(p_proxima_accion), responsable_id = p_responsable_id,
      vencimiento = p_vencimiento, llegada_prevista = p_llegada_prevista, fecha_necesaria = p_fecha_necesaria,
      referencia = nullif(btrim(p_referencia), ''), estado = p_estado, tipo = tipo_nuevo, unidad_id = unidad, actualizado_en = clock_timestamp(),
      resuelto_en = CASE WHEN p_estado = 'RESUELTO' THEN coalesce(anterior.resuelto_en, clock_timestamp()) END
    WHERE id = anterior.id RETURNING * INTO guardado;
  END IF;
  IF requisitos IS DISTINCT FROM anteriores THEN
    DELETE FROM public.maquinaria_dependencias_entrega WHERE pendiente_id = guardado.id;
    INSERT INTO public.maquinaria_dependencias_entrega (pendiente_id, requisito_id)
    SELECT guardado.id, unnest(requisitos);
  END IF;

  SELECT p.nombre INTO actor FROM public.profiles p WHERE coalesce(p.auth_user_id, p.id) = usuario
    ORDER BY p.activo DESC, (p.auth_user_id = usuario) DESC NULLS LAST, p.id LIMIT 1;
  INSERT INTO public.maquinaria_pendientes_entrega_historial (pendiente_id, actor_nombre, cambio)
  VALUES (guardado.id, coalesce(actor, 'Usuario de SIG'), jsonb_build_object(
    'pendiente', guardado.pendiente, 'unidad_id', guardado.unidad_id, 'responsable', nombre_responsable, 'accion', guardado.proxima_accion,
    'vencimiento', guardado.vencimiento, 'estado', guardado.estado, 'referencia', guardado.referencia,
    'llegada_prevista', guardado.llegada_prevista, 'fecha_necesaria', guardado.fecha_necesaria, 'tipo', tipo_nuevo,
    'requisitos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'pendiente', m.pendiente) ORDER BY m.pendiente, m.id), '[]')
      FROM public.maquinaria_pendientes_entrega m WHERE m.id = ANY(requisitos))));
  RETURN guardado.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.maquinaria_guardar_pendiente_entrega_v2(
  p_operacion_id uuid, p_id uuid, p_pendiente text, p_proxima_accion text, p_responsable_id uuid,
  p_vencimiento date, p_llegada_prevista date, p_fecha_necesaria date, p_referencia text,
  p_estado text, p_version timestamptz, p_tipo text, p_requisitos uuid[]
) RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.maquinaria_guardar_pendiente_entrega_v3(p_operacion_id,p_id,p_pendiente,p_proxima_accion,p_responsable_id,
    p_vencimiento,p_llegada_prevista,p_fecha_necesaria,p_referencia,p_estado,p_version,p_tipo,p_requisitos,NULL)
$$;

CREATE FUNCTION public.maquinaria_listar_pendientes_entrega_v3(
  p_operacion_id uuid DEFAULT NULL, p_avisos boolean DEFAULT false, p_personales boolean DEFAULT false
)
RETURNS TABLE (
  id uuid, operacion_id uuid, np_numero text, cliente_nombre text, pendiente text, proxima_accion text,
  responsable_id uuid, responsable_nombre text, es_mio boolean, vencimiento date, llegada_prevista date,
  fecha_necesaria date, referencia text, estado text, semaforo text, aviso text, editable boolean,
  actualizado_en timestamptz, tipo text, bloqueada boolean, requisitos jsonb, puede_planificar boolean, unidad_id uuid, maquina text, chasis text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT v.*,m.unidad_id,coalesce(l.modelo,l.producto),CASE WHEN l.id IS NOT NULL THEN u.chasis END
  FROM public.maquinaria_listar_pendientes_entrega_v2(p_operacion_id,p_avisos,p_personales) v
  JOIN public.maquinaria_pendientes_entrega m ON m.id=v.id
  LEFT JOIN public.maquinaria_unidades_operacion u ON u.id=m.unidad_id
  LEFT JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id AND l.operacion_id=m.operacion_id
  ORDER BY CASE v.aviso WHEN 'Vencido' THEN 0 WHEN 'Dependencia en riesgo' THEN 1
    WHEN 'Llegada fuera de plazo' THEN 2 WHEN 'Sin responsable' THEN 3 WHEN 'Responsable sin avisos' THEN 4
    WHEN 'Vence hoy' THEN 5 WHEN 'Próximo a vencer' THEN 6 WHEN 'Lista para iniciar' THEN 7 ELSE 8 END,
    v.vencimiento,v.id
$$;
CREATE OR REPLACE FUNCTION public.maquinaria_control_entrega_unidad(p_unidad uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  WITH unidad AS (
    SELECT u.id,u.chasis,l.operacion_id,public.maquinaria_control_os_entrega(u.chasis) AS os
    FROM public.maquinaria_unidades_operacion u JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
    WHERE u.id=p_unidad
  )
  SELECT jsonb_build_object(
    'firma',md5(jsonb_build_array(u.os->>'firma',
      (SELECT jsonb_agg(jsonb_build_array(t.id,t.estado,t.resuelto_en) ORDER BY t.id)
       FROM public.maquinaria_pendientes_entrega t WHERE t.operacion_id=u.operacion_id AND t.unidad_id=u.id))::text),
    'bloqueada',public.normalizar_chasis_notificacion(u.chasis) IS NULL OR jsonb_array_length(u.os->'bloqueantes')>0
      OR EXISTS (SELECT 1 FROM public.maquinaria_pendientes_entrega t WHERE t.operacion_id=u.operacion_id AND t.unidad_id=u.id AND t.estado<>'RESUELTO'),
    'maquinas',jsonb_build_array(jsonb_build_object('id',u.id,'chasis',u.chasis,'os',u.os->'bloqueantes')),
    'pendientes',coalesce((SELECT jsonb_agg(jsonb_build_object('id',t.id,'pendiente',t.pendiente,'tipo',t.tipo,'estado',t.estado)
      ORDER BY t.tipo,t.pendiente,t.id) FROM public.maquinaria_pendientes_entrega t
      WHERE t.operacion_id=u.operacion_id AND t.unidad_id=u.id AND t.estado<>'RESUELTO'),'[]'::jsonb)
  ) FROM unidad u
$$;

CREATE FUNCTION public.maquinaria_resumen_pendientes_maquina(p_unidades uuid[])
RETURNS TABLE(unidad_id uuid,tipo text,cantidad integer,vencidos integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH unidades_visibles AS MATERIALIZED (
    SELECT u.id,l.operacion_id
    FROM (
      SELECT DISTINCT entrada.id FROM unnest(p_unidades) AS entrada(id)
      ORDER BY entrada.id LIMIT 101
    ) solicitada
    JOIN public.maquinaria_unidades_operacion u ON u.id=solicitada.id
    JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
    JOIN public.maquinaria_operaciones o ON o.id=l.operacion_id
    WHERE public.maquinaria_acceso_aprobaciones_entrega()
      AND u.estado<>'CANCELADA' AND o.estado<>'CANCELADA'
      AND public.maquinaria_puede_ver_entrega_unidad(u.id,l.operacion_id)
  )
  SELECT v.id,t.tipo::text,count(*)::integer,
    count(*) FILTER (WHERE t.vencimiento<(now() AT TIME ZONE 'America/Asuncion')::date)::integer
  FROM unidades_visibles v JOIN public.maquinaria_pendientes_entrega t ON t.operacion_id=v.operacion_id AND t.unidad_id=v.id
  WHERE t.estado<>'RESUELTO'
  GROUP BY v.id,t.tipo
  ORDER BY v.id,t.tipo
$$;

-- Keep the legacy response shape for deployed clients while excluding ambiguous tasks.
CREATE OR REPLACE FUNCTION public.maquinaria_resumen_pendientes_entrega(p_unidades uuid[])
RETURNS TABLE(operacion_id uuid,tipo text,cantidad integer,vencidos integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT l.operacion_id,r.tipo,sum(r.cantidad)::integer,sum(r.vencidos)::integer
  FROM public.maquinaria_resumen_pendientes_maquina(p_unidades) r
  JOIN public.maquinaria_unidades_operacion u ON u.id=r.unidad_id
  JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
  GROUP BY l.operacion_id,r.tipo
  ORDER BY l.operacion_id,r.tipo
$$;

UPDATE public.maquinaria_entrega_aprobacion_unidad f
SET firma=public.maquinaria_control_entrega_unidad(f.unidad_id)->>'firma'
FROM controles_entrega_vigentes v
WHERE v.unidad_id=f.unidad_id AND NOT (public.maquinaria_control_entrega_unidad(f.unidad_id)->>'bloqueada')::boolean;

REVOKE ALL ON FUNCTION public.maquinaria_listar_pendientes_entrega_v3(uuid,boolean,boolean),
  public.maquinaria_guardar_pendiente_entrega_v3(uuid,uuid,text,text,uuid,date,date,date,text,text,timestamptz,text,uuid[],uuid),
  public.maquinaria_resumen_pendientes_maquina(uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.maquinaria_listar_pendientes_entrega_v3(uuid,boolean,boolean),
  public.maquinaria_guardar_pendiente_entrega_v3(uuid,uuid,text,text,uuid,date,date,date,text,text,timestamptz,text,uuid[],uuid),
  public.maquinaria_resumen_pendientes_maquina(uuid[]) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
