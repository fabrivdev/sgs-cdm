BEGIN;

CREATE TABLE public.maquinaria_entrega_np (
  operacion_id uuid PRIMARY KEY REFERENCES public.maquinaria_operaciones(id) ON DELETE CASCADE,
  fecha date,
  documentos_en timestamptz,
  servicios_en timestamptz,
  firma text,
  autorizada_en timestamptz,
  comercial_id uuid REFERENCES public.profiles(id),
  administracion_id uuid REFERENCES public.profiles(id),
  servicios_id uuid REFERENCES public.profiles(id),
  gerencia_id uuid REFERENCES public.profiles(id),
  version bigint NOT NULL DEFAULT 1
);
CREATE TABLE public.maquinaria_entrega_np_historial (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operacion_id uuid NOT NULL REFERENCES public.maquinaria_entrega_np(operacion_id) ON DELETE CASCADE,
  actor text NOT NULL, accion text NOT NULL, motivo text, fecha timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX maquinaria_entrega_np_historial_idx ON public.maquinaria_entrega_np_historial(operacion_id,id DESC);
ALTER TABLE public.maquinaria_entrega_np ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maquinaria_entrega_np_historial ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.maquinaria_entrega_np,public.maquinaria_entrega_np_historial FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.maquinaria_admin_entrega_np(p_usuario uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  SELECT coalesce(public.has_role(p_usuario,'admin'::public.app_role)
    OR public.has_role(p_usuario,'superadmin'::public.app_role),false)
$$;

CREATE FUNCTION public.maquinaria_clave_persona_entrega(p_nombre text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
  SELECT btrim(regexp_replace(translate(upper(coalesce(p_nombre,'')),'ÁÉÍÓÚÜÑ','AEIOUUN'),'[^A-Z0-9]+',' ','g'))
$$;

CREATE FUNCTION public.maquinaria_asignables_entrega_np()
RETURNS TABLE(id uuid,nombre text,usuario uuid)
LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  SELECT p.id,p.nombre,u.id FROM public.profiles p
  JOIN auth.users u ON u.id=coalesce(p.auth_user_id,p.id)
  WHERE p.activo AND public.has_section_access(u.id,'entregas.aprobaciones')
$$;

CREATE FUNCTION public.maquinaria_buscar_persona_entrega(p_nombre text,p_alternativa text DEFAULT NULL)
RETURNS uuid LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  WITH candidatos AS (
    SELECT p.id,CASE WHEN public.maquinaria_clave_persona_entrega(p.nombre)=public.maquinaria_clave_persona_entrega(p_nombre)
      THEN 0 ELSE 1 END AS prioridad
    FROM public.maquinaria_asignables_entrega_np() p
    WHERE public.maquinaria_clave_persona_entrega(p_nombre) <> ''
      AND (public.maquinaria_clave_persona_entrega(p.nombre)=public.maquinaria_clave_persona_entrega(p_nombre)
        OR p_alternativa IS NOT NULL AND public.maquinaria_clave_persona_entrega(p.nombre)
          ~ ('(^| )'||public.maquinaria_clave_persona_entrega(split_part(p_nombre,' ',1))||' (.* )?'||
            public.maquinaria_clave_persona_entrega(p_alternativa)||'( |$)'))
  ), mejores AS (SELECT id FROM candidatos WHERE prioridad=(SELECT min(prioridad) FROM candidatos))
  SELECT CASE WHEN count(*)=1 THEN (array_agg(id))[1] END FROM mejores
$$;

CREATE FUNCTION public.maquinaria_control_entrega_np(p_operacion uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  WITH maquinas AS (
    SELECT u.id,u.chasis,coalesce(l.modelo,l.producto,'Máquina') AS modelo,
      public.maquinaria_control_os_entrega(u.chasis) AS control
    FROM public.maquinaria_operacion_lineas l JOIN public.maquinaria_unidades_operacion u ON u.linea_id=l.id
    WHERE l.operacion_id=p_operacion AND u.estado<>'CANCELADA'
  ), pendientes AS (
    SELECT m.id,m.pendiente,m.tipo,m.estado FROM public.maquinaria_pendientes_entrega m
    WHERE m.operacion_id=p_operacion AND m.estado<>'RESUELTO'
  )
  SELECT jsonb_build_object(
    'firma',md5(jsonb_build_array(
      (SELECT jsonb_agg(jsonb_build_array(m.id,m.control->>'firma') ORDER BY m.id) FROM maquinas m),
      (SELECT jsonb_agg(jsonb_build_array(t.id,t.estado,t.resuelto_en) ORDER BY t.id)
        FROM public.maquinaria_pendientes_entrega t WHERE t.operacion_id=p_operacion)
    )::text),
    'maquinas',coalesce((SELECT jsonb_agg(jsonb_build_object('id',m.id,'modelo',m.modelo,'chasis',m.chasis,
      'os',m.control->'bloqueantes') ORDER BY m.modelo,m.id) FROM maquinas m),'[]'::jsonb),
    'pendientes',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.tipo,p.pendiente,p.id) FROM pendientes p),'[]'::jsonb),
    'bloqueada',EXISTS (SELECT 1 FROM pendientes) OR EXISTS (
      SELECT 1 FROM maquinas m WHERE public.normalizar_chasis_notificacion(m.chasis) IS NULL
        OR jsonb_array_length(m.control->'bloqueantes')>0)
  )
$$;

CREATE FUNCTION public.maquinaria_contexto_entrega_np(p_operacion uuid DEFAULT NULL)
RETURNS TABLE (
  id uuid,np text,cliente text,modelos text,unidades integer,fecha date,etapa text,bloqueada boolean,
  accion_mia boolean,responsable text,version bigint,disponible boolean,control jsonb,personas jsonb
)
LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  WITH identidad AS (
    SELECT auth.uid() AS usuario,public.maquinaria_admin_entrega_np(auth.uid()) AS admin,
      public.maquinaria_buscar_persona_entrega('Juliana Beck','Beck') AS servicios,
      public.maquinaria_buscar_persona_entrega('Diego Barreiro','Barreiro') AS gerencia,
      (now() AT TIME ZONE 'America/Asuncion')::date AS hoy
    WHERE public.maquinaria_acceso_aprobaciones_entrega()
  ), base AS (
    SELECT o.id,o.np_numero,o.cliente_nombre,o.comercial,o.estado,o.np_fecha,
      u.modelos,u.unidades,u.disponible,i.usuario,i.admin,i.hoy,f.fecha,f.documentos_en,
      f.servicios_en,f.firma,f.autorizada_en,f.version,
      coalesce(f.comercial_id,public.maquinaria_buscar_persona_entrega(o.comercial),
        CASE WHEN nullif(btrim(o.comercial),'') IS NULL THEN (
          SELECT CASE WHEN count(*)=1 THEN (array_agg(p.id))[1] END
          FROM public.maquinaria_asignables_entrega_np() p WHERE p.usuario=o.creado_por) END) AS comercial_id,
      f.administracion_id,coalesce(f.servicios_id,i.servicios) AS servicios_id,coalesce(f.gerencia_id,i.gerencia) AS gerencia_id
    FROM identidad i CROSS JOIN public.maquinaria_operaciones o
    LEFT JOIN public.maquinaria_entrega_np f ON f.operacion_id=o.id
    CROSS JOIN LATERAL (
      SELECT string_agg(DISTINCT coalesce(l.modelo,l.producto,'Máquina'), ' · ') AS modelos,
        count(*)::integer AS unidades,
        bool_and(m.estado IN ('DISPONIBLE','FACTURADA','EN_PARQUE','TRANSFERIDA')
          OR EXISTS (SELECT 1 FROM public.parque_stock_maquinas st
            WHERE st.unidad_operacion_id=m.id AND st.saldo_actual>0)) AS disponible
      FROM public.maquinaria_operacion_lineas l
      JOIN public.maquinaria_unidades_operacion m ON m.linea_id=l.id AND m.estado<>'CANCELADA'
      WHERE l.operacion_id=o.id
    ) u
    WHERE (p_operacion IS NULL OR o.id=p_operacion)
      AND o.estado<>'CANCELADA' AND u.unidades>0
      AND ((u.disponible AND nullif(btrim(o.np_numero),'') IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.maquinaria_operacion_lineas l WHERE l.operacion_id=o.id
          AND l.datos_extraidos ? 'historico_pedido'
          AND o.estado IN ('CERRADA','FACTURADA'))) OR f.operacion_id IS NOT NULL)
  ), permitido AS MATERIALIZED (
    SELECT b.*,p.personas,public.maquinaria_control_entrega_np(b.id) AS control
    FROM base b
    CROSS JOIN LATERAL (
      SELECT jsonb_object_agg(r.etapa,jsonb_build_object('id',r.id,'nombre',coalesce(x.nombre,r.nombre),
        'mio',coalesce(x.usuario=b.usuario,false))) AS personas,
        coalesce(bool_or(x.usuario=b.usuario),false) AS mio
      FROM (VALUES ('comercial',b.comercial_id,b.comercial),('documentos',b.administracion_id,'Administración'),
        ('servicios',b.servicios_id,'Juliana Beck'),('gerencia',b.gerencia_id,'Diego Barreiro')) r(etapa,id,nombre)
      LEFT JOIN public.maquinaria_asignables_entrega_np() x ON x.id=r.id
    ) p WHERE b.admin OR p.mio
  ), pasos AS (
    SELECT p.*, (p.control->>'bloqueada')::boolean AS bloqueo,
      CASE WHEN p.autorizada_en IS NOT NULL AND p.firma=p.control->>'firma' AND NOT (p.control->>'bloqueada')::boolean
          AND p.disponible THEN 'autorizada'
        WHEN p.fecha IS NULL OR p.fecha<p.hoy THEN 'comercial'
        WHEN p.documentos_en IS NULL THEN 'documentos'
        WHEN p.servicios_en IS NULL OR p.firma IS DISTINCT FROM p.control->>'firma' OR (p.control->>'bloqueada')::boolean THEN 'servicios'
        ELSE 'gerencia' END AS paso
    FROM permitido p
  )
  SELECT p.id,p.np_numero::text,p.cliente_nombre,p.modelos,p.unidades,p.fecha,p.paso,
    (NOT p.disponible OR p.paso='servicios' AND p.bloqueo),
    p.disponible AND p.paso<>'autorizada' AND NOT (p.paso='servicios' AND p.bloqueo)
      AND (p.admin OR coalesce((p.personas->p.paso->>'mio')::boolean,false)),
    p.personas->p.paso->>'nombre',p.version,p.disponible,p.control,
    p.personas || jsonb_build_object('admin',p.admin)
  FROM pasos p
