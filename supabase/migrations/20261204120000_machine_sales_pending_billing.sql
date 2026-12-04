CREATE OR REPLACE FUNCTION public.ventas_maquinas_pendientes_v1(
  p_desde date, p_hasta date, p_buscar text DEFAULT NULL, p_marca text DEFAULT NULL,
  p_tipo_maquina text DEFAULT NULL, p_vendedor text DEFAULT NULL
)
RETURNS TABLE (comercial text, unidades integer, unidades_valoradas_usd integer, monto_usd numeric)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public, pg_temp
SET statement_timeout = '20s'
AS $fn$
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.has_section_access(auth.uid(), 'parque.ventas'), false)
     OR NOT coalesce(public.has_section_access(auth.uid(), 'parque.operaciones'), false) THEN
    RAISE EXCEPTION 'Sin acceso a Ventas y Pedidos de Máquinas' USING ERRCODE = '42501';
  END IF;
  IF p_desde IS NULL OR p_hasta IS NULL OR p_desde > p_hasta THEN
    RAISE EXCEPTION 'Rango de fechas inválido' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH candidatos AS MATERIALIZED (
    SELECT u.id AS unidad_id, CASE WHEN u.id IS NULL THEN l.cantidad ELSE 1 END AS cantidad,
      public.ventas_normalizar_vendedor_maquinas(o.comercial) AS vendedor,
      l.valor_acordado_unitario AS valor, l.moneda_acordada AS moneda,
      CASE WHEN marca.nombre IN ('CLAAS', 'HORSCH') THEN marca.nombre ELSE 'OTROS' END AS marca,
      CASE
        WHEN tipo.nombre SIMILAR TO '%(PLANTADOR|SEMBRADOR)%' THEN 'SEMBRADORAS'
        WHEN tipo.nombre SIMILAR TO '%(PLATAFORM|CABEZAL)%' THEN 'PLATAFORMAS/CABEZALES'
        WHEN tipo.nombre LIKE '%COSECH%' THEN 'COSECHADORAS'
        WHEN tipo.nombre LIKE '%PICADOR%' THEN 'PICADORAS'
        WHEN tipo.nombre LIKE '%PULVER%' THEN 'PULVERIZADORAS'
        WHEN tipo.nombre LIKE '%TRACTOR%' THEN 'TRACTORES'
        WHEN tipo.nombre SIMILAR TO '%(SUELO|IMPLEMENT)%' THEN 'SUELO'
        ELSE tipo.nombre
      END AS tipo_maquina
    FROM public.maquinaria_operaciones o
    JOIN public.maquinaria_operacion_lineas l ON l.operacion_id = o.id
    LEFT JOIN public.maquinaria_unidades_operacion u ON u.linea_id = l.id
    LEFT JOIN public.clientes c ON c.id = o.cliente_id
    CROSS JOIN LATERAL (SELECT public.maquinaria_normalizar_marca(coalesce(
      nullif(btrim(l.marca_nombre), ''), l.marca::text
    )) AS nombre) marca
    CROSS JOIN LATERAL (SELECT upper(btrim(coalesce(
      nullif(btrim(l.producto), ''), l.subgrupo::text
    ))) AS nombre) tipo
    WHERE o.np_fecha BETWEEN p_desde AND least(p_hasta, (now() AT TIME ZONE 'America/Asuncion')::date)
      AND nullif(btrim(o.np_numero), '') IS NOT NULL
      AND o.estado NOT IN ('BORRADOR', 'CANCELADA', 'CERRADA')
      AND (u.id IS NOT NULL OR o.estado <> 'FACTURADA')
      AND (u.id IS NULL OR u.estado NOT IN ('CANCELADA', 'FACTURADA', 'EN_PARQUE', 'TRANSFERIDA'))
      AND upper(coalesce(l.datos_extraidos->'historico_pedido'->>'estado',
        l.datos_extraidos->>'estado_fuente', '')) NOT LIKE '%CANCEL%'
      AND (NOT (l.datos_extraidos ? 'historico_pedido') OR (
        o.estado <> 'FACTURADA'
        AND nullif(btrim(l.datos_extraidos->'historico_pedido'->>'factura_numero'), '') IS NULL
        AND nullif(btrim(l.datos_extraidos->'historico_pedido'->>'factura_fecha'), '') IS NULL
        AND upper(coalesce(l.datos_extraidos->'historico_pedido'->>'estado', ''))
          NOT SIMILAR TO '%(FACTURAD|CERRAD|COMPLETAD)%'
      ))
      AND (nullif(btrim(p_buscar), '') IS NULL OR concat_ws(' ', o.np_numero, c.nombre, o.cliente_nombre,
        o.comercial, public.ventas_normalizar_vendedor_maquinas(o.comercial), l.modelo,
        l.producto, l.condicion, marca.nombre, u.chasis) ILIKE '%' || btrim(p_buscar) || '%')
  ), filtrados AS MATERIALIZED (
    SELECT a.* FROM candidatos a
    WHERE (nullif(btrim(p_marca), '') IS NULL OR a.marca = upper(btrim(p_marca)))
      AND (nullif(btrim(p_tipo_maquina), '') IS NULL OR a.tipo_maquina = upper(btrim(p_tipo_maquina)))
      AND (nullif(btrim(p_vendedor), '') IS NULL OR a.vendedor = btrim(p_vendedor)
        OR (p_vendedor = '__SIN_VENDEDOR__' AND a.vendedor IS NULL))
  ), facturadas AS MATERIALIZED (
    SELECT f.unidad_id FROM public.maquinaria_unidades_facturadas_confirmadas(
      ARRAY(SELECT a.unidad_id FROM filtrados a WHERE a.unidad_id IS NOT NULL)
    ) f
  )
  SELECT a.vendedor, sum(a.cantidad)::integer,
    coalesce(sum(a.cantidad) FILTER (WHERE a.moneda = 'USD' AND a.valor IS NOT NULL), 0)::integer,
    sum(a.cantidad * a.valor) FILTER (WHERE a.moneda = 'USD')
  FROM filtrados a
  WHERE NOT EXISTS (SELECT 1 FROM facturadas f WHERE f.unidad_id = a.unidad_id)
  GROUP BY a.vendedor;
END;
$fn$;

REVOKE ALL ON FUNCTION public.ventas_maquinas_pendientes_v1(date,date,text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ventas_maquinas_pendientes_v1(date,date,text,text,text,text) TO authenticated;
NOTIFY pgrst, 'reload schema';
