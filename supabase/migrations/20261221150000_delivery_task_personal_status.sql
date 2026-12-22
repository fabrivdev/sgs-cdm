CREATE OR REPLACE FUNCTION public.maquinaria_actualizar_estado_pendiente_entrega(
  p_id uuid, p_estado text, p_version timestamptz
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  tarea public.maquinaria_pendientes_entrega%ROWTYPE;
BEGIN
  SELECT m.* INTO tarea
  FROM public.maquinaria_pendientes_entrega m
  JOIN public.profiles p ON p.id = m.responsable_id
  WHERE m.id = p_id AND p.activo AND coalesce(p.auth_user_id, p.id) = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Este pendiente ya no está asignado a tu cuenta.' USING ERRCODE = '42501';
  END IF;

  IF tarea.actualizado_en IS DISTINCT FROM p_version THEN
    RAISE EXCEPTION 'El pendiente cambió. Revisá el estado actual y volvé a guardar.' USING ERRCODE = '40001';
  END IF;
  IF p_estado IS NULL OR p_estado NOT IN ('SIN_INICIAR', 'EN_GESTION', 'CUBIERTO', 'RESUELTO') THEN
    RAISE EXCEPTION 'Estado de pendiente inválido' USING ERRCODE = '22023';
  END IF;
  IF tarea.estado = p_estado THEN
    RETURN tarea.id;
  END IF;

  -- El guardado original vuelve a comprobar permisos y versión bajo el bloqueo
  -- de la NP, valida dependencias y registra el cambio en el historial.
  RETURN public.maquinaria_guardar_pendiente_entrega_v3(
    tarea.operacion_id, tarea.id, tarea.pendiente, tarea.proxima_accion,
    tarea.responsable_id, tarea.vencimiento, tarea.llegada_prevista, tarea.fecha_necesaria,
    tarea.referencia, p_estado, p_version, NULL, NULL, tarea.unidad_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.maquinaria_actualizar_estado_pendiente_entrega(uuid,text,timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.maquinaria_actualizar_estado_pendiente_entrega(uuid,text,timestamptz) TO authenticated;
