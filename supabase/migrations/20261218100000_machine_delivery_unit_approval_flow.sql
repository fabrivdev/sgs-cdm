BEGIN;

CREATE TABLE public.maquinaria_entrega_aprobacion_unidad (
  unidad_id uuid PRIMARY KEY REFERENCES public.maquinaria_unidades_operacion(id) ON DELETE CASCADE,
  fecha date, documentos_en timestamptz, servicios_en timestamptz, firma text, autorizada_en timestamptz,
  administracion_id uuid REFERENCES public.profiles(id),
  servicios_id uuid REFERENCES public.profiles(id),
  gerencia_id uuid REFERENCES public.profiles(id),
  version bigint NOT NULL DEFAULT 1
);
CREATE TABLE public.maquinaria_entrega_interaccion (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  unidad_id uuid NOT NULL REFERENCES public.maquinaria_unidades_operacion(id) ON DELETE CASCADE,
  actor text NOT NULL, accion text NOT NULL, etapa text NOT NULL, motivo text,
  mencionados uuid[] NOT NULL DEFAULT '{}',
  fecha timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX maquinaria_entrega_interaccion_unidad_idx ON public.maquinaria_entrega_interaccion(unidad_id,id DESC);
ALTER TABLE public.maquinaria_entrega_aprobacion_unidad ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maquinaria_entrega_interaccion ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.maquinaria_entrega_aprobacion_unidad,public.maquinaria_entrega_interaccion FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.maquinaria_control_entrega_unidad(p_unidad uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  WITH unidad AS (
    SELECT u.id,u.chasis,l.operacion_id,public.maquinaria_control_os_entrega(u.chasis) AS os
    FROM public.maquinaria_unidades_operacion u JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
    WHERE u.id=p_unidad
  )
  SELECT jsonb_build_object(
    'firma',md5(jsonb_build_array(u.os->>'firma',
      (SELECT jsonb_agg(jsonb_build_array(t.id,t.estado,t.resuelto_en) ORDER BY t.id)
       FROM public.maquinaria_pendientes_entrega t WHERE t.operacion_id=u.operacion_id))::text),
    'bloqueada',public.normalizar_chasis_notificacion(u.chasis) IS NULL OR jsonb_array_length(u.os->'bloqueantes')>0
      OR EXISTS (SELECT 1 FROM public.maquinaria_pendientes_entrega t WHERE t.operacion_id=u.operacion_id AND t.estado<>'RESUELTO'),
    'maquinas',jsonb_build_array(jsonb_build_object('id',u.id,'chasis',u.chasis,'os',u.os->'bloqueantes')),
    'pendientes',coalesce((SELECT jsonb_agg(jsonb_build_object('id',t.id,'pendiente',t.pendiente,'tipo',t.tipo,'estado',t.estado)
      ORDER BY t.tipo,t.pendiente,t.id) FROM public.maquinaria_pendientes_entrega t
      WHERE t.operacion_id=u.operacion_id AND t.estado<>'RESUELTO'),'[]'::jsonb)
  ) FROM unidad u
$$;

CREATE FUNCTION public.maquinaria_stock_entrega_unidad(p_unidad uuid,p_chasis text)
RETURNS boolean LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.parque_stock_maquinas s WHERE s.saldo_actual>0
    AND (s.unidad_operacion_id=p_unidad OR (s.unidad_operacion_id IS NULL
      AND public.normalizar_chasis_notificacion(s.chasis)=public.normalizar_chasis_notificacion(p_chasis))))
$$;

CREATE FUNCTION public.maquinaria_puede_ver_entrega_unidad(p_unidad uuid,p_operacion uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  SELECT public.maquinaria_acceso_aprobaciones_entrega() AND (
    public.maquinaria_puede_ver_entrega_fisica_np(p_operacion)
    OR EXISTS (
      SELECT 1 FROM public.maquinaria_asignables_entrega_np() p WHERE p.usuario=auth.uid() AND (
        EXISTS (SELECT 1 FROM public.maquinaria_entrega_aprobacion_unidad f WHERE f.unidad_id=p_unidad
          AND p.id IN (f.administracion_id,f.servicios_id,f.gerencia_id))
        OR EXISTS (SELECT 1 FROM public.maquinaria_entrega_interaccion h WHERE h.unidad_id=p_unidad AND p.id=ANY(h.mencionados))
      )
    )
  )
$$;

CREATE FUNCTION public.maquinaria_facturas_entrega_unidad(p_unidades uuid[])
RETURNS TABLE(unidad_id uuid) LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  SELECT f.unidad_id FROM public.maquinaria_evidencia_facturada_entrega(p_unidades) f
  UNION
  SELECT u.id FROM unnest(p_unidades) x(id)
  JOIN public.maquinaria_unidades_operacion u ON u.id=x.id
  JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
  WHERE EXISTS (
    SELECT 1 FROM public.maquinaria_facturas_venta_unidades v
    JOIN public.maquinaria_documentos doc ON doc.id=v.documento_id
    WHERE v.unidad_operacion_id=u.id AND doc.tipo='FACTURA_VENTA' AND doc.operacion_id=l.operacion_id
  ) OR EXISTS (
    SELECT 1 FROM public.maquinaria_importacion_lineas i
    WHERE i.unidad_id=u.id AND i.operacion_id=l.operacion_id AND i.factura_venta ~ '^[0-9 .-]*[1-9][0-9 .-]*$'
  ) OR (
    l.datos_extraidos->'historico_pedido'->>'factura_numero' ~ '^[0-9 .-]*[1-9][0-9 .-]*$'
    AND NOT EXISTS (SELECT 1 FROM public.maquinaria_unidades_operacion otra WHERE otra.linea_id=l.id AND otra.id<>u.id)
  )
$$;

CREATE FUNCTION public.maquinaria_contexto_entrega_unidad(p_unidad uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  WITH datos AS (
    SELECT u.id,l.operacion_id,o.np_numero AS np,o.cliente_nombre AS cliente,coalesce(l.modelo,l.producto,'Máquina') AS modelos,
      public.maquinaria_admin_entrega_np(auth.uid()) AS admin,
      (o.estado<>'CANCELADA' AND u.estado<>'CANCELADA'
        AND NOT (coalesce(l.datos_extraidos,'{}') ? 'historico_pedido' AND o.estado IN ('FACTURADA','CERRADA'))
        AND (u.estado IN ('DISPONIBLE','FACTURADA','EN_PARQUE','TRANSFERIDA') OR public.maquinaria_stock_entrega_unidad(u.id,u.chasis))) AS disponible,
      f.fecha,f.documentos_en,f.servicios_en,f.firma,f.autorizada_en,f.version,
      coalesce(f.administracion_id,n.administracion_id) AS administracion_id,
      coalesce(f.servicios_id,n.servicios_id,public.maquinaria_buscar_persona_entrega('Juliana Beck','Beck')) AS servicios_id,
      coalesce(f.gerencia_id,n.gerencia_id,public.maquinaria_buscar_persona_entrega('Diego Barreiro','Barreiro')) AS gerencia_id
    FROM public.maquinaria_unidades_operacion u JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
    JOIN public.maquinaria_operaciones o ON o.id=l.operacion_id
    LEFT JOIN public.maquinaria_entrega_np n ON n.operacion_id=o.id
    LEFT JOIN public.maquinaria_entrega_aprobacion_unidad f ON f.unidad_id=u.id
    WHERE u.id=p_unidad AND public.maquinaria_puede_ver_entrega_unidad(u.id,o.id)
  ), controles AS MATERIALIZED (
    SELECT d.*,public.maquinaria_control_entrega_unidad(d.id) AS control,
      jsonb_build_object('admin',d.admin,'comercial',jsonb_build_object('nombre','Administración','mio',d.admin)) ||
      (SELECT jsonb_object_agg(e.etapa,jsonb_build_object('nombre',coalesce(p.nombre,e.nombre),
        'mio',coalesce(p.usuario=auth.uid(),false) OR (e.etapa='documentos' AND e.id IS NULL AND d.admin)))
       FROM (VALUES ('documentos',d.administracion_id,'Administración'),('servicios',d.servicios_id,'Juliana Beck'),
        ('gerencia',d.gerencia_id,'Diego Barreiro')) e(etapa,id,nombre)
       LEFT JOIN public.maquinaria_asignables_entrega_np() p ON p.id=e.id) AS personas
    FROM datos d
  ), pasos AS (
    SELECT d.*,(d.control->>'bloqueada')::boolean AS bloqueo,
      CASE WHEN d.autorizada_en IS NOT NULL AND d.firma=d.control->>'firma' AND NOT (d.control->>'bloqueada')::boolean THEN 'autorizada'
        WHEN d.fecha IS NULL THEN 'comercial'
        WHEN d.documentos_en IS NULL THEN 'documentos'
        WHEN d.servicios_en IS NULL OR d.firma IS DISTINCT FROM d.control->>'firma' OR (d.control->>'bloqueada')::boolean THEN 'servicios'
        ELSE 'gerencia' END AS etapa
    FROM controles d
  )
  SELECT jsonb_build_object('id',d.id,'np',d.np,'cliente',d.cliente,'modelos',d.modelos,'unidades',1,
    'version',d.version,'disponible',d.disponible,'control',d.control,'personas',d.personas,'fecha',d.fecha,'etapa',d.etapa,
    'bloqueada',NOT d.disponible OR (d.etapa='servicios' AND d.bloqueo),
    'accion_mia',d.disponible AND d.etapa<>'autorizada' AND NOT (d.etapa='servicios' AND d.bloqueo)
      AND (d.admin OR coalesce((d.personas->d.etapa->>'mio')::boolean,false)),
    'responsable',d.personas->d.etapa->>'nombre')
  FROM pasos d
$$;

CREATE FUNCTION public.maquinaria_ver_aprobacion_maquina(p_unidad uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c jsonb;
BEGIN
  c:=public.maquinaria_contexto_entrega_unidad(p_unidad);
  IF c IS NULL THEN RAISE EXCEPTION 'Sin acceso a esta entrega' USING ERRCODE='42501'; END IF;
  RETURN c || jsonb_build_object('historial',(
    SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.id DESC),'[]'::jsonb)
    FROM (SELECT i.id,i.actor,i.accion,i.etapa,i.motivo,i.fecha,
      ARRAY(SELECT p.nombre FROM public.profiles p WHERE p.id=ANY(i.mencionados) ORDER BY p.nombre) AS menciones
      FROM public.maquinaria_entrega_interaccion i WHERE i.unidad_id=p_unidad ORDER BY i.id DESC) h));
END
$$;

CREATE FUNCTION public.maquinaria_personas_aprobacion_maquina(p_unidad uuid)
RETURNS TABLE(id uuid,nombre text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT p.id,p.nombre FROM public.maquinaria_asignables_entrega_np() p
  WHERE public.maquinaria_contexto_entrega_unidad(p_unidad) IS NOT NULL ORDER BY p.nombre,p.id
$$;

CREATE FUNCTION public.maquinaria_guardar_aprobacion_maquina(p_unidad uuid,p_accion text,p_version bigint,p_datos jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  f public.maquinaria_entrega_aprobacion_unidad%ROWTYPE; c jsonb; etapa text;
  razon text:=nullif(btrim(p_datos->>'motivo'),''); menciones uuid[]; cuenta uuid; actor text;
  admin boolean:=public.maquinaria_admin_entrega_np(auth.uid()); momento timestamptz:=clock_timestamp();
BEGIN
  IF NOT public.maquinaria_acceso_aprobaciones_entrega() THEN RAISE EXCEPTION 'Sin acceso a Entregas' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.maquinaria_unidades_operacion WHERE id=p_unidad FOR UPDATE;
  c:=public.maquinaria_contexto_entrega_unidad(p_unidad);
  IF c IS NULL THEN RAISE EXCEPTION 'Sin acceso a esta entrega' USING ERRCODE='42501'; END IF;
  IF EXISTS (SELECT 1 FROM public.maquinaria_unidades_operacion u JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
      JOIN public.maquinaria_operaciones o ON o.id=l.operacion_id
      WHERE u.id=p_unidad AND (u.estado='CANCELADA' OR o.estado='CANCELADA')) THEN RAISE EXCEPTION 'La unidad está anulada'; END IF;
  SELECT coalesce(array_agg(DISTINCT x::uuid),'{}') INTO menciones
    FROM jsonb_array_elements_text(coalesce(p_datos->'menciones','[]')) x;
  IF length(razon)>2000 OR cardinality(menciones)>8
    OR EXISTS (SELECT 1 FROM unnest(menciones) m WHERE NOT EXISTS
      (SELECT 1 FROM public.maquinaria_asignables_entrega_np() a WHERE a.id=m)) THEN RAISE EXCEPTION 'Revisá la observación y las personas mencionadas'; END IF;
  SELECT * INTO f FROM public.maquinaria_entrega_aprobacion_unidad WHERE unidad_id=p_unidad;
  etapa:=c->>'etapa';
  IF p_accion='comentario' THEN
    IF razon IS NULL THEN RAISE EXCEPTION 'Escribí una observación'; END IF;
    etapa:=coalesce(p_datos->>'etapa',etapa);
    IF etapa NOT IN ('comercial','documentos','servicios','gerencia','autorizada') THEN RAISE EXCEPTION 'Etapa no válida'; END IF;
  ELSE
    IF f.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'La aprobación cambió. Actualizá la ficha'; END IF;
    IF EXISTS (SELECT 1 FROM public.maquinaria_entrega_fisica e WHERE e.unidad_id=p_unidad)
      OR EXISTS (SELECT 1 FROM public.maquinaria_facturas_entrega_unidad(ARRAY[p_unidad])) THEN RAISE EXCEPTION 'La unidad ya fue entregada'; END IF;
    IF p_accion IN ('devolver','responsable') THEN
      IF NOT admin OR razon IS NULL THEN RAISE EXCEPTION 'Se requiere permiso de administrador y un motivo'; END IF;
      etapa:=p_datos->>'etapa';
      IF etapa IS NULL OR etapa NOT IN ('comercial','documentos','servicios','gerencia') THEN RAISE EXCEPTION 'Seleccioná la etapa'; END IF;
      IF p_accion='responsable' THEN
        cuenta:=nullif(p_datos->>'cuenta','')::uuid;
        IF etapa='comercial' THEN RAISE EXCEPTION 'La fecha la registra Administración'; END IF;
        IF cuenta IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.maquinaria_asignables_entrega_np() a WHERE a.id=cuenta)
          THEN RAISE EXCEPTION 'El responsable debe tener acceso a Entregas'; END IF;
        CASE etapa WHEN 'documentos' THEN f.administracion_id:=cuenta;
         WHEN 'servicios' THEN f.servicios_id:=cuenta; WHEN 'gerencia' THEN f.gerencia_id:=cuenta; END CASE;
      END IF;
      IF etapa='comercial' THEN f.fecha:=NULL; END IF;
      IF etapa IN ('comercial','documentos') THEN f.documentos_en:=NULL; END IF;
      IF etapa IN ('comercial','documentos','servicios') THEN f.servicios_en:=NULL; f.firma:=NULL; END IF;
      f.autorizada_en:=NULL;
    ELSE
      IF p_accion IS NULL OR p_accion NOT IN ('comercial','documentos','servicios','gerencia')
        OR NOT (admin OR coalesce((c->'personas'->p_accion->>'mio')::boolean,false)) THEN
        RAISE EXCEPTION 'Solo el responsable o un administrador puede actuar' USING ERRCODE='42501'; END IF;
      IF NOT (c->>'disponible')::boolean THEN RAISE EXCEPTION 'La máquina todavía no está disponible para entrega'; END IF;
      IF etapa<>p_accion AND NOT (admin AND p_accion='comercial') THEN RAISE EXCEPTION 'Completá primero la etapa anterior'; END IF;
      IF admin AND NOT coalesce((c->'personas'->p_accion->>'mio')::boolean,false) AND razon IS NULL THEN RAISE EXCEPTION 'Indicá el motivo del cambio administrativo'; END IF;
      etapa:=p_accion;
      CASE p_accion
        WHEN 'comercial' THEN
          f.fecha:=(p_datos->>'fecha')::date;
          IF f.fecha IS NULL OR f.fecha<(now() AT TIME ZONE 'America/Asuncion')::date THEN RAISE EXCEPTION 'Indicá una fecha desde hoy en adelante'; END IF;
          f.autorizada_en:=NULL;
        WHEN 'documentos' THEN f.documentos_en:=momento; f.autorizada_en:=NULL;
        WHEN 'servicios' THEN
          IF (c->'control'->>'bloqueada')::boolean THEN RAISE EXCEPTION 'Revisá el chasis, las OS de esta máquina y los pendientes de la NP'; END IF;
          f.servicios_en:=momento; f.firma:=c->'control'->>'firma'; f.autorizada_en:=NULL;
        WHEN 'gerencia' THEN f.autorizada_en:=momento;
      END CASE;
    END IF;
    INSERT INTO public.maquinaria_entrega_aprobacion_unidad(unidad_id,fecha,documentos_en,servicios_en,firma,autorizada_en,administracion_id,servicios_id,gerencia_id)
    VALUES(p_unidad,f.fecha,f.documentos_en,f.servicios_en,f.firma,f.autorizada_en,f.administracion_id,f.servicios_id,f.gerencia_id)
    ON CONFLICT(unidad_id) DO UPDATE SET fecha=f.fecha,documentos_en=f.documentos_en,servicios_en=f.servicios_en,firma=f.firma,
      autorizada_en=f.autorizada_en,administracion_id=f.administracion_id,servicios_id=f.servicios_id,
      gerencia_id=f.gerencia_id,version=maquinaria_entrega_aprobacion_unidad.version+1;
  END IF;
  SELECT p.nombre INTO actor FROM public.profiles p WHERE p.activo AND coalesce(p.auth_user_id,p.id)=auth.uid() ORDER BY p.id LIMIT 1;
  INSERT INTO public.maquinaria_entrega_interaccion(unidad_id,actor,accion,etapa,motivo,mencionados)
  VALUES(p_unidad,coalesce(actor,'Usuario SIG'),p_accion,etapa,razon,menciones);
  RETURN public.maquinaria_ver_aprobacion_maquina(p_unidad);
END
$$;

-- Prior approvals recorded by NP carry forward, with the previous confirmation checked against its source.
INSERT INTO public.maquinaria_entrega_aprobacion_unidad(unidad_id,fecha,documentos_en,servicios_en,firma,autorizada_en)
SELECT u.id,n.fecha,n.documentos_en,
  CASE WHEN v.valida THEN n.servicios_en END,CASE WHEN v.valida THEN c.control->>'firma' END,
  CASE WHEN v.valida THEN n.autorizada_en END
FROM public.maquinaria_entrega_np n JOIN public.maquinaria_operacion_lineas l ON l.operacion_id=n.operacion_id
JOIN public.maquinaria_unidades_operacion u ON u.linea_id=l.id AND u.estado<>'CANCELADA'
CROSS JOIN LATERAL (SELECT public.maquinaria_control_entrega_unidad(u.id) AS control) c
CROSS JOIN LATERAL (SELECT n.servicios_en IS NOT NULL AND NOT (c.control->>'bloqueada')::boolean
  AND n.firma=public.maquinaria_control_entrega_np(n.operacion_id)->>'firma' AS valida) v
WHERE n.fecha IS NOT NULL;

INSERT INTO public.maquinaria_entrega_interaccion(unidad_id,actor,accion,etapa,motivo,fecha)
SELECT u.id,h.actor,h.accion,
  CASE WHEN h.accion IN ('comercial','documentos','servicios','gerencia') THEN h.accion ELSE 'autorizada' END,
  h.motivo,h.fecha
FROM public.maquinaria_entrega_np_historial h
JOIN public.maquinaria_operacion_lineas l ON l.operacion_id=h.operacion_id
JOIN public.maquinaria_unidades_operacion u ON u.linea_id=l.id
ORDER BY h.id;

REVOKE ALL ON FUNCTION public.maquinaria_stock_entrega_unidad(uuid,text),public.maquinaria_control_entrega_unidad(uuid),
  public.maquinaria_contexto_entrega_unidad(uuid),public.maquinaria_puede_ver_entrega_unidad(uuid,uuid),
  public.maquinaria_facturas_entrega_unidad(uuid[]),public.maquinaria_ver_aprobacion_maquina(uuid),
  public.maquinaria_personas_aprobacion_maquina(uuid),public.maquinaria_guardar_aprobacion_maquina(uuid,text,bigint,jsonb)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.maquinaria_ver_aprobacion_maquina(uuid),public.maquinaria_personas_aprobacion_maquina(uuid),
  public.maquinaria_guardar_aprobacion_maquina(uuid,text,bigint,jsonb) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.maquinaria_guardar_entrega_np(uuid,text,bigint,jsonb) FROM authenticated;

CREATE OR REPLACE FUNCTION public.maquinaria_bandeja_entrega_unidades(
  p_busqueda text DEFAULT '',p_estado text DEFAULT 'todas',p_desde integer DEFAULT 0,p_limite integer DEFAULT 21,
  p_unidad uuid DEFAULT NULL,p_operacion uuid DEFAULT NULL
)
RETURNS TABLE (
  id uuid,operacion_id uuid,np text,cliente text,modelo text,chasis text,numero integer,
  fecha date,etapa text,bloqueada boolean,accion_mia boolean,responsable text,en_circuito boolean,
  stock text,facturada boolean,entregada_en date,mes_facturacion_previsto date
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH alcance AS MATERIALIZED (
    SELECT o.id,o.np_numero,o.cliente_nombre,o.np_fecha,o.estado
    FROM public.maquinaria_operaciones o
    WHERE (p_operacion IS NULL OR o.id=p_operacion)
      AND (p_unidad IS NULL OR EXISTS (SELECT 1 FROM public.maquinaria_unidades_operacion u
        JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id WHERE l.operacion_id=o.id AND u.id=p_unidad))
      AND public.maquinaria_acceso_aprobaciones_entrega()
  ), candidatas AS MATERIALIZED (
    SELECT u.id,a.id AS operacion_id,a.np_numero::text AS np,a.cliente_nombre AS cliente,a.np_fecha,
      coalesce(l.modelo,l.producto,'Máquina') AS modelo,u.chasis,u.numero_unidad AS numero,
      e.fecha AS entregada_en,e.mes_facturacion_previsto,
      CASE WHEN a.estado='CANCELADA' OR u.estado='CANCELADA' THEN 'anulada'
        WHEN e.fecha IS NOT NULL THEN 'entregada'
        WHEN u.estado IN ('DISPONIBLE','FACTURADA','EN_PARQUE','TRANSFERIDA')
          OR public.maquinaria_stock_entrega_unidad(u.id,u.chasis) THEN 'stock'
        WHEN EXISTS (SELECT 1 FROM public.maquinaria_importacion_unidades i WHERE i.unidad_id=u.id AND i.activa AND i.ata IS NOT NULL) THEN 'arribada'
        WHEN u.estado='EN_TRANSITO' OR EXISTS (SELECT 1 FROM public.maquinaria_importacion_unidades i WHERE i.unidad_id=u.id
          AND i.activa AND upper(coalesce(i.estado_fuente,'')) IN ('EN_TRANSITO','EN TRÁNSITO','EN TRANSITO','EMBARCADA')) THEN 'transito'
        ELSE 'sin_stock' END AS stock
    FROM alcance a JOIN public.maquinaria_operacion_lineas l ON l.operacion_id=a.id
    JOIN public.maquinaria_unidades_operacion u ON u.linea_id=l.id
    LEFT JOIN public.maquinaria_entrega_fisica e ON e.unidad_id=u.id
    WHERE (p_unidad IS NULL OR u.id=p_unidad)
      AND public.maquinaria_puede_ver_entrega_unidad(u.id,a.id)
      AND strpos(lower(concat_ws(' ',a.np_numero,a.cliente_nombre,l.modelo,l.producto,u.chasis)),lower(coalesce(btrim(p_busqueda),'')))>0
  ), facturas AS MATERIALIZED (
    SELECT f.unidad_id FROM public.maquinaria_facturas_entrega_unidad(
      ARRAY(SELECT u.id FROM candidatas u)
    ) f
  ), clasificadas AS (
    SELECT u.*, (f.unidad_id IS NOT NULL) AS facturada,
      CASE WHEN f.unidad_id IS NOT NULL AND u.stock<>'anulada' THEN 'entregada' ELSE u.stock END AS disponibilidad
    FROM candidatas u LEFT JOIN facturas f ON f.unidad_id=u.id
  ), seleccion AS MATERIALIZED (
    SELECT u.*,c.fecha,c.etapa,c.bloqueada,c.accion_mia,c.responsable,c.id IS NOT NULL AS en_circuito
    FROM clasificadas u
    LEFT JOIN LATERAL (
      SELECT (j->>'id')::uuid AS id,(j->>'fecha')::date AS fecha,j->>'etapa' AS etapa,
        (j->>'bloqueada')::boolean AS bloqueada,(j->>'accion_mia')::boolean AS accion_mia,j->>'responsable' AS responsable
      FROM (
        SELECT CASE WHEN p_estado IN ('pendientes','mias','autorizadas') AND u.disponibilidad NOT IN ('entregada','anulada')
          THEN public.maquinaria_contexto_entrega_unidad(u.id) END AS j OFFSET 0
      ) contexto
      WHERE (j->>'disponible')::boolean
    ) c
      ON p_estado IN ('pendientes','mias','autorizadas') AND u.disponibilidad NOT IN ('entregada','anulada')
    WHERE CASE p_estado
      WHEN 'todas' THEN true
      WHEN 'vigentes' THEN u.disponibilidad NOT IN ('entregada','anulada')
      WHEN 'entregadas' THEN u.disponibilidad='entregada'
      WHEN 'mias' THEN u.disponibilidad NOT IN ('entregada','anulada') AND c.accion_mia
      WHEN 'pendientes' THEN u.disponibilidad NOT IN ('entregada','anulada') AND c.etapa<>'autorizada'
      WHEN 'autorizadas' THEN u.disponibilidad NOT IN ('entregada','anulada') AND c.etapa='autorizada'
      ELSE false END
    ORDER BY u.np_fecha DESC NULLS LAST,u.np,u.numero,u.id
    LIMIT least(greatest(coalesce(p_limite,21),1),101) OFFSET greatest(coalesce(p_desde,0),0)
  )
  SELECT s.id,s.operacion_id,s.np,s.cliente,s.modelo,s.chasis,s.numero,coalesce(s.fecha,d.fecha),
    coalesce(s.etapa,d.etapa),coalesce(s.bloqueada,d.bloqueada,false),coalesce(s.accion_mia,d.accion_mia,false),
    coalesce(s.responsable,d.responsable),s.en_circuito OR d.id IS NOT NULL,s.disponibilidad,
    s.facturada,s.entregada_en,s.mes_facturacion_previsto
  FROM seleccion s
  LEFT JOIN LATERAL (
      SELECT (j->>'id')::uuid AS id,(j->>'fecha')::date AS fecha,j->>'etapa' AS etapa,
        (j->>'bloqueada')::boolean AS bloqueada,(j->>'accion_mia')::boolean AS accion_mia,j->>'responsable' AS responsable
      FROM (
        SELECT CASE WHEN p_estado NOT IN ('pendientes','mias','autorizadas') AND s.disponibilidad NOT IN ('entregada','anulada')
          THEN public.maquinaria_contexto_entrega_unidad(s.id) END AS j OFFSET 0
      ) contexto
      WHERE (j->>'disponible')::boolean
    ) d
    ON p_estado NOT IN ('pendientes','mias','autorizadas') AND s.disponibilidad NOT IN ('entregada','anulada')
  ORDER BY s.np_fecha DESC NULLS LAST,s.np,s.numero,s.id
$$;

CREATE OR REPLACE FUNCTION public.maquinaria_guardar_entrega_fisica(
  p_unidad uuid,p_fecha date,p_mes_facturacion date,p_motivo text,p_version bigint
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  pedido uuid; estado_pedido text; estado_unidad text; vigente jsonb;
  anterior public.maquinaria_entrega_fisica%ROWTYPE; guardado public.maquinaria_entrega_fisica%ROWTYPE;
  admin boolean:=public.maquinaria_admin_entrega_np(auth.uid());
  autorizado boolean; razon text:=nullif(btrim(p_motivo),'');
BEGIN
  IF NOT public.maquinaria_acceso_aprobaciones_entrega() THEN RAISE EXCEPTION 'Sin acceso a Entregas' USING ERRCODE='42501'; END IF;
  SELECT o.id,o.estado INTO STRICT pedido,estado_pedido
  FROM public.maquinaria_operaciones o JOIN public.maquinaria_operacion_lineas l ON l.operacion_id=o.id
  JOIN public.maquinaria_unidades_operacion u ON u.linea_id=l.id WHERE u.id=p_unidad FOR UPDATE OF o;
  IF NOT public.maquinaria_puede_ver_entrega_unidad(p_unidad,pedido) THEN RAISE EXCEPTION 'Sin acceso a esta entrega' USING ERRCODE='42501'; END IF;
  SELECT u.estado INTO STRICT estado_unidad FROM public.maquinaria_unidades_operacion u WHERE u.id=p_unidad FOR UPDATE;
  IF estado_pedido='CANCELADA' OR estado_unidad='CANCELADA' THEN RAISE EXCEPTION 'La unidad está anulada'; END IF;
  SELECT * INTO anterior FROM public.maquinaria_entrega_fisica WHERE unidad_id=p_unidad FOR UPDATE;
  IF anterior.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'La entrega cambió. Actualizá la ficha'; END IF;
  vigente:=public.maquinaria_contexto_entrega_unidad(p_unidad);
  autorizado:=coalesce((vigente->>'etapa')='autorizada' AND (vigente->>'disponible')::boolean,false) AND EXISTS (
    SELECT 1 FROM public.maquinaria_entrega_aprobacion_unidad f WHERE f.unidad_id=p_unidad
      AND p_fecha >= (f.autorizada_en AT TIME ZONE 'America/Asuncion')::date
  );
  IF NOT admin AND (anterior.unidad_id IS NOT NULL OR NOT autorizado OR NOT coalesce((vigente->'personas'->'gerencia'->>'mio')::boolean,false)) THEN
    RAISE EXCEPTION 'Solo Gerencia puede confirmar una entrega autorizada. El administrador registra o corrige entregas previas' USING ERRCODE='42501';
  END IF;
  IF (NOT autorizado OR anterior.unidad_id IS NOT NULL) AND razon IS NULL THEN
    RAISE EXCEPTION 'Indicá el motivo del registro o de la corrección';
  END IF;
  IF p_fecha IS NULL OR p_fecha>(now() AT TIME ZONE 'America/Asuncion')::date THEN
    RAISE EXCEPTION 'Indicá la fecha real de la entrega, de hoy o anterior';
  END IF;
  IF p_mes_facturacion IS NOT NULL AND
    (extract(day FROM p_mes_facturacion)<>1 OR p_mes_facturacion<date_trunc('month',p_fecha::timestamp)::date) THEN
    RAISE EXCEPTION 'El mes previsto de facturación debe ser igual o posterior a la entrega';
  END IF;
  INSERT INTO public.maquinaria_entrega_fisica(unidad_id,fecha,mes_facturacion_previsto,retroactiva)
  VALUES(p_unidad,p_fecha,p_mes_facturacion,coalesce(anterior.retroactiva,NOT autorizado))
  ON CONFLICT(unidad_id) DO UPDATE SET fecha=EXCLUDED.fecha,mes_facturacion_previsto=EXCLUDED.mes_facturacion_previsto,
    version=maquinaria_entrega_fisica.version+1 RETURNING * INTO guardado;
  INSERT INTO public.maquinaria_entrega_fisica_historial(unidad_id,actor_id,motivo,registro)
  VALUES(p_unidad,auth.uid(),razon,jsonb_build_object('anterior',to_jsonb(anterior),'nuevo',to_jsonb(guardado)));
END
$$;

CREATE OR REPLACE FUNCTION public.maquinaria_ver_entrega_fisica(p_unidad uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE unidad record; guardada public.maquinaria_entrega_fisica%ROWTYPE; vigente jsonb; admin boolean;
BEGIN
  SELECT * INTO unidad FROM public.maquinaria_bandeja_entrega_unidades('', 'todas', 0, 1, p_unidad, NULL);
  IF NOT FOUND THEN RAISE EXCEPTION 'Sin acceso a esta entrega' USING ERRCODE='42501'; END IF;
  SELECT * INTO guardada FROM public.maquinaria_entrega_fisica WHERE unidad_id=p_unidad;
  vigente:=public.maquinaria_contexto_entrega_unidad(p_unidad);
  admin:=public.maquinaria_admin_entrega_np(auth.uid());
  RETURN to_jsonb(unidad) || jsonb_build_object('registro',
    CASE WHEN guardada.unidad_id IS NOT NULL THEN to_jsonb(guardada) END,
    'puede_registrar', unidad.stock<>'anulada' AND (admin OR (guardada.unidad_id IS NULL AND (vigente->>'etapa')='autorizada' AND (vigente->>'disponible')::boolean
      AND coalesce((vigente->'personas'->'gerencia'->>'mio')::boolean,false))),
    'requiere_motivo', guardada.unidad_id IS NOT NULL OR unidad.etapa IS DISTINCT FROM 'autorizada');
END
$$;

COMMIT;
