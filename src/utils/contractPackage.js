// Pacote de contratação: reúne todos os documentos de uma pessoa (Estágio,
// PJ ou CLT) num único PDF com capa/índice, rodapé contínuo e UMA página de
// assinatura no final. Funções puras aqui (testáveis em Node); a renderização
// HTML -> PDF fica em documentPrint.htmlToPdfBytes.
//
// Assinatura: preferencialmente gov.br (assinador.iti.br), que assina o PDF
// inteiro com uma única assinatura eletrônica avançada (Lei 14.063/2020). Na
// falta, papel com rubrica em todas as páginas (campo no rodapé).

import { CONTRACT_PACKAGE_TYPES, CLT_CONTRACT_TYPES_WITHOUT_TEMPLATE } from '../config/contractPackages';
import { getMissingContractFields } from './professionalContract';
import { escapeHtmlForDocument } from './helpers';

const esc = (v) => escapeHtmlForDocument(v ?? '') || '';
const fmtDate = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString('pt-BR') : '');

export const GOVBR_SIGN_URL = 'https://www.gov.br/governodigital/pt-br/identidade/assinatura-eletronica';
export const ITI_VALIDATOR_URL = 'https://validar.iti.gov.br';

// ---------------------------------------------------------------------------
// Composição
// ---------------------------------------------------------------------------

// Documentos aplicáveis à pessoa, com o estado de marcação.
// selection: { [docKey]: boolean } (escolhas do RH); options: escolhas da pessoa.
export function planPackage(type, person, selection = {}, options = {}) {
  const def = CONTRACT_PACKAGE_TYPES[type];
  if (!def) return [];
  const p = person || {};
  return def.docs
    .filter((d) => !d.appliesTo || d.appliesTo(p))
    .map((d) => {
      let selected = d.required ? true : (selection[d.key] ?? (d.when ? !!d.when(p) : false));
      // Recusa da biometria: o termo de consentimento não entra; a recusa
      // fica registrada na página de assinatura.
      if (d.key === 'termo_biometria_lgpd' && options.biometricConsent === 'nao_autoriza') selected = false;
      return { ...d, selected };
    });
}

export const selectedDocs = (plan) => plan.filter((d) => d.selected);

// Campos de cadastro que impedem a geração do pacote.
export function getMissingPackageFields(type, person) {
  const p = person || {};
  const check = (pairs) => pairs.filter(([f]) => !String(p[f] ?? '').trim()).map(([, label]) => label);
  if (type === 'estagio') {
    return check([
      ['name', 'Nome'], ['cpf', 'CPF'], ['institution', 'Instituição de ensino'], ['course', 'Curso'],
      ['startDate', 'Data de início'], ['endDate', 'Data de término'],
    ]);
  }
  if (type === 'pj') return getMissingContractFields(p);
  if (type === 'clt') {
    return check([
      ['name', 'Nome'], ['cpf', 'CPF'], ['admissionDate', 'Data de admissão'], ['jobTitle', 'Cargo'],
      ['baseSalary', 'Salário base'], ['weeklyHours', 'Jornada semanal'],
    ]);
  }
  return [];
}

// Avisos que não bloqueiam a geração.
export function getPackageWarnings(type, person) {
  const p = person || {};
  const warnings = [];
  if (type === 'clt' && CLT_CONTRACT_TYPES_WITHOUT_TEMPLATE.includes(p.contractType)) {
    warnings.push('Não há modelo de contrato para este tipo de contratação (prazo determinado, intermitente ou aprendiz): o pacote sai sem o contrato principal.');
  }
  if (type === 'estagio' && isMinor(p.birthdate)) {
    warnings.push('Estagiário(a) menor de 18 anos: a página de assinatura inclui o(a) responsável legal.');
  }
  return warnings;
}

