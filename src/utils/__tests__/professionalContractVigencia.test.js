import { describe, it, expect } from 'vitest';
import { checkContractVigencia, getProfessionalContractHtml, todayLocalIso } from '../professionalContract';

describe('checkContractVigencia', () => {
  const today = '2026-12-17';

  it('exige data preenchida e válida', () => {
    expect(checkContractVigencia('', today).ok).toBe(false);
    expect(checkContractVigencia('17/12/2026', today).ok).toBe(false);
    expect(checkContractVigencia('2026-02-31', today).ok).toBe(false);
  });

  it('aceita hoje sem aviso', () => {
    expect(checkContractVigencia('2026-12-17', today)).toEqual({ ok: true, warning: null, error: null });
  });

  it('aceita retroativa e futura, apenas avisando', () => {
    const past = checkContractVigencia('2026-12-01', today);
    const future = checkContractVigencia('2027-01-05', today);
    expect(past.ok).toBe(true);
    expect(past.warning).toMatch(/retroativo/);
    expect(future.ok).toBe(true);
    expect(future.warning).toMatch(/futura/);
  });
});

describe('todayLocalIso', () => {
  it('usa o dia local, não UTC', () => {
    expect(todayLocalIso(new Date(2026, 11, 17, 23, 30))).toBe('2026-12-17');
  });
});

describe('vigência no contrato emitido', () => {
  it('imprime a data escolhida na Cláusula 6ª', () => {
    const html = getProfessionalContractHtml({ contractStart: '2027-01-05', razaoSocial: 'X LTDA' }, {}, {});
    expect(html).toContain('05/01/2027');
  });
});
