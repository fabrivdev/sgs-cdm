BEGIN;


-- Solo las ventas identificadas como históricas y facturadas antes del circuito
-- de Entregas se conservan fuera de la bandeja activa.
CREATE FUNCTION public.maquinaria_factura_historica_entrega(p_datos jsonb, p_fecha_np date)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT coalesce(
    p_datos->'historico_pedido'->>'factura_numero' ~ '^[0-9 .-]*[1-9][0-9 .-]*$'
    AND CASE
      WHEN p_datos->'historico_pedido'->>'factura_fecha' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        THEN (p_datos->'historico_pedido'->>'factura_fecha') COLLATE "C" < '2026-12-17'
      ELSE p_fecha_np < DATE '2026-12-17'
    END,
    false
  )
$$;

REVOKE ALL ON FUNCTION public.maquinaria_factura_historica_entrega(jsonb,date) FROM PUBLIC,anon,authenticated;


CREATE OR REPLACE FUNCTION public.maquinaria_venta_documentacion_entrega(p_unidad uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  SELECT jsonb_build_object(
    'importe',coalesce(l.valor_acordado_unitario,
      CASE WHEN f.unidad_id IS NOT NULL THEN u.valor_facturado END,CASE
      WHEN l.datos_extraidos->'historico_pedido'->>'valor_factura' ~ '^[0-9]{1,14}(\.[0-9]{1,2})?$'
        AND NOT EXISTS (SELECT 1 FROM public.maquinaria_unidades_operacion otra WHERE otra.linea_id=l.id AND otra.id<>u.id)
      THEN (l.datos_extraidos->'historico_pedido'->>'valor_factura')::numeric
    END)::numeric(16,2)::text,
    'moneda',coalesce(CASE WHEN f.unidad_id IS NOT NULL AND l.valor_acordado_unitario IS NULL THEN nullif(u.moneda,'') END,l.moneda_acordada),
    'facturada',f.unidad_id IS NOT NULL)
  FROM public.maquinaria_unidades_operacion u
  JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
  LEFT JOIN public.maquinaria_facturas_entrega_unidad(ARRAY[p_unidad]) f ON f.unidad_id=u.id
  WHERE u.id=p_unidad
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
      OR EXISTS (
        SELECT 1 FROM public.maquinaria_unidades_operacion u
        JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
        JOIN public.maquinaria_operaciones o ON o.id=l.operacion_id
        WHERE u.id=p_unidad
          AND public.maquinaria_factura_historica_entrega(l.datos_extraidos,o.np_fecha)
          AND EXISTS (SELECT 1 FROM public.maquinaria_facturas_entrega_unidad(ARRAY[p_unidad]))
      ) THEN RAISE EXCEPTION 'La unidad ya fue entregada o corresponde a una venta histórica cerrada'; END IF;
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
      IF etapa='documentos' THEN f.documentos_en:=NULL; f.documentacion:=NULL; f.mes_facturacion_previsto:=NULL; END IF;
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
          IF f.mes_facturacion_previsto<date_trunc('month',f.fecha)::date
            AND NOT EXISTS (SELECT 1 FROM public.maquinaria_facturas_entrega_unidad(ARRAY[p_unidad])) THEN
            RAISE EXCEPTION 'Reabrí Documentación para corregir el mes previsto de facturación';
          END IF;
          f.autorizada_en:=NULL;
        WHEN 'documentos' THEN
          f.documentacion:=public.maquinaria_validar_documentacion_entrega(p_unidad,
            CASE WHEN EXISTS (SELECT 1 FROM public.maquinaria_facturas_entrega_unidad(ARRAY[p_unidad]))
              THEN (p_datos->'documentacion')-'mes_facturacion'
              ELSE p_datos->'documentacion' END,
            f.fecha);
          f.mes_facturacion_previsto:=(f.documentacion->>'mes_facturacion')::date;
          f.documentos_en:=momento;
          f.autorizada_en:=NULL;
        WHEN 'servicios' THEN
          f.servicios_en:=momento; f.firma:=c->'control'->>'firma'; f.autorizada_en:=NULL;
        WHEN 'gerencia' THEN f.autorizada_en:=momento;
      END CASE;
    END IF;
    INSERT INTO public.maquinaria_entrega_aprobacion_unidad(unidad_id,fecha,documentos_en,servicios_en,firma,autorizada_en,administracion_id,servicios_id,gerencia_id,documentacion,mes_facturacion_previsto)
    VALUES(p_unidad,f.fecha,f.documentos_en,f.servicios_en,f.firma,f.autorizada_en,f.administracion_id,f.servicios_id,f.gerencia_id,f.documentacion,f.mes_facturacion_previsto)
    ON CONFLICT(unidad_id) DO UPDATE SET fecha=f.fecha,documentos_en=f.documentos_en,servicios_en=f.servicios_en,firma=f.firma,
      autorizada_en=f.autorizada_en,administracion_id=f.administracion_id,servicios_id=f.servicios_id,
      gerencia_id=f.gerencia_id,documentacion=f.documentacion,mes_facturacion_previsto=f.mes_facturacion_previsto,version=maquinaria_entrega_aprobacion_unidad.version+1;
  END IF;
  SELECT p.nombre INTO actor FROM public.profiles p WHERE p.activo AND coalesce(p.auth_user_id,p.id)=auth.uid() ORDER BY p.id LIMIT 1;
  INSERT INTO public.maquinaria_entrega_interaccion(unidad_id,actor,accion,etapa,motivo,mencionados,documentacion)
  VALUES(p_unidad,coalesce(actor,'Usuario SIG'),p_accion,etapa,razon,menciones,CASE WHEN p_accion='documentos' THEN f.documentacion END);
  RETURN public.maquinaria_ver_aprobacion_maquina(p_unidad);
END
$$;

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
      public.maquinaria_factura_historica_entrega(l.datos_extraidos,a.np_fecha) AS historica,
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
      CASE WHEN u.historica AND f.unidad_id IS NOT NULL AND u.stock<>'anulada' THEN 'entregada' ELSE u.stock END AS disponibilidad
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
    WHERE (p_unidad IS NOT NULL OR (u.stock<>'anulada' AND (NOT (u.historica AND u.facturada) OR u.entregada_en IS NOT NULL)))
      AND (CASE p_estado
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
    s.facturada,s.entregada_en,
    CASE WHEN s.entregada_en IS NULL AND NOT s.facturada THEN f.mes_facturacion_previsto ELSE s.mes_facturacion_previsto END,
    CASE WHEN s.disponibilidad='entregada' AND s.entregada_en IS NOT NULL
      THEN public.maquinaria_controles_entrega_anterior(s.id)->'controles'
      ELSE coalesce(s.controles,d.controles) END,e.enviado_en
  FROM seleccion s
  LEFT JOIN public.maquinaria_entrega_aprobacion_unidad f ON f.unidad_id=s.id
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

CREATE OR REPLACE FUNCTION public.maquinaria_guardar_entrega_fisica(
  p_unidad uuid,p_fecha date,p_mes_facturacion date,p_motivo text,p_version bigint
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  pedido uuid; estado_pedido text; estado_unidad text; vigente jsonb;
  anterior public.maquinaria_entrega_fisica%ROWTYPE; guardado public.maquinaria_entrega_fisica%ROWTYPE;
  admin boolean:=public.maquinaria_admin_entrega_np(auth.uid());
  autorizado boolean; facturada boolean; razon text:=nullif(btrim(p_motivo),'');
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
  IF anterior.unidad_id IS NULL AND EXISTS (
    SELECT 1 FROM public.maquinaria_entrega_aprobacion_unidad f WHERE f.unidad_id=p_unidad AND f.documentos_en IS NULL
  ) AND NOT EXISTS (
    SELECT 1 FROM public.maquinaria_unidades_operacion u
    JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
    JOIN public.maquinaria_operaciones o ON o.id=l.operacion_id
    WHERE u.id=p_unidad AND public.maquinaria_factura_historica_entrega(l.datos_extraidos,o.np_fecha)
      AND EXISTS (SELECT 1 FROM public.maquinaria_facturas_entrega_unidad(ARRAY[p_unidad]))
  ) THEN
    RAISE EXCEPTION 'Completá Documentación antes de registrar la entrega de esta máquina';
  END IF;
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
  facturada:=EXISTS (SELECT 1 FROM public.maquinaria_facturas_entrega_unidad(ARRAY[p_unidad]));
  IF facturada THEN
    p_mes_facturacion:=anterior.mes_facturacion_previsto;
  ELSIF anterior.unidad_id IS NULL AND p_mes_facturacion IS NULL THEN
    SELECT f.mes_facturacion_previsto INTO p_mes_facturacion
    FROM public.maquinaria_entrega_aprobacion_unidad f WHERE f.unidad_id=p_unidad;
  END IF;
  IF NOT facturada AND p_mes_facturacion IS NOT NULL AND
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


CREATE FUNCTION public.maquinaria_estados_entrega_operaciones(p_unidad_ids uuid[])
RETURNS TABLE (unidad_id uuid, entregada boolean, despachada boolean, regularizado boolean, factura_historica boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR public.has_module_access(auth.uid(), 'parque') IS NOT TRUE
    OR public.has_section_access(auth.uid(), 'parque.operaciones') IS NOT TRUE THEN
    RAISE EXCEPTION 'Sin acceso a Operaciones de máquinas' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
    SELECT u.id, entrega.unidad_id IS NOT NULL,
      despacho.unidad_id IS NOT NULL, coalesce(despacho.regularizado,false),
      public.maquinaria_factura_historica_entrega(l.datos_extraidos,o.np_fecha)
    FROM public.maquinaria_unidades_operacion u
    JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
    JOIN public.maquinaria_operaciones o ON o.id=l.operacion_id
    LEFT JOIN public.maquinaria_entrega_fisica entrega ON entrega.unidad_id=u.id
    LEFT JOIN public.maquinaria_unidades_despachadas_operaciones(p_unidad_ids) despacho ON despacho.unidad_id=u.id
    WHERE u.id=ANY(p_unidad_ids);
END
$$;

REVOKE ALL ON FUNCTION public.maquinaria_estados_entrega_operaciones(uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.maquinaria_estados_entrega_operaciones(uuid[]) TO authenticated;


NOTIFY pgrst, 'reload schema';
COMMIT;
