BEGIN;

CREATE OR REPLACE FUNCTION public.maquinaria_validar_documentacion_entrega(p_unidad uuid,p_revision jsonb,p_fecha date)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=public,pg_temp AS $$
DECLARE
  venta jsonb:=public.maquinaria_venta_documentacion_entrega(p_unidad);
  parte jsonb; detalle jsonb; modalidad text; importe numeric; total numeric:=0;
  modalidades text[]:='{}'; partes jsonb:='[]'; mes text:=nullif(p_revision->>'mes_facturacion','');
  mes_previsto date; fecha_cobro text; referencia text;
BEGIN
  IF (venta->>'importe')::numeric IS NULL OR (venta->>'importe')::numeric<=0 THEN
    RAISE EXCEPTION 'Registrá el importe acordado de la máquina en la nota de pedido';
  END IF;
  IF p_revision->'revisado' IS DISTINCT FROM 'true'::jsonb
    OR jsonb_typeof(p_revision->'partes') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Completá y confirmá la revisión de Documentación';
  END IF;
  IF jsonb_array_length(p_revision->'partes') NOT BETWEEN 1 AND 3 THEN
    RAISE EXCEPTION 'Registrá los tramos de pago de la operación';
  END IF;
  FOR parte IN SELECT value FROM jsonb_array_elements(p_revision->'partes') LOOP
    modalidad:=parte->>'modalidad';
    IF modalidad IS NULL OR modalidad NOT IN ('contado','banco','credito') OR modalidad=ANY(modalidades) THEN
      RAISE EXCEPTION 'Indicá cada modalidad de pago una sola vez';
    END IF;
    IF coalesce(parte->>'importe','') !~ '^[0-9]{1,14}(\.[0-9]{1,2})?$' THEN
      RAISE EXCEPTION 'Indicá un importe válido para cada modalidad';
    END IF;
    importe:=(parte->>'importe')::numeric(16,2);
    IF importe<=0 THEN RAISE EXCEPTION 'Cada tramo debe tener un importe mayor que cero'; END IF;
    detalle:=jsonb_build_object('modalidad',modalidad,'importe',importe::text);
    CASE modalidad
      WHEN 'contado' THEN
        IF coalesce(parte->>'momento','') NOT IN ('antes_factura','despues_entrega')
          OR coalesce(parte->>'cobro','') NOT IN ('recibido','pendiente') THEN
          RAISE EXCEPTION 'Indicá cuándo se paga al contado y el estado del cobro';
        END IF;
        detalle:=detalle || jsonb_build_object('momento',parte->>'momento','cobro',parte->>'cobro');
        IF parte->>'cobro'='recibido' THEN
          referencia:=btrim(coalesce(parte->>'referencia',''));
          IF coalesce(parte->>'medio','') NOT IN ('transferencia','cheque') OR length(referencia) NOT BETWEEN 1 AND 200 THEN
            RAISE EXCEPTION 'Registrá la transferencia o la recepción del cheque con su referencia';
          END IF;
          detalle:=detalle || jsonb_build_object('medio',parte->>'medio','referencia',referencia);
        ELSE
          fecha_cobro:=coalesce(parte->>'fecha_cobro','');
          IF fecha_cobro !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
            RAISE EXCEPTION 'Indicá la fecha acordada de cobro';
          END IF;
          detalle:=detalle || jsonb_build_object('fecha_cobro',fecha_cobro::date);
        END IF;
      WHEN 'banco' THEN
        IF coalesce(parte->>'desembolso','') NOT IN ('pendiente','recibido') THEN
          RAISE EXCEPTION 'Indicá el estado del cobro por financiación bancaria';
        END IF;
        detalle:=detalle || jsonb_build_object('desembolso',parte->>'desembolso','registro_como','contado');
      WHEN 'credito' THEN
        IF parte->'riesgos' IS DISTINCT FROM 'true'::jsonb OR parte->'contrato' IS DISTINCT FROM 'true'::jsonb
          OR parte->'pagare' IS DISTINCT FROM 'true'::jsonb THEN
          RAISE EXCEPTION 'Para el crédito directo se requieren aprobación de Riesgos, contrato y pagaré firmados';
        END IF;
        detalle:=detalle || jsonb_build_object('riesgos',true,'contrato',true,'pagare',true);
    END CASE;
    modalidades:=array_append(modalidades,modalidad);
    total:=total+importe;
    partes:=partes || jsonb_build_array(detalle);
  END LOOP;
  IF total<>(venta->>'importe')::numeric THEN RAISE EXCEPTION 'Los tramos deben sumar el importe acordado de la máquina'; END IF;
  IF mes IS NOT NULL THEN
    IF mes !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION 'Indicá el mes previsto de facturación'; END IF;
    mes_previsto:=(mes||'-01')::date;
    IF p_fecha IS NOT NULL AND mes_previsto<date_trunc('month',p_fecha)::date THEN
      RAISE EXCEPTION 'El mes de facturación debe ser igual o posterior al mes de entrega';
    END IF;
  END IF;
  RETURN venta || jsonb_build_object('partes',partes,'revisado',true,'mes_facturacion',mes_previsto);
END
$$;

COMMIT;
