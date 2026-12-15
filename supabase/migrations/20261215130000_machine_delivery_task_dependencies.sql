BEGIN;

ALTER TABLE public.maquinaria_pendientes_entrega
  ADD COLUMN tipo text NOT NULL DEFAULT 'OTROS' CHECK (tipo IN ('SERVICIOS', 'REPUESTOS', 'ADMINISTRACION', 'LOGISTICA', 'OTROS')),
  ADD COLUMN resuelto_en timestamptz;
UPDATE public.maquinaria_pendientes_entrega SET resuelto_en = actualizado_en WHERE estado = 'RESUELTO';
UPDATE public.maquinaria_pendientes_entrega SET tipo = 'REPUESTOS'
WHERE llegada_prevista IS NOT NULL OR fecha_necesaria IS NOT NULL OR referencia IS NOT NULL;

CREATE TABLE public.maquinaria_dependencias_entrega (
  pendiente_id uuid NOT NULL REFERENCES public.maquinaria_pendientes_entrega(id),
  requisito_id uuid NOT NULL REFERENCES public.maquinaria_pendientes_entrega(id),
  PRIMARY KEY (pendiente_id, requisito_id),
  CHECK (pendiente_id <> requisito_id)
);
CREATE INDEX maquinaria_dependencias_entrega_requisito_idx ON public.maquinaria_dependencias_entrega (requisito_id);
ALTER TABLE public.maquinaria_dependencias_entrega ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.maquinaria_dependencias_entrega FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.maquinaria_acceso_pendientes_entrega()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT auth.uid() IS NOT NULL AND public.has_section_access(auth.uid(), 'parque.operaciones') IS TRUE
    AND public.has_module_access(auth.uid(), 'parque') IS TRUE;
$$;

