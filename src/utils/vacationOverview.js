// Férias (CLT) e recesso (estágio) numa lista só. PJ não tem férias.

import { buildVacationPeriods, diffDays } from './cltCalculations';
import { getInternRhMetrics } from './helpers';

export const VACATION_SITUATION = {
  vencida: { label: 'Vencida', badge: 'bg-red-100 text-red-800', order: 0 },
  vencendo: { label: 'Vencendo', badge: 'bg-amber-100 text-amber-800', order: 1 },
  em_dia: { label: 'Em dia', badge: 'bg-emerald-100 text-emerald-800', order: 2 },
  sem_admissao: { label: 'Sem data de início', badge: 'bg-slate-200 text-slate-700', order: 3 },
};
export const EXPIRING_DAYS = 90;

const situationFor = (deadline, today) => {
  const left = diffDays(today, deadline);
  if (left < 0) return 'vencida';
  return left <= EXPIRING_DAYS ? 'vencendo' : 'em_dia';
};

// periods/schedules: o que já foi lançado no sistema. O saldo é a soma dos
// períodos completos ainda não gozados; o prazo é o do período mais antigo.
export function employeeVacationSummary(employee, { occurrences = [], periods = [], schedules = [] }, today) {
  const row = { type: 'clt', id: employee.id, name: employee.name, unitId: employee.unitId };
  if (!employee.admissionDate) return { ...row, situation: 'sem_admissao', balance: null };

  const all = buildVacationPeriods(employee, occurrences, today);
  const persisted = periods.filter((p) => p.employeeId === employee.id);
  const launched = schedules.filter((s) => s.employeeId === employee.id && s.status !== 'cancelado');
  const open = all
    .filter((p) => p.status !== 'em_aquisicao')
    .map((p) => {
      const saved = persisted.find((x) => x.acquisitionStart === p.acquisitionStart);
      if (saved?.status === 'gozado') return { ...p, remaining: 0 };
      const used = saved ? launched.filter((s) => s.periodId === saved.id).reduce((n, s) => n + (s.days || 0) + (s.abonoDays || 0), 0) : 0;
      return { ...p, remaining: Math.max(0, p.daysEntitled - used) };
    })
    .filter((p) => p.remaining > 0);

  const reference = open[0] || all[all.length - 1];
  if (!reference) return { ...row, situation: 'em_dia', balance: 0 }; // admissão futura
  const next = launched.filter((s) => s.startDate >= today).sort((a, b) => (a.startDate < b.startDate ? -1 : 1))[0];
  return {
    ...row,
    periodStart: reference.acquisitionStart,
    periodEnd: reference.acquisitionEnd,
    balance: open.reduce((n, p) => n + p.remaining, 0),
    deadline: reference.concessionEnd,
    situation: open.length ? situationFor(reference.concessionEnd, today) : 'em_dia',
    nextStart: next?.startDate || '',
    // Sem nenhum lançamento, "vencida" pode ser só falta de registro no sistema.
    noRecords: open.length > 0 && launched.length === 0,
  };
}

// Recesso do estágio: 30 dias por ano, a gozar até o fim do termo (Lei 11.788).
export function internRecessSummary(intern, today) {
  const row = { type: 'estagio', id: intern.id, name: intern.name, unitId: intern.unitId };
  if (!intern.startDate) return { ...row, situation: 'sem_admissao', balance: null };
  const balance = Math.floor(getInternRhMetrics(intern).recessBalance);
  return {
    ...row,
    periodStart: intern.startDate,
    periodEnd: intern.endDate || '',
    balance,
    deadline: intern.endDate || '',
    situation: balance > 0 && intern.endDate ? situationFor(intern.endDate, today) : 'em_dia',
    nextStart: '',
    noRecords: false,
  };
}

export const sortVacationRows = (rows) => [...rows].sort((a, b) =>
  VACATION_SITUATION[a.situation].order - VACATION_SITUATION[b.situation].order
  || String(a.deadline || '9').localeCompare(String(b.deadline || '9'))
  || a.name.localeCompare(b.name, 'pt-BR'));
