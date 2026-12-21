// Montagem do PDF único do pacote de contratação no navegador:
// capa/índice + documentos (sem as assinaturas individuais) + página de
// assinatura única, juntados e carimbados com pdf-lib.
//
// Cada documento é renderizado separadamente (um canvas por documento) para
// não estourar o limite de altura de canvas do navegador num pacote longo.

import { htmlToPdfBytes } from './documentPrint';
import { buildCoverHtml, buildSignaturePageHtml, countPdfPages, mergeAndStampPdfs } from './contractPackage';

const removeIndividualSignatures = (element) => {
  element.querySelectorAll('.sig-block').forEach((node) => node.remove());
};

export async function generatePackagePdf({ title, person, unitName, code, docs, signatories, consents, location, onProgress }) {
  const step = (msg) => onProgress && onProgress(msg);

  const docParts = [];
  for (let i = 0; i < docs.length; i += 1) {
    step(`Gerando ${i + 1}/${docs.length}: ${docs[i].label}`);
    const bytes = await htmlToPdfBytes(docs[i].html, { prepare: removeIndividualSignatures });
    docParts.push({ bytes, pages: await countPdfPages(bytes) });
  }
  const docsPages = docParts.reduce((acc, d) => acc + d.pages, 0);

  step('Montando capa e índice');
  let coverPages = 1;
  let coverBytes;
  let entries = [];
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let next = coverPages + 1;
    entries = docs.map((d, i) => {
      const entry = { label: d.label, startPage: next };
      next += docParts[i].pages;
      return entry;
    });
    coverBytes = await htmlToPdfBytes(buildCoverHtml({ title, person, unitName, code, entries }));
    const real = await countPdfPages(coverBytes);
    if (real === coverPages) break;
    coverPages = real;
  }

  step('Montando página de assinatura');
  let sigPages = 1;
  let sigBytes;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const totalPages = coverPages + docsPages + sigPages;
    sigBytes = await htmlToPdfBytes(buildSignaturePageHtml({ docs, signatories, consents, code, totalPages, location }));
    const real = await countPdfPages(sigBytes);
    if (real === sigPages) break;
    sigPages = real;
  }

  step('Juntando em um único PDF');
  const bytes = await mergeAndStampPdfs(
    [coverBytes, ...docParts.map((d) => d.bytes), sigBytes],
    { name: person?.name, cpf: person?.cpf, code },
  );
  return { bytes, totalPages: coverPages + docsPages + sigPages, entries };
}
