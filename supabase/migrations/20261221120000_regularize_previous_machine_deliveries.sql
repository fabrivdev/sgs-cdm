BEGIN;

ALTER TABLE public.maquinaria_entrega_interaccion
  ADD COLUMN fecha_control date,
  ADD COLUMN registrado_por uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD CONSTRAINT maquinaria_entrega_regularizacion_fecha_check CHECK (
    (accion='regularizacion' AND fecha_control IS NOT NULL
      AND etapa IN ('comercial','documentos','servicios','gerencia'))
    OR (accion<>'regularizacion' AND fecha_control IS NULL)
  );
CREATE UNIQUE INDEX maquinaria_entrega_regularizacion_etapa_idx
  ON public.maquinaria_entrega_interaccion(unidad_id,etapa) WHERE accion='regularizacion';

-- Los controles históricos no escriben sobre la autorización operativa.
CREATE FUNCTION public.maquinaria_controles_entrega_anterior(p_unidad uuid)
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
  CROSS JOIN LATERAL (
    SELECT jsonb_object_agg(v.etapa,CASE WHEN v.confirmada OR h.fecha_control IS NOT NULL THEN 'listo' ELSE 'pendiente' END) AS controles,
      coalesce(jsonb_object_agg(v.etapa,h.fecha_control) FILTER (WHERE h.fecha_control IS NOT NULL),'{}'::jsonb) AS regularizaciones
    FROM (VALUES ('comercial',f.fecha IS NOT NULL),('documentos',f.documentos_en IS NOT NULL),
      ('servicios',f.servicios_en IS NOT NULL),('gerencia',f.autorizada_en IS NOT NULL)) v(etapa,confirmada)
    LEFT JOIN public.maquinaria_entrega_interaccion h
      ON h.unidad_id=e.unidad_id AND h.etapa=v.etapa AND h.accion='regularizacion'
  ) p
  WHERE e.unidad_id=p_unidad AND u.estado<>'CANCELADA' AND o.estado<>'CANCELADA'
$$;

CREATE OR REPLACE FUNCTION public.maquinaria_ver_aprobacion_maquina(p_unidad uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c jsonb; anterior jsonb;
BEGIN
  c:=public.maquinaria_contexto_entrega_unidad(p_unidad);
  IF c IS NULL THEN RAISE EXCEPTION 'Sin acceso a esta entrega' USING ERRCODE='42501'; END IF;
  anterior:=public.maquinaria_controles_entrega_anterior(p_unidad);
  IF anterior IS NOT NULL THEN
    c:=c || jsonb_build_object('controles',anterior->'controles','regularizaciones',anterior->'regularizaciones',
      'regularizar_hasta',CASE WHEN public.maquinaria_admin_entrega_np(auth.uid()) THEN anterior->'entregada_en' END);
  END IF;
  RETURN c || jsonb_build_object('historial',(
    SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.id DESC),'[]'::jsonb)
    FROM (SELECT i.id,i.actor,i.accion,i.etapa,i.motivo,i.fecha,i.fecha_control,
      ARRAY(SELECT p.nombre FROM public.profiles p WHERE p.id=ANY(i.mencionados) ORDER BY p.nombre) AS menciones
      FROM public.maquinaria_entrega_interaccion i WHERE i.unidad_id=p_unidad ORDER BY i.id DESC) h));
END
$$;

CREATE FUNCTION public.maquinaria_regularizar_entrega_anterior(p_unidad uuid,p_fechas jsonb,p_motivo text)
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
    IF control.key NOT IN ('comercial','documentos','servicios','gerencia') THEN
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

