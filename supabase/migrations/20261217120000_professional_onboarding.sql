-- =========================================================================
-- ONBOARDING DE TERAPEUTAS DOS PLAYGROUNDS (Deliberação 3, 17/12/2026)
-- Requisitos apresentados -> aceite -> contratação em até 7 dias.
-- NÃO APLICAR EM PRODUÇÃO sem aprovação do Bruno. Só cria tabelas novas;
-- não altera nenhum registro existente.
-- =========================================================================

-- Lista de requisitos editável pela equipe (não fica travada no código).
CREATE TABLE IF NOT EXISTS public.onboarding_requirements (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id text NOT NULL,
  label        text NOT NULL CHECK (length(btrim(label)) > 0),
  sort_order   integer NOT NULL DEFAULT 0,
  active       boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_onboarding_requirements_workspace
  ON public.onboarding_requirements (workspace_id, sort_order);

-- Um onboarding por candidato a terapeuta. Os requisitos apresentados ficam
-- copiados em requirements_snapshot: editar a lista depois não muda o histórico.
CREATE TABLE IF NOT EXISTS public.professional_onboardings (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id              text NOT NULL,
  unit_id                   text NOT NULL REFERENCES public.units(id),
  candidate_name            text NOT NULL CHECK (length(btrim(candidate_name)) > 0),
  candidate_email           text,
  candidate_phone           text,
  professional_id           uuid REFERENCES public.professionals(id) ON DELETE SET NULL,
  status                    text NOT NULL DEFAULT 'requisitos_apresentados'
                            CHECK (status IN ('requisitos_apresentados', 'aceito', 'contratado', 'cancelado')),
  requirements_snapshot     jsonb NOT NULL DEFAULT '[]'::jsonb,
  requirements_presented_at timestamptz NOT NULL DEFAULT now(),
  accepted_at               timestamptz,
  hire_due_at               timestamptz,   -- accepted_at + 7 dias (definido pelo app no aceite)
  hired_at                  timestamptz,
  cancelled_at              timestamptz,
  created_by                uuid DEFAULT auth.uid(),
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  CHECK (status NOT IN ('aceito', 'contratado') OR accepted_at IS NOT NULL),
  CHECK (status <> 'contratado' OR hired_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_professional_onboardings_unit
  ON public.professional_onboardings (unit_id, status);
CREATE INDEX IF NOT EXISTS idx_professional_onboardings_due
  ON public.professional_onboardings (hire_due_at) WHERE status = 'aceito';

ALTER TABLE public.onboarding_requirements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.professional_onboardings ENABLE ROW LEVEL SECURITY;

-- Requisitos: leitura por quem tem acesso ao workspace; escrita só de supervisor
-- de alguma unidade do mesmo workspace.
DROP POLICY IF EXISTS onboarding_requirements_select ON public.onboarding_requirements;
CREATE POLICY onboarding_requirements_select ON public.onboarding_requirements
  FOR SELECT TO authenticated
  USING (public.jwt_has_workspace_access(workspace_id));

DROP POLICY IF EXISTS onboarding_requirements_write ON public.onboarding_requirements;
CREATE POLICY onboarding_requirements_write ON public.onboarding_requirements
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.units u
                 WHERE u.workspace_id = onboarding_requirements.workspace_id
                   AND public.jwt_is_supervisor_for_unit(u.id)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.units u
                      WHERE u.workspace_id = onboarding_requirements.workspace_id
                        AND public.jwt_is_supervisor_for_unit(u.id)));

-- Onboardings: somente supervisor da unidade (mesmo padrão de professionals).
DROP POLICY IF EXISTS professional_onboardings_supervisor ON public.professional_onboardings;
CREATE POLICY professional_onboardings_supervisor ON public.professional_onboardings
  FOR ALL TO authenticated
  USING (public.jwt_has_workspace_access(workspace_id) AND public.jwt_is_supervisor_for_unit(unit_id))
  WITH CHECK (public.jwt_has_workspace_access(workspace_id) AND public.jwt_is_supervisor_for_unit(unit_id));

-- Mantém updated_at em dia.
CREATE OR REPLACE FUNCTION public.professional_onboardings_touch() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_professional_onboardings_touch ON public.professional_onboardings;
CREATE TRIGGER trg_professional_onboardings_touch
  BEFORE UPDATE ON public.professional_onboardings
  FOR EACH ROW EXECUTE FUNCTION public.professional_onboardings_touch();

-- Realtime (mesmo padrão das demais tabelas PJ).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'professional_onboardings') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.professional_onboardings;
  END IF;
END $$;