CREATE FUNCTION public.maquinaria_pendientes_responsables_v2()
RETURNS TABLE (id uuid, nombre text, sucursal text, tiene_cuenta boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT p.id, p.nombre, p.sucursal::text, u.id IS NOT NULL
  FROM public.profiles p LEFT JOIN auth.users u ON u.id = coalesce(p.auth_user_id, p.id)
  WHERE public.maquinaria_acceso_pendientes_entrega() AND p.activo
  ORDER BY p.nombre, p.sucursal, p.id;
$$;

CREATE FUNCTION public.maquinaria_listar_pendientes_entrega_v2(
  p_operacion_id uuid DEFAULT NULL, p_avisos boolean DEFAULT false, p_personales boolean DEFAULT false
)
RETURNS TABLE (
  id uuid, operacion_id uuid, np_numero text, cliente_nombre text, pendiente text, proxima_accion text,
  responsable_id uuid, responsable_nombre text, es_mio boolean, vencimiento date, llegada_prevista date,
  fecha_necesaria date, referencia text, estado text, semaforo text, aviso text, editable boolean,
  actualizado_en timestamptz, tipo text, bloqueada boolean, requisitos jsonb, puede_planificar boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH sesion AS (
    SELECT auth.uid() AS usuario, public.maquinaria_acceso_pendientes_entrega() AS acceso,
      (now() AT TIME ZONE 'America/Asuncion')::date AS hoy
    WHERE auth.uid() IS NOT NULL
  ), tareas AS (
    SELECT m.*, o.np_numero, o.cliente_nombre, o.estado AS estado_np, p.nombre AS responsable_nombre,
      coalesce(p.activo AND u.id = s.usuario, false) AS es_mio, s.hoy,
      s.acceso AND public.maquinaria_puede_gestionar_flujo() IS TRUE AS gestiona,
      o.estado <> 'CANCELADA' AND s.acceso AND
        (public.maquinaria_puede_gestionar_flujo() IS TRUE OR s.usuario = m.creado_por OR u.id = s.usuario) AS planifica,
      coalesce(p.activo AND u.id IS NOT NULL, false) AS responsable_disponible
    FROM sesion s
    CROSS JOIN public.maquinaria_pendientes_entrega m
    JOIN public.maquinaria_operaciones o ON o.id = m.operacion_id
    LEFT JOIN public.profiles p ON p.id = m.responsable_id
    LEFT JOIN auth.users u ON u.id = coalesce(p.auth_user_id, p.id)
    WHERE ((p_operacion_id IS NULL AND o.estado <> 'CANCELADA') OR o.id = p_operacion_id)
      AND ((s.acceso AND NOT p_personales) OR (p.activo AND u.id = s.usuario))
  ), seguimiento AS (
    SELECT m.*, d.requisitos, d.bloqueada,
      CASE WHEN m.estado_np = 'CANCELADA' OR m.estado = 'RESUELTO' THEN NULL
        WHEN m.vencimiento < m.hoy THEN 'Vencido'
        WHEN m.tipo = 'REPUESTOS' AND m.llegada_prevista > m.fecha_necesaria THEN 'Llegada fuera de plazo'
        WHEN d.bloqueada AND EXISTS (
          WITH RECURSIVE cadena(id) AS (
            SELECT x.requisito_id FROM public.maquinaria_dependencias_entrega x WHERE x.pendiente_id = m.id
            UNION
            SELECT x.requisito_id FROM cadena c JOIN public.maquinaria_dependencias_entrega x ON x.pendiente_id = c.id
          )
          SELECT 1 FROM cadena c JOIN public.maquinaria_pendientes_entrega r ON r.id = c.id
          WHERE r.estado <> 'RESUELTO' AND (
            r.vencimiento < m.hoy OR r.vencimiento > m.vencimiento
            OR (r.tipo = 'REPUESTOS' AND (r.llegada_prevista > r.fecha_necesaria OR r.llegada_prevista > m.vencimiento)))
        ) THEN 'Dependencia en riesgo'
        WHEN m.responsable_id IS NULL THEN 'Sin responsable'
        WHEN NOT m.responsable_disponible THEN 'Responsable sin avisos'
        WHEN NOT d.bloqueada AND d.ultima_resolucion > m.actualizado_en THEN 'Lista para iniciar'
        WHEN m.vencimiento = m.hoy THEN 'Vence hoy'
        WHEN m.vencimiento <= m.hoy + 3 THEN 'Próximo a vencer'
      END AS aviso
    FROM tareas m
    CROSS JOIN LATERAL (
      SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'pendiente', r.pendiente, 'estado', r.estado)
        ORDER BY r.pendiente, r.id), '[]'::jsonb) AS requisitos,
        coalesce(bool_or(r.estado <> 'RESUELTO'), false) AS bloqueada,
        max(r.resuelto_en) FILTER (WHERE r.estado = 'RESUELTO') AS ultima_resolucion
      FROM public.maquinaria_dependencias_entrega x
      JOIN public.maquinaria_pendientes_entrega r ON r.id = x.requisito_id
      WHERE x.pendiente_id = m.id
    ) d
  )
  SELECT m.id, m.operacion_id, m.np_numero::text, m.cliente_nombre::text, m.pendiente, m.proxima_accion,
    m.responsable_id, m.responsable_nombre, m.es_mio, m.vencimiento, m.llegada_prevista, m.fecha_necesaria,
    m.referencia, m.estado,
    CASE WHEN m.estado_np = 'CANCELADA' THEN 'ANULADO'
      WHEN m.estado = 'RESUELTO' THEN 'RESUELTO'
      WHEN m.aviso IN ('Vencido', 'Llegada fuera de plazo', 'Dependencia en riesgo', 'Sin responsable') THEN 'ROJO'
      WHEN m.aviso = 'Lista para iniciar' THEN 'VERDE'
      WHEN m.aviso IS NOT NULL OR m.bloqueada THEN 'AMARILLO'
      ELSE 'VERDE' END,
    m.aviso, m.estado_np <> 'CANCELADA' AND (m.planifica OR m.es_mio),
    m.actualizado_en, m.tipo, m.bloqueada, m.requisitos, m.planifica
  FROM seguimiento m
  WHERE NOT p_avisos OR (
    m.aviso IS NOT NULL AND (m.es_mio OR (m.gestiona AND m.aviso IN
      ('Vencido', 'Llegada fuera de plazo', 'Dependencia en riesgo', 'Sin responsable', 'Responsable sin avisos'))))
  ORDER BY CASE m.aviso WHEN 'Vencido' THEN 0 WHEN 'Dependencia en riesgo' THEN 1
    WHEN 'Llegada fuera de plazo' THEN 2 WHEN 'Sin responsable' THEN 3 WHEN 'Responsable sin avisos' THEN 4
    WHEN 'Vence hoy' THEN 5 WHEN 'Próximo a vencer' THEN 6 WHEN 'Lista para iniciar' THEN 7 ELSE 8 END,
    m.vencimiento, m.id;
