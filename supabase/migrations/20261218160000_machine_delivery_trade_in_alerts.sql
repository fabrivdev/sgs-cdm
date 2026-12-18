BEGIN;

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
        OR EXISTS (SELECT 1 FROM public.maquinaria_entrega_interaccion h WHERE h.unidad_id=p_unidad AND p.id=ANY(h.mencionados))
      )
    )
  )
$$;

ALTER TABLE public.maquinaria_pendientes_entrega
  ADD COLUMN unidad_origen_id uuid REFERENCES public.maquinaria_unidades_operacion(id);
CREATE INDEX maquinaria_pendientes_entrega_origen_idx ON public.maquinaria_pendientes_entrega(unidad_origen_id)
  WHERE unidad_origen_id IS NOT NULL;

CREATE TABLE public.maquinaria_avisos_entrega_origen (
  pendiente_id uuid PRIMARY KEY REFERENCES public.maquinaria_pendientes_entrega(id) ON DELETE CASCADE,
  destinatario_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  hitos jsonb NOT NULL,
  visto boolean NOT NULL DEFAULT false
);
ALTER TABLE public.maquinaria_avisos_entrega_origen ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.maquinaria_avisos_entrega_origen FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.maquinaria_avisos_entrega_origen TO authenticated;
CREATE POLICY avisos_entrega_origen_propios ON public.maquinaria_avisos_entrega_origen
  FOR SELECT TO authenticated USING (destinatario_id=(SELECT auth.uid()));

CREATE FUNCTION public.maquinaria_validar_pendiente_entrega_origen()
RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE pedido_origen uuid;
BEGIN
  IF NEW.unidad_origen_id IS NULL THEN RETURN NEW; END IF;
  SELECT l.operacion_id INTO pedido_origen FROM public.maquinaria_unidades_operacion u
  JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
  JOIN public.maquinaria_operaciones o ON o.id=l.operacion_id
  WHERE u.id=NEW.unidad_origen_id AND u.estado<>'CANCELADA' AND o.estado<>'CANCELADA';
  IF TG_OP='INSERT' OR NEW.unidad_origen_id IS DISTINCT FROM OLD.unidad_origen_id THEN
    IF pedido_origen IS NULL OR pedido_origen=NEW.operacion_id OR NEW.unidad_id IS NULL THEN
      RAISE EXCEPTION 'Elegí una máquina de otro pedido activo como origen de la retoma';
    END IF;
    PERFORM pg_advisory_xact_lock(72840196);
    IF EXISTS (
      WITH RECURSIVE cadena(id) AS (
        SELECT pedido_origen
        UNION
        SELECT l.operacion_id FROM cadena c JOIN public.maquinaria_pendientes_entrega t ON t.operacion_id=c.id
        JOIN public.maquinaria_unidades_operacion u ON u.id=t.unidad_origen_id
        JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
      ) SELECT 1 FROM cadena WHERE id=NEW.operacion_id
    ) THEN RAISE EXCEPTION 'El vínculo formaría una dependencia circular entre pedidos'; END IF;
  END IF;
  IF NEW.estado='RESUELTO' AND NOT EXISTS (
    SELECT 1 FROM public.maquinaria_entrega_aprobacion_unidad a WHERE a.unidad_id=NEW.unidad_origen_id
      AND (public.maquinaria_autorizacion_envio_vigente(a.unidad_id,a.autorizada_en) OR (
        a.autorizada_en IS NOT NULL AND EXISTS (SELECT 1 FROM public.maquinaria_entrega_fisica e WHERE e.unidad_id=a.unidad_id)
      ))
  ) THEN RAISE EXCEPTION 'Falta la autorización de entrega del pedido de origen'; END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER maquinaria_validar_pendiente_entrega_origen BEFORE INSERT OR UPDATE OF unidad_origen_id,unidad_id,estado
  ON public.maquinaria_pendientes_entrega FOR EACH ROW EXECUTE FUNCTION public.maquinaria_validar_pendiente_entrega_origen();