export function isMinor(birthdate, at = new Date()) {
  if (!birthdate) return false;
  const b = new Date(`${String(birthdate).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(b.getTime())) return false;
  const adult = new Date(b.getFullYear() + 18, b.getMonth(), b.getDate());
  return at < adult;
}

// Quem assina a página final, por tipo de contrato.
export function signatoriesFor(type, person, unit, branding = {}) {
  const p = person || {};
  const company = unit?.razaoSocial || unit?.razao_social || branding.legalEntityName || 'Empresa';
  if (type === 'estagio') {
    return [
      { role: 'Estagiário(a)', name: p.name },
      ...(isMinor(p.birthdate) ? [{ role: 'Responsável legal do(a) estagiário(a)', name: '' }] : []),
      { role: 'Parte Concedente', name: company },
      { role: 'Supervisor(a) de Estágio', name: p.supervisorName || '' },
      { role: 'Instituição de Ensino (Interveniente)', name: p.institution || '' },
    ];
  }
  if (type === 'pj') {
    return [
      { role: 'Contratante', name: company },
      { role: `Contratada${p.razaoSocial ? ` (${p.razaoSocial})` : ''}`, name: p.repName || p.name },
    ];
  }
  return [
    { role: 'Empregado(a)', name: p.name },
    { role: 'Empregador(a)', name: company },
  ];
}

// ---------------------------------------------------------------------------
// Código de verificação / foto dos dados
// ---------------------------------------------------------------------------

export async function sha256Hex(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const formatVerificationCode = (hex) => String(hex || '').slice(0, 16).toUpperCase().match(/.{1,4}/g)?.join('-') || '';

// JSON estável (chaves ordenadas), para a foto dos dados não variar com a
// ordem das propriedades.
export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

// Hash dos dados usados no pacote (cadastro + documentos + escolhas). Se o
// cadastro mudar depois da geração, o hash muda e o pacote fica "Desatualizado".
// Campos volumosos/irrelevantes (foto, biometria, timestamps) ficam de fora.
const IGNORED_FIELDS = new Set(['photo', 'faceDescriptor', 'updatedAt', 'createdAt', 'documents', 'lastReportDate', 'recessDaysTaken', 'isFirstLogin']);
export async function computeSnapshotHash({ type, person, docKeys, options, extra }) {
  const clean = Object.fromEntries(Object.entries(person || {}).filter(([k]) => !IGNORED_FIELDS.has(k)));
  return sha256Hex(stableStringify({ type, person: clean, docKeys, options: options || {}, extra: extra || {} }));
}

// ---------------------------------------------------------------------------
// HTML da capa e da página de assinatura
// ---------------------------------------------------------------------------

const box = 'border:1px solid #e5e7eb; border-radius:6px; padding:10px 12px;';

export function buildCoverHtml({ title, person, unitName, code, entries, generatedAt = new Date() }) {
  const rows = entries.map((e, i) => `
    <tr>
      <td style="padding:5px 8px; border:1px solid #e5e7eb; text-align:center; width:30px;">${i + 1}</td>
      <td style="padding:5px 8px; border:1px solid #e5e7eb;">${esc(e.label)}</td>
      <td style="padding:5px 8px; border:1px solid #e5e7eb; text-align:center; width:70px;">${e.startPage}</td>
    </tr>`).join('');
  return `
    <div style="font-family:Inter, sans-serif; color:#1f2937;">
      <h1 style="text-align:center; font-size:18px; font-weight:800; text-transform:uppercase; margin:10px 0 4px;">${esc(title)}</h1>
      <p style="text-align:center; font-size:10px; color:#6b7280; margin:0 0 20px;">Documento único — uma só assinatura para todos os documentos listados</p>
      <div style="${box} font-size:11px; line-height:1.7; margin-bottom:18px;">
        <strong>Nome:</strong> ${esc(person?.name)}<br/>
        <strong>CPF:</strong> ${esc(person?.cpf) || '—'}${person?.cnpj ? ` &nbsp;•&nbsp; <strong>CNPJ:</strong> ${esc(person.cnpj)}` : ''}<br/>
        <strong>Unidade:</strong> ${esc(unitName) || '—'}<br/>
        <strong>Gerado em:</strong> ${esc(generatedAt.toLocaleString('pt-BR'))}<br/>
        <strong>Código de verificação:</strong> <span style="font-family:monospace; letter-spacing:1px;">${esc(code)}</span>
      </div>
      <h2 style="font-size:12px; font-weight:800; text-transform:uppercase; margin:0 0 8px;">Índice</h2>
      <table style="width:100%; border-collapse:collapse; font-size:10.5px;">
        <tr style="background:#f9fafb;">
          <th style="padding:5px 8px; border:1px solid #e5e7eb;">Nº</th>
          <th style="padding:5px 8px; border:1px solid #e5e7eb; text-align:left;">Documento</th>
          <th style="padding:5px 8px; border:1px solid #e5e7eb;">Página</th>
        </tr>
        ${rows}
      </table>
      <div style="${box} margin-top:20px; font-size:9.5px; line-height:1.6; background:#f8fafc;">
        <strong>Como assinar</strong><br/>
        <strong>1. Assinatura eletrônica gov.br (preferencial):</strong> cada signatário acessa o Assinador do gov.br
        (assinador.iti.br) com a conta gov.br nível prata ou ouro, envia este PDF e assina uma única vez. A assinatura vale
        para o arquivo inteiro e pode ser conferida em validar.iti.gov.br. Não edite nem imprima/digitalize o arquivo
        entre uma assinatura e outra.<br/>
        <strong>2. Papel (alternativa):</strong> imprima, rubrique todas as páginas no campo do rodapé e assine a página final.
      </div>
    </div>
  `;
}

export function buildSignaturePageHtml({ docs, signatories, consents = [], code, totalPages, location, date = new Date() }) {
  const list = docs.map((d, i) => `<li>${i + 1}. ${esc(d.label)}</li>`).join('');
  const consentHtml = consents.length ? `
    <div style="${box} margin-top:14px; background:#fffbeb; border-color:#fde68a;">
      <strong style="font-size:10.5px;">Consentimentos específicos (destacados)</strong>
      <p style="margin:4px 0 6px; font-size:9.5px; color:#6b7280;">Escolhas livres e independentes do contrato; podem ser revogadas a qualquer tempo junto ao RH (LGPD, art. 8º, §§1º e 5º).</p>
      ${consents.map((c) => `<p style="margin:3px 0; font-size:10.5px;">${esc(c.label)}: <strong>${c.value === 'autoriza' ? '(X) AUTORIZO &nbsp; ( ) NÃO AUTORIZO' : c.value === 'nao_autoriza' ? '( ) AUTORIZO &nbsp; (X) NÃO AUTORIZO' : '( ) AUTORIZO &nbsp; ( ) NÃO AUTORIZO'}</strong></p>`).join('')}
    </div>` : '';
  const sigs = signatories.map((s) => `
    <div style="width:46%; display:inline-block; vertical-align:top; margin:34px 2% 0; text-align:center;">
      <div style="border-top:1px solid #1f2937; padding-top:5px; font-size:10px;">
        <strong>${esc(s.name) || '&nbsp;'}</strong><br/><span style="color:#4b5563;">${esc(s.role)}</span>
      </div>
    </div>`).join('');
  return `
    <div style="font-family:Inter, sans-serif; color:#1f2937; font-size:11px; line-height:1.6;">
      <h2 style="text-align:center; font-size:15px; font-weight:800; text-transform:uppercase; margin:0 0 16px;">Termo de Aceite e Assinatura Única</h2>
      <p style="text-align:justify;">As partes abaixo declaram que leram, compreenderam e concordam integralmente com os documentos
      listados a seguir, que compõem este arquivo único de ${totalPages} página(s), identificado pelo código de verificação
      <span style="font-family:monospace;">${esc(code)}</span>. A assinatura aposta nesta página — ou a assinatura eletrônica
      aplicada ao arquivo — abrange todos eles, dispensando a assinatura individual de cada documento.</p>
      <ul style="list-style:none; padding-left:6px; margin:8px 0;">${list}</ul>
      ${consentHtml}
      <p style="margin-top:16px; text-align:right;">${esc(location) || '______________________'}, ${esc(date.toLocaleDateString('pt-BR'))}.</p>
      <div>${sigs}</div>
      <p style="margin-top:26px; font-size:8.5px; color:#6b7280; text-align:justify;">Assinatura eletrônica: válida nos termos da Lei nº 14.063/2020 e da MP nº 2.200-2/2001
      (art. 10, §2º). A integridade pode ser conferida em validar.iti.gov.br. Qualquer alteração do arquivo após a assinatura a invalida.</p>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// PDF: junção e rodapé (pdf-lib)
// ---------------------------------------------------------------------------

// Fontes padrão do PDF só codificam WinAnsi: troca o que estiver fora por
// equivalente sem acento.
export const toWinAnsi = (text) => String(text ?? '')
  .normalize('NFC')
  .replace(/[^\x20-\x7E\xA0-\xFF]/g, (c) => c.normalize('NFD').replace(/[^\x20-\x7E]/g, '') || '?');

// Junta os PDFs na ordem dada e carimba em todas as páginas o rodapé com
// nome, CPF, código, "Página X de Y" e o campo de rubrica.
export async function mergeAndStampPdfs(parts, { name, cpf, code, rubrica = true }) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const out = await PDFDocument.create();
  for (const bytes of parts) {
    const src = await PDFDocument.load(bytes);
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach((p) => out.addPage(p));
  }
  const font = await out.embedFont(StandardFonts.Helvetica);
  const total = out.getPageCount();
  const left = toWinAnsi(`${name || ''}${cpf ? ` · CPF ${cpf}` : ''} · Código ${code}`);
  out.getPages().forEach((page, i) => {
    const { width } = page.getSize();
    const color = rgb(0.42, 0.45, 0.5);
    page.drawLine({ start: { x: 40, y: 34 }, end: { x: width - 40, y: 34 }, thickness: 0.4, color: rgb(0.85, 0.86, 0.88) });
    page.drawText(left, { x: 40, y: 24, size: 7, font, color });
    if (rubrica) {
      const rub = 'Rubrica: ____________';
      page.drawText(rub, { x: width - 40 - font.widthOfTextAtSize(rub, 7), y: 24, size: 7, font, color });
    }
    const pageText = toWinAnsi(`Página ${i + 1} de ${total}`);
    page.drawText(pageText, { x: (width - font.widthOfTextAtSize(pageText, 7)) / 2, y: 13, size: 7, font, color });
  });
  out.setTitle(toWinAnsi(`Pacote de contratação — ${name || ''}`));
  out.setSubject(toWinAnsi(`Código de verificação ${code}`));
  return out.save();
}

export async function countPdfPages(bytes) {
  const { PDFDocument } = await import('pdf-lib');
  return (await PDFDocument.load(bytes)).getPageCount();
}

// Um PDF assinado digitalmente (gov.br/ICP-Brasil) tem dicionário /Sig com
// /ByteRange. Não valida a assinatura (isso é feito em validar.iti.gov.br),
// só distingue arquivo assinado eletronicamente de digitalização em papel.
export function detectDigitalSignature(bytes) {
  const text = new TextDecoder('latin1').decode(bytes);
  return /\/ByteRange\s*\[/.test(text) && /\/Type\s*\/Sig\b/.test(text);
}

export const isPdfBytes = (bytes) => bytes?.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;

export function bytesToDataUrl(bytes, mime = 'application/pdf') {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return `data:${mime};base64,${btoa(binary)}`;
}

export function dataUrlToBytes(dataUrl) {
  const b64 = String(dataUrl || '').split(',')[1] || '';
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

// Status exibido na lista.
export function resolvePackageStatus(meta, currentHash) {
  if (!meta?.status) return 'sem_pacote';
  if (meta.status === 'gerado' && currentHash && meta.snapshotHash && currentHash !== meta.snapshotHash) return 'desatualizado';
  return meta.status;
}

export { fmtDate };
