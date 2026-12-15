BEGIN;

ALTER TABLE public.maquinaria_pendientes_entrega
  DROP CONSTRAINT maquinaria_pendientes_entrega_estado_check,
  ADD CONSTRAINT maquinaria_pendientes_entrega_estado_check
    CHECK (estado IN ('SIN_INICIAR', 'EN_GESTION', 'CUBIERTO', 'RESUELTO')),
  ALTER COLUMN estado SET DEFAULT 'SIN_INICIAR';

COMMIT;
