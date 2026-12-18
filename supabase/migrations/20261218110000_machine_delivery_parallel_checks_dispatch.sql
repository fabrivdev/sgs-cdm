BEGIN;

CREATE TABLE public.maquinaria_envios_entrega (
  unidad_id uuid PRIMARY KEY REFERENCES public.maquinaria_unidades_operacion(id) ON DELETE CASCADE,
  destinatario uuid NOT NULL REFERENCES auth.users(id),
  autorizada_en timestamptz NOT NULL,
  enviado_en timestamptz
);
CREATE INDEX maquinaria_envios_pendientes_destinatario_idx
  ON public.maquinaria_envios_entrega(destinatario) WHERE enviado_en IS NULL;
ALTER TABLE public.maquinaria_envios_entrega ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.maquinaria_envios_entrega FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.maquinaria_envios_entrega TO authenticated;
CREATE POLICY maquinaria_envios_destinatario ON public.maquinaria_envios_entrega
  FOR SELECT TO authenticated USING (destinatario=auth.uid());

CREATE FUNCTION public.maquinaria_logistica_entrega()
RETURNS uuid LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  SELECT CASE WHEN count(DISTINCT u.id)=1 THEN (array_agg(DISTINCT u.id))[1] END
  FROM public.profiles p JOIN auth.users u ON u.id=coalesce(p.auth_user_id,p.id)
  WHERE p.activo AND string_to_array(public.maquinaria_clave_persona_entrega(p.nombre),' ') @> ARRAY['ANGELA','KNORST']
$$;

CREATE FUNCTION public.maquinaria_avisar_logistica_entrega()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE destinatario_logistica uuid;
BEGIN
  IF NEW.autorizada_en IS NULL THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND NEW.autorizada_en IS NOT DISTINCT FROM OLD.autorizada_en THEN RETURN NEW; END IF;
  destinatario_logistica:=public.maquinaria_logistica_entrega();
  IF destinatario_logistica IS NULL THEN
    RAISE EXCEPTION 'No se encontró una cuenta activa única para Ángela Knorst';
  END IF;
  INSERT INTO public.maquinaria_envios_entrega(unidad_id,destinatario,autorizada_en)
  VALUES (NEW.unidad_id,destinatario_logistica,NEW.autorizada_en)
  ON CONFLICT (unidad_id) DO UPDATE SET destinatario=EXCLUDED.destinatario,autorizada_en=EXCLUDED.autorizada_en
  WHERE maquinaria_envios_entrega.enviado_en IS NULL;
  RETURN NEW;
END
$$;
CREATE TRIGGER maquinaria_avisar_logistica_entrega
AFTER INSERT OR UPDATE OF autorizada_en ON public.maquinaria_entrega_aprobacion_unidad
FOR EACH ROW EXECUTE FUNCTION public.maquinaria_avisar_logistica_entrega();

CREATE FUNCTION public.maquinaria_personas_mencionables_entrega()
RETURNS TABLE(id uuid,nombre text) LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  SELECT DISTINCT ON (u.id) p.id,p.nombre
  FROM public.profiles p JOIN auth.users u ON u.id=coalesce(p.auth_user_id,p.id)
  WHERE p.activo AND nullif(btrim(p.nombre),'') IS NOT NULL
  ORDER BY u.id,(p.auth_user_id=u.id) DESC NULLS LAST,p.id
$$;

