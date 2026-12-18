import { describe, it, expect } from 'vitest';
import {
  TERMINATION_MODALITIES, getMissingTerminationFields, getProfessionalTerminationHtml, addDays,
} from '../professionalTermination';

const prof = {
  name: 'Ana', cnpj: '12.345.678/0001-90', razaoSocial: 'Ana Ltda', profession: 'Psicóloga',
  councilType: 'CRP', councilNumber: '123', repName: 'Ana Silva', repCpf: '111.222.333-44',
  shiftValue: '200', contractStart: '2025-01-10', noticeDays: 30,
};
const unit = { razaoSocial: 'Empresa SA', cnpj: '00.000.000/0001-00' };

describe('professionalTermination', () => {
  it('gera título e base legal por modalidade', () => {
    for (const key of Object.keys(TERMINATION_MODALITIES)) {
      const html = getProfessionalTerminationHtml(prof, unit, {}, {
        modality: key, terminationDate: '2026-02-01', noticeDate: '2026-01-02', initiator: 'contratante', reason: 'Quebra de sigilo',
      });
      expect(html).toContain(TERMINATION_MODALITIES[key].title);
      expect(html).toContain(TERMINATION_MODALITIES[key].legalBasis);
    }
  });

  it('cita a data do contrato, priorizando a do documento arquivado', () => {
    const f = { modality: 'distrato', terminationDate: '2026-02-01' };
    expect(getProfessionalTerminationHtml(prof, unit, {}, f, '2025-03-05')).toContain('05/03/2025');
    expect(getProfessionalTerminationHtml(prof, unit, {}, f)).toContain('10/01/2025');
  });

  it('contém quitação, natureza civil e art. 442-B', () => {
    const html = getProfessionalTerminationHtml(prof, unit, {}, { modality: 'distrato', terminationDate: '2026-02-01' });
    expect(html).toContain('quitação');
    expect(html).toContain('442-B');
    expect(html).toContain('FGTS');
  });

  it('exige motivo na rescisão motivada', () => {
    const missing = getMissingTerminationFields(prof, { modality: 'motivada', terminationDate: '2026-02-01' });
    expect(missing).toContain('Motivo da rescisão');
  });

  it('escapa HTML do motivo', () => {
    const html = getProfessionalTerminationHtml(prof, unit, {}, {
      modality: 'motivada', terminationDate: '2026-02-01', reason: '<script>alert(1)</script>',
    });
    expect(html).not.toContain('<script>');
  });

  it('omite não captação quando desmarcada e calcula aviso', () => {
    const html = getProfessionalTerminationHtml(prof, unit, {}, { modality: 'distrato', terminationDate: '2026-02-01', nonSolicitation: false });
    expect(html).not.toContain('NÃO CAPTAÇÃO');
    expect(addDays('2026-01-02', 30)).toBe('2026-02-01');
  });
});
