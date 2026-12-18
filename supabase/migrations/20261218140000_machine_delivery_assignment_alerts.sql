BEGIN;

CREATE TABLE IF NOT EXISTS public.maquinaria_avisos_asignacion_entrega (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pendiente_id uuid NOT NULL REFERENCES public.maquinaria_pendientes_entrega(id) ON DELETE CASCADE,
  destinatario_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  visto_en timestamptz,
  retirado_en timestamptz
);
ALTER TABLE public.maquinaria_avisos_asignacion_entrega ADD COLUMN IF NOT EXISTS retirado_en timestamptz;
ALTER TABLE public.maquinaria_avisos_asignacion_entrega DROP CONSTRAINT IF EXISTS maquinaria_avisos_asignacion_entrega_pendiente_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS maquinaria_avisos_asignacion_pendiente_activo_idx
  ON public.maquinaria_avisos_asignacion_entrega (pendiente_id) WHERE retirado_en IS NULL;
CREATE INDEX IF NOT EXISTS maquinaria_avisos_asignacion_destinatario_idx
  ON public.maquinaria_avisos_asignacion_entrega (destinatario_id);

ALTER TABLE public.maquinaria_avisos_asignacion_entrega ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.maquinaria_avisos_asignacion_entrega FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.maquinaria_avisos_asignacion_entrega TO authenticated;
DROP POLICY IF EXISTS asignacion_entrega_del_destinatario ON public.maquinaria_avisos_asignacion_entrega;
CREATE POLICY asignacion_entrega_del_destinatario
  ON public.maquinaria_avisos_asignacion_entrega FOR SELECT TO authenticated
  USING (destinatario_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.maquinaria_registrar_aviso_asignacion_entrega()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.responsable_id IS NOT DISTINCT FROM OLD.responsable_id
    AND (NEW.estado = 'RESUELTO') = (OLD.estado = 'RESUELTO') THEN
    RETURN NEW;
  END IF;

  UPDATE public.maquinaria_avisos_asignacion_entrega SET retirado_en=now()
  WHERE pendiente_id=NEW.id AND retirado_en IS NULL;

  IF NEW.responsable_id IS NOT NULL AND NEW.estado<>'RESUELTO' THEN
    INSERT INTO public.maquinaria_avisos_asignacion_entrega (pendiente_id, destinatario_id)
    SELECT NEW.id, u.id
    FROM public.profiles p
    JOIN auth.users u ON u.id = coalesce(p.auth_user_id, p.id)
    WHERE p.id = NEW.responsable_id AND p.activo;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.maquinaria_registrar_aviso_asignacion_entrega() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS maquinaria_aviso_asignacion_entrega ON public.maquinaria_pendientes_entrega;
CREATE TRIGGER maquinaria_aviso_asignacion_entrega
  AFTER INSERT OR UPDATE OF responsable_id, estado ON public.maquinaria_pendientes_entrega
  FOR EACH ROW EXECUTE FUNCTION public.maquinaria_registrar_aviso_asignacion_entrega();

CREATE OR REPLACE FUNCTION public.maquinaria_listar_avisos_asignacion_entrega()
RETURNS TABLE (
  id uuid, pendiente_id uuid, operacion_id uuid, np_numero text, pendiente text,
  proxima_accion text, vencimiento date
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT a.id, m.id, m.operacion_id, o.np_numero::text, m.pendiente, m.proxima_accion, m.vencimiento
  FROM public.maquinaria_avisos_asignacion_entrega a
  JOIN public.maquinaria_pendientes_entrega m ON m.id = a.pendiente_id
  JOIN public.maquinaria_operaciones o ON o.id = m.operacion_id
  JOIN public.profiles p ON p.id = m.responsable_id
  WHERE a.destinatario_id = auth.uid() AND a.visto_en IS NULL AND a.retirado_en IS NULL
    AND p.activo AND coalesce(p.auth_user_id, p.id) = a.destinatario_id
    AND m.estado <> 'RESUELTO' AND o.estado <> 'CANCELADA'
  ORDER BY m.vencimiento, a.id;
$$;

CREATE OR REPLACE FUNCTION public.maquinaria_marcar_aviso_asignacion_entrega_visto(p_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE public.maquinaria_avisos_asignacion_entrega
  SET visto_en = now()
  WHERE id = p_id AND destinatario_id = auth.uid() AND visto_en IS NULL AND retirado_en IS NULL;
$$;
REVOKE ALL ON FUNCTION public.maquinaria_listar_avisos_asignacion_entrega(),
  public.maquinaria_marcar_aviso_asignacion_entrega_visto(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.maquinaria_listar_avisos_asignacion_entrega(),
  public.maquinaria_marcar_aviso_asignacion_entrega_visto(uuid) TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime')
    AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime'
      AND schemaname='public' AND tablename='maquinaria_avisos_asignacion_entrega') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.maquinaria_avisos_asignacion_entrega;
  END IF;
END
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
