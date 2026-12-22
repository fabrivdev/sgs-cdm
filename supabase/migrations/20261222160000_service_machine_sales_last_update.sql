BEGIN;

CREATE OR REPLACE FUNCTION public.ventas_ultima_actualizacion_totvs_v1(p_area text)
RETURNS timestamptz
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
SET timezone = 'UTC'
SET statement_timeout = '20s'
AS $$
DECLARE
  v_seccion text;
  v_desde constant date := date '2026-07-01';
  v_hasta date;
BEGIN
  v_seccion := CASE p_area
    WHEN 'servicios' THEN 'servicios.ventas'
    WHEN 'maquinas' THEN 'parque.ventas'
  END;
  IF v_seccion IS NULL THEN
    RAISE EXCEPTION 'Área de ventas inválida' USING ERRCODE = '22023';
  END IF;
  IF auth.uid() IS NULL OR NOT coalesce(public.has_section_access(auth.uid(), v_seccion), false) THEN
    RAISE EXCEPTION 'Sin acceso a la sección de ventas' USING ERRCODE = '42501';
  END IF;

  SELECT max(f.fecha_factura)::date INTO v_hasta
  FROM public.facturacion_lineas_importadas f
  WHERE f.fecha_factura >= v_desde::timestamptz
    AND f.origen_sistema IN ('new_xml_facturacion_directa', 'new_xml_facturacion_os');

  IF v_hasta IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN (
    WITH elegibles AS MATERIALIZED (
      SELECT f.id, f.importacion_id
      FROM public.ventas_area_movimientos_base(v_desde, v_hasta, NULL, NULL) m
      JOIN public.facturacion_lineas_importadas f ON f.id::text = m.linea_id
      WHERE m.metodologia = 'actual'
        AND m.area_calculada = p_area
        AND (p_area = 'maquinas' OR m.concepto IN ('Servicio', 'Kilometraje', 'Repuestos', 'Terceros'))
        AND f.origen_sistema IN ('new_xml_facturacion_directa', 'new_xml_facturacion_os')
    )
    SELECT i.creado_en
    FROM public.importaciones i
    WHERE i.tipo = 'facturacion'
      AND i.origen_sistema = 'new_xml_facturacion'
      AND i.insertados > 0
      AND (
        EXISTS (SELECT 1 FROM elegibles e WHERE e.importacion_id = i.id)
        OR EXISTS (
          SELECT 1
          FROM public.facturacion_totvs_carga_lineas v
          JOIN elegibles e ON e.id = v.linea_id
          WHERE v.importacion_id = i.id
        )
      )
    ORDER BY i.creado_en DESC
    LIMIT 1
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ventas_ultima_actualizacion_totvs_v1(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ventas_ultima_actualizacion_totvs_v1(text) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
