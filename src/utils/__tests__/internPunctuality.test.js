import { describe, it, expect } from 'vitest';
import { internPunctualityOccurrences, punctualityDeduction } from '../internPunctuality';

const UNIT = 'faca-amigos-grao-para';
// Belém = UTC-3. 12:00 local = 15:00Z.
const rec = (action, date, hh, mm) => {
  const [y, m, d] = date.split('-').map(Number);
  return { action, timestamp: new Date(Date.UTC(y, m - 1, d, hh + 3, mm)).toISOString() };
};
const run = (records, extra = {}) => internPunctualityOccurrences({
  monthKey: '2026-11', records, unitId: UNIT, today: '2026-11-30', ...extra,
});

describe('internPunctualityOccurrences', () => {
  it('ignora atraso de 15 min (tolerância)', () => {
    expect(run([rec('entrada', '2026-11-04', 12, 15), rec('saida', '2026-11-04', 18, 0)])).toEqual([]);
  });
  it('conta o atraso inteiro acima de 15 min', () => {
    const r = run([rec('entrada', '2026-11-04', 12, 16), rec('saida', '2026-11-04', 18, 0)]);
    expect(r).toEqual([{ date: '2026-11-04', lateMinutes: 16, earlyMinutes: 0, windowMinutes: 360 }]);
  });
  it('conta saída antecipada acima de 15 min', () => {
    const r = run([rec('entrada', '2026-11-04', 12, 0), rec('saida', '2026-11-04', 17, 40)]);
    expect(r[0].earlyMinutes).toBe(20);
  });
  it('turno Tarde usa 18-22h e dois turnos usam 12-22h', () => {
    const t = run([rec('entrada', '2026-11-04', 18, 30), rec('saida', '2026-11-04', 22, 0)], { defaultShift: 'Tarde' });
    expect(t[0]).toMatchObject({ lateMinutes: 30, windowMinutes: 240 });
    const d = run([rec('entrada', '2026-11-04', 12, 30), rec('saida', '2026-11-04', 22, 0)],
      { shiftsByDate: { '2026-11-04': ['Manhã', 'Tarde'] } });
    expect(d[0]).toMatchObject({ lateMinutes: 30, windowMinutes: 600 });
  });
  it('ignora domingo, dia sem entrada, hoje e unidade fora de shopping', () => {
    expect(run([rec('entrada', '2026-11-01', 13, 0)])).toEqual([]); // domingo
    expect(run([rec('saida', '2026-11-04', 17, 0)])).toEqual([]);
    expect(run([rec('entrada', '2026-11-30', 13, 0)])).toEqual([]);
    expect(run([rec('entrada', '2026-11-04', 13, 0)], { unitId: 'clinica' })).toEqual([]);
  });
  it('ignora dias cobertos por ocorrência', () => {
    expect(run([rec('entrada', '2026-11-04', 13, 0)], { coveredDates: ['2026-11-04'] })).toEqual([]);
  });
});

describe('punctualityDeduction', () => {
  it('proporcional às horas do turno', () => {
    // bolsa 3000 -> diária 100; 36 min de 360 = 10% = 10
    expect(punctualityDeduction(3000, [{ lateMinutes: 36, earlyMinutes: 0, windowMinutes: 360 }])).toBeCloseTo(10);
  });
});
