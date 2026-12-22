import React, { useState, useMemo } from 'react';
import { Printer, Download, Archive, Loader2 } from 'lucide-react';
import { supabase } from '../../supabase';
import { BRANDING } from '../../config/branding';
import { GENERATED_DOCUMENT_TYPES } from '../../config/cltConstants';
import { getEmployeeDocumentHtml } from '../../utils/cltDocuments';
import { openPrintWindow, downloadPdf } from '../../utils/documentPrint';
import { toast } from 'sonner';

// Documentos avulsos do CLT, dentro de Contratos (fora do pacote de assinatura única). Templates ficam
// em cltDocuments.js (fora do App.jsx de propósito, ver getDocumentHtml de
// estagiários para o padrão original que este módulo não deve inflar mais).
const NEEDS_NO_EXTRA = new Set([
  'contrato_experiencia', 'prorrogacao_experiencia', 'contrato_indeterminado', 'ficha_registro',
  'acordo_compensacao', 'acordo_banco_horas', 'opcao_vt', 'declaracao_dependentes_ir',
  'termo_biometria_lgpd', 'termo_confidencialidade', 'declaracao_vinculo',
  'termo_regulamento_interno', 'autorizacao_uso_imagem', 'autorizacao_desconto',
]);

export default function DocumentosFuncionariosTab({ employee: selectedEmployee, unit, dependents }) {
  const selectedId = selectedEmployee.id;
  const [docType, setDocType] = useState(GENERATED_DOCUMENT_TYPES[0].key);
  const [saving, setSaving] = useState(false);

  const showsPreview = NEEDS_NO_EXTRA.has(docType);

  const ctx = useMemo(() => ({
    employee: selectedEmployee, unit, branding: BRANDING, dependents, extra: {},
  }), [selectedEmployee, unit, dependents]);

  const html = showsPreview ? getEmployeeDocumentHtml(docType, ctx) : '';
  const docLabel = GENERATED_DOCUMENT_TYPES.find((d) => d.key === docType)?.label || docType;

  const handlePrint = () => {
    if (!html) { toast.error('Este documento depende de dados específicos (férias, ocorrência, encerramento) gerados nas respectivas abas.'); return; }
    openPrintWindow(html, `${docLabel} - ${selectedEmployee?.name || ''}`);
  };

  const handleDownload = () => {
    if (!html) { toast.error('Este documento depende de dados específicos gerados nas respectivas abas.'); return; }
    downloadPdf(html, `${docLabel.replace(/\s+/g, '_')}_${(selectedEmployee?.name || '').replace(/\s+/g, '_')}.pdf`);
  };

  const handleArchive = async () => {
    if (!html || !selectedId) return;
    setSaving(true);
    try {
      const { error } = await supabase.from('employee_documents').upsert({
        employee_id: selectedId,
        doc_key: `gerado-${docType}-${Date.now()}`,
        content: `data:text/html;base64,${btoa(unescape(encodeURIComponent(html)))}`,
        meta: { name: docLabel, type: 'gerado', generatedFrom: docType, uploadedAt: new Date().toISOString() },
      });
      if (error) throw error;
      toast.success('Documento arquivado no dossiê do funcionário.');
    } catch (err) {
      console.error('Erro ao arquivar documento:', err);
      toast.error('Erro ao arquivar documento.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <label className="block text-xs font-medium text-slate-600">
        Documento
        <select value={docType} onChange={(e) => setDocType(e.target.value)} className="mt-1 w-full p-2.5 border border-gray-300 rounded-lg bg-white text-xs">
          {GENERATED_DOCUMENT_TYPES.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
        </select>
      </label>
      {!showsPreview && (
        <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
          Este documento depende de dados lançados nas abas de Férias, Ocorrências, Ponto ou Encerramento — gere-o
          a partir do botão de impressão disponível naquelas telas.
        </p>
      )}
      <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50">
        <iframe title="preview" srcDoc={html || '<p style="font-family:sans-serif;color:#999;padding:20px;">Selecione um documento sem dependências externas para pré-visualizar aqui.</p>'} className="w-full h-[420px] bg-white" />
      </div>
      <div className="flex flex-wrap gap-2 justify-end">
        <button onClick={handlePrint} disabled={!showsPreview} className="px-3 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg flex items-center gap-1.5 disabled:opacity-40">
          <Printer size={13} /> Imprimir
        </button>
        <button onClick={handleDownload} disabled={!showsPreview} className="px-3 py-2 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg flex items-center gap-1.5 disabled:opacity-40">
          <Download size={13} /> PDF
        </button>
        <button onClick={handleArchive} disabled={!showsPreview || saving} className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center gap-1.5 disabled:opacity-40">
          {saving ? <Loader2 size={13} className="animate-spin" /> : <Archive size={13} />} Arquivar no dossiê
        </button>
      </div>
    </div>
  );
}