$$;

CREATE FUNCTION public.maquinaria_bandeja_entrega_np(p_busqueda text DEFAULT '',p_estado text DEFAULT 'pendientes')
RETURNS TABLE(id uuid,np text,cliente text,modelos text,unidades integer,fecha date,etapa text,bloqueada boolean,accion_mia boolean,responsable text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT c.id,c.np,c.cliente,c.modelos,c.unidades,c.fecha,c.etapa,c.bloqueada,c.accion_mia,c.responsable
  FROM public.maquinaria_contexto_entrega_np() c
  WHERE (CASE p_estado WHEN 'pendientes' THEN c.etapa<>'autorizada' WHEN 'autorizadas' THEN c.etapa='autorizada'
    WHEN 'mias' THEN c.accion_mia WHEN 'todas' THEN true ELSE false END)
    AND strpos(lower(concat_ws(' ',c.np,c.cliente,c.modelos,
      (SELECT string_agg(x->>'chasis',' ') FROM jsonb_array_elements(c.control->'maquinas') x))),
      lower(coalesce(btrim(p_busqueda),'')))>0
  ORDER BY c.fecha ASC NULLS LAST,c.np,c.id
$$;

CREATE FUNCTION public.maquinaria_resolver_entrega_np(p_unidad uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT c.id FROM public.maquinaria_unidades_operacion u
  JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
  CROSS JOIN LATERAL public.maquinaria_contexto_entrega_np(l.operacion_id) c
  WHERE u.id=p_unidad
$$;

CREATE FUNCTION public.maquinaria_ver_entrega_np(p_operacion uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c record;
BEGIN
  SELECT * INTO c FROM public.maquinaria_contexto_entrega_np(p_operacion);
  IF NOT FOUND THEN RAISE EXCEPTION 'Esta entrega no está disponible para tu cuenta' USING ERRCODE='42501'; END IF;
  RETURN to_jsonb(c) || jsonb_build_object('historial',(
    SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.id DESC),'[]'::jsonb) FROM (
      SELECT id,actor,accion,motivo,fecha FROM public.maquinaria_entrega_np_historial
      WHERE operacion_id=p_operacion ORDER BY id DESC LIMIT 30
    ) h));
END
$$;

CREATE FUNCTION public.maquinaria_guardar_entrega_np(p_operacion uuid,p_accion text,p_version bigint,p_datos jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE f public.maquinaria_entrega_np%ROWTYPE; c record; etapa text; nueva_fecha date;
  razon text := nullif(btrim(p_datos->>'motivo'),''); cuenta uuid; admin boolean; actor text; momento timestamptz:=clock_timestamp();
BEGIN
  IF NOT public.maquinaria_acceso_aprobaciones_entrega() THEN RAISE EXCEPTION 'Sin acceso a Entregas' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.maquinaria_operaciones WHERE id=p_operacion FOR UPDATE;
  SELECT * INTO c FROM public.maquinaria_contexto_entrega_np(p_operacion);
  IF NOT FOUND THEN RAISE EXCEPTION 'Esta entrega no está disponible para tu cuenta' USING ERRCODE='42501'; END IF;
  IF c.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'La entrega cambió. Actualizá la ficha'; END IF;
  admin := (c.personas->>'admin')::boolean;
  SELECT * INTO f FROM public.maquinaria_entrega_np WHERE operacion_id=p_operacion;
  IF p_accion='devolver' OR p_accion='responsable' THEN
    IF NOT admin THEN RAISE EXCEPTION 'Solo un administrador puede modificar la secuencia' USING ERRCODE='42501'; END IF;
    etapa := p_datos->>'etapa';
    IF etapa IS NULL OR etapa NOT IN ('comercial','documentos','servicios','gerencia') OR razon IS NULL THEN
      RAISE EXCEPTION 'Indicá la etapa y el motivo'; END IF;
    IF p_accion='responsable' THEN
      cuenta := nullif(p_datos->>'cuenta','')::uuid;
      IF cuenta IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.maquinaria_asignables_entrega_np() x WHERE x.id=cuenta) THEN
        RAISE EXCEPTION 'El responsable debe tener una cuenta activa con acceso a Entregas';
      END IF;
      CASE etapa
        WHEN 'comercial' THEN f.comercial_id:=cuenta;
        WHEN 'documentos' THEN f.administracion_id:=cuenta;
        WHEN 'servicios' THEN f.servicios_id:=cuenta;
        WHEN 'gerencia' THEN f.gerencia_id:=cuenta;
      END CASE;
    END IF;
    IF etapa='comercial' AND p_accion='devolver' THEN f.fecha:=NULL; END IF;
    IF etapa IN ('comercial','documentos') THEN f.documentos_en:=NULL; END IF;
    IF etapa IN ('comercial','documentos','servicios') THEN f.servicios_en:=NULL; f.firma:=NULL; END IF;
    f.autorizada_en:=NULL;
    razon := etapa || ' · ' || razon;
  ELSE
    IF p_accion IS NULL OR p_accion NOT IN ('comercial','documentos','servicios','gerencia')
      OR NOT (admin OR coalesce((c.personas->p_accion->>'mio')::boolean,false)) THEN
      RAISE EXCEPTION 'Solo el responsable o un administrador puede actuar' USING ERRCODE='42501'; END IF;
    IF NOT c.disponible THEN RAISE EXCEPTION 'Las unidades de la NP deben estar disponibles para entrega'; END IF;
    IF c.etapa IS DISTINCT FROM p_accion AND NOT (admin AND p_accion='comercial') THEN
      RAISE EXCEPTION 'Completá primero la etapa anterior'; END IF;
    IF admin AND NOT coalesce((c.personas->p_accion->>'mio')::boolean,false) AND razon IS NULL THEN
      RAISE EXCEPTION 'Indicá el motivo del cambio administrativo'; END IF;
    CASE p_accion
      WHEN 'comercial' THEN
        nueva_fecha := (p_datos->>'fecha')::date;
        IF nueva_fecha IS NULL OR nueva_fecha<(now() AT TIME ZONE 'America/Asuncion')::date THEN RAISE EXCEPTION 'Indicá una fecha desde hoy en adelante'; END IF;
        f.fecha:=nueva_fecha; f.autorizada_en:=NULL;
      WHEN 'documentos' THEN f.documentos_en:=momento; f.autorizada_en:=NULL;
      WHEN 'servicios' THEN
        IF (c.control->>'bloqueada')::boolean THEN RAISE EXCEPTION 'Cerrá los pendientes de entrega y las OS e identificá todos los chasis'; END IF;
        f.servicios_en:=momento; f.firma:=c.control->>'firma'; f.autorizada_en:=NULL;
      WHEN 'gerencia' THEN
        IF (c.control->>'bloqueada')::boolean OR f.firma IS DISTINCT FROM c.control->>'firma' THEN
          RAISE EXCEPTION 'Servicios debe volver a confirmar que la NP está lista'; END IF;
        f.autorizada_en:=momento;
    END CASE;
  END IF;
  INSERT INTO public.maquinaria_entrega_np(operacion_id,fecha,documentos_en,servicios_en,firma,autorizada_en,
    comercial_id,administracion_id,servicios_id,gerencia_id)
  VALUES(p_operacion,f.fecha,f.documentos_en,f.servicios_en,f.firma,f.autorizada_en,f.comercial_id,f.administracion_id,f.servicios_id,f.gerencia_id)
  ON CONFLICT(operacion_id) DO UPDATE SET fecha=f.fecha,documentos_en=f.documentos_en,servicios_en=f.servicios_en,
    firma=f.firma,autorizada_en=f.autorizada_en,comercial_id=f.comercial_id,administracion_id=f.administracion_id,
    servicios_id=f.servicios_id,gerencia_id=f.gerencia_id,version=maquinaria_entrega_np.version+1;
  SELECT p.nombre INTO actor FROM public.profiles p WHERE p.activo AND coalesce(p.auth_user_id,p.id)=auth.uid() ORDER BY p.id LIMIT 1;
  INSERT INTO public.maquinaria_entrega_np_historial(operacion_id,actor,accion,motivo)
  VALUES(p_operacion,coalesce(actor,'Cuenta SIG '||auth.uid()::text),p_accion,razon);
  RETURN public.maquinaria_ver_entrega_np(p_operacion);
END
$$;

-- Preserve completed checks when every active unit agreed on the proposed date.
WITH anteriores AS (
  SELECT l.operacion_id,min(f.fecha_propuesta) AS fecha,
    CASE WHEN bool_and(f.documentos_en IS NOT NULL) THEN max(f.documentos_en) END AS documentos_en,
    CASE WHEN bool_and(f.servicios_en IS NOT NULL AND f.firma_os=public.maquinaria_control_os_entrega(u.chasis)->>'firma')
      THEN max(f.servicios_en) END AS servicios_en,
    CASE WHEN bool_and(f.aprobada_en IS NOT NULL) THEN max(f.aprobada_en) END AS autorizada_en
  FROM public.maquinaria_operacion_lineas l
  JOIN public.maquinaria_unidades_operacion u ON u.linea_id=l.id AND u.estado<>'CANCELADA'
  LEFT JOIN public.maquinaria_aprobaciones_entrega f ON f.unidad_id=u.id
  GROUP BY l.operacion_id
  HAVING count(*)=count(f.fecha_propuesta) AND count(DISTINCT f.fecha_propuesta)=1
), vigencia AS (
  SELECT a.*,public.maquinaria_control_entrega_np(a.operacion_id) AS control FROM anteriores a
)
INSERT INTO public.maquinaria_entrega_np(operacion_id,fecha,documentos_en,servicios_en,firma,autorizada_en)
SELECT v.operacion_id,v.fecha,v.documentos_en,
  CASE WHEN v.documentos_en IS NOT NULL AND NOT (v.control->>'bloqueada')::boolean THEN v.servicios_en END,
  CASE WHEN v.documentos_en IS NOT NULL AND v.servicios_en IS NOT NULL AND NOT (v.control->>'bloqueada')::boolean THEN v.control->>'firma' END,
  CASE WHEN v.documentos_en IS NOT NULL AND v.servicios_en IS NOT NULL AND NOT (v.control->>'bloqueada')::boolean THEN v.autorizada_en END
FROM vigencia v;

CREATE FUNCTION public.maquinaria_responsables_entrega_np()
RETURNS TABLE(id uuid,nombre text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT x.id,x.nombre FROM public.maquinaria_asignables_entrega_np() x
  WHERE public.maquinaria_acceso_aprobaciones_entrega() AND public.maquinaria_admin_entrega_np(auth.uid()) ORDER BY x.nombre,x.id
$$;

REVOKE ALL ON FUNCTION public.maquinaria_admin_entrega_np(uuid),public.maquinaria_clave_persona_entrega(text),
  public.maquinaria_asignables_entrega_np(),public.maquinaria_buscar_persona_entrega(text,text),public.maquinaria_control_entrega_np(uuid),
  public.maquinaria_contexto_entrega_np(uuid),public.maquinaria_bandeja_entrega_np(text,text),public.maquinaria_ver_entrega_np(uuid),
  public.maquinaria_guardar_entrega_np(uuid,text,bigint,jsonb),public.maquinaria_responsables_entrega_np() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.maquinaria_bandeja_entrega_np(text,text), public.maquinaria_ver_entrega_np(uuid),
  public.maquinaria_guardar_entrega_np(uuid,text,bigint,jsonb),public.maquinaria_responsables_entrega_np() TO authenticated;
REVOKE ALL ON FUNCTION public.maquinaria_resolver_entrega_np(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.maquinaria_resolver_entrega_np(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.maquinaria_guardar_aprobacion_entrega(uuid,text,bigint,jsonb) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.maquinaria_ver_aprobacion_entrega(uuid),
  public.maquinaria_bandeja_aprobaciones_entrega(text,text,uuid),
  public.maquinaria_listar_aprobaciones_entrega(text,uuid),
  public.maquinaria_responsables_aprobacion_entrega() FROM authenticated;

COMMIT;
