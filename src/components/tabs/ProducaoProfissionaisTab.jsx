import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useBackLayers } from '../../hooks/useBackHandler';
import { Printer, Download, Upload, Bell, Loader2, CheckCircle2, XCircle, Eye, AlertTriangle, Link2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../../supabase';
import {
  mapProfessionalFromDb,
  PROFESSIONAL_SELECT_FIELDS,
  getFriendlyDbErrorMessage,
} from '../../utils/mappings';
import { calculateProfessionalProduction } from '../../utils/hoursCalculations';
import { fmtBRL, nfMatchesCompetencia, openPdfBase64, approveNf, rejectNf, invoiceLinkState, fetchMonthPresence, printPayrollDocument } from '../../utils/payrollShared';
import { escapeHtmlForDocument as esc } from '../../utils/helpers';
import NfseUploadModal from '../NfseUploadModal';
import PjDispatchConfigModal from '../PjDispatchConfigModal';

// Bloco PJ da Apuração Mensal (ApuracaoGeralTab): o mês vem de fora e o total
// volta por onSummary.
export default function ProducaoProfissionaisTab({ filterUnit, restrictedUnitIds = [], branding, units = [], monthKey, onSummary }) {
  const [professionals, setProfessionals] = useState([]);
  const [presence, setPresence] = useState([]);
  const [nfDocs, setNfDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [showNfseModal, setShowNfseModal] = useState(false);
  const [nfseProfessionalId, setNfseProfessionalId] = useState('');
  const [linkModal, setLinkModal] = useState(null); // { name, link, expiresAt }
  const [linkingId, setLinkingId] = useState(null);
  const [showDispatchConfigModal, setShowDispatchConfigModal] = useState(false);

  // Botão/gesto voltar do celular: fecha a subtela mais interna (ver hooks/useBackHandler).
  useBackLayers([
    { active: showDispatchConfigModal, back: () => setShowDispatchConfigModal(false) },
    { active: !!linkModal, back: () => setLinkModal(null) },
    { active: showNfseModal, back: () => setShowNfseModal(false) }
  ]);
  const [notifyingId, setNotifyingId] = useState(null);
  const [notifyingBulk, setNotifyingBulk] = useState(false);
  const [openingDocKey, setOpeningDocKey] = useState(null);
  const [actingDocKey, setActingDocKey] = useState(null);

  const fetchData = useCallback(async () => {
    setFailed(false);
    try {
      const [profRes, docsRes, presData] = await Promise.all([
        supabase.from('professionals').select(PROFESSIONAL_SELECT_FIELDS),
        supabase
          .from('professional_documents')
          .select('professional_id, doc_key, meta, created_at')
          .order('created_at', { ascending: false }),
        fetchMonthPresence(monthKey),
      ]);
      if (profRes.error) throw profRes.error;
      if (docsRes.error) throw docsRes.error;

      setProfessionals((profRes.data || []).map(mapProfessionalFromDb).filter((p) => !restrictedUnitIds.includes(p.unitId)));
      setPresence(presData.filter((r) => !restrictedUnitIds.includes(r.unitId)));
      setNfDocs(docsRes.data || []);
    } catch (err) {
      console.error('Erro ao carregar apuração de produção PJ:', err);
      toast.error('Não foi possível carregar a apuração de PJ. Atualize a página.');
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [monthKey, restrictedUnitIds]);

  useEffect(() => { setLoading(true); fetchData(); }, [fetchData]);

  const production = useMemo(
    () => calculateProfessionalProduction(presence, professionals, monthKey, filterUnit),
    [presence, professionals, monthKey, filterUnit]
  );

  const total = useMemo(() => production.reduce((acc, r) => acc + r.totalPayable, 0), [production]);
  useEffect(() => {
    if (!onSummary) return;
    if (failed) onSummary({ error: true });
    else if (!loading) onSummary({ count: production.length, total });
  }, [onSummary, loading, failed, production, total]);

  const unitName = (id) => units.find((u) => u.id === id)?.name || '—';

  const noticeByProfessional = useMemo(() => {
    const map = new Map();
    nfDocs.forEach((doc) => {
      if (doc.doc_key === `aviso-nf-${monthKey}`) {
        map.set(doc.professional_id, doc.meta);
      }
    });
    return map;
  }, [nfDocs, monthKey]);

  // Documento de NFSe da competência corrente por profissional (pega o mais recente)
  const nfByProfessional = useMemo(() => {
    const map = new Map();
    nfDocs.forEach((doc) => {
      const isCompMatch = nfMatchesCompetencia(doc, monthKey);
      if (isCompMatch && !map.has(doc.professional_id)) {
        map.set(doc.professional_id, doc);
      }
    });
    return map;
  }, [nfDocs, monthKey]);

  const notifyProfessionals = async (items) => {
    try {
      const { data, error } = await supabase.functions.invoke('notify-professional-nfse', {
        body: { competencia: monthKey, items },
      });
      if (error) throw error;

      const results = data?.results || [];
      const sent = results.filter((r) => r.status === 'enviado').length;
      const semEmail = results.filter((r) => r.status === 'sem_email').length;
      const erros = results.filter((r) => r.status === 'erro').length;

      if (sent > 0) toast.success(`Aviso FaçaAmigos com link enviado para ${sent} prestador(es).`);
      if (semEmail > 0) toast.warning(`${semEmail} prestador(es) sem e-mail cadastrado.`);
      if (erros > 0) toast.error(`O aviso não foi enviado para ${erros} prestador(es). Tente de novo.`);
      if (results.length === 0) toast.error('Nenhum resultado retornado pelo envio de aviso.');

      await fetchData();
    } catch (err) {
      console.error('Erro ao emitir aviso de NF:', err);
      toast.error('Erro ao emitir aviso de emissão de NF.');
    }
  };

  const handleNotifyOne = async (professionalId) => {
    setNotifyingId(professionalId);
    try {
      const row = production.find((r) => r.professional.id === professionalId);
      await notifyProfessionals([
        {
          professionalId,
          calculatedAmount: row?.totalPayable || 0,
        },
      ]);
    } finally {
      setNotifyingId(null);
    }
  };

  // Link para mandar por WhatsApp (ou para quem não tem e-mail cadastrado).
  const handleGetLink = async (row) => {
    setLinkingId(row.professional.id);
    try {
      const { data, error } = await supabase.functions.invoke('notify-professional-nfse', {
        body: { competencia: monthKey, linkItems: [{ professionalId: row.professional.id, calculatedAmount: row.totalPayable || 0 }] },
      });
      if (error) throw error;
      const result = data?.results?.[0];
      if (!result?.link) throw new Error(result?.message || 'link_indisponivel');
      setLinkModal({ name: row.professional.name, link: result.link, expiresAt: result.expiresAt });
      await fetchData();
    } catch (err) {
      console.error('Erro ao gerar link de NF:', err);
      toast.error('Não foi possível gerar o link de envio. Tente de novo ou use "Lançar nota recebida".');
    } finally {
      setLinkingId(null);
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(linkModal.link);
      toast.success('Link copiado.');
    } catch {
      toast.error('Não foi possível copiar. Selecione o link e copie manualmente.');
    }
  };

  const openNfseModal = (professionalId = '') => {
    setNfseProfessionalId(professionalId);
    setShowNfseModal(true);
  };

  // Precisa enviar: sem nota, ou com a última nota rejeitada pelo RH.
  const needsInvoice = (professionalId) => {
    const doc = nfByProfessional.get(professionalId);
    return !doc || doc.meta?.status === 'rejeitado';
  };

  const handleNotifyPending = async () => {
    const pendingRows = production.filter((row) =>
      needsInvoice(row.professional.id)
      && invoiceLinkState(noticeByProfessional.get(row.professional.id)) !== 'valido'
    );

    if (pendingRows.length === 0) {
      toast.info('Nenhum prestador pendente de aviso nesta competência.');
      return;
    }

    if (!window.confirm(`Enviar aviso FaçaAmigos com link e valor apurado para ${pendingRows.length} prestador(es) pendentes?`)) {
      return;
    }

    setNotifyingBulk(true);
    try {
      const items = pendingRows.map((r) => ({
        professionalId: r.professional.id,
        calculatedAmount: r.totalPayable || 0,
      }));
      await notifyProfessionals(items);
    } finally {
      setNotifyingBulk(false);
    }
  };

  const handleViewPdf = async (professionalId, docKey) => {
    setOpeningDocKey(docKey);
    try {
      const { data, error } = await supabase
        .from('professional_documents')
        .select('content')
        .eq('professional_id', professionalId)
        .eq('doc_key', docKey)
        .single();

      if (error) throw error;
      if (!data?.content) {
        toast.error('Conteúdo do arquivo não encontrado.');
        return;
      }
      try {
        openPdfBase64(data.content);
      } catch (pdfErr) {
        console.error('Erro ao abrir PDF:', pdfErr);
        toast.error('Não foi possível abrir o arquivo PDF da nota.');
      }
    } catch (err) {
      console.error('Erro ao buscar PDF da NF:', err);
      toast.error('Não foi possível carregar o arquivo da Nota Fiscal.');
    } finally {
      setOpeningDocKey(null);
    }
  };

  const handleApproveNf = async (professionalId, docKey, currentMeta) => {
    const valorFormatted = currentMeta?.valor ? fmtBRL(currentMeta.valor) : 'R$ 0,00';
    if (!window.confirm(`Confirmar validação e aprovar a NFSe (Valor: ${valorFormatted})? O registro será encaminhado ao Financeiro para liquidação.`)) {
      return;
    }

    setActingDocKey(docKey);
    try {
      await approveNf(professionalId, docKey, currentMeta);
      toast.success('NFSe APROVADA pelo RH! Encaminhada para o Financeiro com sucesso.');
      await fetchData();
    } catch (err) {
      console.error('Erro ao aprovar NFSe:', err);
      toast.error(getFriendlyDbErrorMessage(err));
    } finally {
      setActingDocKey(null);
    }
  };

  const handleRejectNf = async (professionalId, docKey, currentMeta) => {
    const reason = window.prompt('Informe a justificativa/motivo para a rejeição da NFSe (o prestador precisará reenviar):');
    if (reason === null) return;
    if (!reason.trim()) {
      toast.error('A justificativa de rejeição é obrigatória.');
      return;
    }

    setActingDocKey(docKey);
    try {
      await rejectNf(professionalId, docKey, currentMeta, reason.trim());
      toast.warning(`NFSe rejeitada pelo RH. Motivo: ${reason}`);
      await fetchData();
    } catch (err) {
      console.error('Erro ao rejeitar NFSe:', err);
      toast.error(getFriendlyDbErrorMessage(err));
    } finally {
      setActingDocKey(null);
    }
  };

  const handlePrint = () => {
    const cell = 'padding:6px;border:1px solid #cbd5e1;';
    const rows = production.map((r) => `
      <tr>
        <td style="${cell}">${esc(r.professional.name)}</td>
        <td style="${cell}">${esc(unitName(r.professional.unitId))}</td>
        <td style="${cell}text-align:center;">${r.daysPresent}</td>
        <td style="${cell}text-align:center;">${r.totalHours.toFixed(1)}</td>
        <td style="${cell}text-align:center;">${r.shiftsPresent}</td>
        <td style="${cell}text-align:center;">${r.sundayShiftsPresent}</td>
        <td style="${cell}text-align:right;">${fmtBRL(r.totalPayable)}</td>
      </tr>`).join('');
    const head = ['Prestador', 'Unidade', 'Dias', 'Horas', 'Módulos entregues', 'Módulos em domingo', 'Honorários']
      .map((h) => `<th style="${cell}text-align:left;">${h}</th>`).join('');
    printPayrollDocument({
      title: 'Apuração de Produção PJ',
      subtitle: `Competência: ${monthKey.slice(5)}/${monthKey.slice(0, 4)}`,
      bodyHtml: `<table style="width:100%;border-collapse:collapse;font-size:11px;"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody>
        <tfoot><tr><td colspan="6" style="${cell}font-weight:bold;">Total</td><td style="${cell}text-align:right;font-weight:bold;">${fmtBRL(total)}</td></tr></tfoot></table>`,
    });
  };

  const handleExportCSV = () => {
    const headers = 'Prestador,Unidade,Dias com Presença,Total de Horas,Módulos Matutinos,Módulos Vespertinos,Módulos Entregues,Preço do Módulo,Módulos em Domingo,Diária Extra de Domingo,Honorários,Status NF,Valor NF\n';
    const rows = production
      .map((row) => {
        const nfDoc = nfByProfessional.get(row.professional.id);
        const nfStatus = nfDoc?.meta?.status || 'pendente_envio';
        const nfValor = nfDoc?.meta?.valor ? Number(nfDoc.meta.valor).toFixed(2) : '0.00';
        return [
          `"${row.professional.name}"`,
          `"${unitName(row.professional.unitId)}"`,
          row.daysPresent,
          row.totalHours.toFixed(2),
          row.morningShifts,
          row.afternoonShifts,
          row.shiftsPresent,
          row.shiftValue.toFixed(2),
          row.sundayShiftsPresent,
          row.sundayBonusTotal.toFixed(2),
          row.totalPayable.toFixed(2),
          `"${nfStatus}"`,
          nfValor,
        ].join(',');
      })
      .join('\n');
    const blob = new Blob([headers + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `producao_pj_${monthKey}.csv`;
    link.click();
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center py-12">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-teal-600"></div>
      </div>
    );
  }

  if (failed) {
    return (
      <div className="p-6 text-center text-xs text-red-700">
        Não foi possível carregar a apuração PJ.{' '}
        <button onClick={fetchData} className="font-semibold underline">Tentar de novo</button>
      </div>
    );
  }

  return (
    <div>
      <div className="p-3 border-b border-gray-100 flex flex-wrap items-center justify-end gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => openNfseModal()}
            className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-2 px-3 rounded-lg text-xs transition-colors shadow-sm"
          >
            <Upload size={14} /> Lançar nota recebida
          </button>
          <button
            onClick={() => setShowDispatchConfigModal(true)}
            className="flex items-center gap-1.5 bg-[#F0196B] hover:bg-[#d6135c] text-white font-bold py-2 px-3 rounded-lg text-xs transition-colors shadow-sm"
            title="Configurar dia do mês para disparo automatizado e disparar e-mails FaçaAmigos aos PJ"
          >
            <Bell size={14} /> Disparo de E-mails PJ (FaçaAmigos)
          </button>
          <button
            onClick={handleNotifyPending}
            disabled={notifyingBulk}
            className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-600 text-white font-semibold py-2 px-3 rounded-lg text-xs transition-colors shadow-sm disabled:opacity-50"
            title="Avisar todos os prestadores pendentes de emissão de NF nesta competência com o template FaçaAmigos"
          >
            {notifyingBulk ? <Loader2 size={14} className="animate-spin" /> : <Bell size={14} />} Avisar Pendentes
          </button>
          <button onClick={handleExportCSV} className="p-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-slate-700" title="Exportar CSV">
            <Download size={14} />
          </button>
          <button onClick={handlePrint} className="p-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg" title="Imprimir relatório de conferência">
            <Printer size={14} />
          </button>
        </div>
      </div>

      <p className="px-4 pt-3 text-[11px] text-gray-500">
        Base de conferência para as Notas Fiscais da competência. As notas enviadas pelos prestadores via link seguro do FaçaAmigos aparecem diretamente nesta tabela para validação do Administrador do RH. Ao aprovar, o registro segue automaticamente para a programação de pagamento do Financeiro.
      </p>

      <div className="overflow-x-auto p-4">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-gray-50 text-gray-600 border-b border-gray-100">
              <th className="p-3 font-semibold">Prestador</th>
              <th className="p-3 font-semibold">Unidade</th>
              <th className="p-3 font-semibold">Dias</th>
              <th className="p-3 font-semibold">Horas</th>
              <th className="p-3 font-semibold">Módulos (M/V)</th>
              <th className="p-3 font-semibold">Entregues</th>
              <th className="p-3 font-semibold">Preço Módulo</th>
              <th className="p-3 font-semibold">Módulos Dom.</th>
              <th className="p-3 font-semibold text-right">Extra Domingo</th>
              <th className="p-3 font-semibold text-right">Apurado Sistema</th>
              <th className="p-3 font-semibold text-center">Nota Fiscal (NFSe)</th>
              <th className="p-3 font-semibold text-right">Ações do RH</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {production.length === 0 ? (
              <tr><td colSpan={12} className="p-8 text-center text-gray-400">Nenhum prestador nesta unidade.</td></tr>
            ) : (
              production.map((row) => {
                const notice = noticeByProfessional.get(row.professional.id);
                const nfDoc = nfByProfessional.get(row.professional.id);
                const linkState = invoiceLinkState(notice);
                const isNotifying = notifyingId === row.professional.id;

                const nfMeta = nfDoc?.meta || null;
                const nfStatus = nfMeta?.status || 'pendente';
                const nfValor = Number(nfMeta?.valor) || 0;
                const valorApurado = Number(row.totalPayable) || 0;
                const temDivergencia = nfDoc && nfValor > 0 && Math.abs(nfValor - valorApurado) > 0.05;
                const isActing = actingDocKey === nfDoc?.doc_key;
                const isOpening = openingDocKey === nfDoc?.doc_key;

                return (
                  <tr key={row.professional.id} className="hover:bg-slate-50 transition-colors">
                    <td className="p-3 font-semibold text-gray-800">
                      <div>{row.professional.name}</div>
                      {row.professional.cnpj && <div className="text-[10px] text-gray-400 font-normal">{row.professional.cnpj}</div>}
                    </td>
                    <td className="p-3 text-gray-600">{unitName(row.professional.unitId)}</td>
                    <td className="p-3 text-gray-600">{row.daysPresent}</td>
                    <td className="p-3 text-gray-600">{row.totalHours.toFixed(1)}h</td>
                    <td className="p-3 text-gray-600">{row.morningShifts} / {row.afternoonShifts}</td>
                    <td className="p-3 font-semibold text-gray-700">{row.shiftsPresent}</td>
                    <td className="p-3 text-gray-600">
                      {row.missingExpected
                        ? <span className="text-amber-600">informe módulos previstos</span>
                        : row.shiftValue > 0
                          ? <>{fmtBRL(row.shiftValue)}<div className="text-[9px] text-gray-400">{fmtBRL(row.contractValue)} ÷ {row.expectedModules}</div></>
                          : <span className="text-amber-600">não informado</span>}
                    </td>
                    <td className="p-3 text-gray-600">{row.sundayShiftsPresent}</td>
                    <td className="p-3 text-right text-gray-600">{fmtBRL(row.sundayBonusTotal)}</td>
                    <td className="p-3 text-right font-extrabold text-teal-800">{fmtBRL(row.totalPayable)}</td>

                    {/* Coluna da Nota Fiscal */}
                    <td className="p-3 text-center">
                      {nfDoc ? (
                        <div className="flex flex-col items-center gap-1">
                          {/* Badge de Status */}
                          {nfStatus === 'aprovado' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                              <CheckCircle2 size={11} /> Aprovada p/ Financeiro
                            </span>
                          ) : nfStatus === 'rejeitado' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800" title={nfMeta?.rejectionReason || 'Rejeitada'}>
                              <XCircle size={11} /> Rejeitada
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                              Pendente RH
                            </span>
                          )}

                          {/* Valor da Nota e divergência se houver */}
                          <div className="text-[11px] font-semibold text-gray-700">
                            {nfValor > 0 ? fmtBRL(nfValor) : '—'}
                            {nfMeta?.numeroNf && <span className="text-[10px] text-gray-400 ml-1">#{nfMeta.numeroNf}</span>}
                          </div>

                          {temDivergencia && (
                            <div className="inline-flex items-center gap-0.5 text-[9px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                              <AlertTriangle size={10} /> Dif: {fmtBRL(nfValor - valorApurado)}
                            </div>
                          )}

                          {/* Botão para ver PDF */}
                          <button
                            onClick={() => handleViewPdf(row.professional.id, nfDoc.doc_key)}
                            disabled={isOpening}
                            className="inline-flex items-center gap-1 text-[10px] text-teal-700 hover:text-teal-900 underline font-medium mt-0.5 disabled:opacity-50"
                          >
                            {isOpening ? <Loader2 size={10} className="animate-spin" /> : <Eye size={10} />} Ver PDF
                          </button>
                        </div>
                      ) : linkState === 'valido' ? (
                        <span className="text-[10px] text-slate-600">Aguardando envio<br />link até {new Date(notice.expiresAt || new Date(notice.sentAt).getTime() + 15 * 86400000).toLocaleDateString('pt-BR')}</span>
                      ) : linkState === 'vencido' ? (
                        <span className="text-[10px] font-semibold text-rose-700">Link vencido</span>
                      ) : (
                        <span className="text-[10px] text-slate-500">Não avisado</span>
                      )}
                    </td>

                    {/* Coluna de Ações do RH */}
                    <td className="p-3 text-right">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                      {nfDoc && (
                        <>
                          {nfStatus !== 'aprovado' && (
                            <button
                              onClick={() => handleApproveNf(row.professional.id, nfDoc.doc_key, nfMeta)}
                              disabled={isActing}
                              className="inline-flex items-center gap-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold px-2.5 py-1 rounded-lg transition-colors shadow-sm disabled:opacity-50"
                              title="Aprovar NFSe e liberar para o Financeiro"
                            >
                              {isActing ? <Loader2 size={11} className="animate-spin" /> : <CheckCircle2 size={11} />} Aprovar
                            </button>
                          )}

                          {nfStatus !== 'rejeitado' && (
                            <button
                              onClick={() => handleRejectNf(row.professional.id, nfDoc.doc_key, nfMeta)}
                              disabled={isActing}
                              className="inline-flex items-center gap-1 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[10px] font-bold px-2 py-1 rounded-lg transition-colors disabled:opacity-50"
                              title="Rejeitar NFSe com justificativa"
                            >
                              <XCircle size={11} /> Rejeitar
                            </button>
                          )}
                        </>
                      )}
                      {needsInvoice(row.professional.id) && (
                        <>
                        <button
                          onClick={() => handleNotifyOne(row.professional.id)}
                          disabled={isNotifying}
                          title={notice ? `Aviso enviado em ${new Date(notice.sentAt).toLocaleDateString('pt-BR')} — clique para reenviar` : 'Emitir aviso FaçaAmigos com link e valor apurado'}
                          className={`inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-lg transition-colors shadow-sm disabled:opacity-50 ${
                            notice ? 'bg-amber-100 text-amber-800 hover:bg-amber-200' : 'bg-[#F0196B] hover:bg-[#d6135c] text-white'
                          }`}
                        >
                          {isNotifying ? <Loader2 size={11} className="animate-spin" /> : <Bell size={11} />}
                          {notice ? 'Reenviar link' : 'Avisar PJ'}
                        </button>
                        <button
                          onClick={() => handleGetLink(row)}
                          disabled={linkingId === row.professional.id}
                          title="Gerar link para mandar por WhatsApp"
                          className="inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-50"
                        >
                          {linkingId === row.professional.id ? <Loader2 size={11} className="animate-spin" /> : <Link2 size={11} />} Copiar link
                        </button>
                        <button
                          onClick={() => openNfseModal(row.professional.id)}
                          title="Lançar uma nota que chegou por WhatsApp ou e-mail"
                          className="inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
                        >
                          <Upload size={11} /> Lançar nota
                        </button>
                        </>
                      )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          {production.length > 0 && (
            <tfoot>
              <tr className="bg-gray-50 border-t border-gray-200 font-semibold text-gray-700">
                <td className="p-3" colSpan={5}>Total PJ</td>
                <td className="p-3">{production.reduce((acc, r) => acc + r.shiftsPresent, 0)}</td>
                <td className="p-3"></td>
                <td className="p-3">{production.reduce((acc, r) => acc + r.sundayShiftsPresent, 0)}</td>
                <td className="p-3 text-right">{fmtBRL(production.reduce((acc, r) => acc + r.sundayBonusTotal, 0))}</td>
                <td className="p-3 text-right text-teal-900 font-extrabold">{fmtBRL(total)}</td>
                <td className="p-3 text-center">
                  <span className="text-[10px] text-gray-500">
                    {production.filter((r) => nfByProfessional.get(r.professional.id)?.meta?.status === 'aprovado').length} aprovada(s)
                  </span>
                </td>
                <td className="p-3"></td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {linkModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={() => setLinkModal(null)}>
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl p-5 space-y-3" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Link de envio da nota">
            <h3 className="text-sm font-bold text-gray-800">Link de envio da nota</h3>
            <p className="text-xs text-gray-600">
              Mande este link só para <strong>{linkModal.name}</strong>. Vale até {new Date(linkModal.expiresAt).toLocaleDateString('pt-BR')}.
            </p>
            <input readOnly value={linkModal.link} onFocus={(e) => e.target.select()} className="w-full p-2.5 border border-gray-300 rounded-lg text-xs bg-gray-50" />
            <div className="flex gap-2">
              <button onClick={() => setLinkModal(null)} className="flex-1 py-2.5 border border-gray-300 text-gray-700 font-semibold rounded-lg text-xs hover:bg-gray-50">Fechar</button>
              <button onClick={handleCopyLink} className="flex-1 py-2.5 bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-lg text-xs">Copiar link</button>
            </div>
          </div>
        </div>
      )}

      <NfseUploadModal
        isOpen={showNfseModal}
        initialProfessionalId={nfseProfessionalId}
        initialCompetencia={monthKey}
        onClose={() => {
          setShowNfseModal(false);
          fetchData();
        }}
        branding={branding}
      />

      <PjDispatchConfigModal
        isOpen={showDispatchConfigModal}
        onClose={() => setShowDispatchConfigModal(false)}
        production={production}
        monthKey={monthKey}
        nfByProfessional={nfByProfessional}
        units={units}
        onDispatched={fetchData}
      />
    </div>
  );
}
