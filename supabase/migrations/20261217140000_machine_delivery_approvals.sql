BEGIN;

INSERT INTO public.modulos (id,nombre,activo) VALUES ('entregas','Entregas',true)
ON CONFLICT (id) DO UPDATE SET nombre=EXCLUDED.nombre, activo=true;
INSERT INTO public.app_secciones (id,modulo_id,nombre,orden,activo)
VALUES ('entregas.aprobaciones','entregas','Aprobaciones de entrega',10,true)
ON CONFLICT (id) DO UPDATE SET nombre=EXCLUDED.nombre, activo=true;

CREATE TABLE public.maquinaria_aprobaciones_entrega (
  unidad_id uuid PRIMARY KEY REFERENCES public.maquinaria_unidades_operacion(id) ON DELETE CASCADE,
  comercial_id uuid NOT NULL REFERENCES public.profiles(id),
  administracion_id uuid NOT NULL REFERENCES public.profiles(id),
  servicios_id uuid NOT NULL REFERENCES public.profiles(id),
  gerencia_id uuid NOT NULL REFERENCES public.profiles(id),
  fecha_propuesta date,
  propuesta_en timestamptz,
  documentos_en timestamptz,
  servicios_en timestamptz,
  firma_os text,
  aprobada_en timestamptz,
  version bigint NOT NULL DEFAULT 1
);
CREATE TABLE public.maquinaria_aprobaciones_entrega_historial (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  unidad_id uuid NOT NULL REFERENCES public.maquinaria_aprobaciones_entrega(unidad_id) ON DELETE CASCADE,
  actor_id uuid NOT NULL,
  actor_nombre text NOT NULL,
  accion text NOT NULL,
  motivo text,
  registrado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
  registro jsonb NOT NULL
);
CREATE INDEX maquinaria_aprobaciones_historial_unidad_idx
  ON public.maquinaria_aprobaciones_entrega_historial (unidad_id, id DESC);
ALTER TABLE public.maquinaria_aprobaciones_entrega ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maquinaria_aprobaciones_entrega_historial ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.maquinaria_aprobaciones_entrega, public.maquinaria_aprobaciones_entrega_historial FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.maquinaria_acceso_aprobaciones_entrega()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT auth.uid() IS NOT NULL AND public.has_section_access(auth.uid(),'entregas.aprobaciones') IS TRUE;
$$;

CREATE FUNCTION public.maquinaria_gestiona_aprobaciones_entrega()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.maquinaria_acceso_aprobaciones_entrega() AND (
    public.has_role(auth.uid(),'admin'::public.app_role)
    OR public.has_role(auth.uid(),'superadmin'::public.app_role)
    OR public.has_role(auth.uid(),'jefatura'::public.app_role)
  );
$$;

CREATE FUNCTION public.maquinaria_es_responsable_aprobacion_entrega(p_unidad uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.maquinaria_aprobaciones_entrega f
    JOIN public.profiles p ON p.id IN (f.comercial_id,f.administracion_id,f.servicios_id,f.gerencia_id)
    WHERE f.unidad_id=p_unidad AND p.activo AND coalesce(p.auth_user_id,p.id)=auth.uid()
  );
$$;

