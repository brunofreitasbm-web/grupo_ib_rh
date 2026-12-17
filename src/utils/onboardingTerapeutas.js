// Regras de prazo do onboarding de terapeutas dos Playgrounds (Deliberação 3).
// Aceitou os requisitos -> deve ser contratado em até 1 semana. Sem I/O: o
// componente chama estas funções e o teste cobre as bordas.

export const HIRE_DEADLINE_DAYS = 7;
// Faltando este número de dias (ou menos) o prazo passa a "próximo do vencimento".
export const HIRE_WARN_DAYS = 2;

const DAY_MS = 86400000;

export const computeHireDueAt = (acceptedAt) => {
  const base = new Date(acceptedAt);
  if (Number.isNaN(base.getTime())) return null;
  return new Date(base.getTime() + HIRE_DEADLINE_DAYS * DAY_MS).toISOString();
};

// state: 'em_requisitos' | 'ok' | 'proximo' | 'vencido' | 'contratado' | 'cancelado'
export const getHireDeadlineState = (onboarding, now = new Date()) => {
  const o = onboarding || {};
  if (o.status === 'cancelado') return { state: 'cancelado', daysLeft: null };
  if (o.status === 'contratado') return { state: 'contratado', daysLeft: null };
  if (o.status !== 'aceito') return { state: 'em_requisitos', daysLeft: null };
  const due = new Date(o.hireDueAt || computeHireDueAt(o.acceptedAt) || NaN);
  if (Number.isNaN(due.getTime())) return { state: 'ok', daysLeft: null };
  const msLeft = due.getTime() - new Date(now).getTime();
  if (msLeft < 0) return { state: 'vencido', daysLeft: Math.floor(msLeft / DAY_MS) };
  const daysLeft = Math.ceil(msLeft / DAY_MS);
  return { state: daysLeft <= HIRE_WARN_DAYS ? 'proximo' : 'ok', daysLeft };
};

// Mesma forma dos alertas de professionalAlerts.js, para entrar no painel PJ.
export const buildOnboardingAlerts = (onboardings = [], now = new Date()) => {
  const alerts = [];
  for (const o of onboardings) {
    const { state, daysLeft } = getHireDeadlineState(o, now);
    if (state === 'vencido') {
      alerts.push({ level: 'critico', kind: 'onboarding_vencido', professionalId: o.id, message: `Contratação de ${o.candidateName} está atrasada: o prazo de ${HIRE_DEADLINE_DAYS} dias após o aceite venceu.`, dueDate: o.hireDueAt || null });
    } else if (state === 'proximo') {
      alerts.push({ level: 'atencao', kind: 'onboarding_vencendo', professionalId: o.id, message: `Contratar ${o.candidateName} em ${daysLeft} dia(s): prazo de ${HIRE_DEADLINE_DAYS} dias após o aceite.`, dueDate: o.hireDueAt || null });
    } else if (state === 'ok') {
      alerts.push({ level: 'info', kind: 'onboarding_aceito', professionalId: o.id, message: `${o.candidateName} aceitou os requisitos e aguarda contratação (${daysLeft} dias restantes).`, dueDate: o.hireDueAt || null });
    }
  }
  return alerts;
};

export const mapOnboardingFromDb = (r) => ({
  id: r.id,
  workspaceId: r.workspace_id,
  unitId: r.unit_id,
  candidateName: r.candidate_name,
  candidateEmail: r.candidate_email || '',
  candidatePhone: r.candidate_phone || '',
  professionalId: r.professional_id || null,
  status: r.status,
  requirementsSnapshot: Array.isArray(r.requirements_snapshot) ? r.requirements_snapshot : [],
  requirementsPresentedAt: r.requirements_presented_at || null,
  acceptedAt: r.accepted_at || null,
  hireDueAt: r.hire_due_at || null,
  hiredAt: r.hired_at || null,
  cancelledAt: r.cancelled_at || null,
  createdAt: r.created_at || null,
});

export const ONBOARDING_SELECT_FIELDS = 'id, workspace_id, unit_id, candidate_name, candidate_email, candidate_phone, professional_id, status, requirements_snapshot, requirements_presented_at, accepted_at, hire_due_at, hired_at, cancelled_at, created_at';
