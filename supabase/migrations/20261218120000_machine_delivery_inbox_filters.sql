BEGIN;

CREATE OR REPLACE FUNCTION public.maquinaria_marca_filtro_entrega(p_marca_nombre text,p_marca text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
  SELECT upper(coalesce(nullif(btrim(p_marca_nombre),''),nullif(btrim(p_marca),'')))
$$;

CREATE OR REPLACE FUNCTION public.maquinaria_marcas_bandeja_entregas(p_operacion uuid DEFAULT NULL)
RETURNS TABLE(marca text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT DISTINCT b.marca
  FROM public.maquinaria_operacion_lineas l
  CROSS JOIN LATERAL (SELECT public.maquinaria_marca_filtro_entrega(l.marca_nombre,l.marca::text) AS marca) b
  WHERE public.maquinaria_acceso_aprobaciones_entrega()
    AND (p_operacion IS NULL OR l.operacion_id=p_operacion)
    AND b.marca IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.maquinaria_unidades_operacion u
      WHERE u.linea_id=l.id AND public.maquinaria_puede_ver_entrega_unidad(u.id,l.operacion_id)
    )
  ORDER BY b.marca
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
    s.facturada,s.entregada_en,s.mes_facturacion_previsto,coalesce(s.controles,d.controles),e.enviado_en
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
  SELECT * FROM public.maquinaria_bandeja_entrega_unidades(p_busqueda,p_estado,p_desde,p_limite,p_unidad,p_operacion,NULL,NULL,NULL,NULL)
$$;

CREATE OR REPLACE FUNCTION public.maquinaria_bandeja_entrega_unidades(
  p_busqueda text,p_estado text,p_desde integer,p_limite integer,p_unidad uuid,p_operacion uuid,
  p_disponibilidad text,p_control text,p_fecha text
)
RETURNS TABLE (
  id uuid,operacion_id uuid,np text,cliente text,modelo text,chasis text,numero integer,
  fecha date,etapa text,bloqueada boolean,accion_mia boolean,responsable text,en_circuito boolean,
  stock text,facturada boolean,entregada_en date,mes_facturacion_previsto date,controles jsonb,enviado_en timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT * FROM public.maquinaria_bandeja_entrega_unidades(p_busqueda,p_estado,p_desde,p_limite,p_unidad,p_operacion,p_disponibilidad,p_control,p_fecha,NULL)
$$;

REVOKE ALL ON FUNCTION public.maquinaria_marca_filtro_entrega(text,text),public.maquinaria_marcas_bandeja_entregas(uuid),
  public.maquinaria_bandeja_entrega_unidades(text,text,integer,integer,uuid,uuid,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.maquinaria_marcas_bandeja_entregas(uuid),
  public.maquinaria_bandeja_entrega_unidades(text,text,integer,integer,uuid,uuid,text,text,text,text) TO authenticated;

REVOKE ALL ON FUNCTION public.maquinaria_bandeja_entrega_unidades(text,text,integer,integer,uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.maquinaria_bandeja_entrega_unidades(text,text,integer,integer,uuid,uuid,text,text,text) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
