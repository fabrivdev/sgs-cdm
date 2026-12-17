BEGIN;

CREATE TABLE public.maquinaria_entrega_fisica (
  unidad_id uuid PRIMARY KEY REFERENCES public.maquinaria_unidades_operacion(id) ON DELETE CASCADE,
  fecha date NOT NULL,
  mes_facturacion_previsto date CHECK (mes_facturacion_previsto IS NULL OR extract(day FROM mes_facturacion_previsto)=1),
  retroactiva boolean NOT NULL,
  version bigint NOT NULL DEFAULT 1
);
CREATE TABLE public.maquinaria_entrega_fisica_historial (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  unidad_id uuid NOT NULL REFERENCES public.maquinaria_entrega_fisica(unidad_id) ON DELETE CASCADE,
  actor_id uuid NOT NULL,
  motivo text,
  registro jsonb NOT NULL,
  registrado_en timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX maquinaria_entrega_fisica_historial_unidad_idx ON public.maquinaria_entrega_fisica_historial(unidad_id,id DESC);
CREATE INDEX IF NOT EXISTS parque_stock_entrega_chasis_idx ON public.parque_stock_maquinas(public.normalizar_chasis_notificacion(chasis))
  WHERE saldo_actual>0;
ALTER TABLE public.maquinaria_entrega_fisica ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maquinaria_entrega_fisica_historial ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.maquinaria_entrega_fisica,public.maquinaria_entrega_fisica_historial FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.maquinaria_puede_ver_entrega_fisica_np(p_operacion uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  SELECT public.maquinaria_acceso_aprobaciones_entrega() AND EXISTS (
    SELECT 1 FROM public.maquinaria_operaciones o
    LEFT JOIN public.maquinaria_entrega_np f ON f.operacion_id=o.id
    WHERE o.id=p_operacion AND (
      public.maquinaria_admin_entrega_np(auth.uid()) OR EXISTS (
        SELECT 1 FROM public.maquinaria_asignables_entrega_np() p
        WHERE p.usuario=auth.uid() AND p.id IN (
          coalesce(f.comercial_id,public.maquinaria_buscar_persona_entrega(o.comercial)),
          f.administracion_id,coalesce(f.servicios_id,public.maquinaria_buscar_persona_entrega('Juliana Beck','Beck')),
          coalesce(f.gerencia_id,public.maquinaria_buscar_persona_entrega('Diego Barreiro','Barreiro'))
        )
      ) OR (f.comercial_id IS NULL AND nullif(btrim(o.comercial),'') IS NULL AND o.creado_por=auth.uid()
        AND EXISTS (SELECT 1 FROM public.maquinaria_asignables_entrega_np() p WHERE p.usuario=auth.uid()))
    )
  )
$$;

CREATE FUNCTION public.maquinaria_evidencia_facturada_entrega(p_unidad_ids uuid[])
RETURNS TABLE (unidad_id uuid)
LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  WITH solicitadas AS MATERIALIZED (
    SELECT solicitud.unidad_id, solicitud.ordinalidad
    FROM unnest(coalesce(p_unidad_ids, ARRAY[]::uuid[]))
      WITH ORDINALITY AS solicitud(unidad_id, ordinalidad)
  ),
  unidades_objetivo AS MATERIALIZED (
    SELECT
      unidad.id AS unidad_id,
      public.normalizar_chasis_notificacion(coalesce(
        nullif(btrim(unidad.chasis), ''),
        nullif(btrim(stock.chasis), ''),
        nullif(btrim(importacion.chasis), '')
      )) AS chasis_normalizado,
      operacion.np_fecha
    FROM (
      SELECT DISTINCT solicitud.unidad_id
      FROM solicitadas solicitud
    ) pedida
    JOIN public.maquinaria_unidades_operacion unidad
      ON unidad.id = pedida.unidad_id
    JOIN public.maquinaria_operacion_lineas linea
      ON linea.id = unidad.linea_id
    JOIN public.maquinaria_operaciones operacion
      ON operacion.id = linea.operacion_id
    LEFT JOIN LATERAL (
      SELECT s.chasis
      FROM public.parque_stock_maquinas s
      WHERE s.unidad_operacion_id = unidad.id
      ORDER BY s.importado_en DESC NULLS LAST
      LIMIT 1
    ) stock ON true
    LEFT JOIN LATERAL (
      SELECT i.chasis
      FROM public.maquinaria_importacion_unidades i
      WHERE i.unidad_id = unidad.id
        AND i.activa
      ORDER BY i.actualizado_en DESC NULLS LAST
      LIMIT 1
    ) importacion ON true
  ),
  ventas_candidatas AS MATERIALIZED (
    SELECT
      public.normalizar_chasis_notificacion(
        public.extraer_chasis_venta_maquina(
          concat_ws(' | ', venta.mercaderia, venta.observacion, venta.subgrupo_original),
          venta.raw_data,
          nullif(venta.raw_data ->> 'linked_service_order', '')
        )
      ) AS chasis_normalizado,
      venta.fecha_factura::date AS fecha_factura
    FROM public.facturacion_lineas_importadas venta
    WHERE coalesce(venta.cantidad, 0) > 0
      AND coalesce(venta.total_venta, 0) > 0
      AND upper(regexp_replace(
        coalesce(venta.raw_data ->> 'canonical_document_kind', 'FACTURA'),
        '[^A-Z0-9]', '', 'g'
      )) <> 'NOTACREDITO'
      AND (
        upper(coalesce(venta.grupo_normalizado, '')) = 'MAQUINARIAS'
        OR upper(coalesce(venta.raw_data ->> 'canonical_line_type', '')) = 'MAQUINARIAS'
        OR left(upper(coalesce(venta.cod_mercaderia, '')), 5) = 'VEIC_'
        OR concat_ws(' | ', venta.mercaderia, venta.observacion, venta.subgrupo_original)
          ~* '(TIPO|MODELO)[[:space:]]*:.*(CHASIS|CASIS|SERIE)[[:space:]]*:'
      )
      AND venta.fecha_factura IS NOT NULL
  )
  SELECT solicitud.unidad_id
  FROM solicitadas solicitud
  JOIN unidades_objetivo objetivo
    ON objetivo.unidad_id = solicitud.unidad_id
  WHERE objetivo.chasis_normalizado IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM ventas_candidatas venta
      WHERE venta.chasis_normalizado = objetivo.chasis_normalizado
        AND (objetivo.np_fecha IS NULL OR venta.fecha_factura >= objetivo.np_fecha)
    )
  ORDER BY solicitud.ordinalidad;
$$;

CREATE OR REPLACE FUNCTION public.maquinaria_unidades_facturadas_confirmadas(p_unidad_ids uuid[])
RETURNS TABLE (unidad_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT public.has_module_access(auth.uid(),'parque') THEN
    RAISE EXCEPTION 'Sin permiso para consultar operaciones de maquinas';
  END IF;
  RETURN QUERY SELECT f.unidad_id FROM public.maquinaria_evidencia_facturada_entrega(p_unidad_ids) f;
END
$$;

CREATE OR REPLACE FUNCTION public.maquinaria_contexto_entrega_np(p_operacion uuid DEFAULT NULL)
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
          OR EXISTS (SELECT 1 FROM public.maquinaria_entrega_fisica e WHERE e.unidad_id=m.id)
          OR EXISTS (SELECT 1 FROM public.parque_stock_maquinas st WHERE st.saldo_actual>0
            AND (st.unidad_operacion_id=m.id OR (st.unidad_operacion_id IS NULL
              AND public.normalizar_chasis_notificacion(st.chasis)=public.normalizar_chasis_notificacion(m.chasis))))) AS disponible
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

CREATE FUNCTION public.maquinaria_bandeja_entrega_unidades(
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
      AND public.maquinaria_puede_ver_entrega_fisica_np(o.id)
  ), candidatas AS MATERIALIZED (
    SELECT u.id,a.id AS operacion_id,a.np_numero::text AS np,a.cliente_nombre AS cliente,a.np_fecha,
      coalesce(l.modelo,l.producto,'Máquina') AS modelo,u.chasis,u.numero_unidad AS numero,
      e.fecha AS entregada_en,e.mes_facturacion_previsto,
      CASE WHEN a.estado='CANCELADA' OR u.estado='CANCELADA' THEN 'anulada'
        WHEN e.fecha IS NOT NULL THEN 'entregada'
        WHEN EXISTS (SELECT 1 FROM public.parque_stock_maquinas s WHERE s.saldo_actual>0
          AND (s.unidad_operacion_id=u.id OR (s.unidad_operacion_id IS NULL
            AND public.normalizar_chasis_notificacion(s.chasis)=public.normalizar_chasis_notificacion(u.chasis)))) THEN 'stock'
        WHEN EXISTS (SELECT 1 FROM public.maquinaria_importacion_unidades i WHERE i.unidad_id=u.id AND i.activa AND i.ata IS NOT NULL) THEN 'arribada'
        WHEN u.estado='EN_TRANSITO' OR EXISTS (SELECT 1 FROM public.maquinaria_importacion_unidades i WHERE i.unidad_id=u.id
          AND i.activa AND upper(coalesce(i.estado_fuente,'')) IN ('EN_TRANSITO','EN TRÁNSITO','EN TRANSITO','EMBARCADA')) THEN 'transito'
        ELSE 'sin_stock' END AS stock
    FROM alcance a JOIN public.maquinaria_operacion_lineas l ON l.operacion_id=a.id
    JOIN public.maquinaria_unidades_operacion u ON u.linea_id=l.id
    LEFT JOIN public.maquinaria_entrega_fisica e ON e.unidad_id=u.id
    WHERE (p_unidad IS NULL OR u.id=p_unidad)
      AND strpos(lower(concat_ws(' ',a.np_numero,a.cliente_nombre,l.modelo,l.producto,u.chasis)),lower(coalesce(btrim(p_busqueda),'')))>0
  ), seleccion AS MATERIALIZED (
    SELECT u.*,c.fecha,c.etapa,c.bloqueada,c.accion_mia,c.responsable,c.id IS NOT NULL AS en_circuito
    FROM candidatas u
    LEFT JOIN LATERAL public.maquinaria_contexto_entrega_np(u.operacion_id) c
      ON p_estado IN ('pendientes','mias','autorizadas')
    WHERE CASE p_estado
      WHEN 'todas' THEN true
      WHEN 'entregadas' THEN u.stock='entregada'
      WHEN 'mias' THEN u.stock NOT IN ('entregada','anulada') AND c.accion_mia
      WHEN 'pendientes' THEN u.stock NOT IN ('entregada','anulada') AND c.etapa<>'autorizada'
      WHEN 'autorizadas' THEN u.stock NOT IN ('entregada','anulada') AND c.etapa='autorizada'
      ELSE false END
    ORDER BY u.np_fecha DESC NULLS LAST,u.np,u.numero,u.id
    LIMIT least(greatest(coalesce(p_limite,21),1),101) OFFSET greatest(coalesce(p_desde,0),0)
  ), facturas AS MATERIALIZED (
    SELECT f.unidad_id FROM public.maquinaria_evidencia_facturada_entrega(
      ARRAY(SELECT s.id FROM seleccion s)
    ) f
  )
  SELECT s.id,s.operacion_id,s.np,s.cliente,s.modelo,s.chasis,s.numero,coalesce(s.fecha,d.fecha),
    coalesce(s.etapa,d.etapa),coalesce(s.bloqueada,d.bloqueada,false),coalesce(s.accion_mia,d.accion_mia,false),
    coalesce(s.responsable,d.responsable),s.en_circuito OR d.id IS NOT NULL,s.stock,
    f.unidad_id IS NOT NULL OR EXISTS (
      SELECT 1 FROM public.maquinaria_facturas_venta_unidades v
      JOIN public.maquinaria_documentos doc ON doc.id=v.documento_id AND doc.tipo='FACTURA_VENTA'
      WHERE v.unidad_operacion_id=s.id AND doc.operacion_id=s.operacion_id
    ),s.entregada_en,s.mes_facturacion_previsto
  FROM seleccion s
  LEFT JOIN facturas f ON f.unidad_id=s.id
  LEFT JOIN LATERAL public.maquinaria_contexto_entrega_np(s.operacion_id) d ON p_estado NOT IN ('pendientes','mias','autorizadas')
  ORDER BY s.np_fecha DESC NULLS LAST,s.np,s.numero,s.id
$$;

CREATE FUNCTION public.maquinaria_guardar_entrega_fisica(
  p_unidad uuid,p_fecha date,p_mes_facturacion date,p_motivo text,p_version bigint
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  pedido uuid; estado_pedido text; estado_unidad text; vigente record;
  anterior public.maquinaria_entrega_fisica%ROWTYPE; guardado public.maquinaria_entrega_fisica%ROWTYPE;
  admin boolean:=public.maquinaria_admin_entrega_np(auth.uid());
  autorizado boolean; razon text:=nullif(btrim(p_motivo),'');
BEGIN
  IF NOT public.maquinaria_acceso_aprobaciones_entrega() THEN RAISE EXCEPTION 'Sin acceso a Entregas' USING ERRCODE='42501'; END IF;
  SELECT o.id,o.estado INTO STRICT pedido,estado_pedido
  FROM public.maquinaria_operaciones o JOIN public.maquinaria_operacion_lineas l ON l.operacion_id=o.id
  JOIN public.maquinaria_unidades_operacion u ON u.linea_id=l.id WHERE u.id=p_unidad FOR UPDATE OF o;
  IF NOT public.maquinaria_puede_ver_entrega_fisica_np(pedido) THEN RAISE EXCEPTION 'Sin acceso a esta entrega' USING ERRCODE='42501'; END IF;
  SELECT u.estado INTO STRICT estado_unidad FROM public.maquinaria_unidades_operacion u WHERE u.id=p_unidad FOR UPDATE;
  IF estado_pedido='CANCELADA' OR estado_unidad='CANCELADA' THEN RAISE EXCEPTION 'La unidad está anulada'; END IF;
  SELECT * INTO anterior FROM public.maquinaria_entrega_fisica WHERE unidad_id=p_unidad FOR UPDATE;
  IF anterior.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'La entrega cambió. Actualizá la ficha'; END IF;
  SELECT * INTO vigente FROM public.maquinaria_contexto_entrega_np(pedido);
  autorizado:=coalesce(vigente.etapa='autorizada',false) AND EXISTS (
    SELECT 1 FROM public.maquinaria_entrega_np f WHERE f.operacion_id=pedido
      AND p_fecha >= (f.autorizada_en AT TIME ZONE 'America/Asuncion')::date
  );
  IF NOT admin AND (anterior.unidad_id IS NOT NULL OR NOT autorizado OR NOT coalesce((vigente.personas->'gerencia'->>'mio')::boolean,false)) THEN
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

CREATE FUNCTION public.maquinaria_ver_entrega_fisica(p_unidad uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE unidad record; guardada public.maquinaria_entrega_fisica%ROWTYPE; vigente record; admin boolean;
BEGIN
  SELECT * INTO unidad FROM public.maquinaria_bandeja_entrega_unidades('', 'todas', 0, 1, p_unidad, NULL);
  IF NOT FOUND THEN RAISE EXCEPTION 'Sin acceso a esta entrega' USING ERRCODE='42501'; END IF;
  SELECT * INTO guardada FROM public.maquinaria_entrega_fisica WHERE unidad_id=p_unidad;
  SELECT * INTO vigente FROM public.maquinaria_contexto_entrega_np(unidad.operacion_id);
  admin:=public.maquinaria_admin_entrega_np(auth.uid());
  RETURN to_jsonb(unidad) || jsonb_build_object('registro',
    CASE WHEN guardada.unidad_id IS NOT NULL THEN to_jsonb(guardada) END,
    'puede_registrar', unidad.stock<>'anulada' AND (admin OR (guardada.unidad_id IS NULL AND vigente.etapa='autorizada'
      AND coalesce((vigente.personas->'gerencia'->>'mio')::boolean,false))),
    'requiere_motivo', guardada.unidad_id IS NOT NULL OR unidad.etapa IS DISTINCT FROM 'autorizada');
END
$$;

REVOKE ALL ON FUNCTION public.maquinaria_puede_ver_entrega_fisica_np(uuid),public.maquinaria_evidencia_facturada_entrega(uuid[]),
  public.maquinaria_bandeja_entrega_unidades(text,text,integer,integer,uuid,uuid),
  public.maquinaria_guardar_entrega_fisica(uuid,date,date,text,bigint),public.maquinaria_ver_entrega_fisica(uuid)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.maquinaria_bandeja_entrega_unidades(text,text,integer,integer,uuid,uuid),
  public.maquinaria_guardar_entrega_fisica(uuid,date,date,text,bigint),public.maquinaria_ver_entrega_fisica(uuid) TO authenticated;

COMMIT;
