BEGIN;

CREATE FUNCTION public.maquinaria_origenes_pendientes_maquina(p_unidades uuid[])
RETURNS TABLE(unidad_id uuid,origen_id uuid,np text,modelo text,chasis text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT DISTINCT destino.id,origen.id,pedido_origen.np_numero::text,
    coalesce(linea_origen.modelo,linea_origen.producto,'Máquina'),origen.chasis
  FROM (
    SELECT DISTINCT solicitada.id FROM unnest(p_unidades) AS solicitada(id)
    ORDER BY solicitada.id LIMIT 101
  ) solicitada
  JOIN public.maquinaria_unidades_operacion destino ON destino.id=solicitada.id
  JOIN public.maquinaria_operacion_lineas linea_destino ON linea_destino.id=destino.linea_id
  JOIN public.maquinaria_operaciones pedido_destino ON pedido_destino.id=linea_destino.operacion_id
  JOIN public.maquinaria_pendientes_entrega tarea ON tarea.unidad_id=destino.id AND tarea.operacion_id=pedido_destino.id
  JOIN public.maquinaria_unidades_operacion origen ON origen.id=tarea.unidad_origen_id
  JOIN public.maquinaria_operacion_lineas linea_origen ON linea_origen.id=origen.linea_id
  JOIN public.maquinaria_operaciones pedido_origen ON pedido_origen.id=linea_origen.operacion_id
  WHERE tarea.estado<>'RESUELTO'
    AND destino.estado<>'CANCELADA' AND pedido_destino.estado<>'CANCELADA'
    AND origen.estado<>'CANCELADA' AND pedido_origen.estado<>'CANCELADA'
    AND public.maquinaria_puede_ver_entrega_unidad(destino.id,pedido_destino.id)
    AND public.maquinaria_puede_ver_entrega_unidad(origen.id,pedido_origen.id)
  ORDER BY 3,4,5,2
$$;

REVOKE ALL ON FUNCTION public.maquinaria_origenes_pendientes_maquina(uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.maquinaria_origenes_pendientes_maquina(uuid[]) TO authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;
