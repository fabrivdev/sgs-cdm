-- Modelos HORSCH confirmados por chasis en el detalle de ventas Dolphin.
-- Corrige la identidad de Parque y el modelo derivado de Ventas, dentro de una transaccion.
BEGIN;

CREATE TEMP TABLE kompass_dolphin (
  chasis text PRIMARY KEY,
  modelo_anterior text,
  modelo_dolphin text NOT NULL
) ON COMMIT DROP;

INSERT INTO kompass_dolphin VALUES
  ('240079700018', NULL, 'MAESTRO KOMPASS 18.50'),
  ('24791253', 'MAESTRO CF 16.45', 'MAESTRO KOMPASS 16.45'),
  ('24791256', 'MAESTRO CF 14.45', 'MAESTRO KOMPASS 14.45'),
  ('24791257', 'MAESTRO CF 14.45', 'MAESTRO KOMPASS 14.45'),
  ('24791260', 'MAESTRO CF 16.50', 'MAESTRO KOMPASS 16.50'),
  ('24791261', 'MAESTRO CF 16.45', 'MAESTRO KOMPASS 16.45'),
  ('24791262', 'MAESTRO CF 18.45', 'MAESTRO KOMPASS 18.45'),
  ('24791265', 'MAESTRO CF 18.45', 'MAESTRO KOMPASS 18.45'),
  ('24791267', 'MAESTRO CF 16.50', 'MAESTRO KOMPASS 16.50'),
  ('24791273', 'MAESTRO CF 18.45', 'MAESTRO KOMPASS 18.45'),
  ('24791277', 'MAESTRO CF 16.45', 'MAESTRO KOMPASS 16.45'),
  ('24791278', 'MAESTRO CF 16.45', 'MAESTRO KOMPASS 16.45'),
  ('24791279', 'MAESTRO CF 16.45', 'MAESTRO KOMPASS 16.45'),
  ('24791295', 'MAESTRO CF 16.45', 'MAESTRO KOMPASS 16.45'),
  ('24791296', 'MAESTRO CF 16.45', 'MAESTRO KOMPASS 16.45'),
  ('24791297', 'MAESTRO CF 16.45', 'MAESTRO KOMPASS 16.45'),
  ('24791308', 'MAESTRO CF 16.50', 'MAESTRO KOMPASS 16.50'),
  ('24791316', 'MAESTRO CF 18.50', 'MAESTRO KOMPASS 18.50'),
  ('24791327', 'MAESTRO CF 18.50', 'MAESTRO KOMPASS 18.50'),
  ('24791334', 'MAESTRO CF 16.50', 'MAESTRO KOMPASS 16.50'),
  ('24791351', 'MAESTRO CF 16.45', 'MAESTRO KOMPASS 16.45'),
  ('24791354', 'MAESTRO CF 16.45', 'MAESTRO KOMPASS 16.45'),
  ('24791355', 'MAESTRO CF 18.45', 'MAESTRO KOMPASS 18.45'),
  ('24791362', 'MAESTRO CF 18.45', 'MAESTRO KOMPASS 18.45'),
  ('24791367', 'MAESTRO CF 18.45', 'MAESTRO KOMPASS 18.45'),
  ('24791368', 'MAESTRO CF 16.45', 'MAESTRO KOMPASS 16.45'),
  ('24791372', 'MAESTRO CF 18.50', 'MAESTRO KOMPASS'),
  ('24791380', 'MAESTRO CF 18.45', 'MAESTRO KOMPASS 16.45'),
  ('24791381', 'MAESTRO CF 16.45', 'MAESTRO KOMPASS 16.45'),
  ('24791382', 'MAESTRO CF 16.45', 'MAESTRO KOMPASS 16.45'),
  ('24791383', 'MAESTRO CF 18.45', 'MAESTRO KOMPASS 18.45'),
  ('24791384', 'MAESTRO CF 18.50', 'MAESTRO KOMPASS 18.50'),
  ('24791385', 'MAESTRO CF 16.45', 'MAESTRO KOMPASS 16.45'),
  ('24791402', 'MAESTRO CF 16.50', 'MAESTRO KOMPASS 16.50'),
  ('24791409', 'MAESTRO CF 18.45', 'MAESTRO KOMPASS 18.45'),
  ('24791419', 'MAESTRO CF 18.45', 'MAESTRO KOMPASS 18.45'),
  ('24791430', 'MAESTRO CF 18.45', 'MAESTRO KOMPASS 18.45'),
  ('24791440', 'MAESTRO CF 16.45', 'MAESTRO KOMPASS 16.45'),
  ('24791441', 'MAESTRO CF 18.45', 'MAESTRO KOMPASS 18.45'),
  ('24791443', 'MAESTRO CF 16.45', 'MAESTRO KOMPASS 16.45'),
  ('24791444', 'MAESTRO CF 16.50', 'MAESTRO KOMPASS 16.45'),
  ('24791476', 'MAESTRO CF 18.45', 'MAESTRO KOMPASS 18.45'),
  ('24791478', 'MAESTRO CF 18.50', 'MAESTRO KOMPASS 18.50'),
  ('24791481', 'MAESTRO CF 18.50', 'MAESTRO KOMPASS 18.50'),
  ('24791496', 'MAESTRO CF 18.45', 'MAESTRO KOMPASS 18.45');