$$;

CREATE FUNCTION public.maquinaria_guardar_pendiente_entrega_v2(
  p_operacion_id uuid, p_id uuid, p_pendiente text, p_proxima_accion text, p_responsable_id uuid,
  p_vencimiento date, p_llegada_prevista date, p_fecha_necesaria date, p_referencia text,
  p_estado text, p_version timestamptz, p_tipo text, p_requisitos uuid[]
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
       fecha_necesaria, referencia, estado, creado_por, tipo, resuelto_en)
    VALUES (p_operacion_id, btrim(p_pendiente), btrim(p_proxima_accion), p_responsable_id, p_vencimiento,
      p_llegada_prevista, p_fecha_necesaria, nullif(btrim(p_referencia), ''), p_estado, usuario, tipo_nuevo,
      CASE WHEN p_estado = 'RESUELTO' THEN clock_timestamp() END)
    RETURNING * INTO guardado;
  ELSE
    UPDATE public.maquinaria_pendientes_entrega SET
      pendiente = btrim(p_pendiente), proxima_accion = btrim(p_proxima_accion), responsable_id = p_responsable_id,
      vencimiento = p_vencimiento, llegada_prevista = p_llegada_prevista, fecha_necesaria = p_fecha_necesaria,
      referencia = nullif(btrim(p_referencia), ''), estado = p_estado, tipo = tipo_nuevo, actualizado_en = clock_timestamp(),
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
    'pendiente', guardado.pendiente, 'responsable', nombre_responsable, 'accion', guardado.proxima_accion,
    'vencimiento', guardado.vencimiento, 'estado', guardado.estado, 'referencia', guardado.referencia,
    'llegada_prevista', guardado.llegada_prevista, 'fecha_necesaria', guardado.fecha_necesaria, 'tipo', tipo_nuevo,
    'requisitos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'pendiente', m.pendiente) ORDER BY m.pendiente, m.id), '[]')
      FROM public.maquinaria_pendientes_entrega m WHERE m.id = ANY(requisitos))));
  RETURN guardado.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.maquinaria_guardar_pendiente_entrega(
  p_operacion_id uuid, p_id uuid, p_pendiente text, p_proxima_accion text, p_responsable_id uuid,
  p_vencimiento date, p_llegada_prevista date, p_fecha_necesaria date, p_referencia text,
  p_estado text, p_version timestamptz
) RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.maquinaria_guardar_pendiente_entrega_v2(
    p_operacion_id, p_id, p_pendiente, p_proxima_accion, p_responsable_id, p_vencimiento,
    p_llegada_prevista, p_fecha_necesaria, p_referencia, p_estado, p_version, NULL, NULL);
$$;

CREATE OR REPLACE FUNCTION public.maquinaria_historial_pendiente_entrega(p_id uuid)
RETURNS TABLE (id bigint, actor_nombre text, fecha timestamptz, cambio jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT h.id, h.actor_nombre, h.fecha, h.cambio
  FROM public.maquinaria_pendientes_entrega_historial h
  JOIN public.maquinaria_pendientes_entrega m ON m.id = h.pendiente_id
  LEFT JOIN public.profiles p ON p.id = m.responsable_id
  WHERE h.pendiente_id = p_id AND auth.uid() IS NOT NULL AND
    (public.maquinaria_acceso_pendientes_entrega() OR (p.activo AND coalesce(p.auth_user_id, p.id) = auth.uid()))
  ORDER BY h.id DESC;
$$;

REVOKE ALL ON FUNCTION public.maquinaria_acceso_pendientes_entrega(),
  public.maquinaria_listar_pendientes_entrega_v2(uuid, boolean, boolean), public.maquinaria_pendientes_responsables_v2(),
  public.maquinaria_guardar_pendiente_entrega_v2(uuid, uuid, text, text, uuid, date, date, date, text, text, timestamptz, text, uuid[])
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.maquinaria_listar_pendientes_entrega_v2(uuid, boolean, boolean),
  public.maquinaria_pendientes_responsables_v2(),
  public.maquinaria_guardar_pendiente_entrega_v2(uuid, uuid, text, text, uuid, date, date, date, text, text, timestamptz, text, uuid[])
  TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
