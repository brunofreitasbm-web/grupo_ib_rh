import { describe, it, expect } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  planPackage, selectedDocs, getMissingPackageFields, getPackageWarnings, signatoriesFor, isMinor,
  computeSnapshotHash, formatVerificationCode, stableStringify, buildCoverHtml, buildSignaturePageHtml,
  mergeAndStampPdfs, detectDigitalSignature, isPdfBytes, toWinAnsi, resolvePackageStatus,
} from '../contractPackage';
import { getEmployeeDocumentHtml } from '../cltDocuments';

const employee = {
  id: 'e1', name: 'João da Silva', cpf: '111.222.333-44', admissionDate: '2026-01-05', jobTitle: 'Recepcionista',
  baseSalary: 2000, weeklyHours: 44, contractType: 'experiencia', hoursBank: false, vtOpted: true,
};

async function blankPdf(pages) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) doc.addPage([595, 842]);
  return doc.save();
}

describe('planPackage (CLT)', () => {
  it('inclui contrato de experiência, VT, sigilo e regulamento como obrigatórios', () => {
    const plan = planPackage('clt', employee);
    const keys = selectedDocs(plan).map((d) => d.key);
    expect(keys[0]).toBe('contrato_experiencia');
    expect(keys).not.toContain('contrato_indeterminado');
    for (const k of ['ficha_registro', 'opcao_vt', 'termo_confidencialidade', 'termo_regulamento_interno', 'declaracao_dependentes_ir']) {
      expect(keys).toContain(k);
      expect(plan.find((d) => d.key === k).required).toBe(true);
    }
  });

  it('não deixa desmarcar obrigatório, mas permite desmarcar opcional', () => {
    const plan = planPackage('clt', employee, { opcao_vt: false, autorizacao_uso_imagem: false });
    expect(plan.find((d) => d.key === 'opcao_vt').selected).toBe(true);
    expect(plan.find((d) => d.key === 'autorizacao_uso_imagem').selected).toBe(false);
  });

  it('banco de horas só entra quando o funcionário tem banco de horas', () => {
    expect(selectedDocs(planPackage('clt', employee)).some((d) => d.key === 'acordo_banco_horas')).toBe(false);
    expect(selectedDocs(planPackage('clt', { ...employee, hoursBank: true })).some((d) => d.key === 'acordo_banco_horas')).toBe(true);
  });

  it('recusa da biometria tira o termo de consentimento do pacote', () => {
    const plan = planPackage('clt', employee, {}, { biometricConsent: 'nao_autoriza' });
    expect(plan.find((d) => d.key === 'termo_biometria_lgpd').selected).toBe(false);
  });

  it('contrato indeterminado quando o tipo é indeterminado; sem contrato e com aviso para tipos sem modelo', () => {
    expect(selectedDocs(planPackage('clt', { ...employee, contractType: 'indeterminado' }))[0].key).toBe('contrato_indeterminado');
    const inter = { ...employee, contractType: 'intermitente' };
    expect(selectedDocs(planPackage('clt', inter)).some((d) => d.key.startsWith('contrato_'))).toBe(false);
    expect(getPackageWarnings('clt', inter).length).toBe(1);
  });

  it('PJ nunca recebe documentos típicos de CLT', () => {
    const keys = planPackage('pj', {}).map((d) => d.key);
    expect(keys).toEqual(['contrato']);
  });
});

describe('pendências e signatários', () => {
  it('lista campos faltantes do CLT', () => {
    expect(getMissingPackageFields('clt', { ...employee, baseSalary: '' })).toEqual(['Salário base']);
    expect(getMissingPackageFields('clt', employee)).toEqual([]);
  });

  it('estágio tem estagiário, concedente, supervisor e instituição; menor inclui responsável', () => {
    const intern = { name: 'Ana', institution: 'UFPA', supervisorName: 'Maria', birthdate: '2000-01-01' };
    const roles = signatoriesFor('estagio', intern, { razaoSocial: 'Empresa SA' }).map((s) => s.role);
    expect(roles).toHaveLength(4);
    expect(roles.join()).toContain('Instituição de Ensino');
    const minor = { ...intern, birthdate: `${new Date().getFullYear() - 16}-01-01` };
    expect(isMinor(minor.birthdate)).toBe(true);
    expect(signatoriesFor('estagio', minor, {}).some((s) => s.role.includes('Responsável legal'))).toBe(true);
  });
});

