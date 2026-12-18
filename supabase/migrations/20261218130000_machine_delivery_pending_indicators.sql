BEGIN;

CREATE FUNCTION public.maquinaria_resumen_pendientes_entrega(p_unidades uuid[])
RETURNS TABLE(operacion_id uuid,tipo text,cantidad integer,vencidos integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH pedidos_visibles AS MATERIALIZED (
    SELECT DISTINCT l.operacion_id
    FROM (
      SELECT DISTINCT entrada.id FROM unnest(p_unidades) AS entrada(id)
      ORDER BY entrada.id LIMIT 101
    ) solicitada
    JOIN public.maquinaria_unidades_operacion u ON u.id=solicitada.id
    JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
    JOIN public.maquinaria_operaciones o ON o.id=l.operacion_id
    WHERE public.maquinaria_acceso_aprobaciones_entrega()
      AND u.estado<>'CANCELADA' AND o.estado<>'CANCELADA'
      AND public.maquinaria_puede_ver_entrega_unidad(u.id,l.operacion_id)
  )
  SELECT t.operacion_id,t.tipo::text,count(*)::integer,
    count(*) FILTER (WHERE t.vencimiento<(now() AT TIME ZONE 'America/Asuncion')::date)::integer
  FROM pedidos_visibles v JOIN public.maquinaria_pendientes_entrega t ON t.operacion_id=v.operacion_id
  WHERE t.estado<>'RESUELTO'
  GROUP BY t.operacion_id,t.tipo
  ORDER BY t.operacion_id,t.tipo
$$;

REVOKE ALL ON FUNCTION public.maquinaria_resumen_pendientes_entrega(uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.maquinaria_resumen_pendientes_entrega(uuid[]) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