CREATE FUNCTION public.maquinaria_menciones_aprobacion_maquina(p_unidad uuid)
RETURNS TABLE(id uuid,nombre text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT m.id,m.nombre FROM public.maquinaria_personas_mencionables_entrega() m
  WHERE public.maquinaria_contexto_entrega_unidad(p_unidad) IS NOT NULL
  ORDER BY m.nombre,m.id
$$;

CREATE OR REPLACE FUNCTION public.maquinaria_puede_ver_entrega_unidad(p_unidad uuid,p_operacion uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  SELECT public.maquinaria_acceso_aprobaciones_entrega() AND (
    public.maquinaria_puede_ver_entrega_fisica_np(p_operacion)
    OR EXISTS (SELECT 1 FROM public.maquinaria_envios_entrega e WHERE e.unidad_id=p_unidad AND e.destinatario=auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.maquinaria_asignables_entrega_np() p WHERE p.usuario=auth.uid() AND (
        EXISTS (SELECT 1 FROM public.maquinaria_entrega_aprobacion_unidad f WHERE f.unidad_id=p_unidad
          AND p.id IN (f.administracion_id,f.servicios_id,f.gerencia_id))
        OR EXISTS (SELECT 1 FROM public.maquinaria_entrega_interaccion h WHERE h.unidad_id=p_unidad AND p.id=ANY(h.mencionados))
      )
    )
  )
$$;

CREATE OR REPLACE FUNCTION public.maquinaria_contexto_entrega_unidad(p_unidad uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  WITH datos AS (
    SELECT u.id,l.operacion_id,o.np_numero AS np,o.cliente_nombre AS cliente,coalesce(l.modelo,l.producto,'Máquina') AS modelos,
      public.maquinaria_admin_entrega_np(auth.uid()) AS admin,
      (o.estado<>'CANCELADA' AND u.estado<>'CANCELADA'
        AND NOT (coalesce(l.datos_extraidos,'{}') ? 'historico_pedido' AND o.estado IN ('FACTURADA','CERRADA'))
        AND (u.estado IN ('DISPONIBLE','FACTURADA','EN_PARQUE','TRANSFERIDA') OR public.maquinaria_stock_entrega_unidad(u.id,u.chasis))) AS disponible,
      f.fecha,f.documentos_en,f.servicios_en,f.firma,f.autorizada_en,f.version,e.enviado_en,e.destinatario,
      (o.estado<>'CANCELADA' AND u.estado<>'CANCELADA'
        AND NOT (coalesce(l.datos_extraidos,'{}') ? 'historico_pedido' AND o.estado IN ('FACTURADA','CERRADA'))) AS activa,
      coalesce(f.administracion_id,n.administracion_id) AS administracion_id,
      coalesce(f.servicios_id,n.servicios_id,public.maquinaria_buscar_persona_entrega('Juliana Beck','Beck')) AS servicios_id,
      coalesce(f.gerencia_id,n.gerencia_id,public.maquinaria_buscar_persona_entrega('Diego Barreiro','Barreiro')) AS gerencia_id
    FROM public.maquinaria_unidades_operacion u JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
    JOIN public.maquinaria_operaciones o ON o.id=l.operacion_id
    LEFT JOIN public.maquinaria_entrega_np n ON n.operacion_id=o.id
    LEFT JOIN public.maquinaria_entrega_aprobacion_unidad f ON f.unidad_id=u.id
    LEFT JOIN public.maquinaria_envios_entrega e ON e.unidad_id=u.id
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
  ), requisitos AS (
    SELECT d.*,d.fecha IS NOT NULL AS fecha_lista,d.documentos_en IS NOT NULL AS docs_listos,
      (d.control->>'bloqueada')::boolean AS bloqueo,
      d.servicios_en IS NOT NULL AND d.firma=d.control->>'firma' AND NOT (d.control->>'bloqueada')::boolean AS servicio_listo
    FROM controles d
  ), estado AS (
    SELECT r.*,r.activa AND r.disponible AND r.fecha_lista AND r.docs_listos AND r.servicio_listo AS puede_autorizar
    FROM requisitos r
  ), pasos AS (
    SELECT e.*,e.autorizada_en IS NOT NULL AND e.puede_autorizar AS autorizada,
      CASE WHEN e.autorizada_en IS NOT NULL AND e.puede_autorizar THEN 'autorizada'
        WHEN NOT e.fecha_lista THEN 'comercial'
        WHEN NOT e.docs_listos THEN 'documentos'
        WHEN NOT e.servicio_listo THEN 'servicios' ELSE 'gerencia' END AS etapa
    FROM estado e
  )
  SELECT jsonb_build_object('id',d.id,'np',d.np,'cliente',d.cliente,'modelos',d.modelos,'unidades',1,
    'version',d.version,'disponible',d.disponible,'control',d.control,'personas',d.personas,'fecha',d.fecha,'etapa',d.etapa,
    'bloqueada',d.bloqueo,'activa',d.activa,'enviado_en',d.enviado_en,'puede_enviar',
      d.autorizada AND d.enviado_en IS NULL AND coalesce(d.destinatario=auth.uid(),false),
    'controles',jsonb_build_object('comercial',CASE WHEN d.fecha_lista THEN 'listo' ELSE 'pendiente' END,
      'documentos',CASE WHEN d.docs_listos THEN 'listo' ELSE 'pendiente' END,
      'servicios',CASE WHEN d.servicio_listo THEN 'listo' WHEN d.bloqueo OR NOT d.disponible THEN 'bloqueado' ELSE 'pendiente' END,
      'gerencia',CASE WHEN d.autorizada THEN 'listo' WHEN NOT d.puede_autorizar THEN 'bloqueado' ELSE 'pendiente' END),
    'acciones',a.acciones,'accion_mia',EXISTS (SELECT 1 FROM jsonb_each(a.acciones) j WHERE j.value='true'::jsonb)
      OR (d.autorizada AND d.enviado_en IS NULL AND coalesce(d.destinatario=auth.uid(),false)),
    'responsable',d.personas->d.etapa->>'nombre')
  FROM pasos d
  CROSS JOIN LATERAL (SELECT jsonb_build_object(
    'comercial',d.activa AND d.admin AND NOT d.fecha_lista,
    'documentos',d.activa AND NOT d.docs_listos AND (d.admin OR (d.personas->'documentos'->>'mio')::boolean),
    'servicios',d.activa AND d.disponible AND NOT d.bloqueo AND NOT d.servicio_listo AND
      (d.admin OR (d.personas->'servicios'->>'mio')::boolean),
    'gerencia',d.puede_autorizar AND NOT d.autorizada AND (d.admin OR (d.personas->'gerencia'->>'mio')::boolean)) AS acciones) a
$$;

CREATE OR REPLACE FUNCTION public.maquinaria_guardar_aprobacion_maquina(p_unidad uuid,p_accion text,p_version bigint,p_datos jsonb DEFAULT '{}')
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
      (SELECT 1 FROM public.maquinaria_personas_mencionables_entrega() a WHERE a.id=m)) THEN RAISE EXCEPTION 'Revisá la observación y las personas mencionadas'; END IF;
  SELECT * INTO f FROM public.maquinaria_entrega_aprobacion_unidad WHERE unidad_id=p_unidad;
  etapa:=c->>'etapa';
  IF p_accion='comentario' THEN
    IF razon IS NULL THEN RAISE EXCEPTION 'Escribí una observación'; END IF;
    etapa:=coalesce(p_datos->>'etapa',etapa);
    IF etapa NOT IN ('comercial','documentos','servicios','gerencia','autorizada','logistica') THEN RAISE EXCEPTION 'Etapa no válida'; END IF;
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
      IF etapa='documentos' THEN f.documentos_en:=NULL; END IF;
      IF etapa='servicios' THEN f.servicios_en:=NULL; f.firma:=NULL; END IF;
      f.autorizada_en:=NULL;
    ELSE
      IF p_accion IS NULL OR p_accion NOT IN ('comercial','documentos','servicios','gerencia')
        OR NOT (admin OR coalesce((c->'personas'->p_accion->>'mio')::boolean,false)) THEN
        RAISE EXCEPTION 'Solo el responsable o un administrador puede actuar' USING ERRCODE='42501'; END IF;
      IF NOT (c->>'activa')::boolean THEN RAISE EXCEPTION 'La unidad está fuera del circuito'; END IF;
      IF p_accion='servicios' THEN
        IF NOT (c->>'disponible')::boolean THEN RAISE EXCEPTION 'La máquina todavía no está disponible para entrega'; END IF;
        IF (c->'control'->>'bloqueada')::boolean THEN RAISE EXCEPTION 'Revisá el chasis, las OS de esta máquina y los pendientes de la NP'; END IF;
      END IF;
      IF p_accion<>'comercial' AND (c->'controles'->>p_accion) IS DISTINCT FROM 'pendiente' THEN
        RAISE EXCEPTION 'El control ya se completó o todavía tiene requisitos pendientes'; END IF;
      IF p_accion='comercial' AND f.fecha IS NOT NULL AND razon IS NULL THEN
        RAISE EXCEPTION 'Indicá el motivo del cambio de fecha'; END IF;
      IF admin AND NOT coalesce((c->'personas'->p_accion->>'mio')::boolean,false) AND razon IS NULL THEN RAISE EXCEPTION 'Indicá el motivo del cambio administrativo'; END IF;
      etapa:=p_accion;
      CASE p_accion
        WHEN 'comercial' THEN
          f.fecha:=(p_datos->>'fecha')::date;
          IF f.fecha IS NULL OR f.fecha<(now() AT TIME ZONE 'America/Asuncion')::date THEN RAISE EXCEPTION 'Indicá una fecha desde hoy en adelante'; END IF;
          f.autorizada_en:=NULL;
        WHEN 'documentos' THEN f.documentos_en:=momento; f.autorizada_en:=NULL;
        WHEN 'servicios' THEN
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

DROP FUNCTION public.maquinaria_bandeja_entrega_unidades(text,text,integer,integer,uuid,uuid);

CREATE OR REPLACE FUNCTION public.maquinaria_bandeja_entrega_unidades(
  p_busqueda text DEFAULT '',p_estado text DEFAULT 'todas',p_desde integer DEFAULT 0,p_limite integer DEFAULT 21,
  p_unidad uuid DEFAULT NULL,p_operacion uuid DEFAULT NULL
)
RETURNS TABLE (
  id uuid,operacion_id uuid,np text,cliente text,modelo text,chasis text,numero integer,
  fecha date,etapa text,bloqueada boolean,accion_mia boolean,responsable text,en_circuito boolean,
  stock text,facturada boolean,entregada_en date,mes_facturacion_previsto date,controles jsonb,enviado_en timestamptz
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
    SELECT u.*,c.fecha,c.etapa,c.bloqueada,c.accion_mia,c.responsable,c.id IS NOT NULL AS en_circuito,c.controles
    FROM clasificadas u
    LEFT JOIN LATERAL (
      SELECT (j->>'id')::uuid AS id,(j->>'fecha')::date AS fecha,j->>'etapa' AS etapa,
        (j->>'bloqueada')::boolean AS bloqueada,(j->>'accion_mia')::boolean AS accion_mia,j->>'responsable' AS responsable,j->'controles' AS controles
      FROM (
        SELECT CASE WHEN p_estado IN ('pendientes','mias','autorizadas') AND u.disponibilidad NOT IN ('entregada','anulada')
          THEN public.maquinaria_contexto_entrega_unidad(u.id) END AS j OFFSET 0
      ) contexto
      WHERE (j->>'activa')::boolean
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
    s.facturada,s.entregada_en,s.mes_facturacion_previsto,coalesce(s.controles,d.controles),e.enviado_en
  FROM seleccion s
  LEFT JOIN public.maquinaria_envios_entrega e ON e.unidad_id=s.id
  LEFT JOIN LATERAL (
      SELECT (j->>'id')::uuid AS id,(j->>'fecha')::date AS fecha,j->>'etapa' AS etapa,
        (j->>'bloqueada')::boolean AS bloqueada,(j->>'accion_mia')::boolean AS accion_mia,j->>'responsable' AS responsable,j->'controles' AS controles
      FROM (
        SELECT CASE WHEN p_estado NOT IN ('pendientes','mias','autorizadas') AND s.disponibilidad NOT IN ('entregada','anulada')
          THEN public.maquinaria_contexto_entrega_unidad(s.id) END AS j OFFSET 0
      ) contexto
      WHERE (j->>'activa')::boolean
    ) d
    ON p_estado NOT IN ('pendientes','mias','autorizadas') AND s.disponibilidad NOT IN ('entregada','anulada')
  ORDER BY s.np_fecha DESC NULLS LAST,s.np,s.numero,s.id
$$;

CREATE FUNCTION public.maquinaria_autorizacion_envio_vigente(p_unidad uuid,p_autorizada timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.maquinaria_entrega_aprobacion_unidad f
    JOIN public.maquinaria_unidades_operacion u ON u.id=f.unidad_id
    JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
    JOIN public.maquinaria_operaciones o ON o.id=l.operacion_id
    CROSS JOIN LATERAL (SELECT public.maquinaria_control_entrega_unidad(u.id) AS control OFFSET 0) c
    WHERE u.id=p_unidad AND f.autorizada_en=p_autorizada AND f.fecha IS NOT NULL AND f.documentos_en IS NOT NULL
      AND f.servicios_en IS NOT NULL AND f.firma=c.control->>'firma' AND NOT (c.control->>'bloqueada')::boolean
      AND o.estado<>'CANCELADA' AND u.estado<>'CANCELADA'
      AND (u.estado IN ('DISPONIBLE','FACTURADA','EN_PARQUE','TRANSFERIDA') OR public.maquinaria_stock_entrega_unidad(u.id,u.chasis))
      AND NOT EXISTS (SELECT 1 FROM public.maquinaria_entrega_fisica e WHERE e.unidad_id=u.id)
  )
$$;

CREATE FUNCTION public.maquinaria_avisos_logistica_entrega()
RETURNS TABLE(unidad_id uuid,np text,modelo text,chasis text,fecha date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT e.unidad_id,o.np_numero::text,coalesce(l.modelo,l.producto,'Máquina'),u.chasis,f.fecha
  FROM public.maquinaria_envios_entrega e
  JOIN public.maquinaria_unidades_operacion u ON u.id=e.unidad_id
  JOIN public.maquinaria_entrega_aprobacion_unidad f ON f.unidad_id=u.id
  JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
  JOIN public.maquinaria_operaciones o ON o.id=l.operacion_id
  WHERE e.destinatario=auth.uid() AND e.enviado_en IS NULL
    AND public.maquinaria_autorizacion_envio_vigente(e.unidad_id,e.autorizada_en)
  ORDER BY f.fecha NULLS LAST,e.unidad_id
$$;

CREATE FUNCTION public.maquinaria_marcar_entrega_enviada(p_unidad uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE envio public.maquinaria_envios_entrega%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.maquinaria_unidades_operacion WHERE id=p_unidad FOR UPDATE;
  SELECT * INTO envio FROM public.maquinaria_envios_entrega WHERE unidad_id=p_unidad AND destinatario=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Este envío no está asignado a tu cuenta' USING ERRCODE='42501'; END IF;
  IF envio.enviado_en IS NOT NULL THEN RETURN; END IF;
  IF NOT public.maquinaria_autorizacion_envio_vigente(p_unidad,envio.autorizada_en) THEN
    RAISE EXCEPTION 'La autorización de esta máquina ya no está vigente';
  END IF;
  UPDATE public.maquinaria_envios_entrega SET enviado_en=clock_timestamp() WHERE unidad_id=p_unidad;
  INSERT INTO public.maquinaria_entrega_interaccion(unidad_id,actor,accion,etapa)
  VALUES(p_unidad,'Ángela Knorst','enviada','logistica');
END
$$;

INSERT INTO public.maquinaria_envios_entrega(unidad_id,destinatario,autorizada_en)
SELECT f.unidad_id,d.id,f.autorizada_en FROM public.maquinaria_entrega_aprobacion_unidad f
CROSS JOIN (SELECT public.maquinaria_logistica_entrega() AS id) d
WHERE d.id IS NOT NULL AND f.autorizada_en IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.maquinaria_facturas_entrega_unidad(ARRAY[f.unidad_id]))
  AND public.maquinaria_autorizacion_envio_vigente(f.unidad_id,f.autorizada_en);

REVOKE ALL ON FUNCTION public.maquinaria_logistica_entrega(),public.maquinaria_avisar_logistica_entrega(),
  public.maquinaria_personas_mencionables_entrega(),public.maquinaria_autorizacion_envio_vigente(uuid,timestamptz),
  public.maquinaria_menciones_aprobacion_maquina(uuid),public.maquinaria_avisos_logistica_entrega(),
  public.maquinaria_marcar_entrega_enviada(uuid),public.maquinaria_bandeja_entrega_unidades(text,text,integer,integer,uuid,uuid)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.maquinaria_menciones_aprobacion_maquina(uuid),public.maquinaria_avisos_logistica_entrega(),
  public.maquinaria_marcar_entrega_enviada(uuid),public.maquinaria_bandeja_entrega_unidades(text,text,integer,integer,uuid,uuid)
  TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.maquinaria_envios_entrega;
  END IF;
END
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