describe('foto dos dados', () => {
  it('hash é estável à ordem das chaves e muda quando o cadastro muda', async () => {
    expect(stableStringify({ b: 1, a: 2 })).toBe(stableStringify({ a: 2, b: 1 }));
    const base = { type: 'clt', person: employee, docKeys: ['a'], options: {} };
    const h1 = await computeSnapshotHash(base);
    const h2 = await computeSnapshotHash({ ...base, person: { ...employee, photo: 'x', updatedAt: 'y' } });
    const h3 = await computeSnapshotHash({ ...base, person: { ...employee, baseSalary: 2500 } });
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(formatVerificationCode(h1)).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
  });

  it('status desatualizado só quando o hash diverge de um pacote gerado', () => {
    expect(resolvePackageStatus(null)).toBe('sem_pacote');
    expect(resolvePackageStatus({ status: 'gerado', snapshotHash: 'a' }, 'a')).toBe('gerado');
    expect(resolvePackageStatus({ status: 'gerado', snapshotHash: 'a' }, 'b')).toBe('desatualizado');
    expect(resolvePackageStatus({ status: 'assinado', snapshotHash: 'a' }, 'b')).toBe('assinado');
  });
});

describe('HTML de capa e assinatura', () => {
  it('capa lista documentos com página inicial e escapa dados', () => {
    const html = buildCoverHtml({ title: 'Pacote', person: { name: '<b>X</b>', cpf: '1' }, unitName: 'U', code: 'AAAA', entries: [{ label: 'Contrato', startPage: 2 }] });
    expect(html).toContain('Contrato');
    expect(html).toContain('&lt;b&gt;X&lt;/b&gt;');
    expect(html).toContain('gov.br');
  });

  it('página de assinatura registra consentimentos destacados e total de páginas', () => {
    const html = buildSignaturePageHtml({
      docs: [{ label: 'Contrato' }], signatories: [{ role: 'Empregado(a)', name: 'João' }],
      consents: [{ label: 'Uso de imagem e voz', value: 'nao_autoriza' }], code: 'AAAA', totalPages: 12,
    });
    expect(html).toContain('12 página(s)');
    expect(html).toContain('(X) NÃO AUTORIZO');
    expect(html).toContain('Lei nº 14.063/2020');
  });
});

describe('modelos CLT novos', () => {
  const ctx = { employee: { ...employee, healthPlan: true }, unit: {}, branding: {}, dependents: [], extra: {} };
  it('blocos de assinatura marcados para remoção no pacote', () => {
    expect(getEmployeeDocumentHtml('termo_confidencialidade', ctx)).toContain('class="sig-block"');
  });
  it('uso de imagem marca a escolha e desconto lista itens do cadastro', () => {
    expect(getEmployeeDocumentHtml('autorizacao_uso_imagem', { ...ctx, extra: { imageConsent: 'autoriza' } })).toContain('(X) AUTORIZO');
    const desconto = getEmployeeDocumentHtml('autorizacao_desconto', ctx);
    expect(desconto).toContain('Vale-transporte');
    expect(desconto).toContain('Plano de saúde');
    expect(desconto).not.toContain('Vale-refeição');
    expect(getEmployeeDocumentHtml('termo_regulamento_interno', ctx)).toContain('Regulamento Interno');
  });
});

describe('PDF único', () => {
  it('junta as partes e carimba o rodapé em todas as páginas', async () => {
    const out = await mergeAndStampPdfs([await blankPdf(1), await blankPdf(3), await blankPdf(1)], { name: 'João Ñandú Łukasz', cpf: '1', code: 'AAAA-BBBB' });
    expect(isPdfBytes(out)).toBe(true);
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(5);
    expect(detectDigitalSignature(out)).toBe(false);
  });

  it('converte caracteres fora do WinAnsi', () => {
    expect(toWinAnsi('Łukasz Ñandú')).toBe('?ukasz Ñandú');
    expect(toWinAnsi('ção · é')).toBe('ção · é');
  });

  it('detecta PDF com dicionário de assinatura', () => {
    const fake = new TextEncoder().encode('%PDF-1.7\n1 0 obj << /Type /Sig /ByteRange [0 10 20 30] >>');
    expect(detectDigitalSignature(fake)).toBe(true);
  });
});
