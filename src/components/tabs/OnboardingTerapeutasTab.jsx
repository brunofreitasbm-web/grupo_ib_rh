import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useBackLayers } from '../../hooks/useBackHandler';
import { UserPlus, ListChecks, Plus, X, Check, Ban, Loader2, Trash2, Pencil, ArrowUp, ArrowDown, BadgeCheck } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../../supabase';
import { BRANDING } from '../../config/branding';
import { createDebounced } from '../../utils/debounce';
import { getFriendlyDbErrorMessage } from '../../utils/mappings';
import {
  HIRE_DEADLINE_DAYS,
  computeHireDueAt,
  getHireDeadlineState,
  mapOnboardingFromDb,
  ONBOARDING_SELECT_FIELDS,
} from '../../utils/onboardingTerapeutas';

// Onboarding de terapeutas para contratação nos Playgrounds (Deliberação 3):
// requisitos apresentados -> aceite -> contratação efetivada (até 7 dias após o aceite).
// A lista de requisitos é editável aqui (tabela onboarding_requirements), não fica no código.

const STATUS_META = {
  requisitos_apresentados: { label: 'Requisitos apresentados', cls: 'bg-sky-100 text-sky-800' },
  aceito: { label: 'Aceitou — aguarda contratação', cls: 'bg-amber-100 text-amber-800' },
  contratado: { label: 'Contratado', cls: 'bg-emerald-100 text-emerald-800' },
  cancelado: { label: 'Cancelado', cls: 'bg-slate-100 text-slate-600' },
};

const DEADLINE_BADGE = {
  ok: (d) => ({ text: `${d} dia(s) restantes`, cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }),
  proximo: (d) => ({ text: `Vence em ${d} dia(s)`, cls: 'bg-amber-50 text-amber-800 border-amber-200' }),
  vencido: () => ({ text: 'Prazo vencido', cls: 'bg-red-50 text-red-700 border-red-200' }),
};

const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

const emptyForm = { unitId: '', name: '', email: '', phone: '' };

