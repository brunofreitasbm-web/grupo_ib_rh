import { describe, it, expect, vi } from 'vitest';

vi.mock('../../supabase', () => ({ supabase: {} }));
const { normalizeEmployee, normalizeIntern, normalizeProfessional, filterRoster, whatsappUrl } = await import('../teamRoster');
const { birthdaysOfMonth } = await import('../birthdays');
const { employeeVacationSummary, internRecessSummary, sortVacationRows } = await import('../vacationOverview');
const { calculateInternPayroll } = await import('../internPayroll');

const T = '2026-12-22';

describe('lista única da equipe', () => {
  const clt = normalizeEmployee({ id: '1', unit_id: 'a', name: 'Ágata', job_title: 'Monitora', department: 'Recreação', admission_date: '2025-01-10', status: 'ativo', contract_type: 'indeterminado', phone: '(91) 98888-7777' }, T);
  const est = normalizeIntern({ id: '1', unit_id: 'b', name: 'Beto', course: 'Pedagogia', start_date: '2026-02-01', end_date: '2026-06-30', active: true }, T);
  const pj = normalizeProfessional({ id: '2', unit_id: 'a', name: 'Caio', profession: 'Psicólogo', contract_start: '2026-03-01', active: true, registration_status: 'pending_validation' }, T);

  it('junta vínculos com a mesma forma, sem colidir ids iguais', () => {
    expect(clt).toMatchObject({ key: 'clt:1', type: 'clt', admission: '2025-01-10', role: 'Monitora', department: 'Recreação', status: 'ativo', active: true });
    expect(est).toMatchObject({ key: 'estagio:1', admission: '2026-02-01', role: 'Pedagogia', status: 'contrato_vencido' });
    expect(pj).toMatchObject({ key: 'pj:2', status: 'a_validar', active: false });
  });
  it('desligado vence cadastro pendente; experiência só até o fim do prazo', () => {
    expect(normalizeEmployee({ id: 'x', status: 'desligado', registration_status: 'pending_validation' }, T).status).toBe('inativo');
    expect(normalizeEmployee({ id: 'x', status: 'ativo', contract_type: 'experiencia', experience_first_end: '2027-01-05' }, T).status).toBe('experiencia');
    expect(normalizeEmployee({ id: 'x', status: 'ativo', contract_type: 'experiencia', experience_first_end: '2026-11-01' }, T).status).toBe('ativo');
  });
  it('filtra por unidade, vínculo, status e busca sem acento', () => {
    const all = [clt, est, pj, { ...clt, key: 'clt:9', status: 'inativo' }];
    expect(filterRoster(all, {}).map((p) => p.key)).toEqual(['clt:1', 'estagio:1', 'pj:2']);
    expect(filterRoster(all, { status: 'todos' })).toHaveLength(4);
    expect(filterRoster(all, { unit: 'a', type: 'pj' }).map((p) => p.key)).toEqual(['pj:2']);
    expect(filterRoster(all, { search: 'agata' }).map((p) => p.key)).toEqual(['clt:1']);
    expect(filterRoster(all, { search: 'psicologo' }).map((p) => p.key)).toEqual(['pj:2']);
  });
  it('só monta WhatsApp com DDD', () => {
    expect(whatsappUrl('(91) 98888-7777')).toBe('https://wa.me/5591988887777');
    expect(whatsappUrl('+55 91 3222-1111')).toBe('https://wa.me/559132221111');
    expect(whatsappUrl('98888-7777')).toBeNull();
    expect(whatsappUrl('')).toBeNull();
  });
  it('aniversariantes: mês certo no dia 1º, em ordem, sem inativos', () => {
    const p = (name, birthdate, active = true) => ({ name, birthdate, active });
    const list = birthdaysOfMonth([p('B', '1990-12-25'), p('A', '2000-12-01'), p('C', '1990-11-30'), p('D', '1990-12-05', false), p('E', '')], 11);
    expect(list.map((x) => [x.name, x.birthDay])).toEqual([['A', 1], ['B', 25]]);
  });
});