CREATE FUNCTION public.maquinaria_responsables_aprobacion_entrega()
RETURNS TABLE (id uuid,nombre text,sucursal text,gerencia boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT p.id,p.nombre,p.sucursal::text,
    public.has_role(p.id,'gerencia'::public.app_role) OR public.has_role(u.id,'gerencia'::public.app_role)
  FROM public.profiles p JOIN auth.users u ON u.id=coalesce(p.auth_user_id,p.id)
  WHERE public.maquinaria_gestiona_aprobaciones_entrega() AND p.activo
    AND public.has_section_access(u.id,'entregas.aprobaciones')
  ORDER BY p.nombre,p.id;
$$;

CREATE FUNCTION public.maquinaria_listar_aprobaciones_entrega(p_busqueda text DEFAULT '',p_unidad uuid DEFAULT NULL)
RETURNS TABLE (id uuid,operacion_id uuid,np_numero text,cliente text,modelo text,chasis text,fecha date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH acceso AS (
    SELECT public.maquinaria_gestiona_aprobaciones_entrega() AS gestiona
    WHERE public.maquinaria_acceso_aprobaciones_entrega()
  ), propias AS (
    SELECT id FROM public.profiles WHERE activo AND coalesce(auth_user_id,id)=auth.uid()
  )
  SELECT u.id,o.id,o.np_numero::text,o.cliente_nombre,l.modelo,u.chasis,f.fecha_propuesta
  FROM acceso x CROSS JOIN public.maquinaria_unidades_operacion u
  JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
  JOIN public.maquinaria_operaciones o ON o.id=l.operacion_id
  LEFT JOIN public.maquinaria_aprobaciones_entrega f ON f.unidad_id=u.id
  WHERE (p_unidad IS NULL OR u.id=p_unidad)
    AND (x.gestiona OR EXISTS (SELECT 1 FROM propias p WHERE p.id IN (f.comercial_id,f.administracion_id,f.servicios_id,f.gerencia_id)))
    AND (f.unidad_id IS NOT NULL OR (o.estado<>'CANCELADA' AND u.estado<>'CANCELADA'))
    AND strpos(lower(concat_ws(' ',o.np_numero,o.cliente_nombre,l.modelo,u.chasis)),lower(coalesce(btrim(p_busqueda),''))) > 0
  ORDER BY CASE WHEN f.fecha_propuesta >= (now() AT TIME ZONE 'America/Asuncion')::date THEN 0 ELSE 1 END,
    f.fecha_propuesta ASC NULLS LAST,o.np_fecha DESC NULLS LAST,u.id;
$$;

CREATE FUNCTION public.maquinaria_control_os_entrega(p_chasis text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  WITH ordenes AS (
    SELECT os_numero AS numero, coalesce(nullif(btrim(situacion_os), ''), 'Sin estado') AS estado,
      fecha_cierre_os AS cierre,
      lower(btrim(coalesce(situacion_os, ''))) NOT IN ('cerrada','cerrado','anulada','anulado','cancelada','cancelado') AS bloquea
    FROM public.ordenes_servicio_importadas
    WHERE nullif(public.normalizar_chasis_notificacion(p_chasis), '') IS NOT NULL
      AND public.normalizar_chasis_notificacion(nro_chasis) = public.normalizar_chasis_notificacion(p_chasis)
  )
  SELECT jsonb_build_object('firma', md5(jsonb_build_array(public.normalizar_chasis_notificacion(p_chasis),
      coalesce(jsonb_agg(to_jsonb(ordenes) ORDER BY numero), '[]'::jsonb))::text),
    'bloqueantes', coalesce(jsonb_agg(jsonb_build_object('numero', numero, 'estado', estado) ORDER BY numero)
      FILTER (WHERE bloquea), '[]'::jsonb),
    'total', count(*))
  FROM ordenes;
$$;

CREATE FUNCTION public.maquinaria_ver_aprobacion_entrega(p_unidad uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  unidad public.maquinaria_unidades_operacion%ROWTYPE;
  orden public.maquinaria_operaciones%ROWTYPE;
  flujo public.maquinaria_aprobaciones_entrega%ROWTYPE;
  control jsonb;
  vigente boolean;
BEGIN
  IF NOT public.maquinaria_acceso_aprobaciones_entrega()
    OR NOT (public.maquinaria_gestiona_aprobaciones_entrega() OR public.maquinaria_es_responsable_aprobacion_entrega(p_unidad)) THEN
    RAISE EXCEPTION 'Sin acceso a esta entrega' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO STRICT unidad FROM public.maquinaria_unidades_operacion WHERE id = p_unidad;
  SELECT o.* INTO STRICT orden FROM public.maquinaria_operaciones o
    JOIN public.maquinaria_operacion_lineas l ON l.operacion_id = o.id WHERE l.id = unidad.linea_id;
  SELECT * INTO flujo FROM public.maquinaria_aprobaciones_entrega WHERE unidad_id = p_unidad;
  control := public.maquinaria_control_os_entrega(unidad.chasis);
  vigente := flujo.servicios_en IS NOT NULL AND flujo.firma_os = control->>'firma'
    AND jsonb_array_length(control->'bloqueantes') = 0;
  RETURN jsonb_build_object(
    'flujo', CASE WHEN flujo.unidad_id IS NULL THEN NULL ELSE to_jsonb(flujo) - 'firma_os' END,
    'activa', orden.estado <> 'CANCELADA' AND unidad.estado <> 'CANCELADA',
    'configura', public.maquinaria_gestiona_aprobaciones_entrega(),
    'vigente', vigente, 'autorizada', orden.estado <> 'CANCELADA' AND unidad.estado <> 'CANCELADA'
      AND flujo.aprobada_en IS NOT NULL AND coalesce(vigente,false),
    'chasis', unidad.chasis, 'os', control - 'firma',
    'responsables', (SELECT coalesce(jsonb_object_agg(x.etapa, jsonb_build_object(
       'nombre', p.nombre, 'mio', p.activo AND coalesce(p.auth_user_id,p.id) = auth.uid()
       AND (x.etapa <> 'gerencia' OR public.has_role(auth.uid(),'gerencia'::public.app_role)
         OR public.has_role(p.id,'gerencia'::public.app_role)))), '{}'::jsonb)
      FROM (VALUES ('comercial',flujo.comercial_id),('administracion',flujo.administracion_id),
        ('servicios',flujo.servicios_id),('gerencia',flujo.gerencia_id)) x(etapa, id)
      JOIN public.profiles p ON p.id = x.id),
    'historial', (SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.id DESC),'[]'::jsonb)
      FROM (SELECT id, actor_nombre, accion, motivo, registrado_en
        FROM public.maquinaria_aprobaciones_entrega_historial WHERE unidad_id = p_unidad ORDER BY id DESC LIMIT 30) h));
END;
$$;

CREATE FUNCTION public.maquinaria_guardar_aprobacion_entrega(
  p_unidad uuid, p_accion text, p_version bigint, p_datos jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  unidad public.maquinaria_unidades_operacion%ROWTYPE;
  orden public.maquinaria_operaciones%ROWTYPE;
  flujo public.maquinaria_aprobaciones_entrega%ROWTYPE;
  control jsonb;
  actor public.profiles%ROWTYPE;
  fecha date;
  ids uuid[];
  motivo text;
  ahora timestamptz := clock_timestamp();
BEGIN
  IF NOT public.maquinaria_acceso_aprobaciones_entrega()
    OR NOT (public.maquinaria_gestiona_aprobaciones_entrega() OR public.maquinaria_es_responsable_aprobacion_entrega(p_unidad)) THEN
    RAISE EXCEPTION 'Sin acceso a esta entrega' USING ERRCODE = '42501';
  END IF;
  SELECT p.* INTO STRICT actor FROM public.profiles p
    WHERE p.activo AND coalesce(p.auth_user_id,p.id) = auth.uid()
    ORDER BY (p.auth_user_id = auth.uid()) DESC NULLS LAST, p.id LIMIT 1;
  SELECT o.* INTO STRICT orden FROM public.maquinaria_operaciones o
    JOIN public.maquinaria_operacion_lineas l ON l.operacion_id = o.id
    JOIN public.maquinaria_unidades_operacion u ON u.linea_id = l.id WHERE u.id = p_unidad FOR UPDATE OF o;
  SELECT * INTO STRICT unidad FROM public.maquinaria_unidades_operacion WHERE id = p_unidad FOR UPDATE;
  IF orden.estado = 'CANCELADA' OR unidad.estado = 'CANCELADA' THEN
    RAISE EXCEPTION 'La operación o unidad está anulada';
  END IF;
  SELECT * INTO flujo FROM public.maquinaria_aprobaciones_entrega WHERE unidad_id = p_unidad FOR UPDATE;
  IF p_version IS DISTINCT FROM flujo.version THEN
    RAISE EXCEPTION 'La aprobación cambió. Actualizá la ficha e intentá otra vez';
  END IF;
  IF p_accion = 'configurar' THEN
    IF NOT public.maquinaria_gestiona_aprobaciones_entrega() THEN RAISE EXCEPTION 'Sin permiso para asignar responsables' USING ERRCODE = '42501'; END IF;
    ids := ARRAY[(p_datos->>'comercial')::uuid,(p_datos->>'administracion')::uuid,
      (p_datos->>'servicios')::uuid,(p_datos->>'gerencia')::uuid];
    IF (SELECT count(*) FROM unnest(ids) x(id) JOIN public.profiles p ON p.id = x.id
      JOIN auth.users u ON u.id = coalesce(p.auth_user_id,p.id)
      WHERE p.activo AND public.has_section_access(u.id,'entregas.aprobaciones')) <> 4 THEN
      RAISE EXCEPTION 'Cada responsable debe tener una cuenta activa con acceso a Entregas';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = ids[4]
      AND (public.has_role(p.id,'gerencia'::public.app_role)
        OR public.has_role(coalesce(p.auth_user_id,p.id),'gerencia'::public.app_role))) THEN
      RAISE EXCEPTION 'La aprobación final requiere un responsable con rol Gerencia';
    END IF;
    IF flujo.unidad_id IS NOT NULL AND ids = ARRAY[flujo.comercial_id,flujo.administracion_id,flujo.servicios_id,flujo.gerencia_id] THEN
      RETURN public.maquinaria_ver_aprobacion_entrega(p_unidad);
    END IF;
    INSERT INTO public.maquinaria_aprobaciones_entrega (unidad_id,comercial_id,administracion_id,servicios_id,gerencia_id)
    VALUES (p_unidad,ids[1],ids[2],ids[3],ids[4])
    ON CONFLICT (unidad_id) DO UPDATE SET comercial_id=ids[1], administracion_id=ids[2], servicios_id=ids[3], gerencia_id=ids[4],
      fecha_propuesta=CASE WHEN flujo.comercial_id=ids[1] THEN flujo.fecha_propuesta END,
      propuesta_en=CASE WHEN flujo.comercial_id=ids[1] THEN flujo.propuesta_en END,
      documentos_en=CASE WHEN flujo.administracion_id=ids[2] THEN flujo.documentos_en END,
      servicios_en=CASE WHEN flujo.servicios_id=ids[3] THEN flujo.servicios_en END,
      firma_os=CASE WHEN flujo.servicios_id=ids[3] THEN flujo.firma_os END,
      aprobada_en=NULL, version=flujo.version+1 RETURNING * INTO flujo;
  ELSE
    IF flujo.unidad_id IS NULL THEN RAISE EXCEPTION 'Asigná los responsables primero'; END IF;
    IF actor.id IS DISTINCT FROM (CASE p_accion WHEN 'proponer' THEN flujo.comercial_id
      WHEN 'documentos' THEN flujo.administracion_id WHEN 'servicios' THEN flujo.servicios_id
      WHEN 'aprobar' THEN flujo.gerencia_id WHEN 'devolver' THEN flujo.gerencia_id END)
      OR p_accion IN ('aprobar','devolver') AND NOT (public.has_role(auth.uid(),'gerencia'::public.app_role)
        OR public.has_role(actor.id,'gerencia'::public.app_role)) THEN
      RAISE EXCEPTION 'Solo el responsable de esta etapa puede registrarla' USING ERRCODE = '42501';
    END IF;
    IF p_accion = 'proponer' THEN
      fecha := (p_datos->>'fecha')::date;
      IF fecha IS NULL OR fecha < (now() AT TIME ZONE 'America/Asuncion')::date THEN
        RAISE EXCEPTION 'Indicá una fecha de entrega de hoy en adelante';
      END IF;
      IF fecha = flujo.fecha_propuesta THEN RETURN public.maquinaria_ver_aprobacion_entrega(p_unidad); END IF;
      flujo.fecha_propuesta := fecha;
      flujo.propuesta_en := ahora;
    ELSIF flujo.fecha_propuesta IS NULL THEN
      RAISE EXCEPTION 'Comercial debe proponer la fecha primero';
    ELSIF p_accion = 'documentos' THEN
      IF flujo.documentos_en IS NOT NULL THEN RETURN public.maquinaria_ver_aprobacion_entrega(p_unidad); END IF;
      flujo.documentos_en := ahora;
    ELSIF p_accion IN ('servicios','aprobar') THEN
      IF nullif(public.normalizar_chasis_notificacion(unidad.chasis),'') IS NULL THEN
        RAISE EXCEPTION 'Identificá el chasis para verificar las órdenes de servicio';
      END IF;
      control := public.maquinaria_control_os_entrega(unidad.chasis);
      IF jsonb_array_length(control->'bloqueantes') > 0 THEN RAISE EXCEPTION 'Hay OS sin cerrar para este chasis'; END IF;
      IF p_accion = 'servicios' THEN
        IF flujo.servicios_en IS NOT NULL AND flujo.firma_os = control->>'firma' THEN
          RETURN public.maquinaria_ver_aprobacion_entrega(p_unidad);
        END IF;
        flujo.servicios_en := ahora;
        flujo.firma_os := control->>'firma';
      ELSE
        IF flujo.documentos_en IS NULL OR flujo.servicios_en IS NULL OR flujo.firma_os IS DISTINCT FROM control->>'firma' THEN
          RAISE EXCEPTION 'Se requieren documentación aprobada y conformidad vigente de Servicios';
        END IF;
        IF flujo.fecha_propuesta < (now() AT TIME ZONE 'America/Asuncion')::date THEN
          RAISE EXCEPTION 'Comercial debe actualizar la fecha propuesta';
        END IF;
        IF flujo.aprobada_en IS NOT NULL THEN RETURN public.maquinaria_ver_aprobacion_entrega(p_unidad); END IF;
      END IF;
    ELSIF p_accion = 'devolver' THEN
      motivo := nullif(btrim(p_datos->>'motivo'),'');
      IF motivo IS NULL THEN RAISE EXCEPTION 'Indicá el motivo de la devolución'; END IF;
      CASE p_datos->>'etapa'
        WHEN 'comercial' THEN flujo.fecha_propuesta := NULL; flujo.propuesta_en := NULL;
        WHEN 'administracion' THEN flujo.documentos_en := NULL;
        WHEN 'servicios' THEN flujo.servicios_en := NULL; flujo.firma_os := NULL;
        ELSE RAISE EXCEPTION 'Seleccioná la etapa que debe corregirse';
      END CASE;
    END IF;
    UPDATE public.maquinaria_aprobaciones_entrega SET fecha_propuesta=flujo.fecha_propuesta,
      propuesta_en=flujo.propuesta_en, documentos_en=flujo.documentos_en, servicios_en=flujo.servicios_en,
      firma_os=flujo.firma_os, aprobada_en=CASE WHEN p_accion='aprobar' THEN ahora END, version=flujo.version+1
    WHERE unidad_id=p_unidad RETURNING * INTO flujo;
  END IF;
  INSERT INTO public.maquinaria_aprobaciones_entrega_historial (unidad_id,actor_id,actor_nombre,accion,motivo,registro)
  VALUES (p_unidad,auth.uid(),actor.nombre,p_accion,motivo,to_jsonb(flujo));
  RETURN public.maquinaria_ver_aprobacion_entrega(p_unidad);
END;
$$;

REVOKE ALL ON FUNCTION public.maquinaria_control_os_entrega(text),
  public.maquinaria_acceso_aprobaciones_entrega(),
  public.maquinaria_gestiona_aprobaciones_entrega(),
  public.maquinaria_es_responsable_aprobacion_entrega(uuid),
  public.maquinaria_listar_aprobaciones_entrega(text,uuid),
  public.maquinaria_responsables_aprobacion_entrega(),
  public.maquinaria_ver_aprobacion_entrega(uuid),
  public.maquinaria_guardar_aprobacion_entrega(uuid,text,bigint,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maquinaria_ver_aprobacion_entrega(uuid),
  public.maquinaria_listar_aprobaciones_entrega(text,uuid),
  public.maquinaria_responsables_aprobacion_entrega(),
  public.maquinaria_guardar_aprobacion_entrega(uuid,text,bigint,jsonb) TO authenticated;

COMMIT;
