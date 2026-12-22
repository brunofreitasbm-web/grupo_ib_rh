import { describe, it, expect, vi } from 'vitest';

vi.mock('../../supabase', () => ({ supabase: {} }));
const { pendingAdmissionDocs, EMPLOYEE_ADMISSION_DOCS, PROFESSIONAL_ADMISSION_DOCS } = await import('../admissionDocs');
const { INTERNAL_RULES } = await import('../../config/internalRules');
const { planPackage } = await import('../contractPackage');

const cltKeys = EMPLOYEE_ADMISSION_DOCS.filter((d) => d.required({}, [])).map((d) => d.key);

describe('documentos de admissão', () => {
  it('CLT: falta da pessoa bloqueia; ASO e contrato são pendência do RH', () => {
    const r = pendingAdmissionDocs('clt', { person: {}, docKeys: cltKeys.filter((k) => k !== 'pis') });
    expect(r.missing).toEqual(['PIS/PASEP/NIT']);
    expect(r.rhPending).toEqual(expect.arrayContaining(['ASO Admissional', 'Contrato de Trabalho assinado']));
  });
  it('CLT: documento de dependente só é exigido de quem tem dependente', () => {
    expect(pendingAdmissionDocs('clt', { person: {}, docKeys: cltKeys }).missing).toEqual([]);
    expect(pendingAdmissionDocs('clt', { person: {}, dependents: [{ birthdate: '2000-01-01' }], docKeys: cltKeys }).missing).toHaveLength(1);
  });
  it('pacote assinado resolve contratos e termos, mas não o ASO nem o seguro', () => {
    expect(pendingAdmissionDocs('clt', { person: {}, docKeys: cltKeys, packageSigned: true }).rhPending).toEqual(['ASO Admissional']);
    expect(pendingAdmissionDocs('estagio', { docKeys: ['documentos', 'matricula'], packageSigned: true })).toEqual({ missing: [], rhPending: ['Apólice de Seguro'] });
  });
  it('estágio exige RG/CPF e matrícula', () => {
    expect(pendingAdmissionDocs('estagio', { docKeys: ['tce'] }).missing).toEqual(['RG e CPF', 'Comprovante de Matrícula']);
  });
  it('PJ aceita o documento anexado pelo RH com a chave antiga', () => {
    const keys = PROFESSIONAL_ADMISSION_DOCS.map((d) => d.key).filter((k) => k !== 'cartao_cnpj');
    expect(pendingAdmissionDocs('pj', { docKeys: keys }).missing).toEqual(['Cartão CNPJ']);
    expect(pendingAdmissionDocs('pj', { docKeys: [...keys, 'cnpj'] }).missing).toEqual([]);
  });
});

describe('rascunho das regras', () => {
  it.each(['clt', 'estagio', 'pj'])('%s: só entra no PDF depois de aprovado', (type) => {
    const has = () => planPackage(type, {}).some((d) => d.key === 'regras_normas');
    expect(INTERNAL_RULES[type].aprovado).toBe(false);
    expect(has()).toBe(false);
    INTERNAL_RULES[type].aprovado = true;
    expect(has()).toBe(true);
    INTERNAL_RULES[type].aprovado = false;
  });
  it('texto de PJ não usa linguagem de subordinação', () => {
    expect(JSON.stringify(INTERNAL_RULES.pj)).not.toMatch(/jornada|falta|advert|uniforme|supervisor|funcion|empregad|ponto/i);
  });
});
