// Impressão/PDF de documentos gerados em HTML, reaproveitável por qualquer
// módulo. Extraído do padrão inline handlePrintDocument/handleDownloadPDF de
// App.jsx (L5514+) para uso pelo módulo CLT, sem tocar no fluxo de
// estagiários — mesmo layout (fonte Inter via Google Fonts) e mesmo CDN
// carregado sob demanda para geração de PDF (html2pdf.js).

import { sanitizeHtml } from './sanitizeHtml';
import { escapeHtmlForDocument } from './helpers';

export function openPrintWindow(html, title) {
  const printWindow = window.open('', '_blank');
  if (!printWindow) return;
  printWindow.document.write(`
    <html>
      <head>
        <base href="${window.location.origin}/" />
        <title>${escapeHtmlForDocument(title)}</title>
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
        <style>
          body { font-family: 'Inter', sans-serif; margin: 0; padding: 20px; }
          @media print { body { padding: 0; } }
        </style>
      </head>
      <body>
        ${sanitizeHtml(html)}
      </body>
    </html>
  `);
  printWindow.document.close();
  // Disparado pela janela que abriu (não mais um <script> inline dentro do
  // documento gerado) para funcionar com uma CSP sem 'unsafe-inline' em
  // script-src. Mesmo comportamento de antes.
  printWindow.onload = () => {
    printWindow.print();
    setTimeout(() => { printWindow.close(); }, 500);
  };
}

const HTML2PDF_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
let html2pdfPromise = null;

// Carrega o html2pdf.js sob demanda (mesmo CDN de sempre), uma única vez.
export function loadHtml2Pdf() {
  if (window.html2pdf) return Promise.resolve(window.html2pdf);
  if (!html2pdfPromise) {
    html2pdfPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = HTML2PDF_CDN;
      script.onload = () => resolve(window.html2pdf);
      script.onerror = () => { html2pdfPromise = null; reject(new Error('Falha ao carregar o gerador de PDF.')); };
      document.head.appendChild(script);
    });
  }
  return html2pdfPromise;
}

const PDF_OPTIONS = {
  margin: 15,
  image: { type: 'jpeg', quality: 0.98 },
  html2canvas: { scale: 2, useCORS: true },
  jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
};

export function downloadPdf(html, filename) {
  const element = document.createElement('div');
  element.innerHTML = sanitizeHtml(html);
  loadHtml2Pdf().then((html2pdf) => html2pdf().set({ ...PDF_OPTIONS, filename }).from(element).save());
}

// Converte um HTML (já montado pelos geradores de documento) em bytes de PDF,
// sem baixar. Usado pelo pacote de contratação para juntar vários documentos
// num único arquivo com pdf-lib. `prepare(element)` permite ajustar o DOM
// já sanitizado antes da renderização (ex.: remover blocos de assinatura).
export async function htmlToPdfBytes(html, { prepare, margin = [15, 15, 18, 15] } = {}) {
  const element = document.createElement('div');
  element.innerHTML = sanitizeHtml(html);
  if (prepare) prepare(element);
  const html2pdf = await loadHtml2Pdf();
  const buffer = await html2pdf()
    .set({ ...PDF_OPTIONS, margin, pagebreak: { mode: ['css', 'legacy'] } })
    .from(element)
    .outputPdf('arraybuffer');
  return new Uint8Array(buffer);
}
