import { describe, it, expect } from 'vitest';
import { computeHireDueAt, getHireDeadlineState, buildOnboardingAlerts, HIRE_DEADLINE_DAYS } from '../onboardingTerapeutas';

const accepted = '2026-12-10T12:00:00.000Z';

describe('computeHireDueAt', () => {
  it('soma 7 dias ao aceite', () => {
    expect(computeHireDueAt(accepted)).toBe('2026-12-17T12:00:00.000Z');
    expect(HIRE_DEADLINE_DAYS).toBe(7);
  });
  it('devolve null para data inválida', () => {
    expect(computeHireDueAt('x')).toBeNull();
  });
});

describe('getHireDeadlineState', () => {
  const o = { status: 'aceito', acceptedAt: accepted, hireDueAt: computeHireDueAt(accepted) };
  it('ok com folga', () => {
    expect(getHireDeadlineState(o, new Date('2026-12-11T12:00:00Z'))).toEqual({ state: 'ok', daysLeft: 6 });
  });
  it('próximo do vencimento a 2 dias ou menos', () => {
    expect(getHireDeadlineState(o, new Date('2026-12-15T12:00:00Z')).state).toBe('proximo');
    expect(getHireDeadlineState(o, new Date('2026-12-17T11:00:00Z')).state).toBe('proximo');
  });
  it('vencido depois do prazo', () => {
    expect(getHireDeadlineState(o, new Date('2026-12-17T12:00:01Z')).state).toBe('vencido');
  });
  it('estados sem prazo', () => {
    expect(getHireDeadlineState({ status: 'requisitos_apresentados' }).state).toBe('em_requisitos');
    expect(getHireDeadlineState({ status: 'contratado' }).state).toBe('contratado');
    expect(getHireDeadlineState({ status: 'cancelado' }).state).toBe('cancelado');
  });
});

describe('buildOnboardingAlerts', () => {
  it('gera alerta só para aceitos, com o nível certo', () => {
    const list = [
      { id: 'a', candidateName: 'Ana', status: 'aceito', acceptedAt: accepted, hireDueAt: computeHireDueAt(accepted) },
      { id: 'b', candidateName: 'Bia', status: 'requisitos_apresentados' },
      { id: 'c', candidateName: 'Caio', status: 'contratado' },
    ];
    expect(buildOnboardingAlerts(list, new Date('2026-12-18T00:00:00Z')).map((a) => a.level)).toEqual(['critico']);
    expect(buildOnboardingAlerts(list, new Date('2026-12-16T00:00:00Z')).map((a) => a.level)).toEqual(['atencao']);
    expect(buildOnboardingAlerts(list, new Date('2026-12-10T13:00:00Z')).map((a) => a.level)).toEqual(['info']);
  });
});
