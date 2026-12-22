BEGIN;

CREATE FUNCTION public.maquinaria_responsable_documentacion_entrega()
RETURNS uuid LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  SELECT CASE WHEN count(*)=1 THEN (array_agg(p.id))[1] END
  FROM public.maquinaria_asignables_entrega_np() p
  JOIN auth.users u ON u.id=p.usuario
  WHERE lower(u.email)='blanca.silva@cdm.com.py'
$$;

REVOKE ALL ON FUNCTION public.maquinaria_responsable_documentacion_entrega() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.maquinaria_puede_ver_entrega_unidad(p_unidad uuid,p_operacion uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
  SELECT public.maquinaria_acceso_aprobaciones_entrega() AND (
    auth.uid()=public.maquinaria_logistica_entrega()
    OR public.maquinaria_puede_ver_entrega_fisica_np(p_operacion)
    OR EXISTS (SELECT 1 FROM public.maquinaria_envios_entrega e WHERE e.unidad_id=p_unidad AND e.destinatario=auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.maquinaria_asignables_entrega_np() p WHERE p.usuario=auth.uid() AND (
        EXISTS (SELECT 1 FROM public.maquinaria_entrega_aprobacion_unidad f WHERE f.unidad_id=p_unidad
          AND p.id IN (f.administracion_id,f.servicios_id,f.gerencia_id))
        OR (
          p.id=public.maquinaria_responsable_documentacion_entrega()
          AND NOT EXISTS (SELECT 1 FROM public.maquinaria_entrega_aprobacion_unidad f
            WHERE f.unidad_id=p_unidad AND f.administracion_id IS NOT NULL)
          AND NOT EXISTS (SELECT 1 FROM public.maquinaria_entrega_np n
            WHERE n.operacion_id=p_operacion AND n.administracion_id IS NOT NULL)
        )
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
        AND (u.estado IN ('DISPONIBLE','FACTURADA','EN_PARQUE','TRANSFERIDA') OR public.maquinaria_stock_entrega_unidad(u.id,u.chasis))) AS disponible,
      f.fecha,f.documentos_en,f.servicios_en,f.firma,f.autorizada_en,f.version,e.enviado_en,e.destinatario,
      (o.estado<>'CANCELADA' AND u.estado<>'CANCELADA') AS activa,
      coalesce(f.administracion_id,n.administracion_id,public.maquinaria_responsable_documentacion_entrega()) AS administracion_id,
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

COMMIT;
