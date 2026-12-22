import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useBackLayers } from '../../hooks/useBackHandler';
import { Timer, Download, FileText, Building2, Upload, Eye, Trash2, CheckCircle2, Plus, DollarSign, Calendar, Tag, AlertCircle } from 'lucide-react';
import { supabase } from '../../supabase';
import { createDebounced, isAuditRecordEvent } from '../../utils/debounce';
import { mapUnitFromDb, mapProfessionalFromDb, PROFESSIONAL_SELECT_FIELDS } from '../../utils/mappings';
import { BRANDING } from '../../config/branding';
import { calculateProfessionalProduction } from '../../utils/hoursCalculations';
import PublicPayrollUploadModal from '../PublicPayrollUploadModal';
import PayrollPdfViewerModal from '../PayrollPdfViewerModal';
import NfseUploadModal from '../NfseUploadModal';
import { toast } from 'sonner';
import { fmtBRL, nfMatchesCompetencia, openPdfBase64, fetchMonthPresence } from '../../utils/payrollShared';
import FolhaCltPanel from '../finance/FolhaCltPanel';
import FolhaEstagiariosPanel from '../finance/FolhaEstagiariosPanel';
import { fetchInternPayrollData, calculateInternPayroll } from '../../utils/internPayroll';

const EMPTY_INTERN_PAYROLL = { interns: [], records: [] };

