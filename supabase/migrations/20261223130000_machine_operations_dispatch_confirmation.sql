BEGIN;

ALTER TABLE public.maquinaria_entrega_interaccion
  DROP CONSTRAINT maquinaria_entrega_regularizacion_fecha_check,
  ADD CONSTRAINT maquinaria_entrega_regularizacion_fecha_check CHECK (
    (accion='regularizacion' AND fecha_control IS NOT NULL
      AND etapa IN ('comercial','documentos','servicios','gerencia','logistica'))
    OR (accion<>'regularizacion' AND fecha_control IS NULL)
  );

CREATE OR REPLACE FUNCTION public.maquinaria_controles_entrega_anterior(p_unidad uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  SELECT jsonb_build_object(
    'entregada_en',e.fecha,
    'controles',p.controles,
    'regularizaciones',p.regularizaciones
  )
  FROM public.maquinaria_entrega_fisica e
  JOIN public.maquinaria_unidades_operacion u ON u.id=e.unidad_id
  JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
  JOIN public.maquinaria_operaciones o ON o.id=l.operacion_id
  LEFT JOIN public.maquinaria_entrega_aprobacion_unidad f ON f.unidad_id=e.unidad_id
  LEFT JOIN public.maquinaria_envios_entrega envio ON envio.unidad_id=e.unidad_id
  CROSS JOIN LATERAL (
    SELECT jsonb_object_agg(v.etapa,CASE WHEN v.confirmada OR h.fecha_control IS NOT NULL THEN 'listo' ELSE 'pendiente' END) AS controles,
      coalesce(jsonb_object_agg(v.etapa,h.fecha_control) FILTER (WHERE h.fecha_control IS NOT NULL),'{}'::jsonb) AS regularizaciones
    FROM (VALUES ('comercial',f.fecha IS NOT NULL),('documentos',f.documentos_en IS NOT NULL),
      ('servicios',f.servicios_en IS NOT NULL),('gerencia',f.autorizada_en IS NOT NULL),
      ('logistica',envio.enviado_en IS NOT NULL)) v(etapa,confirmada)
    LEFT JOIN public.maquinaria_entrega_interaccion h
      ON h.unidad_id=e.unidad_id AND h.etapa=v.etapa AND h.accion='regularizacion'
  ) p
  WHERE e.unidad_id=p_unidad AND u.estado<>'CANCELADA' AND o.estado<>'CANCELADA'
$$;

CREATE OR REPLACE FUNCTION public.maquinaria_regularizar_entrega_anterior(p_unidad uuid,p_fechas jsonb,p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  anterior jsonb;
  control record;
  fecha date;
  entrega date;
  motivo text:=nullif(btrim(p_motivo),'');
  actor text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.maquinaria_admin_entrega_np(auth.uid())
    OR NOT public.maquinaria_acceso_aprobaciones_entrega() THEN
    RAISE EXCEPTION 'Solo administradores con acceso a Entregas pueden regularizar controles' USING ERRCODE='42501';
  END IF;
  -- Mismo orden de bloqueo que el registro de entrega física.
  PERFORM 1 FROM public.maquinaria_operaciones o
  JOIN public.maquinaria_operacion_lineas l ON l.operacion_id=o.id
  JOIN public.maquinaria_unidades_operacion u ON u.linea_id=l.id
  WHERE u.id=p_unidad FOR UPDATE OF o;
  PERFORM 1 FROM public.maquinaria_unidades_operacion WHERE id=p_unidad FOR UPDATE;
  IF public.maquinaria_contexto_entrega_unidad(p_unidad) IS NULL THEN
    RAISE EXCEPTION 'Sin acceso a esta entrega' USING ERRCODE='42501';
  END IF;
  anterior:=public.maquinaria_controles_entrega_anterior(p_unidad);
  entrega:=(anterior->>'entregada_en')::date;
  IF entrega IS NULL THEN RAISE EXCEPTION 'Registrá primero la fecha real de una entrega vigente'; END IF;
  IF motivo IS NULL OR length(motivo)>2000 THEN RAISE EXCEPTION 'Indicá el respaldo de los controles'; END IF;
  IF jsonb_typeof(p_fechas) IS DISTINCT FROM 'object' OR p_fechas='{}'::jsonb THEN
    RAISE EXCEPTION 'Indicá al menos una fecha de control';
  END IF;
  SELECT p.nombre INTO actor FROM public.profiles p
    WHERE p.activo AND coalesce(p.auth_user_id,p.id)=auth.uid() ORDER BY p.id LIMIT 1;
  FOR control IN SELECT key,value FROM jsonb_each_text(p_fechas) LOOP
    IF control.key NOT IN ('comercial','documentos','servicios','gerencia','logistica') THEN
      RAISE EXCEPTION 'El control de entrega no es válido';
    END IF;
    IF anterior->'controles'->>control.key='listo' THEN
      RAISE EXCEPTION 'Un control seleccionado ya está completo. Actualizá la ficha';
    END IF;
    IF control.value IS NULL OR control.value !~ '^\d{4}-\d{2}-\d{2}$' THEN
      RAISE EXCEPTION 'Indicá la fecha real de cada control';
    END IF;
    fecha:=control.value::date;
    IF fecha>entrega OR fecha>(now() AT TIME ZONE 'America/Asuncion')::date THEN
      RAISE EXCEPTION 'La fecha del control debe ser igual o anterior a la entrega real';
    END IF;
    INSERT INTO public.maquinaria_entrega_interaccion(unidad_id,actor,accion,etapa,motivo,fecha_control,registrado_por)
    VALUES(p_unidad,coalesce(actor,'Administrador SIG'),'regularizacion',control.key,motivo,fecha,auth.uid());
  END LOOP;
  RETURN public.maquinaria_ver_aprobacion_maquina(p_unidad);
END
$$;

CREATE FUNCTION public.maquinaria_unidades_despachadas_operaciones(p_unidad_ids uuid[])
RETURNS TABLE (unidad_id uuid, regularizado boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.has_module_access(auth.uid(), 'parque') IS NOT TRUE
    OR public.has_section_access(auth.uid(), 'parque.operaciones') IS NOT TRUE THEN
    RAISE EXCEPTION 'Sin acceso a Operaciones de máquinas' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
    SELECT unidad.id, envio.enviado_en IS NULL
    FROM public.maquinaria_unidades_operacion unidad
    LEFT JOIN public.maquinaria_envios_entrega envio ON envio.unidad_id = unidad.id
    LEFT JOIN public.maquinaria_entrega_interaccion historial
      ON historial.unidad_id = unidad.id AND historial.accion = 'regularizacion' AND historial.etapa = 'logistica'
    WHERE unidad.id = ANY(p_unidad_ids)
      AND (envio.enviado_en IS NOT NULL OR historial.fecha_control IS NOT NULL);
END
$$;

REVOKE ALL ON FUNCTION public.maquinaria_unidades_despachadas_operaciones(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maquinaria_unidades_despachadas_operaciones(uuid[]) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
