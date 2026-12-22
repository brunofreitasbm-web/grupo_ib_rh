-- Níveis de adaptação (Dashboard): organização, comportamento, uniforme, cursos
-- e horários em verde/amarelo/vermelho, com histórico por data.
--
-- Cada avaliação é uma linha nova; corrigir = avaliar de novo ou apagar. Só o
-- supervisor da unidade lê, cria e apaga. A avaliação some junto com o cadastro.

CREATE TABLE IF NOT EXISTS public.adaptation_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid REFERENCES public.employees(id) ON DELETE CASCADE,
  intern_id uuid REFERENCES public.interns(id) ON DELETE CASCADE,
  professional_id uuid REFERENCES public.professionals(id) ON DELETE CASCADE,
  unit_id text NOT NULL REFERENCES public.units(id),
  review_date date NOT NULL DEFAULT (now() AT TIME ZONE 'America/Belem')::date,
  organizacao text CHECK (organizacao IN ('verde', 'amarelo', 'vermelho')),
  comportamento text CHECK (comportamento IN ('verde', 'amarelo', 'vermelho')),
  uniforme text CHECK (uniforme IN ('verde', 'amarelo', 'vermelho')),
  cursos text CHECK (cursos IN ('verde', 'amarelo', 'vermelho')),
  horarios text CHECK (horarios IN ('verde', 'amarelo', 'vermelho')),
  note text CHECK (length(note) <= 2000),
  author_name text CHECK (length(author_name) <= 200),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT adaptation_reviews_one_person CHECK (num_nonnulls(employee_id, intern_id, professional_id) = 1),
  CONSTRAINT adaptation_reviews_some_level CHECK (num_nonnulls(organizacao, comportamento, uniforme, cursos, horarios) > 0)
);

CREATE INDEX IF NOT EXISTS adaptation_reviews_employee_idx ON public.adaptation_reviews (employee_id, review_date DESC);
CREATE INDEX IF NOT EXISTS adaptation_reviews_intern_idx ON public.adaptation_reviews (intern_id, review_date DESC);
CREATE INDEX IF NOT EXISTS adaptation_reviews_professional_idx ON public.adaptation_reviews (professional_id, review_date DESC);

ALTER TABLE public.adaptation_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.adaptation_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.adaptation_reviews TO authenticated;

DROP POLICY IF EXISTS "adaptacao: leitura (supervisor)" ON public.adaptation_reviews;
CREATE POLICY "adaptacao: leitura (supervisor)" ON public.adaptation_reviews
  FOR SELECT TO authenticated USING (public.jwt_is_supervisor_for_unit(unit_id));

DROP POLICY IF EXISTS "adaptacao: inclusao (supervisor)" ON public.adaptation_reviews;
CREATE POLICY "adaptacao: inclusao (supervisor)" ON public.adaptation_reviews
  FOR INSERT TO authenticated WITH CHECK (
    public.jwt_is_supervisor_for_unit(unit_id)
    AND created_by = auth.uid()
    -- A pessoa precisa ser mesmo desta unidade.
    AND (employee_id IS NULL OR EXISTS (SELECT 1 FROM public.employees e WHERE e.id = employee_id AND e.unit_id = adaptation_reviews.unit_id))
    AND (intern_id IS NULL OR EXISTS (SELECT 1 FROM public.interns i WHERE i.id = intern_id AND i.unit_id = adaptation_reviews.unit_id))
    AND (professional_id IS NULL OR EXISTS (SELECT 1 FROM public.professionals p WHERE p.id = professional_id AND p.unit_id = adaptation_reviews.unit_id))
  );

DROP POLICY IF EXISTS "adaptacao: exclusao (supervisor)" ON public.adaptation_reviews;
CREATE POLICY "adaptacao: exclusao (supervisor)" ON public.adaptation_reviews
  FOR DELETE TO authenticated USING (public.jwt_is_supervisor_for_unit(unit_id));