describe('férias e recesso', () => {
  const emp = { id: 'e', name: 'E', unitId: 'a', admissionDate: '2025-02-10' };
  it('período completo vira saldo com prazo de um ano', () => {
    const r = employeeVacationSummary(emp, {}, T);
    expect(r).toMatchObject({ balance: 30, situation: 'vencendo', noRecords: true });
    expect(employeeVacationSummary(emp, {}, '2026-06-01')).toMatchObject({ balance: 30, situation: 'em_dia', deadline: r.deadline });
    expect(employeeVacationSummary(emp, {}, '2027-01-15').situation).toBe('vencendo');
    expect(employeeVacationSummary(emp, {}, '2027-03-15').situation).toBe('vencida');
  });
  it('desconta o que foi programado e o abono, e ignora cancelado', () => {
    const start = employeeVacationSummary(emp, {}, T).periodStart;
    const periods = [{ id: 'p', employeeId: 'e', acquisitionStart: start, status: 'adquirido' }];
    const sch = (days, extra = {}) => ({ employeeId: 'e', periodId: 'p', days, abonoDays: 0, startDate: '2027-01-05', status: 'planejado', ...extra });
    expect(employeeVacationSummary(emp, { periods, schedules: [sch(14), sch(10, { status: 'cancelado' })] }, T)).toMatchObject({ balance: 16, nextStart: '2027-01-05', noRecords: false });
    expect(employeeVacationSummary(emp, { periods, schedules: [sch(20, { abonoDays: 10 })] }, T)).toMatchObject({ balance: 0, situation: 'em_dia' });
  });
  it('primeiro ano ainda não tem saldo; sem admissão é sinalizado', () => {
    expect(employeeVacationSummary({ ...emp, admissionDate: '2026-08-01' }, {}, T)).toMatchObject({ balance: 0, situation: 'em_dia' });
    expect(employeeVacationSummary({ ...emp, admissionDate: '' }, {}, T).situation).toBe('sem_admissao');
  });
  it('recesso do estágio vence no fim do termo, e a lista põe o urgente primeiro', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(`${T}T12:00:00Z`));
    const intern = internRecessSummary({ id: 'i', name: 'I', unitId: 'b', startDate: '2026-02-01', endDate: '2027-01-31', recessDaysTaken: 5 }, T);
    vi.useRealTimers();
    expect(intern).toMatchObject({ type: 'estagio', situation: 'vencendo', deadline: '2027-01-31', balance: 21 });
    expect(sortVacationRows([employeeVacationSummary(emp, {}, T), intern]).map((r) => r.type)).toEqual(['estagio', 'clt']);
  });
});

describe('folha de estagiários extraída do Financeiro', () => {
  const intern = { id: 'i', name: 'I', unitId: 'a', allowance: 900, shift: 'Manhã', startDate: '2026-01-01', endDate: '2026-12-31' };
  const rec = (day, action, hour) => ({ internId: 'i', action, timestamp: `2026-11-${day}T${hour}:00:00-03:00`, daysAway: 0 });
  it('desconta 1/30 por dia escalado sem ponto e abona atestado', () => {
    const data = {
      interns: [intern, { ...intern, id: 'fora', startDate: '2026-12-01' }],
      records: [rec('03', 'entrada', '08'), rec('03', 'saida', '14'), { internId: 'i', action: 'justificativa', timestamp: '2026-11-04T09:00:00-03:00', justification: 'atestado médico', daysAway: 1 }],
      scheduleByIntern: { i: ['2026-11-03', '2026-11-04', '2026-11-05'] },
    };
    const rows = calculateInternPayroll(data, '2026-11', 'all');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ medicalDays: 1, autoAbsences: ['2026-11-05'], deductibleDays: 1, dailyValue: 30, deductionValue: 30 });
    expect(rows[0].finalPayment).toBe(870 - rows[0].lateDeductionValue);
    expect(calculateInternPayroll(data, '2026-11', 'b')).toEqual([]);
  });
});
