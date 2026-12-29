BEGIN;

CREATE FUNCTION public.maquinaria_registrar_modelo_desde_stock(
  p_marca text,p_tipo text,p_modelo text,p_chasis text,p_producto text
) RETURNS void LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE
  v_marca text:=public.maquinaria_normalizar_marca(p_marca);
  v_tipo text:=public.maquinaria_normalizar_marca(p_tipo);
  v_modelo text:=public.maquinaria_normalizar_marca(p_modelo);
  v_clave text:=public.parque_modelo_clave(p_modelo);
  v_subgrupo public.subgrupo_maquina;
BEGIN
  IF v_marca IS NULL OR v_marca IN ('OTRO','OTROS','SIN MARCA','NO INFORMADO','N/A')
    OR coalesce(v_clave,'') IN ('','NA','ND','SINDATO','SINDATOS','SINMODELO','MODELO','MODELONOINFORMADO','NOINFORMADO','NODISPONIBLE','OTRO','OTROS')
    OR v_clave IN (
      public.parque_modelo_clave(v_marca),public.parque_modelo_clave(v_tipo),
      public.parque_modelo_clave(p_chasis),public.parque_modelo_clave(p_producto)
    ) THEN RETURN; END IF;

  SELECT e INTO v_subgrupo FROM unnest(enum_range(NULL::public.subgrupo_maquina)) e
  WHERE e::text=CASE v_tipo
    WHEN 'COSECHADORA' THEN 'COSECHADORAS'
    WHEN 'M - COSECHADORA' THEN 'COSECHADORAS'
    WHEN 'TRACTOR' THEN 'TRACTORES'
    WHEN 'SEMBRADORA' THEN 'SEMBRADORAS'
    WHEN 'PLANTADORA' THEN 'SEMBRADORAS'
    WHEN 'PLANTADORA / SEMBRADORA' THEN 'SEMBRADORAS'
    WHEN 'PLANTADORA/SEMBRADORA' THEN 'SEMBRADORAS'
    WHEN 'PICADORA' THEN 'PICADORAS'
    WHEN 'M - PICADORA' THEN 'PICADORAS'
    WHEN 'C - PICADORA' THEN 'PLATAFORMAS/CABEZALES'
    WHEN 'PLATAFORMA' THEN 'PLATAFORMAS/CABEZALES'
    WHEN 'PLATAFORMAS' THEN 'PLATAFORMAS/CABEZALES'
    WHEN 'CABEZAL' THEN 'PLATAFORMAS/CABEZALES'
    WHEN 'CABEZALES' THEN 'PLATAFORMAS/CABEZALES'
    WHEN 'DIRECT DISC' THEN 'PLATAFORMAS/CABEZALES'
    WHEN 'PULVERIZADORA' THEN 'PULVERIZADORAS'
    ELSE v_tipo
  END;
  IF v_subgrupo IS NULL OR v_subgrupo='OTRO' THEN RETURN; END IF;

  -- Comparte el bloqueo con el alta desde Pedidos. Las reglas del catálogo
  -- prevalecen sobre el texto de Stock, incluidos modelos y marcas retirados.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_marca || ':' || v_clave,708));
  IF EXISTS (
    SELECT 1 FROM public.parque_modelos_catalogo c
    WHERE c.marca_nombre=v_marca AND c.clave_normalizada=v_clave
  ) OR EXISTS (
    SELECT 1 FROM public.parque_modelos_alias a
    JOIN public.parque_modelos_catalogo c ON c.id=a.modelo_catalogo_id
    WHERE c.marca_nombre=v_marca AND a.clave_alias=v_clave
      AND (a.revisado_manual OR regexp_replace(a.clave_alias,'[^0-9]','','g')=regexp_replace(c.clave_normalizada,'[^0-9]','','g'))
  ) THEN RETURN; END IF;

  INSERT INTO public.maquinaria_marcas_catalogo(nombre) VALUES(v_marca)
  ON CONFLICT (nombre) DO NOTHING;
  IF NOT EXISTS (SELECT 1 FROM public.maquinaria_marcas_catalogo WHERE nombre=v_marca AND activa) THEN RETURN; END IF;

  INSERT INTO public.parque_modelos_catalogo(marca,marca_nombre,subgrupo,nombre,clave_normalizada)
  VALUES (CASE v_marca WHEN 'CLAAS' THEN 'CLAAS'::public.marca WHEN 'HORSCH' THEN 'HORSCH'::public.marca
    ELSE 'OTROS'::public.marca END,v_marca,v_subgrupo,v_modelo,v_clave)
  ON CONFLICT (marca_nombre,subgrupo,clave_normalizada) DO NOTHING;
END
$$;

CREATE FUNCTION public.maquinaria_sincronizar_catalogo_desde_stock()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NEW.saldo_actual>0 THEN
    PERFORM public.maquinaria_registrar_modelo_desde_stock(NEW.marca,NEW.tipo,NEW.modelo,NEW.chasis,NEW.producto_codigo);
  END IF;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION public.maquinaria_registrar_modelo_desde_stock(text,text,text,text,text),
  public.maquinaria_sincronizar_catalogo_desde_stock() FROM PUBLIC,anon,authenticated;

CREATE TRIGGER maquinaria_stock_modelo_catalogo
AFTER INSERT OR UPDATE OF marca,tipo,modelo,chasis,producto_codigo,saldo_actual ON public.parque_stock_maquinas
FOR EACH ROW EXECUTE FUNCTION public.maquinaria_sincronizar_catalogo_desde_stock();

-- Incorpora también el stock que ya estaba registrado.
DO $$
DECLARE fila record;
BEGIN
  FOR fila IN SELECT DISTINCT marca,tipo,modelo,chasis,producto_codigo
    FROM public.parque_stock_maquinas WHERE saldo_actual>0 ORDER BY marca,tipo,modelo,chasis,producto_codigo
  LOOP
    PERFORM public.maquinaria_registrar_modelo_desde_stock(fila.marca,fila.tipo,fila.modelo,fila.chasis,fila.producto_codigo);
  END LOOP;
END
$$;

COMMIT;
