BEGIN;

CREATE TABLE public.maquinaria_pendientes_entrega (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operacion_id uuid NOT NULL REFERENCES public.maquinaria_operaciones(id) ON DELETE RESTRICT,
  pendiente text NOT NULL CHECK (length(btrim(pendiente)) BETWEEN 1 AND 180),
  proxima_accion text NOT NULL CHECK (length(btrim(proxima_accion)) BETWEEN 1 AND 320),
  responsable_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  vencimiento date NOT NULL,
  llegada_prevista date,
  fecha_necesaria date,
  referencia text CHECK (length(referencia) <= 120),
  estado text NOT NULL CHECK (estado IN ('EN_GESTION', 'CUBIERTO', 'RESUELTO')),
  creado_por uuid NOT NULL,
  actualizado_en timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX maquinaria_pendientes_entrega_operacion_idx ON public.maquinaria_pendientes_entrega (operacion_id);
CREATE INDEX maquinaria_pendientes_entrega_abiertos_idx ON public.maquinaria_pendientes_entrega (vencimiento)
  WHERE estado <> 'RESUELTO';

CREATE TABLE public.maquinaria_pendientes_entrega_historial (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pendiente_id uuid NOT NULL REFERENCES public.maquinaria_pendientes_entrega(id),
  actor_nombre text NOT NULL,
  fecha timestamptz NOT NULL DEFAULT clock_timestamp(),
  cambio jsonb NOT NULL
);

CREATE INDEX maquinaria_pendientes_historial_pendiente_idx
  ON public.maquinaria_pendientes_entrega_historial (pendiente_id, id DESC);

ALTER TABLE public.maquinaria_pendientes_entrega ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maquinaria_pendientes_entrega_historial ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.maquinaria_pendientes_entrega, public.maquinaria_pendientes_entrega_historial FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.maquinaria_pendientes_responsables()
RETURNS TABLE (id uuid, nombre text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT p.id, p.nombre FROM public.profiles p
  WHERE auth.uid() IS NOT NULL AND public.has_section_access(auth.uid(), 'parque.operaciones')
    AND public.has_module_access(auth.uid(), 'parque')
    AND p.activo AND public.has_section_access(coalesce(p.auth_user_id, p.id), 'parque.operaciones')
    AND public.has_module_access(coalesce(p.auth_user_id, p.id), 'parque')
  ORDER BY p.nombre, p.id;
$$;

CREATE FUNCTION public.maquinaria_listar_pendientes_entrega(p_operacion_id uuid DEFAULT NULL, p_avisos boolean DEFAULT false)
RETURNS TABLE (
  id uuid, operacion_id uuid, np_numero text, cliente_nombre text, pendiente text, proxima_accion text,
  responsable_id uuid, responsable_nombre text, es_mio boolean, vencimiento date, llegada_prevista date,
  fecha_necesaria date, referencia text, estado text, semaforo text, aviso text,
  editable boolean, actualizado_en timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH sesion AS (
    SELECT auth.uid() AS usuario, public.maquinaria_puede_gestionar_flujo() IS TRUE AS gestiona,
      (now() AT TIME ZONE 'America/Asuncion')::date AS hoy
    WHERE auth.uid() IS NOT NULL AND public.has_section_access(auth.uid(), 'parque.operaciones')
      AND public.has_module_access(auth.uid(), 'parque')
  ), pendientes AS (
    SELECT m.*, o.np_numero, o.cliente_nombre, o.estado AS estado_np, p.nombre AS responsable_nombre,
      (coalesce(p.auth_user_id, p.id) IS NOT DISTINCT FROM s.usuario) AS es_mio,
      (o.estado <> 'CANCELADA' AND (s.gestiona OR s.usuario = m.creado_por
        OR coalesce(p.auth_user_id, p.id) IS NOT DISTINCT FROM s.usuario)) AS editable,
      s.gestiona,
      CASE
        WHEN o.estado = 'CANCELADA' OR m.estado = 'RESUELTO' THEN NULL
        WHEN m.vencimiento < s.hoy THEN 'Vencido'
        WHEN m.llegada_prevista > m.fecha_necesaria THEN 'Llegada fuera de plazo'
        WHEN p.id IS NULL OR NOT p.activo OR public.has_section_access(coalesce(p.auth_user_id, p.id), 'parque.operaciones') IS NOT TRUE
          OR public.has_module_access(coalesce(p.auth_user_id, p.id), 'parque') IS NOT TRUE
          THEN 'Sin responsable disponible'
        WHEN m.vencimiento = s.hoy THEN 'Vence hoy'
        WHEN m.vencimiento <= s.hoy + 3 THEN 'Próximo a vencer'
      END AS aviso
    FROM sesion s
    CROSS JOIN public.maquinaria_pendientes_entrega m
    JOIN public.maquinaria_operaciones o ON o.id = m.operacion_id
    LEFT JOIN public.profiles p ON p.id = m.responsable_id
    WHERE (p_operacion_id IS NULL AND o.estado <> 'CANCELADA') OR o.id = p_operacion_id
  )
  SELECT m.id, m.operacion_id, m.np_numero::text, m.cliente_nombre::text, m.pendiente, m.proxima_accion,
    m.responsable_id, m.responsable_nombre, m.es_mio, m.vencimiento, m.llegada_prevista, m.fecha_necesaria,
    m.referencia, m.estado,
    CASE
      WHEN m.estado_np = 'CANCELADA' THEN 'ANULADO'
      WHEN m.estado = 'RESUELTO' THEN 'RESUELTO'
      WHEN m.aviso IN ('Vencido', 'Llegada fuera de plazo', 'Sin responsable disponible') THEN 'ROJO'
      WHEN m.aviso IS NOT NULL OR m.estado = 'EN_GESTION' THEN 'AMARILLO'
      ELSE 'VERDE'
    END,
    m.aviso, m.editable, m.actualizado_en
  FROM pendientes m
  WHERE NOT p_avisos OR (m.aviso IS NOT NULL
    AND (m.es_mio OR (m.gestiona AND m.aviso IN ('Vencido', 'Llegada fuera de plazo', 'Sin responsable disponible'))))
  ORDER BY CASE m.aviso WHEN 'Vencido' THEN 0 WHEN 'Llegada fuera de plazo' THEN 1
    WHEN 'Sin responsable disponible' THEN 2 WHEN 'Vence hoy' THEN 3 WHEN 'Próximo a vencer' THEN 4 ELSE 5 END,
    m.vencimiento, m.id;
$$;

CREATE FUNCTION public.maquinaria_guardar_pendiente_entrega(
  p_operacion_id uuid, p_id uuid, p_pendiente text, p_proxima_accion text, p_responsable_id uuid,
  p_vencimiento date, p_llegada_prevista date, p_fecha_necesaria date, p_referencia text,
  p_estado text, p_version timestamptz
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  usuario uuid := auth.uid();
  actor text;
  nombre_responsable text;
  anterior public.maquinaria_pendientes_entrega%ROWTYPE;
  guardado public.maquinaria_pendientes_entrega%ROWTYPE;
BEGIN
  IF usuario IS NULL OR public.has_section_access(usuario, 'parque.operaciones') IS NOT TRUE
    OR public.has_module_access(usuario, 'parque') IS NOT TRUE THEN
    RAISE EXCEPTION 'Acceso a Operaciones requerido' USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM public.maquinaria_operaciones
    WHERE id = p_operacion_id AND estado <> 'CANCELADA' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La nota de pedido no existe o está anulada'; END IF;

  IF p_id IS NOT NULL THEN
    SELECT * INTO STRICT anterior FROM public.maquinaria_pendientes_entrega
      WHERE id = p_id AND operacion_id = p_operacion_id FOR UPDATE;
    IF public.maquinaria_puede_gestionar_flujo() IS NOT TRUE AND anterior.creado_por <> usuario
      AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = anterior.responsable_id
        AND coalesce(p.auth_user_id, p.id) = usuario) THEN
      RAISE EXCEPTION 'Solo el responsable, el creador o jefatura pueden editar este pendiente' USING ERRCODE = '42501';
    END IF;
    IF anterior.actualizado_en IS DISTINCT FROM p_version THEN
      RAISE EXCEPTION 'El pendiente cambió. Cerrá la edición y volvé a abrirlo.';
    END IF;
  END IF;

  IF p_responsable_id IS NOT NULL THEN
    SELECT r.nombre INTO nombre_responsable FROM public.maquinaria_pendientes_responsables() r WHERE r.id = p_responsable_id;
    IF NOT FOUND AND p_responsable_id IS DISTINCT FROM anterior.responsable_id THEN
      RAISE EXCEPTION 'Elegí un responsable activo con acceso a Operaciones';
    END IF;
    IF nombre_responsable IS NULL THEN
      SELECT p.nombre INTO nombre_responsable FROM public.profiles p WHERE p.id = p_responsable_id;
    END IF;
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.maquinaria_pendientes_entrega
      (operacion_id, pendiente, proxima_accion, responsable_id, vencimiento, llegada_prevista, fecha_necesaria, referencia, estado, creado_por)
    VALUES (p_operacion_id, btrim(p_pendiente), btrim(p_proxima_accion), p_responsable_id, p_vencimiento,
      p_llegada_prevista, p_fecha_necesaria, nullif(btrim(p_referencia), ''), p_estado, usuario)
    RETURNING * INTO guardado;
  ELSE
    UPDATE public.maquinaria_pendientes_entrega SET
      pendiente = btrim(p_pendiente), proxima_accion = btrim(p_proxima_accion), responsable_id = p_responsable_id,
      vencimiento = p_vencimiento, llegada_prevista = p_llegada_prevista, fecha_necesaria = p_fecha_necesaria,
      referencia = nullif(btrim(p_referencia), ''), estado = p_estado, actualizado_en = clock_timestamp()
    WHERE id = anterior.id RETURNING * INTO guardado;
  END IF;

  SELECT p.nombre INTO actor FROM public.profiles p WHERE coalesce(p.auth_user_id, p.id) = usuario
    ORDER BY p.activo DESC, (p.auth_user_id = usuario) DESC NULLS LAST, p.id LIMIT 1;
  INSERT INTO public.maquinaria_pendientes_entrega_historial (pendiente_id, actor_nombre, cambio)
  VALUES (guardado.id, coalesce(actor, 'Usuario de SIG'), jsonb_build_object(
    'pendiente', guardado.pendiente, 'responsable', nombre_responsable, 'accion', guardado.proxima_accion,
    'vencimiento', guardado.vencimiento, 'estado', guardado.estado, 'referencia', guardado.referencia,
    'llegada_prevista', guardado.llegada_prevista, 'fecha_necesaria', guardado.fecha_necesaria));
  RETURN guardado.id;
END;
$$;

CREATE FUNCTION public.maquinaria_historial_pendiente_entrega(p_id uuid)
RETURNS TABLE (id bigint, actor_nombre text, fecha timestamptz, cambio jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT h.id, h.actor_nombre, h.fecha, h.cambio
  FROM public.maquinaria_pendientes_entrega_historial h
  WHERE h.pendiente_id = p_id AND auth.uid() IS NOT NULL AND public.has_section_access(auth.uid(), 'parque.operaciones')
    AND public.has_module_access(auth.uid(), 'parque')
  ORDER BY h.id DESC;
$$;

REVOKE ALL ON FUNCTION public.maquinaria_pendientes_responsables(),
  public.maquinaria_listar_pendientes_entrega(uuid, boolean),
  public.maquinaria_guardar_pendiente_entrega(uuid, uuid, text, text, uuid, date, date, date, text, text, timestamptz),
  public.maquinaria_historial_pendiente_entrega(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.maquinaria_pendientes_responsables(),
  public.maquinaria_listar_pendientes_entrega(uuid, boolean),
  public.maquinaria_guardar_pendiente_entrega(uuid, uuid, text, text, uuid, date, date, date, text, text, timestamptz),
  public.maquinaria_historial_pendiente_entrega(uuid) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
