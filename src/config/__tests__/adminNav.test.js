import { describe, it, expect } from 'vitest';
import { GENERAL_NAV, MODULE_NAV, SYSTEM_NAV, HOME_TAB, restoreNav } from '../adminNav';

describe('menu do painel', () => {
  it('não repete abas e a inicial existe', () => {
    const ids = [...GENERAL_NAV, ...Object.values(MODULE_NAV).flat(), ...SYSTEM_NAV].map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(HOME_TAB);
    expect(ids).not.toContain('dashboard');
  });
  it('mantém a aba salva que ainda existe', () => {
    expect(restoreNav({ module: 'employees', tab: 'clt_ponto' })).toEqual({ module: 'employees', tab: 'clt_ponto' });
    expect(restoreNav({ module: 'professionals', tab: 'ferias' })).toEqual({ module: 'professionals', tab: 'ferias' });
  });
  it('aba removida, de outro módulo ou inválida cai na tela inicial', () => {
    for (const saved of [{ module: 'employees', tab: 'clt_apuracao' }, { module: 'professionals', tab: 'pj_producao' }, { module: 'interns', tab: 'clt_ponto' }, { module: 'interns', tab: 'dashboard' }, { module: 'x', tab: 1 }, null]) {
      expect(restoreNav(saved).tab).toBe(HOME_TAB);
    }
  });
});
