CREATE OR REPLACE FUNCTION public.ventas_repuestos_ultima_actualizacion_v1()
RETURNS timestamptz
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_section_access(auth.uid(), 'repuestos.ventas') THEN
    RAISE EXCEPTION 'Sin acceso a Ventas de Repuestos' USING ERRCODE = '42501';
  END IF;

  RETURN (
    SELECT carga.creado_en
    FROM public.importaciones carga
    WHERE carga.tipo = 'facturacion'
      AND carga.origen_sistema = 'new_xml_facturacion'
      AND carga.insertados > 0
      AND EXISTS (
        SELECT 1
        FROM (
          -- Vincula también el XML que volvió a confirmar líneas preexistentes.
          SELECT linea.*
          FROM public.facturacion_totvs_carga_lineas evidencia
          JOIN public.facturacion_lineas_importadas linea ON linea.id = evidencia.linea_id
          WHERE evidencia.importacion_id = carga.id
          UNION ALL
          -- Las cargas anteriores a la tabla de evidencia conservan el vínculo directo.
          SELECT linea.*
          FROM public.facturacion_lineas_importadas linea
          WHERE linea.importacion_id = carga.id
        ) linea
        WHERE linea.origen_sistema = 'new_xml_facturacion_directa'
          AND linea.fecha_factura >= timestamptz '2026-07-01 00:00:00+00'
          AND upper(btrim(coalesce(linea.moneda, 'USD'))) = 'USD'
          AND lower(btrim(coalesce(linea.grupo_normalizado, linea.subgrupo_original, ''))) LIKE '%repuesto%'
          AND nullif(btrim(linea.raw_data->>'linked_service_order'), '') IS NULL
          AND NOT public.ventas_es_otro_comercial(
            concat_ws(' ', linea.mercaderia, linea.observacion),
            concat_ws(' ', linea.grupo_normalizado, linea.subgrupo_original)
          )
      )
    ORDER BY carga.creado_en DESC
    LIMIT 1
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ventas_repuestos_ultima_actualizacion_v1() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ventas_repuestos_ultima_actualizacion_v1() TO authenticated;

NOTIFY pgrst, 'reload schema';
