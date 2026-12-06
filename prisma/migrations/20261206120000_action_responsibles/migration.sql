-- AlterTable
ALTER TABLE "action" ADD COLUMN     "responsibles" TEXT[] DEFAULT ARRAY[]::TEXT[],
ALTER COLUMN "responsible" SET DEFAULT '';

-- AlterTable
ALTER TABLE "action_step" ADD COLUMN     "responsibles" TEXT[] DEFAULT ARRAY[]::TEXT[],
ALTER COLUMN "responsible" SET DEFAULT '';

-- Backfill (manual): converte o texto atual em lista, dividindo em "," e ";"
-- (mesma regra do parser de compatibilidade da aplicação), com trim e sem
-- partes vazias, na ordem original. Texto vazio vira lista vazia.
-- Na etapa, lista vazia continua significando "os responsáveis da ação".
-- "responsible" é mantido (legado) para compatibilidade com o código antigo.
UPDATE "action"
SET "responsibles" = COALESCE(ARRAY(
  SELECT btrim(p.part)
  FROM unnest(regexp_split_to_array("responsible", '[,;]')) WITH ORDINALITY AS p(part, ord)
  WHERE btrim(p.part) <> ''
  ORDER BY p.ord
), '{}'::TEXT[]);

UPDATE "action_step"
SET "responsibles" = COALESCE(ARRAY(
  SELECT btrim(p.part)
  FROM unnest(regexp_split_to_array("responsible", '[,;]')) WITH ORDINALITY AS p(part, ord)
  WHERE btrim(p.part) <> ''
  ORDER BY p.ord
), '{}'::TEXT[]);