-- Estabiliza el conjunto de fichas durante la conciliacion de coincidencias.
LOCK TABLE public.parque_maquinas IN SHARE ROW EXCLUSIVE MODE;

CREATE TEMP TABLE kompass_parque ON COMMIT DROP AS
SELECT p.id, v.modelo_dolphin
FROM kompass_dolphin v
JOIN public.parque_maquinas p ON public.normalizar_chasis_notificacion(p.serie) = v.chasis
WHERE public.maquinaria_normalizar_marca(coalesce(p.marca_nombre, p.marca::text)) = 'HORSCH'
  AND p.subgrupo = 'SEMBRADORAS'
  AND (
    public.parque_modelo_clave(p.modelo_tipo) = public.parque_modelo_clave(v.modelo_dolphin)
    OR (v.modelo_anterior IS NOT NULL
      AND public.parque_modelo_clave(p.modelo_tipo) = public.parque_modelo_clave(v.modelo_anterior))
  )
  AND NOT EXISTS (
    SELECT 1 FROM public.parque_maquinas otra
    WHERE otra.id <> p.id AND public.normalizar_chasis_notificacion(otra.serie) = v.chasis
  );

INSERT INTO public.parque_modelos_catalogo (marca, marca_nombre, subgrupo, nombre, clave_normalizada)
SELECT 'HORSCH', 'HORSCH', 'SEMBRADORAS', modelo_dolphin, public.parque_modelo_clave(modelo_dolphin)
FROM (SELECT DISTINCT modelo_dolphin FROM kompass_parque) modelos
ON CONFLICT (marca_nombre, subgrupo, clave_normalizada) DO NOTHING;

UPDATE public.parque_maquinas p
SET modelo_tipo = c.nombre, modelo_catalogo_id = c.id, actualizado_en = now()
FROM kompass_parque v
JOIN public.parque_modelos_catalogo c ON c.marca_nombre = 'HORSCH' AND c.subgrupo = 'SEMBRADORAS'
  AND c.activo AND c.clave_normalizada = public.parque_modelo_clave(v.modelo_dolphin)
WHERE p.id = v.id
  AND (p.modelo_tipo, p.modelo_catalogo_id) IS DISTINCT FROM (c.nombre, c.id);

-- Verifica que la catalogacion y sus triggers hayan conservado la identidad esperada.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM kompass_parque v
    JOIN public.parque_maquinas p ON p.id = v.id
    LEFT JOIN public.parque_modelos_catalogo c ON c.id = p.modelo_catalogo_id
      AND c.activo AND c.marca_nombre = 'HORSCH' AND c.subgrupo = 'SEMBRADORAS'
    WHERE p.modelo_tipo IS DISTINCT FROM v.modelo_dolphin
       OR c.nombre IS DISTINCT FROM v.modelo_dolphin
  ) THEN
    RAISE EXCEPTION 'El catalogo no resolvio un modelo Kompass de forma exacta. Se revierte el ajuste.';
  END IF;
END
$$;

-- Corrige solo la etiqueta derivada cuando el producto original nombra Kompass.
-- Conserva las descripciones, el chasis registrado, las cantidades y los importes originales.
WITH fuente AS (
  SELECT h.id, regexp_match(upper(h.nombre_mercaderia),
    '\mMAESTRO[[:space:]]+[KC]OMPAS+\M(?:[[:space:]]+([0-9]{1,2}[.,-][0-9]{1,2})\M)?') AS modelo
  FROM public.ventas_maquinas_historico_lineas h
  WHERE h.marca_estimada = 'HORSCH' AND h.tipo_maquina_estimado = 'SEMBRADORAS'
), normalizado AS (
  SELECT id, concat_ws(' ', 'MAESTRO KOMPASS', translate(modelo[1], ',-', '..')) AS modelo
  FROM fuente
  WHERE modelo IS NOT NULL
)
UPDATE public.ventas_maquinas_historico_lineas h
SET modelo_estimado = n.modelo
FROM normalizado n
WHERE h.id = n.id AND h.modelo_estimado IS DISTINCT FROM n.modelo;

COMMIT;