CREATE FUNCTION public.maquinaria_actualizar_aviso_entrega_origen(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE persona uuid:=public.maquinaria_logistica_entrega(); avance jsonb;
BEGIN
  SELECT jsonb_build_object('unidad',t.unidad_origen_id,'fecha',a.fecha,'documentos',a.documentos_en,'autorizada',a.autorizada_en)
  INTO avance
  FROM public.maquinaria_pendientes_entrega t
  JOIN public.maquinaria_entrega_aprobacion_unidad a ON a.unidad_id=t.unidad_origen_id
  WHERE t.id=p_id AND t.estado<>'RESUELTO'
    AND (a.fecha IS NOT NULL OR a.documentos_en IS NOT NULL OR a.autorizada_en IS NOT NULL);
  IF persona IS NULL OR avance IS NULL THEN
    UPDATE public.maquinaria_avisos_entrega_origen SET visto=true,hitos='{}' WHERE pendiente_id=p_id AND hitos<>'{}';
  ELSE
    INSERT INTO public.maquinaria_avisos_entrega_origen(pendiente_id,destinatario_id,hitos)
    VALUES(p_id,persona,avance)
    ON CONFLICT(pendiente_id) DO UPDATE SET destinatario_id=EXCLUDED.destinatario_id,hitos=EXCLUDED.hitos,visto=false
      WHERE (maquinaria_avisos_entrega_origen.destinatario_id,maquinaria_avisos_entrega_origen.hitos)
        IS DISTINCT FROM (EXCLUDED.destinatario_id,EXCLUDED.hitos);
  END IF;
END
$$;

CREATE FUNCTION public.maquinaria_notificar_entrega_origen()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE tarea uuid;
BEGIN
  IF TG_TABLE_NAME='maquinaria_entrega_aprobacion_unidad' THEN
    PERFORM pg_advisory_xact_lock(72840196);
    FOR tarea IN SELECT t.id FROM public.maquinaria_pendientes_entrega t WHERE t.unidad_origen_id=NEW.unidad_id LOOP
      PERFORM public.maquinaria_actualizar_aviso_entrega_origen(tarea);
    END LOOP;
  ELSIF NEW.unidad_origen_id IS NOT NULL OR OLD.unidad_origen_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(72840196);
    PERFORM public.maquinaria_actualizar_aviso_entrega_origen(NEW.id);
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER maquinaria_avisar_cambio_entrega_origen AFTER INSERT OR UPDATE OF fecha,documentos_en,autorizada_en
  ON public.maquinaria_entrega_aprobacion_unidad FOR EACH ROW EXECUTE FUNCTION public.maquinaria_notificar_entrega_origen();
CREATE TRIGGER maquinaria_avisar_vinculo_entrega_origen AFTER UPDATE OF unidad_origen_id,estado
  ON public.maquinaria_pendientes_entrega FOR EACH ROW EXECUTE FUNCTION public.maquinaria_notificar_entrega_origen();

CREATE FUNCTION public.maquinaria_buscar_entrega_origen(p_operacion uuid,p_busqueda text)
RETURNS TABLE(id uuid,np text,cliente text,modelo text,chasis text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT u.id,o.np_numero::text,o.cliente_nombre,coalesce(l.modelo,l.producto,'Máquina'),u.chasis
  FROM public.maquinaria_operaciones o JOIN public.maquinaria_operacion_lineas l ON l.operacion_id=o.id
  JOIN public.maquinaria_unidades_operacion u ON u.linea_id=l.id
  WHERE public.maquinaria_acceso_pendientes_entrega() AND o.id<>p_operacion
    AND o.estado<>'CANCELADA' AND u.estado<>'CANCELADA' AND length(btrim(p_busqueda))>=2
    AND strpos(lower(concat_ws(' ',o.np_numero,o.cliente_nombre,l.modelo,u.chasis)),lower(btrim(p_busqueda)))>0
  ORDER BY o.np_fecha DESC NULLS LAST,o.np_numero,u.id LIMIT 30
$$;

CREATE FUNCTION public.maquinaria_avisos_logistica_origen()
RETURNS TABLE(pendiente_id uuid,origen_np text,origen_modelo text,destino_np text,destino_unidad uuid,pendiente text,hitos jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT n.pendiente_id,o.np_numero::text,coalesce(l.modelo,l.producto,'Máquina'),d.np_numero::text,t.unidad_id,t.pendiente,n.hitos
  FROM public.maquinaria_avisos_entrega_origen n JOIN public.maquinaria_pendientes_entrega t ON t.id=n.pendiente_id
  JOIN public.maquinaria_unidades_operacion u ON u.id=t.unidad_origen_id
  JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
  JOIN public.maquinaria_operaciones o ON o.id=l.operacion_id
  JOIN public.maquinaria_operaciones d ON d.id=t.operacion_id
  WHERE n.destinatario_id=auth.uid() AND auth.uid()=public.maquinaria_logistica_entrega() AND NOT n.visto
    AND o.estado<>'CANCELADA' AND d.estado<>'CANCELADA' AND u.estado<>'CANCELADA' AND t.estado<>'RESUELTO'
  ORDER BY t.vencimiento,t.id
$$;

CREATE FUNCTION public.maquinaria_marcar_aviso_logistica_origen(p_id uuid,p_hitos jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
  UPDATE public.maquinaria_avisos_entrega_origen SET visto=true
  WHERE pendiente_id=p_id AND destinatario_id=auth.uid() AND hitos=p_hitos
$$;

INSERT INTO public.maquinaria_avisos_asignacion_entrega(pendiente_id,destinatario_id)
SELECT t.id,u.id FROM public.maquinaria_pendientes_entrega t
JOIN public.maquinaria_operaciones o ON o.id=t.operacion_id
JOIN public.profiles p ON p.id=t.responsable_id AND p.activo
JOIN auth.users u ON u.id=coalesce(p.auth_user_id,p.id)
WHERE t.estado<>'RESUELTO' AND o.estado<>'CANCELADA'
  AND NOT EXISTS (SELECT 1 FROM public.maquinaria_avisos_asignacion_entrega a WHERE a.pendiente_id=t.id AND a.retirado_en IS NULL)
ON CONFLICT DO NOTHING;

CREATE FUNCTION public.maquinaria_vincular_entrega_origen(p_id uuid,p_unidad_origen uuid,p_version timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE tarea public.maquinaria_pendientes_entrega%ROWTYPE;
BEGIN
  IF public.maquinaria_acceso_pendientes_entrega() IS NOT TRUE THEN
    RAISE EXCEPTION 'Solo Operaciones puede vincular el pedido de origen' USING ERRCODE='42501';
  END IF;
  SELECT * INTO STRICT tarea FROM public.maquinaria_pendientes_entrega WHERE id=p_id FOR UPDATE;
  IF tarea.actualizado_en IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'El pendiente cambió. Volvé a abrirlo'; END IF;
  IF tarea.creado_por IS DISTINCT FROM auth.uid() AND public.maquinaria_puede_gestionar_flujo() IS NOT TRUE
    AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id=tarea.responsable_id AND p.activo AND coalesce(p.auth_user_id,p.id)=auth.uid()) THEN
    RAISE EXCEPTION 'Sin permiso para modificar este pendiente' USING ERRCODE='42501';
  END IF;
  UPDATE public.maquinaria_pendientes_entrega SET unidad_origen_id=p_unidad_origen,actualizado_en=clock_timestamp()
  WHERE id=p_id AND unidad_origen_id IS DISTINCT FROM p_unidad_origen;
END
$$;

CREATE FUNCTION public.maquinaria_entrega_origen_pendiente(p_id uuid)
RETURNS TABLE(id uuid,np text,cliente text,modelo text,chasis text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT u.id,o.np_numero::text,o.cliente_nombre,coalesce(l.modelo,l.producto,'Máquina'),u.chasis
  FROM public.maquinaria_pendientes_entrega t
  JOIN public.maquinaria_unidades_operacion u ON u.id=t.unidad_origen_id
  JOIN public.maquinaria_operacion_lineas l ON l.id=u.linea_id
  JOIN public.maquinaria_operaciones o ON o.id=l.operacion_id
  WHERE t.id=p_id AND auth.uid() IS NOT NULL AND (
    public.maquinaria_acceso_pendientes_entrega() OR EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.id=t.responsable_id AND p.activo AND coalesce(p.auth_user_id,p.id)=auth.uid()
    )
  )
$$;

REVOKE ALL ON FUNCTION public.maquinaria_validar_pendiente_entrega_origen(),public.maquinaria_actualizar_aviso_entrega_origen(uuid),
  public.maquinaria_notificar_entrega_origen(),public.maquinaria_buscar_entrega_origen(uuid,text),
  public.maquinaria_vincular_entrega_origen(uuid,uuid,timestamptz),public.maquinaria_entrega_origen_pendiente(uuid),
  public.maquinaria_avisos_logistica_origen(),public.maquinaria_marcar_aviso_logistica_origen(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.maquinaria_buscar_entrega_origen(uuid,text),
  public.maquinaria_vincular_entrega_origen(uuid,uuid,timestamptz),public.maquinaria_entrega_origen_pendiente(uuid),
  public.maquinaria_avisos_logistica_origen(),public.maquinaria_marcar_aviso_logistica_origen(uuid,jsonb) TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.maquinaria_avisos_entrega_origen;
  END IF;
END
$$;
NOTIFY pgrst,'reload schema';
COMMIT;