export default function OnboardingTerapeutasTab({ filterUnit, restrictedUnitIds = [], units = [] }) {
  const [onboardings, setOnboardings] = useState([]);
  const [requirements, setRequirements] = useState([]);
  const [professionals, setProfessionals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [form, setForm] = useState(null); // null = fechado
  const [showReqs, setShowReqs] = useState(false);
  const [newReq, setNewReq] = useState('');
  const [hireDraft, setHireDraft] = useState(null); // { id, professionalId }

  useBackLayers([
    { active: !!form, back: () => setForm(null) },
    { active: showReqs, back: () => setShowReqs(false) },
    { active: !!hireDraft, back: () => setHireDraft(null) },
  ]);

  const unitById = useMemo(() => Object.fromEntries(units.map((u) => [u.id, u])), [units]);
  const workspaceId = (unitId) => unitById[unitId]?.workspaceId || BRANDING.id;

  const fetchAll = useCallback(async () => {
    try {
      const [onb, req, pro] = await Promise.all([
        supabase.from('professional_onboardings').select(ONBOARDING_SELECT_FIELDS).order('created_at', { ascending: false }),
        supabase.from('onboarding_requirements').select('id, workspace_id, label, sort_order, active').order('sort_order').order('created_at'),
        supabase.from('professionals').select('id, unit_id, name').order('name'),
      ]);
      if (onb.error) throw onb.error;
      if (req.error) throw req.error;
      setOnboardings((onb.data || []).map(mapOnboardingFromDb).filter((o) => !restrictedUnitIds.includes(o.unitId)));
      setRequirements(req.data || []);
      setProfessionals(pro.data || []);
    } catch (err) {
      console.error('Erro ao carregar onboarding de terapeutas:', err?.message || err);
      toast.error(getFriendlyDbErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [restrictedUnitIds]);

  useEffect(() => {
    const onChange = createDebounced(() => fetchAll());
    fetchAll();
    const channel = supabase
      .channel('onboarding-terapeutas-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'professional_onboardings' }, onChange)
      .subscribe();
    return () => { onChange.cancel(); supabase.removeChannel(channel); };
  }, [fetchAll]);

  const visible = useMemo(
    () => onboardings.filter((o) => filterUnit === 'all' || !filterUnit || o.unitId === filterUnit),
    [onboardings, filterUnit]
  );

  // Requisitos do workspace da unidade escolhida (ativos, em ordem).
  const activeRequirementsFor = (unitId) =>
    requirements.filter((r) => r.active && r.workspace_id === workspaceId(unitId));

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!form.unitId || !form.name.trim()) { toast.error('Informe a unidade e o nome do terapeuta.'); return; }
    const reqs = activeRequirementsFor(form.unitId);
    if (reqs.length === 0) {
      toast.error('Cadastre ao menos um requisito ativo antes de iniciar um onboarding.');
      return;
    }
    setBusyId('new');
    try {
      const { error } = await supabase.from('professional_onboardings').insert({
        workspace_id: workspaceId(form.unitId),
        unit_id: form.unitId,
        candidate_name: form.name.trim(),
        candidate_email: form.email.trim() || null,
        candidate_phone: form.phone.trim() || null,
        status: 'requisitos_apresentados',
        requirements_snapshot: reqs.map((r) => r.label),
        requirements_presented_at: new Date().toISOString(),
      });
      if (error) throw error;
      toast.success('Onboarding iniciado. Requisitos apresentados registrados.');
      setForm(null);
      fetchAll();
    } catch (err) {
      console.error(err);
      toast.error(getFriendlyDbErrorMessage(err));
    } finally { setBusyId(null); }
  };

  const transition = async (id, fromStatus, patch, okMsg) => {
    setBusyId(id);
    try {
      const { data, error } = await supabase
        .from('professional_onboardings').update(patch).eq('id', id).eq('status', fromStatus).select('id');
      if (error) throw error;
      if (!data || data.length === 0) { toast.error('Este onboarding mudou de situação. Atualize a tela.'); }
      else toast.success(okMsg);
      fetchAll();
    } catch (err) {
      console.error(err);
      toast.error(getFriendlyDbErrorMessage(err));
    } finally { setBusyId(null); }
  };

  const handleAccept = (o) => {
    const now = new Date().toISOString();
    return transition(o.id, 'requisitos_apresentados',
      { status: 'aceito', accepted_at: now, hire_due_at: computeHireDueAt(now) },
      `Aceite registrado. Contratar até ${fmtDateTime(computeHireDueAt(now))}.`);
  };

  const handleHire = async () => {
    const { id, professionalId } = hireDraft;
    setHireDraft(null);
    await transition(id, 'aceito',
      { status: 'contratado', hired_at: new Date().toISOString(), professional_id: professionalId || null },
      'Contratação registrada.');
  };

  const handleCancel = (o) => {
    if (!window.confirm(`Cancelar o onboarding de ${o.candidateName}?`)) return;
    return transition(o.id, o.status, { status: 'cancelado', cancelled_at: new Date().toISOString() }, 'Onboarding cancelado.');
  };

  // --- Lista de requisitos (editável) ---
  const wsForReqs = workspaceId(filterUnit && filterUnit !== 'all' ? filterUnit : units[0]?.id);
  const reqsOfWorkspace = requirements.filter((r) => r.workspace_id === wsForReqs);

  const addRequirement = async () => {
    const label = newReq.trim();
    if (!label) return;
    const nextOrder = reqsOfWorkspace.reduce((m, r) => Math.max(m, r.sort_order), 0) + 1;
    const { error } = await supabase.from('onboarding_requirements').insert({ workspace_id: wsForReqs, label, sort_order: nextOrder });
    if (error) { toast.error(getFriendlyDbErrorMessage(error)); return; }
    setNewReq('');
    fetchAll();
  };
  const updateRequirement = async (id, patch) => {
    const { error } = await supabase.from('onboarding_requirements').update(patch).eq('id', id);
    if (error) toast.error(getFriendlyDbErrorMessage(error)); else fetchAll();
  };
  const renameRequirement = (r) => {
    const label = window.prompt('Editar requisito:', r.label);
    if (label && label.trim() && label.trim() !== r.label) updateRequirement(r.id, { label: label.trim() });
  };
  const removeRequirement = async (r) => {
    if (!window.confirm('Remover este requisito? Onboardings já iniciados mantêm a lista que foi apresentada.')) return;
    const { error } = await supabase.from('onboarding_requirements').delete().eq('id', r.id);
    if (error) toast.error(getFriendlyDbErrorMessage(error)); else fetchAll();
  };
  const moveRequirement = async (idx, dir) => {
    const a = reqsOfWorkspace[idx]; const b = reqsOfWorkspace[idx + dir];
    if (!a || !b) return;
    await Promise.all([
      supabase.from('onboarding_requirements').update({ sort_order: b.sort_order }).eq('id', a.id),
      supabase.from('onboarding_requirements').update({ sort_order: a.sort_order }).eq('id', b.id),
    ]);
    fetchAll();
  };

  if (loading) {
    return <div className="flex justify-center items-center py-12"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-teal-600"></div></div>;
  }

  const pendingHire = visible.filter((o) => o.status === 'aceito');
  const overdue = pendingHire.filter((o) => getHireDeadlineState(o).state === 'vencido').length;

  return (
    <div className="bg-white rounded-xl shadow-md overflow-hidden">
      <div className="p-4 border-b border-gray-200 bg-gray-50 flex items-center justify-between flex-wrap gap-2">
        <h2 className="text-lg font-semibold text-gray-700 flex items-center gap-2">
          <UserPlus size={20} className="text-teal-600" /> Onboarding de Terapeutas — Playgrounds
        </h2>
        <div className="flex items-center gap-2">
          <button onClick={() => setShowReqs(true)} className="flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold py-2 px-3 rounded-lg text-xs">
            <ListChecks size={14} /> Requisitos ({reqsOfWorkspace.filter((r) => r.active).length})
          </button>
          <button onClick={() => setForm({ ...emptyForm, unitId: filterUnit && filterUnit !== 'all' ? filterUnit : '' })} className="flex items-center gap-1.5 bg-teal-600 hover:bg-teal-700 text-white font-semibold py-2 px-3 rounded-lg text-xs">
            <Plus size={14} /> Novo onboarding
          </button>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {pendingHire.length > 0 && (
          <div className={`rounded-lg border px-3 py-2 text-xs font-semibold ${overdue ? 'bg-red-50 border-red-200 text-red-800' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
            {pendingHire.length} terapeuta(s) aguardando contratação (prazo de {HIRE_DEADLINE_DAYS} dias após o aceite){overdue ? ` — ${overdue} com prazo vencido` : ''}.
          </div>
        )}

        <div className="overflow-x-auto border border-gray-100 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-gray-50 text-gray-600 border-b border-gray-100">
                <th className="p-3 font-semibold">Terapeuta</th>
                <th className="p-3 font-semibold">Unidade</th>
                <th className="p-3 font-semibold">Situação</th>
                <th className="p-3 font-semibold">Etapas</th>
                <th className="p-3 font-semibold text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {visible.length === 0 ? (
                <tr><td colSpan={5} className="p-6 text-center text-gray-400">Nenhum onboarding registrado.</td></tr>
              ) : visible.map((o) => {
                const st = getHireDeadlineState(o);
                const badge = DEADLINE_BADGE[st.state]?.(st.daysLeft);
                const meta = STATUS_META[o.status] || STATUS_META.requisitos_apresentados;
                const busy = busyId === o.id;
                return (
                  <tr key={o.id} className="hover:bg-slate-50">
                    <td className="p-3 font-semibold text-gray-800">
                      {o.candidateName}
                      {(o.candidateEmail || o.candidatePhone) && <span className="block text-[10px] text-gray-400 font-normal">{[o.candidateEmail, o.candidatePhone].filter(Boolean).join(' • ')}</span>}
                    </td>
                    <td className="p-3 text-gray-600">{unitById[o.unitId]?.name || o.unitId}</td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${meta.cls}`}>{meta.label}</span>
                      {badge && <span className={`ml-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.cls}`}>{badge.text}</span>}
                    </td>
                    <td className="p-3 text-[10px] text-gray-500 leading-relaxed">
                      <div>Requisitos apresentados: {fmtDateTime(o.requirementsPresentedAt)} ({o.requirementsSnapshot.length})</div>
                      <div>Aceite: {fmtDateTime(o.acceptedAt)}</div>
                      <div>Contratação: {o.status === 'contratado' ? fmtDateTime(o.hiredAt) : o.hireDueAt ? `até ${fmtDateTime(o.hireDueAt)}` : '—'}</div>
                    </td>
                    <td className="p-3 text-right">
                      <div className="flex justify-end gap-1.5">
                        {o.status === 'requisitos_apresentados' && (
                          <button disabled={busy} onClick={() => handleAccept(o)} className="px-2 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded text-[10px] font-bold inline-flex items-center gap-1 disabled:opacity-50">
                            {busy ? <Loader2 size={11} className="animate-spin" /> : <Check size={11} />} Registrar aceite
                          </button>
                        )}
                        {o.status === 'aceito' && (
                          <button disabled={busy} onClick={() => setHireDraft({ id: o.id, professionalId: '', unitId: o.unitId })} className="px-2 py-1 bg-teal-50 text-teal-700 hover:bg-teal-100 rounded text-[10px] font-bold inline-flex items-center gap-1 disabled:opacity-50">
                            <BadgeCheck size={11} /> Registrar contratação
                          </button>
                        )}
                        {(o.status === 'requisitos_apresentados' || o.status === 'aceito') && (
                          <button disabled={busy} onClick={() => handleCancel(o)} className="px-2 py-1 bg-rose-50 text-rose-700 hover:bg-rose-100 rounded text-[10px] font-bold inline-flex items-center gap-1 disabled:opacity-50">
                            <Ban size={11} /> Cancelar
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {form && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <form onSubmit={handleCreate} className="bg-white rounded-2xl shadow-2xl p-5 w-full max-w-md relative space-y-3">
            <button type="button" onClick={() => setForm(null)} className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 rounded-full p-1.5 border border-gray-200" aria-label="Fechar"><X size={18} /></button>
            <h3 className="text-base font-bold text-gray-800">Novo onboarding de terapeuta</h3>
            <p className="text-[11px] text-gray-500">Os requisitos ativos serão apresentados e registrados com a data de agora.</p>
            <div>
              <label className="block text-[10px] font-medium text-gray-500 mb-1">Unidade (Playground)</label>
              <select required value={form.unitId} onChange={(e) => setForm({ ...form, unitId: e.target.value })} className="w-full p-2 border border-gray-300 rounded-lg text-xs bg-white">
                <option value="">Selecione...</option>
                {units.filter((u) => !restrictedUnitIds.includes(u.id)).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-medium text-gray-500 mb-1">Nome do terapeuta</label>
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full p-2 border border-gray-300 rounded-lg text-xs" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-medium text-gray-500 mb-1">E-mail</label>
                <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full p-2 border border-gray-300 rounded-lg text-xs" />
              </div>
              <div>
                <label className="block text-[10px] font-medium text-gray-500 mb-1">Telefone</label>
                <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full p-2 border border-gray-300 rounded-lg text-xs" />
              </div>
            </div>
            {form.unitId && (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                <p className="text-[10px] font-semibold text-slate-600 mb-1">Requisitos que serão apresentados</p>
                {activeRequirementsFor(form.unitId).length === 0
                  ? <p className="text-[11px] text-red-600">Nenhum requisito ativo. Cadastre em “Requisitos”.</p>
                  : <ol className="list-decimal pl-4 text-[11px] text-slate-700 space-y-0.5">{activeRequirementsFor(form.unitId).map((r) => <li key={r.id}>{r.label}</li>)}</ol>}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setForm(null)} className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold py-1.5 px-3 rounded-lg text-xs">Cancelar</button>
              <button type="submit" disabled={busyId === 'new'} className="bg-teal-600 hover:bg-teal-700 text-white font-semibold py-1.5 px-3 rounded-lg text-xs disabled:opacity-50">Apresentar requisitos</button>
            </div>
          </form>
        </div>
      )}

      {hireDraft && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl p-5 w-full max-w-sm relative space-y-3">
            <button onClick={() => setHireDraft(null)} className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 rounded-full p-1.5 border border-gray-200" aria-label="Fechar"><X size={18} /></button>
            <h3 className="text-base font-bold text-gray-800">Registrar contratação</h3>
            <p className="text-[11px] text-gray-500">Se o terapeuta já tem cadastro em Profissionais PJ, vincule-o aqui. É opcional.</p>
            <select value={hireDraft.professionalId} onChange={(e) => setHireDraft({ ...hireDraft, professionalId: e.target.value })} className="w-full p-2 border border-gray-300 rounded-lg text-xs bg-white">
              <option value="">Sem vínculo por enquanto</option>
              {professionals.filter((p) => p.unit_id === hireDraft.unitId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <div className="flex justify-end gap-2">
              <button onClick={() => setHireDraft(null)} className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold py-1.5 px-3 rounded-lg text-xs">Voltar</button>
              <button onClick={handleHire} className="bg-teal-600 hover:bg-teal-700 text-white font-semibold py-1.5 px-3 rounded-lg text-xs">Confirmar contratação</button>
            </div>
          </div>
        </div>
      )}

      {showReqs && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl p-5 w-full max-w-lg relative max-h-[90vh] flex flex-col">
            <button onClick={() => setShowReqs(false)} className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 rounded-full p-1.5 border border-gray-200" aria-label="Fechar"><X size={18} /></button>
            <h3 className="text-base font-bold text-gray-800 mb-1">Requisitos para terapeutas</h3>
            <p className="text-[11px] text-gray-500 mb-3">Lista apresentada ao terapeuta no onboarding. Mudanças valem para os próximos onboardings; os já iniciados guardam a lista que foi apresentada.</p>
            <div className="flex-1 overflow-y-auto space-y-1.5 mb-3">
              {reqsOfWorkspace.length === 0 && <p className="text-xs text-gray-400 italic text-center py-4">Nenhum requisito cadastrado ainda.</p>}
              {reqsOfWorkspace.map((r, i) => (
                <div key={r.id} className={`flex items-center gap-1.5 border rounded-lg px-2 py-1.5 text-xs ${r.active ? 'bg-white' : 'bg-slate-50 text-slate-400'}`}>
                  <span className="flex-1 leading-snug">{r.label}</span>
                  <button onClick={() => moveRequirement(i, -1)} disabled={i === 0} className="p-1 text-slate-500 disabled:opacity-30" aria-label="Subir"><ArrowUp size={12} /></button>
                  <button onClick={() => moveRequirement(i, 1)} disabled={i === reqsOfWorkspace.length - 1} className="p-1 text-slate-500 disabled:opacity-30" aria-label="Descer"><ArrowDown size={12} /></button>
                  <button onClick={() => renameRequirement(r)} className="p-1 text-blue-600" aria-label="Editar"><Pencil size={12} /></button>
                  <button onClick={() => updateRequirement(r.id, { active: !r.active })} className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-slate-100 text-slate-600">{r.active ? 'Desativar' : 'Ativar'}</button>
                  <button onClick={() => removeRequirement(r)} className="p-1 text-red-600" aria-label="Remover"><Trash2 size={12} /></button>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input value={newReq} onChange={(e) => setNewReq(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addRequirement(); } }} placeholder="Novo requisito" className="flex-1 p-2 border border-gray-300 rounded-lg text-xs" />
              <button onClick={addRequirement} className="bg-teal-600 hover:bg-teal-700 text-white font-semibold py-1.5 px-3 rounded-lg text-xs inline-flex items-center gap-1"><Plus size={12} /> Adicionar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