export default function FinanceiroTab({ filterUnit, restrictedUnitIds = [] }) {
  const [internPayroll, setInternPayroll] = useState(EMPTY_INTERN_PAYROLL);
  const [units, setUnits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filterFinanceMonth, setFilterFinanceMonth] = useState(new Date().toISOString().substring(0, 7));
  const [activeSubTab, setActiveSubTab] = useState('estagiarios'); // 'estagiarios' | 'folhas_unidades'
  const [payrolls, setPayrolls] = useState([]);
  const [professionals, setProfessionals] = useState([]);
  const [pjDocs, setPjDocs] = useState([]);
  const [pjPresence, setPjPresence] = useState([]);
  const [markingPjPaidDocKey, setMarkingPjPaidDocKey] = useState(null);
  const [viewingPjPdfDocKey, setViewingPjPdfDocKey] = useState(null);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [viewingPayrollDoc, setViewingPayrollDoc] = useState(null);
  const [showNfseModal, setShowNfseModal] = useState(false);

  // Botão/gesto voltar do celular: fecha a subtela mais interna (ver hooks/useBackHandler).
  useBackLayers([
    { active: !!viewingPayrollDoc, back: () => setViewingPayrollDoc(null) },
    { active: showNfseModal, back: () => setShowNfseModal(false) },
    { active: isUploadModalOpen, back: () => setIsUploadModalOpen(false) },
    { active: activeSubTab !== 'estagiarios', back: () => setActiveSubTab('estagiarios') }
  ]);
  const [uploadUnitTarget, setUploadUnitTarget] = useState('');

  const fetchPayrolls = useCallback(async () => {
    try {
      let remotePayrolls = [];
      const { data: dbData, error: dbError } = await supabase
        .from('unit_payroll_documents')
        .select('*')
        .order('created_at', { ascending: false });

      if (!dbError && dbData) {
        remotePayrolls = dbData.map(item => ({
          id: item.id,
          unit_id: item.unit_id || item.meta?.unit_id,
          unit_name: item.meta?.unit_name || item.unit_id,
          competencia: item.meta?.competencia,
          valor: Number(item.meta?.valor) || 0,
          tipo_folha: item.meta?.tipo_folha || 'mensal',
          data_pagamento: item.meta?.data_pagamento,
          observacoes: item.meta?.observacoes,
          file_name: item.meta?.file_name || 'folha.pdf',
          file_size: item.meta?.file_size || '—',
          content: item.content,
          uploaded_by: item.meta?.uploaded_by || 'Contador (Senoguin)',
          status: item.meta?.status || 'pendente',
          created_at: item.created_at || item.meta?.created_at
        }));
      }

      // Lê fallback local
      let localPayrolls = [];
      try {
        const localStr = localStorage.getItem('local_payroll_documents') || '[]';
        localPayrolls = JSON.parse(localStr);
      } catch (e) {
        console.error('Erro ao ler folhas locais:', e);
      }

      // Consolida sem duplicatas por ID
      const mapById = new Map();
      [...remotePayrolls, ...localPayrolls].forEach(p => {
        if (p && p.id && !mapById.has(p.id)) {
          mapById.set(p.id, p);
        }
      });

      setPayrolls(Array.from(mapById.values()));
    } catch (err) {
      console.error('Erro ao buscar folhas de pagamento:', err);
    }
  }, []);

  const fetchData = useCallback(async () => {
    try {
      const { data: unitsData } = await supabase
        .from('units')
        .select('*');

      setInternPayroll(await fetchInternPayrollData(filterFinanceMonth, restrictedUnitIds));

      if (unitsData) setUnits(unitsData.map(mapUnitFromDb).filter(u => !restrictedUnitIds.includes(u.id)));

      if (BRANDING.showProfessionalsModule) {
        const { data: profsData } = await supabase
          .from('professionals')
          .select(PROFESSIONAL_SELECT_FIELDS);
        const { data: pjDocsData } = await supabase
          .from('professional_documents')
          .select('professional_id, doc_key, meta, created_at')
          .order('created_at', { ascending: false });

        // Presença do mês para ratear o contrato pela mesma regra da Apuração
        // de Produção (calculateProfessionalProduction).
        const presenceData = await fetchMonthPresence(filterFinanceMonth);

        if (profsData) setProfessionals(profsData.map(mapProfessionalFromDb).filter(p => !restrictedUnitIds.includes(p.unitId)));
        if (pjDocsData) setPjDocs(pjDocsData || []);
        setPjPresence(presenceData.filter(r => !restrictedUnitIds.includes(r.unitId)));
      }

      await fetchPayrolls();
    } catch (err) {
      console.error('Erro ao carregar dados do financeiro:', err);
    } finally {
      setLoading(false);
    }
  }, [filterFinanceMonth, restrictedUnitIds, fetchPayrolls]);

  useEffect(() => {
    const onRealtimeChange = createDebounced(() => fetchData());
    fetchData();

    const internsChannel = supabase
      .channel('financeiro-interns-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'interns' }, onRealtimeChange)
      .subscribe();

    const recordsChannel = supabase
      .channel('financeiro-records-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'records' }, (payload) => {
        if (isAuditRecordEvent(payload)) return;
        onRealtimeChange();
      })
      .subscribe();

    const pjDocsChannel = supabase
      .channel('financeiro-pj-docs-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'professional_documents' }, () => {
        fetchData();
      })
      .subscribe();

    return () => {
      onRealtimeChange.cancel();
      supabase.removeChannel(internsChannel);
      supabase.removeChannel(recordsChannel);
      supabase.removeChannel(pjDocsChannel);
    };
  }, [fetchData]);

  const unitName = (id) => units.find(u => u.id === id)?.name || '—';

  const monthKey = filterFinanceMonth || new Date().toISOString().substring(0, 7);

  const calculatedInterns = useMemo(
    () => calculateInternPayroll(internPayroll, monthKey, filterUnit),
    [internPayroll, monthKey, filterUnit]
  );

  const filteredPayrolls = useMemo(() => {
    return payrolls.filter(p => {
      if (filterUnit !== 'all' && p.unit_id !== filterUnit) return false;
      if (filterFinanceMonth && p.competencia && p.competencia !== filterFinanceMonth) return false;
      return true;
    });
  }, [payrolls, filterUnit, filterFinanceMonth]);

  const payrollsSummary = useMemo(() => {
    const totalCount = filteredPayrolls.length;
    const totalValue = filteredPayrolls.reduce((sum, p) => sum + (Number(p.valor) || 0), 0);
    const pendentesCount = filteredPayrolls.filter(p => p.status === 'pendente' || p.status === 'semipronto').length;
    return { totalCount, totalValue, pendentesCount };
  }, [filteredPayrolls]);

  const handleDeletePayroll = async (id) => {
    if (!window.confirm('Tem certeza que deseja excluir esta folha de pagamento?')) return;

    try {
      // Deleta localmente
      try {
        const localStr = localStorage.getItem('local_payroll_documents') || '[]';
        const localList = JSON.parse(localStr).filter(p => p.id !== id);
        localStorage.setItem('local_payroll_documents', JSON.stringify(localList));
      } catch (e) {
        console.error('Erro ao deletar localmente:', e);
      }

      // Deleta no Supabase se existir
      await supabase.from('unit_payroll_documents').delete().eq('id', id);

      setPayrolls(prev => prev.filter(p => p.id !== id));
      toast.success('Folha de pagamento excluída com sucesso.');
    } catch (err) {
      console.error('Erro ao excluir folha:', err);
      toast.error('Erro ao excluir folha de pagamento.');
    }
  };

  const handleStatusChange = async (id, newStatus) => {
    try {
      // Atualiza localmente
      try {
        const localStr = localStorage.getItem('local_payroll_documents') || '[]';
        const localList = JSON.parse(localStr).map(p => p.id === id ? { ...p, status: newStatus } : p);
        localStorage.setItem('local_payroll_documents', JSON.stringify(localList));
      } catch (e) {
        console.error('Erro ao atualizar status local:', e);
      }

      // Atualiza no Supabase
      const target = payrolls.find(p => p.id === id);
      if (target) {
        await supabase
          .from('unit_payroll_documents')
          .update({ meta: { ...target, status: newStatus } })
          .eq('id', id);
      }

      setPayrolls(prev => prev.map(p => p.id === id ? { ...p, status: newStatus } : p));
      toast.success(`Status da folha atualizado para "${newStatus.toUpperCase()}".`);
    } catch (err) {
      console.error('Erro ao alterar status:', err);
      toast.error('Erro ao atualizar status.');
    }
  };

  const getTipoFolhaLabel = (tipo) => {
    switch (tipo) {
      case 'mensal': return 'Folha Mensal Regular';
      case 'decimo_terceiro': return '13º Salário';
      case 'adiantamento': return 'Adiantamento Salarial';
      case 'rescisao': return 'Rescisão contratual';
      case 'encargos': return 'Encargos / FGTS';
      default: return 'Folha de Pagamento';
    }
  };

  // Repasse PJ: o valor a pagar vem da APURAÇÃO (contrato global ÷ módulos
  // previstos × módulos entregues + adicional de domingo). A NFSe aprovada pelo
  // RH é o comprovante; se o valor digitado nela divergir, o painel alerta.
  // Sem módulos previstos cadastrados a apuração não calcula: usa-se o valor da
  // NF e o item é sinalizado.
  const pjProductionById = useMemo(() => {
    if (!BRANDING.showProfessionalsModule) return new Map();
    const rows = calculateProfessionalProduction(pjPresence, professionals, filterFinanceMonth, filterUnit || 'all');
    return new Map(rows.map((r) => [r.professional.id, r]));
  }, [pjPresence, professionals, filterFinanceMonth, filterUnit]);

  const pjApprovedPayrolls = useMemo(() => {
    if (!BRANDING.showProfessionalsModule) return [];
    const profMap = new Map(professionals.map((p) => [p.id, p]));
    const list = [];
    pjDocs.forEach((doc) => {
      const isComp = nfMatchesCompetencia(doc, filterFinanceMonth);
      const isApproved = doc.meta?.status === 'aprovado';
      if (isComp && isApproved) {
        const prof = profMap.get(doc.professional_id);
        if (prof && (filterUnit === 'all' || !filterUnit || prof.unitId === filterUnit)) {
          const production = pjProductionById.get(doc.professional_id);
          const nfValor = Number(doc.meta?.valor) || 0;
          const semApuracao = !production || production.missingExpected;
          const valor = semApuracao ? nfValor : production.totalPayable;
          list.push({
            docKey: doc.doc_key,
            professionalId: doc.professional_id,
            professional: prof,
            meta: doc.meta,
            valor,
            nfValor,
            semApuracao,
            diverge: !semApuracao && Math.abs(nfValor - valor) > 0.01,
            pago: Boolean(doc.meta?.pago),
            pagoAt: doc.meta?.pagoAt,
            pagoBy: doc.meta?.pagoBy,
          });
        }
      }
    });
    return list;
  }, [professionals, pjDocs, pjProductionById, filterFinanceMonth, filterUnit]);

  // IMPORTANTE: o early return de carregamento precisa vir DEPOIS de todos os
  // hooks (useState/useBackLayers/useCallback/useEffect/useMemo). Enquanto ele
  // ficava antes do useMemo de pjApprovedPayrolls, a transição loading
  // true -> false passava a renderizar mais hooks do que no render anterior e
  // o React abortava o componente com o erro #310 ("Rendered more hooks than
  // during the previous render").
  if (loading) {
    return (
      <div className="flex justify-center items-center py-12">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  const handleTogglePjPaid = async (item) => {
    const isPaying = !item.pago;
    const valorFmt = fmtBRL(item.valor);
    const confirmMsg = isPaying
      ? `Confirmar que o pagamento da NFSe de ${item.professional.name} (Valor: ${valorFmt}) foi EFETUADO pelo Financeiro?`
      : `Deseja desfazer a baixa e estornar o status de pagamento desta NFSe?`;

    if (!window.confirm(confirmMsg)) return;

    setMarkingPjPaidDocKey(item.docKey);
    try {
      const updatedMeta = {
        ...item.meta,
        pago: isPaying,
        valorPago: isPaying ? item.valor : null,
        pagoAt: isPaying ? new Date().toISOString() : null,
        pagoBy: isPaying ? 'Financeiro' : null,
      };

      const { error } = await supabase
        .from('professional_documents')
        .update({ meta: updatedMeta })
        .eq('professional_id', item.professionalId)
        .eq('doc_key', item.docKey);

      if (error) throw error;
      toast.success(isPaying ? 'Pagamento registrado com sucesso no Financeiro!' : 'Status de pagamento revertido.');
      await fetchData();
    } catch (err) {
      console.error('Erro ao atualizar pagamento PJ:', err);
      toast.error('Erro ao registrar baixa de pagamento.');
    } finally {
      setMarkingPjPaidDocKey(null);
    }
  };

  const handleViewPjPdf = async (item) => {
    setViewingPjPdfDocKey(item.docKey);
    try {
      const { data, error } = await supabase
        .from('professional_documents')
        .select('content')
        .eq('professional_id', item.professionalId)
        .eq('doc_key', item.docKey)
        .single();

      if (error) throw error;
      if (!data?.content) {
        toast.error('Conteúdo do arquivo não encontrado.');
        return;
      }

      openPdfBase64(data.content);
    } catch (err) {
      console.error('Erro ao abrir PDF de NF PJ:', err);
      toast.error('Não foi possível carregar o PDF da Nota Fiscal.');
    } finally {
      setViewingPjPdfDocKey(null);
    }
  };

  return (
    <div className="bg-white rounded-xl shadow-md overflow-hidden space-y-0">
      {/* Sub-Navegação do Financeiro */}
      <div className="p-4 border-b border-gray-200 bg-slate-900 text-white flex flex-col md:flex-row md:items-center justify-start gap-4">
        {/* Botoes de Sub-Aba */}
        <div className="flex items-center gap-2 bg-slate-800/80 p-1 rounded-xl border border-slate-700 flex-wrap">
          <button
            onClick={() => setActiveSubTab('estagiarios')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 ${
              activeSubTab === 'estagiarios'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-300 hover:text-white hover:bg-slate-700/50'
            }`}
          >
            <Timer size={15} />
            Folha de Estagiários
          </button>

          {BRANDING.showProfessionalsModule && (
            <button
              onClick={() => setActiveSubTab('repasses_pj')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 ${
                activeSubTab === 'repasses_pj'
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700/50'
              }`}
            >
              <DollarSign size={15} />
              Repasses PJ
              {pjApprovedPayrolls.filter((p) => !p.pago).length > 0 && (
                <span className="bg-emerald-400 text-slate-950 font-extrabold text-[10px] px-1.5 py-0.2 rounded-full">
                  {pjApprovedPayrolls.filter((p) => !p.pago).length}
                </span>
              )}
            </button>
          )}

          {BRANDING.showEmployeesModule && (
            <button
              onClick={() => setActiveSubTab('folha_clt')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 ${
                activeSubTab === 'folha_clt'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700/50'
              }`}
            >
              <Building2 size={15} />
              Folha CLT
            </button>
          )}

          <button
            onClick={() => setActiveSubTab('folhas_unidades')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 ${
              activeSubTab === 'folhas_unidades'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-300 hover:text-white hover:bg-slate-700/50'
            }`}
          >
            <FileText size={15} />
            Folhas por Unidade (Contador)
            {payrollsSummary.pendentesCount > 0 && (
              <span className="bg-amber-500 text-slate-950 font-extrabold text-[10px] px-1.5 py-0.2 rounded-full">
                {payrollsSummary.pendentesCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* SUB-ABA 1: CÁLCULO DE ESTAGIÁRIOS */}
      {activeSubTab === 'estagiarios' && (
        <>
          <div className="p-4 border-b border-gray-100 bg-gray-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-gray-600">Competência:</span>
              <input
                type="month"
                value={filterFinanceMonth}
                onChange={(e) => setFilterFinanceMonth(e.target.value)}
                className="p-1.5 border border-gray-300 rounded-lg text-xs bg-white focus:ring-1 focus:ring-indigo-500"
              />
            </div>
          </div>

          <FolhaEstagiariosPanel items={calculatedInterns} monthKey={monthKey} units={units} />
        </>
      )}

      {/* SUB-ABA: FOLHA CLT (mesma competência/unidade, motor da Apuração Mensal) */}
      {activeSubTab === 'folha_clt' && (
        <>
          <div className="p-4 border-b border-gray-100 flex items-center gap-2">
            <span className="text-xs font-semibold text-gray-600">Competência:</span>
            <input
              type="month"
              value={filterFinanceMonth}
              onChange={(e) => setFilterFinanceMonth(e.target.value)}
              className="p-1.5 border border-gray-300 rounded-lg text-xs bg-white focus:ring-1 focus:ring-indigo-500"
            />
          </div>
          <FolhaCltPanel monthKey={filterFinanceMonth} filterUnit={filterUnit} restrictedUnitIds={restrictedUnitIds} units={units} />
        </>
      )}

      {/* SUB-ABA 2: FOLHAS DE PAGAMENTO POR UNIDADE (CONTADOR SENOGUIN) */}
      {activeSubTab === 'folhas_unidades' && (
        <div className="p-4 space-y-4">
          {/* Header e Ação de Upload */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
            <div>
              <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <Building2 size={18} className="text-indigo-600" />
                Upload de Folhas de Pagamento (Contador Senoguin)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Envio em PDF por unidade com cadastro de mês, valor total, tipo de folha e observações contábeis.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-slate-600 font-medium">Mês:</span>
                <input
                  type="month"
                  value={filterFinanceMonth}
                  onChange={(e) => setFilterFinanceMonth(e.target.value)}
                  className="p-1.5 border border-gray-300 rounded-lg text-xs bg-white focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              <button
                onClick={() => {
                  setUploadUnitTarget(filterUnit !== 'all' ? filterUnit : '');
                  setIsUploadModalOpen(true);
                }}
                className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-md hover:shadow-indigo-200 transition-all cursor-pointer"
              >
                <Plus size={16} />
                Novo Upload de Folha (PDF)
              </button>
            </div>
          </div>

          {/* Cards KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Folhas Enviadas</p>
                <p className="text-xl font-extrabold text-slate-900 mt-0.5">{payrollsSummary.totalCount} arquivos</p>
              </div>
              <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-xl">
                <FileText size={22} />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Valor Acumulado no Mês</p>
                <p className="text-xl font-extrabold text-emerald-700 mt-0.5">
                  {fmtBRL(payrollsSummary.totalValue)}
                </p>
              </div>
              <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl">
                <DollarSign size={22} />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Pendentes de Conferência</p>
                <p className="text-xl font-extrabold text-amber-600 mt-0.5">{payrollsSummary.pendentesCount} folhas</p>
              </div>
              <div className="p-2.5 bg-amber-50 text-amber-600 rounded-xl">
                <AlertCircle size={22} />
              </div>
            </div>
          </div>

          {/* Tabela de Folhas de Pagamento Enviadas */}
          <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white shadow-sm">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 uppercase tracking-wider border-b border-slate-200">
                  <th className="p-3 font-semibold">Unidade</th>
                  <th className="p-3 font-semibold">Competência</th>
                  <th className="p-3 font-semibold">Tipo de Folha</th>
                  <th className="p-3 font-semibold">Valor Total</th>
                  <th className="p-3 font-semibold">Data Pagamento / Notas</th>
                  <th className="p-3 font-semibold">Status</th>
                  <th className="p-3 font-semibold text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPayrolls.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="p-8 text-center text-slate-400">
                      <FileText size={32} className="mx-auto mb-2 text-slate-300" />
                      <p className="font-semibold text-slate-600">Nenhuma folha de pagamento cadastrada para este filtro.</p>
                      <p className="text-xs text-slate-400 mt-1">Clique no botão "Novo Upload de Folha (PDF)" acima para adicionar.</p>
                    </td>
                  </tr>
                ) : (
                  filteredPayrolls.map((payroll) => (
                    <tr key={payroll.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="p-3 font-bold text-slate-900">
                        <div className="flex items-center gap-2">
                          <Building2 size={16} className="text-indigo-600 shrink-0" />
                          <span>{payroll.unit_name || unitName(payroll.unit_id)}</span>
                        </div>
                      </td>

                      <td className="p-3 font-mono font-semibold text-slate-700">
                        <div className="flex items-center gap-1.5">
                          <Calendar size={14} className="text-slate-400" />
                          <span>{payroll.competencia}</span>
                        </div>
                      </td>

                      <td className="p-3 text-slate-700">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 text-slate-800 rounded-lg text-[11px] font-medium">
                          <Tag size={12} className="text-indigo-500" />
                          {getTipoFolhaLabel(payroll.tipo_folha)}
                        </span>
                      </td>

                      <td className="p-3 font-bold text-emerald-700 font-mono text-sm">
                        {typeof payroll.valor === 'number'
                          ? fmtBRL(payroll.valor)
                          : payroll.valor}
                      </td>

                      <td className="p-3 text-slate-600 max-w-xs">
                        {payroll.data_pagamento && (
                          <div className="text-[10px] text-slate-500 font-semibold mb-0.5">
                            Pago em: {new Date(payroll.data_pagamento + 'T00:00:00').toLocaleDateString('pt-BR')}
                          </div>
                        )}
                        {payroll.observacoes ? (
                          <span className="text-[11px] text-slate-700 italic truncate block">{payroll.observacoes}</span>
                        ) : (
                          <span className="text-[10px] text-slate-400 italic">Sem notas adicionais</span>
                        )}
                      </td>

                      <td className="p-3">
                        <select
                          value={payroll.status || 'pendente'}
                          onChange={(e) => handleStatusChange(payroll.id, e.target.value)}
                          className={`text-[11px] font-bold rounded-lg border px-2 py-1 cursor-pointer transition-colors ${
                            payroll.status === 'aprovado'
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                              : payroll.status === 'conferido'
                              ? 'bg-blue-50 border-blue-300 text-blue-800'
                              : payroll.status === 'semipronto'
                              ? 'bg-purple-50 border-purple-300 text-purple-800'
                              : 'bg-amber-50 border-amber-300 text-amber-800'
                          }`}
                        >
                          <option value="semipronto">📥 Semipronto</option>
                          <option value="pendente">⏳ Pendente</option>
                          <option value="conferido">🔍 Conferido</option>
                          <option value="aprovado">✅ Aprovado</option>
                        </select>
                      </td>

                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => setViewingPayrollDoc(payroll)}
                            className="p-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1"
                            title="Visualizar PDF sem baixar"
                          >
                            <Eye size={14} />
                            Ver PDF
                          </button>

                          {payroll.content && (
                            <a
                              href={payroll.content}
                              download={payroll.file_name || `folha-${payroll.unit_id}-${payroll.competencia}.pdf`}
                              className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors"
                              title="Baixar arquivo PDF"
                            >
                              <Download size={14} />
                            </a>
                          )}

                          <button
                            onClick={() => handleDeletePayroll(payroll.id)}
                            className="p-1.5 hover:bg-red-50 text-slate-400 hover:text-red-600 rounded-lg transition-colors"
                            title="Excluir folha"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-ABA 3: REPASSES A PROFISSIONAIS PJ (FAÇAAMIGOS / GRUPO IB) */}
      {activeSubTab === 'repasses_pj' && (
        <div className="p-4 space-y-4">
          <div className="p-4 bg-gray-50 rounded-xl border border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-gray-600">Competência:</span>
              <input
                type="month"
                value={filterFinanceMonth}
                onChange={(e) => setFilterFinanceMonth(e.target.value)}
                className="p-1.5 border border-gray-300 rounded-lg text-xs bg-white font-medium"
              />
              <button
                onClick={() => setShowNfseModal(true)}
                className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-2 px-3 rounded-lg text-xs"
              >
                <Upload size={14} /> Lançar nota recebida
              </button>
            </div>

            <div className="flex items-center gap-4 text-xs">
              <div className="bg-white px-3 py-1.5 rounded-lg border border-slate-200 shadow-sm">
                <span className="text-slate-500 mr-1.5">Total Aprovado RH:</span>
                <strong className="text-slate-800">
                  {pjApprovedPayrolls.reduce((acc, p) => acc + p.valor, 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                </strong>
              </div>
              <div className="bg-emerald-50 px-3 py-1.5 rounded-lg border border-emerald-200 shadow-sm">
                <span className="text-emerald-700 mr-1.5">Liquidado:</span>
                <strong className="text-emerald-800">
                  {pjApprovedPayrolls.filter(p => p.pago).reduce((acc, p) => acc + p.valor, 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                </strong>
              </div>
              <div className="bg-amber-50 px-3 py-1.5 rounded-lg border border-amber-200 shadow-sm">
                <span className="text-amber-700 mr-1.5">A Pagar:</span>
                <strong className="text-amber-800">
                  {pjApprovedPayrolls.filter(p => !p.pago).reduce((acc, p) => acc + p.valor, 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                </strong>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <th className="p-3 font-semibold">Prestador / Razão Social</th>
                  <th className="p-3 font-semibold">Unidade</th>
                  <th className="p-3 font-semibold">NFSe</th>
                  <th className="p-3 font-semibold">Dados Bancários / Chave PIX</th>
                  <th className="p-3 font-semibold text-right">Valor da Apuração</th>
                  <th className="p-3 font-semibold text-center">Status Financeiro</th>
                  <th className="p-3 font-semibold text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pjApprovedPayrolls.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-400">
                      Nenhuma Nota Fiscal de prestador PJ aprovada pelo RH nesta competência ({filterFinanceMonth}).
                    </td>
                  </tr>
                ) : (
                  pjApprovedPayrolls.map((item) => {
                    const isMarking = markingPjPaidDocKey === item.docKey;
                    const isViewing = viewingPjPdfDocKey === item.docKey;
                    const p = item.professional;

                    return (
                      <tr key={item.docKey} className="hover:bg-slate-50 transition-colors">
                        <td className="p-3 font-medium text-slate-800">
                          <div className="font-bold">{p.name}</div>
                          {p.razaoSocial && p.razaoSocial !== p.name && (
                            <div className="text-[11px] text-slate-500 font-normal">{p.razaoSocial}</div>
                          )}
                          <div className="text-[10px] text-slate-400">{p.cnpj || p.cpf || '—'}</div>
                        </td>

                        <td className="p-3 text-slate-600 font-medium">
                          {unitName(p.unitId)}
                        </td>

                        <td className="p-3">
                          <div className="flex flex-col gap-1">
                            <span className="text-[11px] font-semibold text-slate-700">
                              {item.meta?.numeroNf ? `NF #${item.meta.numeroNf}` : 'NFSe (PDF)'}
                            </span>
                            <button
                              onClick={() => handleViewPjPdf(item)}
                              disabled={isViewing}
                              className="inline-flex items-center gap-1 text-[10px] text-teal-700 hover:text-teal-900 underline font-semibold disabled:opacity-50"
                            >
                              <Eye size={11} /> {isViewing ? 'Abrindo...' : 'Visualizar NF'}
                            </button>
                          </div>
                        </td>

                        <td className="p-3 text-slate-600 text-[11px]">
                          {p.pixKey ? (
                            <div>
                              <span className="text-[10px] text-slate-400 font-semibold uppercase">PIX: </span>
                              <span className="font-mono font-bold text-slate-700 select-all">{p.pixKey}</span>
                            </div>
                          ) : (
                            <div className="text-slate-400 italic">PIX não informado</div>
                          )}
                          {p.bankName && (
                            <div className="text-[10px] text-slate-500">
                              {p.bankName} • Ag: {p.bankAgency || '—'} • CC: {p.bankAccount || '—'}
                            </div>
                          )}
                        </td>

                        <td className="p-3 text-right font-extrabold text-teal-800 text-sm">
                          {fmtBRL(item.valor)}
                          {item.semApuracao && (
                            <div className="text-[10px] font-semibold text-amber-700">Sem módulos previstos — valor da NF</div>
                          )}
                          {item.diverge && (
                            <div className="text-[10px] font-semibold text-red-600">NF informa {fmtBRL(item.nfValor)} (diverge)</div>
                          )}
                        </td>

                        <td className="p-3 text-center">
                          {item.pago ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                              <CheckCircle2 size={12} /> Pago {item.pagoAt ? `em ${new Date(item.pagoAt).toLocaleDateString('pt-BR')}` : ''}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                              Aguardando Pagamento
                            </span>
                          )}
                        </td>

                        <td className="p-3 text-right">
                          <button
                            onClick={() => handleTogglePjPaid(item)}
                            disabled={isMarking}
                            className={`inline-flex items-center gap-1 text-[11px] font-bold px-3 py-1.5 rounded-lg transition-colors shadow-sm disabled:opacity-50 ${
                              item.pago
                                ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            }`}
                          >
                            {isMarking ? (
                              'Salvando...'
                            ) : item.pago ? (
                              'Estornar'
                            ) : (
                              <>
                                <CheckCircle2 size={13} /> Confirmar Pagamento
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL DE UPLOAD DE FOLHA EM PDF POR UNIDADE (SEM LOGIN) */}
      <PublicPayrollUploadModal
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        units={units}
        initialUnitId={uploadUnitTarget}
      />

      {/* Nota de PJ recebida por fora (WhatsApp, e-mail) */}
      <NfseUploadModal
        isOpen={showNfseModal}
        initialCompetencia={filterFinanceMonth}
        branding={BRANDING}
        onClose={() => { setShowNfseModal(false); fetchData(); }}
      />

      {/* MODAL DE VISUALIZAÇÃO INTEGRADA DE PDF */}
      <PayrollPdfViewerModal
        isOpen={!!viewingPayrollDoc}
        onClose={() => setViewingPayrollDoc(null)}
        document={viewingPayrollDoc}
      />
    </div>
  );
}