REVOKE ALL ON FUNCTION public.maquinaria_controles_entrega_anterior(uuid),
  public.maquinaria_regularizar_entrega_anterior(uuid,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.maquinaria_regularizar_entrega_anterior(uuid,jsonb,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.maquinaria_bandeja_entrega_unidades(
  p_busqueda text,p_estado text,p_desde integer,p_limite integer,p_unidad uuid,p_operacion uuid,
  p_disponibilidad text,p_control text,p_fecha text,p_marca text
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
      AND (p_marca IS NULL OR public.maquinaria_marca_filtro_entrega(l.marca_nombre,l.marca::text)=upper(btrim(p_marca)))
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
        SELECT CASE WHEN (p_estado IN ('pendientes','mias','autorizadas') OR p_control IS NOT NULL OR p_fecha IS NOT NULL) AND u.disponibilidad NOT IN ('entregada','anulada')
          THEN public.maquinaria_contexto_entrega_unidad(u.id) END AS j OFFSET 0
      ) contexto
      WHERE (j->>'activa')::boolean
    ) c
      ON (p_estado IN ('pendientes','mias','autorizadas') OR p_control IS NOT NULL OR p_fecha IS NOT NULL) AND u.disponibilidad NOT IN ('entregada','anulada')
    WHERE (CASE p_estado
      WHEN 'todas' THEN true
      WHEN 'vigentes' THEN u.disponibilidad NOT IN ('entregada','anulada')
      WHEN 'entregadas' THEN u.disponibilidad='entregada'
      WHEN 'mias' THEN u.disponibilidad NOT IN ('entregada','anulada') AND c.accion_mia
      WHEN 'pendientes' THEN u.disponibilidad NOT IN ('entregada','anulada') AND c.etapa<>'autorizada'
      WHEN 'autorizadas' THEN u.disponibilidad NOT IN ('entregada','anulada') AND c.etapa='autorizada'
      ELSE false END)
      AND (p_disponibilidad IS NULL OR u.disponibilidad=p_disponibilidad)
      AND (p_control IS NULL OR (c.controles IS NOT NULL AND CASE p_control
        WHEN 'documentos' THEN c.controles->>'documentos'='pendiente'
        WHEN 'servicios' THEN c.controles->>'servicios'='pendiente'
        WHEN 'bloqueada' THEN c.controles->>'servicios'='bloqueado'
        WHEN 'gerencia' THEN c.controles->>'gerencia'='pendiente'
        ELSE false END))
      AND (p_fecha IS NULL OR (c.id IS NOT NULL AND CASE p_fecha
        WHEN 'sin_fecha' THEN c.fecha IS NULL
        WHEN 'con_fecha' THEN c.fecha IS NOT NULL
        WHEN 'vencida' THEN c.fecha < (now() AT TIME ZONE 'America/Asuncion')::date
        WHEN 'siete_dias' THEN c.fecha BETWEEN (now() AT TIME ZONE 'America/Asuncion')::date
          AND (now() AT TIME ZONE 'America/Asuncion')::date+6
        ELSE false END))
    ORDER BY u.np_fecha DESC NULLS LAST,u.np,u.numero,u.id
    LIMIT least(greatest(coalesce(p_limite,21),1),101) OFFSET greatest(coalesce(p_desde,0),0)
  )
  SELECT s.id,s.operacion_id,s.np,s.cliente,s.modelo,s.chasis,s.numero,coalesce(s.fecha,d.fecha),
    coalesce(s.etapa,d.etapa),coalesce(s.bloqueada,d.bloqueada,false),coalesce(s.accion_mia,d.accion_mia,false),
    coalesce(s.responsable,d.responsable),s.en_circuito OR d.id IS NOT NULL,s.disponibilidad,
    s.facturada,s.entregada_en,s.mes_facturacion_previsto,
    CASE WHEN s.disponibilidad='entregada' AND s.entregada_en IS NOT NULL
      THEN public.maquinaria_controles_entrega_anterior(s.id)->'controles'
      ELSE coalesce(s.controles,d.controles) END,e.enviado_en
  FROM seleccion s
  LEFT JOIN public.maquinaria_envios_entrega e ON e.unidad_id=s.id
  LEFT JOIN LATERAL (
      SELECT (j->>'id')::uuid AS id,(j->>'fecha')::date AS fecha,j->>'etapa' AS etapa,
        (j->>'bloqueada')::boolean AS bloqueada,(j->>'accion_mia')::boolean AS accion_mia,j->>'responsable' AS responsable,j->'controles' AS controles
      FROM (
        SELECT CASE WHEN NOT (p_estado IN ('pendientes','mias','autorizadas') OR p_control IS NOT NULL OR p_fecha IS NOT NULL) AND s.disponibilidad NOT IN ('entregada','anulada')
          THEN public.maquinaria_contexto_entrega_unidad(s.id) END AS j OFFSET 0
      ) contexto
      WHERE (j->>'activa')::boolean
    ) d
    ON NOT (p_estado IN ('pendientes','mias','autorizadas') OR p_control IS NOT NULL OR p_fecha IS NOT NULL) AND s.disponibilidad NOT IN ('entregada','anulada')
  ORDER BY s.np_fecha DESC NULLS LAST,s.np,s.numero,s.id
$$;

NOTIFY pgrst,'reload schema';
COMMIT;
