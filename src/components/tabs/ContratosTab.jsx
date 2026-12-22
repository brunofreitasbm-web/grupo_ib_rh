import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  FileSignature, FileStack, Upload, Download, ShieldCheck, ExternalLink, Loader2, AlertTriangle, CheckCircle2, Search, Lock, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../../supabase';
import {
  INTERN_SELECT_FIELDS, mapInternFromDb, PROFESSIONAL_SELECT_FIELDS, mapProfessionalFromDb,
  EMPLOYEE_SELECT_FIELDS, mapEmployeeFromDb, mapDependentFromDb,
} from '../../utils/mappings';
import { BRANDING } from '../../config/branding';
import {
  CONTRACT_PACKAGE_TYPES, PACKAGE_DOC_KEY, INTERN_PACKAGE_DOC_KEY, PACKAGE_STATUS,
} from '../../config/contractPackages';
import {
  planPackage, selectedDocs, getMissingPackageFields, getPackageWarnings, signatoriesFor, computeSnapshotHash,
  formatVerificationCode, sha256Hex, bytesToDataUrl, isPdfBytes, detectDigitalSignature, resolvePackageStatus,
  GOVBR_SIGN_URL, ITI_VALIDATOR_URL,
} from '../../utils/contractPackage';
import { generatePackagePdf } from '../../utils/contractPackageBuilder';
import { getEmployeeDocumentHtml } from '../../utils/cltDocuments';
import { getProfessionalContractHtml } from '../../utils/professionalContract';
import { INTERNAL_RULES, RULES_DOC_KEY, getInternalRulesHtml } from '../../config/internalRules';
import { useBackLayers } from '../../hooks/useBackHandler';
import DocumentosTab from './DocumentosTab';
import DocumentosFuncionariosTab from './DocumentosFuncionariosTab';
import DocumentosProfissionaisTab from './DocumentosProfissionaisTab';

// Menu "Contratos": um pacote de contratação por pessoa (Estágio, PJ, CLT),
// gerado como UM PDF com capa/índice, rodapé contínuo e uma única página de
// assinatura. O PDF (gerado e, depois, o assinado) fica no mesmo registro do
// dossiê da pessoa — doc_key 'pacote-contratacao' — então existe sempre um
// arquivo só por pessoa.

const isInactive = (type, p) => (type === 'clt' ? p.status === 'desligado' : p.active === false);

const TAB_ORDER = ['estagio', 'pj', 'clt'];

const SOURCES = {
  estagio: {
    load: async () => {
      const { data, error } = await supabase.from('interns').select(`${INTERN_SELECT_FIELDS}, documents`).order('name');
      if (error) throw error;
      const people = (data || []).map(mapInternFromDb);
      const metas = Object.fromEntries(people.map((i) => [i.id, i.documents?.[INTERN_PACKAGE_DOC_KEY] || null]));
      return { people, metas };
    },
    save: async (person, content, meta) => {
      const { error: cErr } = await supabase.from('document_contents').upsert({ intern_id: person.id, doc_key: INTERN_PACKAGE_DOC_KEY, content });
      if (cErr) throw cErr;
      const { data, error } = await supabase.from('interns').select('documents').eq('id', person.id).single();
      if (error) throw error;
      const documents = { ...(data?.documents || {}), [INTERN_PACKAGE_DOC_KEY]: meta };
      const { error: uErr } = await supabase.from('interns').update({ documents }).eq('id', person.id);
      if (uErr) throw uErr;
    },
    fetchContent: async (person) => {
      const { data, error } = await supabase.from('document_contents').select('content').eq('intern_id', person.id).eq('doc_key', INTERN_PACKAGE_DOC_KEY).single();
      if (error) throw error;
      return data?.content;
    },
  },
  pj: {
    load: async () => {
      const [{ data, error }, { data: docs, error: dErr }] = await Promise.all([
        supabase.from('professionals').select(PROFESSIONAL_SELECT_FIELDS).order('name'),
        supabase.from('professional_documents').select('professional_id, meta').eq('doc_key', PACKAGE_DOC_KEY),
      ]);
      if (error) throw error;
      if (dErr) throw dErr;
      const people = (data || []).map(mapProfessionalFromDb);
      return { people, metas: Object.fromEntries((docs || []).map((d) => [d.professional_id, d.meta])) };
    },
    save: async (person, content, meta) => {
      const { error } = await supabase.from('professional_documents').upsert({ professional_id: person.id, doc_key: PACKAGE_DOC_KEY, content, meta });
      if (error) throw error;
    },
    fetchContent: async (person) => {
      const { data, error } = await supabase.from('professional_documents').select('content').eq('professional_id', person.id).eq('doc_key', PACKAGE_DOC_KEY).single();
      if (error) throw error;
      return data?.content;
    },
  },
  clt: {
    load: async () => {
      const [{ data, error }, { data: docs, error: dErr }] = await Promise.all([
        supabase.from('employees').select(EMPLOYEE_SELECT_FIELDS).order('name'),
        supabase.from('employee_documents').select('employee_id, meta').eq('doc_key', PACKAGE_DOC_KEY),
      ]);
      if (error) throw error;
      if (dErr) throw dErr;
      const people = (data || []).map(mapEmployeeFromDb);
      return { people, metas: Object.fromEntries((docs || []).map((d) => [d.employee_id, d.meta])) };
    },
    save: async (person, content, meta) => {
      const { error } = await supabase.from('employee_documents').upsert({ employee_id: person.id, doc_key: PACKAGE_DOC_KEY, content, meta });
      if (error) throw error;
    },
    fetchContent: async (person) => {
      const { data, error } = await supabase.from('employee_documents').select('content').eq('employee_id', person.id).eq('doc_key', PACKAGE_DOC_KEY).single();
      if (error) throw error;
      return data?.content;
    },
  },
};

const subtitleFor = (type, p) => {
  if (type === 'estagio') return [p.course, p.institution].filter(Boolean).join(' • ');
  if (type === 'pj') return [p.profession, p.razaoSocial].filter(Boolean).join(' • ');
  return [p.jobTitle, p.department].filter(Boolean).join(' • ');
};

const downloadDataUrl = (dataUrl, filename) => {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
};

const safeName = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '_').replace(/^_|_$/g, '');

export default function ContratosTab({
  filterUnit = 'all', restrictedUnitIds = [], units = [], branding = BRANDING, getInternDocumentHtml,
  onPrintInternDocument, onViewMinuta, isActive = true, showProfessionals = true, showEmployees = true,
}) {
  const tabs = TAB_ORDER.filter((t) => (t !== 'pj' || showProfessionals) && (t !== 'clt' || showEmployees));
  const [tab, setTab] = useState(tabs[0]);
  const [people, setPeople] = useState([]);
  const [metas, setMetas] = useState({});
  const [hashes, setHashes] = useState({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [selection, setSelection] = useState({});
  const [options, setOptions] = useState({});
  const [itemsText, setItemsText] = useState('');
  const [dependents, setDependents] = useState([]);
  const [showInactive, setShowInactive] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [progress, setProgress] = useState('');
  const [busy, setBusy] = useState(false);

  useBackLayers([{ active: showRules, back: () => setShowRules(false) }]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { people: list, metas: m } = await SOURCES[tab].load();
      setPeople(list.filter((p) => !restrictedUnitIds.includes(p.unitId)));
      setMetas(m);
    } catch (err) {
      console.error('Erro ao carregar contratos:', err?.message || err);
      toast.error('Não foi possível carregar a lista de contratos.');
    } finally {
      setLoading(false);
    }
  }, [tab, restrictedUnitIds]);

  // Recarrega ao voltar para a tela: o cadastro pode ter mudado em outra aba.
  useEffect(() => { if (isActive) load(); }, [load, isActive]);

  const changeTab = (next) => {
    if (next === tab) return;
    setTab(next); setSelectedId(''); setPeople([]); setMetas({});
  };

  // Foto dos dados: recalcula o hash de quem já tem pacote gerado para
  // sinalizar "Desatualizado" quando o cadastro mudou depois da geração.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const next = {};
      for (const p of people) {
        const meta = metas[p.id];
        if (!meta?.snapshotHash) continue;
        next[p.id] = await computeSnapshotHash({ type: tab, person: p, docKeys: (meta.docs || []).map((d) => d.key), options: meta.options, extra: meta.extra });
      }
      if (!cancelled) setHashes(next);
    })();
    return () => { cancelled = true; };
  }, [people, metas, tab]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return people
      .filter((p) => (showInactive || !isInactive(tab, p)) && (filterUnit === 'all' || p.unitId === filterUnit))
      .filter((p) => !q || String(p.name || '').toLowerCase().includes(q) || String(p.cpf || '').includes(q));
  }, [people, filterUnit, search, showInactive, tab]);

  const person = people.find((p) => p.id === selectedId) || null;
  const unit = units.find((u) => u.id === person?.unitId) || null;
  const meta = person ? metas[person.id] : null;

  useEffect(() => {
    setSelection({});
    setOptions(meta?.options || {});
    setItemsText(meta?.extra?.itemsText || '');
    setDependents([]);
    if (tab === 'clt' && selectedId) {
      supabase.from('employee_dependents').select('*').eq('employee_id', selectedId).then(({ data }) => {
        setDependents((data || []).map(mapDependentFromDb));
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, tab]);

  const plan = useMemo(() => (person ? planPackage(tab, person, selection, options) : []), [tab, person, selection, options]);
  const missing = person ? getMissingPackageFields(tab, person) : [];
  const warnings = person ? getPackageWarnings(tab, person) : [];
  const consentDocs = plan.filter((d) => d.consent);

  const docHtml = useCallback((key) => {
    if (key === RULES_DOC_KEY) return getInternalRulesHtml(tab);
    if (tab === 'estagio') return getInternDocumentHtml ? getInternDocumentHtml(key, person) : '';
    if (tab === 'pj') return getProfessionalContractHtml(person, unit, branding);
    return getEmployeeDocumentHtml(key, {
      employee: person, unit, branding, dependents, extra: { itemsText, imageConsent: options.imageConsent },
    });
  }, [tab, person, unit, branding, dependents, itemsText, options, getInternDocumentHtml]);

  const handleGenerate = async () => {
    if (!person || missing.length) return;
    const docs = selectedDocs(plan);
    if (!docs.length) { toast.error('Selecione ao menos um documento.'); return; }
    if (meta?.status === 'assinado' && !window.confirm('Esta pessoa já tem um pacote ASSINADO. Gerar de novo substitui o arquivo assinado por um novo, sem assinatura. Continuar?')) return;
    setBusy(true);
    try {
      const extra = tab === 'clt' ? { itemsText } : {};
      const docKeys = docs.map((d) => d.key);
      const snapshotHash = await computeSnapshotHash({ type: tab, person, docKeys, options, extra });
      const code = formatVerificationCode(await sha256Hex(`${snapshotHash}:${Date.now()}`));
      const consents = consentDocs.map((d) => ({ label: d.consent.label, value: options[d.consent.field] }));
      const def = CONTRACT_PACKAGE_TYPES[tab];
      const { bytes, totalPages } = await generatePackagePdf({
        title: def.title,
        person,
        unitName: unit?.name || '',
        code,
        docs: docs.map((d) => ({ label: d.label, html: docHtml(d.key) })),
        signatories: signatoriesFor(tab, person, unit, branding),
        consents,
        location: branding?.documentLocation,
        onProgress: setProgress,
      });
      setProgress('Salvando no dossiê');
      const newMeta = {
        name: `Pacote de Contratação - ${person.name}.pdf`,
        type: 'pacote',
        status: 'gerado',
        code,
        snapshotHash,
        pdfSha256: await sha256Hex(bytes),
        docs: docs.map((d) => ({ key: d.key, label: d.label })),
        options,
        extra,
        totalPages,
        generatedAt: new Date().toISOString(),
        uploadedAt: new Date().toISOString(),
      };
      const dataUrl = bytesToDataUrl(bytes);
      await SOURCES[tab].save(person, dataUrl, newMeta);
      setMetas((m) => ({ ...m, [person.id]: newMeta }));
      downloadDataUrl(dataUrl, `Pacote_Contratacao_${safeName(person.name)}.pdf`);
      toast.success(`PDF único gerado (${totalPages} páginas) e salvo no dossiê.`);
    } catch (err) {
      console.error('Erro ao gerar pacote:', err);
      toast.error('Não foi possível gerar o PDF único.');
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  const handleDownload = async () => {
    if (!person) return;
    try {
      const content = await SOURCES[tab].fetchContent(person);
      if (!content) throw new Error('vazio');
      const suffix = meta?.status === 'assinado' ? '_ASSINADO' : '';
      downloadDataUrl(content, `Pacote_Contratacao_${safeName(person.name)}${suffix}.pdf`);
    } catch (err) {
      console.error('Erro ao baixar pacote:', err);
      toast.error('Não foi possível baixar o PDF.');
    }
  };

  // O PDF assinado é salvo exatamente como veio (sem compressão): qualquer
  // regravação invalidaria a assinatura eletrônica gov.br.
  const handleUploadSigned = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !person || !meta) return;
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!isPdfBytes(bytes)) { toast.error('O arquivo precisa ser um PDF.'); return; }
      const digital = detectDigitalSignature(bytes);
      if (!digital && !window.confirm('Não encontrei assinatura eletrônica neste PDF. Ele é a digitalização do pacote assinado em papel?')) return;
      const signedMeta = {
        ...meta,
        status: 'assinado',
        signatureMode: digital ? 'eletronica' : 'papel',
        signedPdfSha256: await sha256Hex(bytes),
        signedFileName: file.name,
        signedAt: new Date().toISOString(),
        uploadedAt: new Date().toISOString(),
      };
      await SOURCES[tab].save(person, bytesToDataUrl(bytes), signedMeta);
      setMetas((m) => ({ ...m, [person.id]: signedMeta }));
      toast.success(digital ? 'PDF assinado eletronicamente arquivado. Confira a validade em validar.iti.gov.br.' : 'PDF assinado em papel arquivado.');
    } catch (err) {
      console.error('Erro ao anexar pacote assinado:', err);
      toast.error('Não foi possível anexar o PDF assinado.');
    } finally {
      setBusy(false);
    }
  };

  const unitName = (id) => units.find((u) => u.id === id)?.name || '';
  const rules = INTERNAL_RULES[tab];
  const inactive = !!person && isInactive(tab, person);
  const statusOf = (p) => resolvePackageStatus(metas[p.id], hashes[p.id]);
  const personStatus = person ? statusOf(person) : 'sem_pacote';
  const signedButChanged = meta?.status === 'assinado' && hashes[person?.id] && meta.snapshotHash && hashes[person.id] !== meta.snapshotHash;

  return (
    <div className="bg-white rounded-xl shadow-md overflow-hidden">
      <div className="p-4 border-b border-gray-200 bg-gray-50 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-gray-700 flex items-center gap-2">
          <FileSignature size={20} className="text-indigo-600" /> Contratos &amp; Termos
        </h2>
        <div className="flex gap-1 bg-white border border-slate-200 rounded-lg p-1">
          {tabs.map((t) => (
            <button
              key={t}
              onClick={() => changeTab(t)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md ${tab === t ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
            >
              {CONTRACT_PACKAGE_TYPES[t].label}
            </button>
          ))}
        </div>
      </div>

      <div className="p-4 grid grid-cols-1 lg:grid-cols-5 gap-4">
        {/* Lista de pessoas */}
        <div className="lg:col-span-2 border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-2 border-b border-slate-200 bg-slate-50 relative">
            <Search size={13} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome ou CPF"
              className="w-full pl-7 pr-2 py-1.5 text-xs border border-slate-200 rounded-lg"
            />
          </div>
          <label className="flex items-center gap-2 px-3 py-2 text-xs text-slate-600 border-b border-slate-200">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Mostrar inativos e desligados
          </label>
          {loading ? (
            <div className="flex justify-center py-10"><Loader2 className="animate-spin text-indigo-600" size={22} /></div>
          ) : filtered.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-400">Ninguém encontrado nesta aba.</p>
          ) : (
            <ul className="max-h-[560px] overflow-y-auto divide-y divide-slate-100">
              {filtered.map((p) => {
                const st = PACKAGE_STATUS[statusOf(p)];
                const pend = getMissingPackageFields(tab, p).length;
                return (
                  <li key={p.id}>
                    <button
                      onClick={() => setSelectedId(p.id)}
                      className={`w-full text-left px-3 py-2.5 hover:bg-indigo-50/60 ${selectedId === p.id ? 'bg-indigo-50' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-800 truncate">{p.name}</span>
                        <span className={`shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full ${st.className}`}>{st.label}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <span className="text-[10px] text-slate-500 truncate">{[unitName(p.unitId), isInactive(tab, p) ? 'Inativo' : '', subtitleFor(tab, p)].filter(Boolean).join(' • ') || '—'}</span>
                        {pend > 0 && !isInactive(tab, p) && <span className="shrink-0 text-[10px] text-amber-700">{pend} pendência(s)</span>}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Montagem do pacote */}
        <div className="lg:col-span-3">
          {!person ? (
            <div className="h-full min-h-[240px] border border-dashed border-slate-300 rounded-xl flex flex-col items-center justify-center text-center p-6 text-slate-400">
              <FileStack size={28} className="mb-2" />
              <p className="text-xs">Selecione uma pessoa para montar o pacote de contratação.<br />Todos os documentos saem em <strong>um único PDF</strong>, com uma só assinatura.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-800">{person.name}</h3>
                  <p className="text-[11px] text-slate-500">{subtitleFor(tab, person)}{unit?.name ? ` • ${unit.name}` : ''}</p>
                </div>
                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${PACKAGE_STATUS[personStatus].className}`}>{PACKAGE_STATUS[personStatus].label}</span>
              </div>

              {meta?.status && (
                <div className="text-[11px] bg-slate-50 border border-slate-200 rounded-lg p-2.5 space-y-0.5">
                  <p>Código: <span className="font-mono">{meta.code}</span> • {meta.totalPages} páginas • gerado em {new Date(meta.generatedAt).toLocaleString('pt-BR')}</p>
                  {meta.status === 'assinado' && (
                    <p className="text-emerald-700 flex items-center gap-1">
                      <CheckCircle2 size={12} /> Assinado em {new Date(meta.signedAt).toLocaleString('pt-BR')} ({meta.signatureMode === 'eletronica' ? 'assinatura eletrônica' : 'papel digitalizado'})
                    </p>
                  )}
                  {personStatus === 'desatualizado' && <p className="text-rose-700">O cadastro mudou depois da geração. Gere o pacote de novo antes de enviar para assinatura.</p>}
                  {signedButChanged && <p className="text-amber-700">O cadastro mudou depois da assinatura. Avalie se é preciso um aditivo.</p>}
                </div>
              )}

              {missing.length > 0 && (
                <div className="text-[11px] bg-amber-50 border border-amber-200 text-amber-800 rounded-lg p-2.5">
                  <p className="font-semibold flex items-center gap-1"><AlertTriangle size={12} /> Complete o cadastro para gerar o pacote:</p>
                  <p>{missing.join(', ')}.</p>
                </div>
              )}
              {warnings.map((w) => (
                <p key={w} className="text-[11px] bg-sky-50 border border-sky-200 text-sky-800 rounded-lg p-2.5">{w}</p>
              ))}

              <div className="border border-slate-200 rounded-xl">
                <p className="px-3 py-2 text-[11px] font-semibold text-slate-600 border-b border-slate-100 bg-slate-50">Documentos do pacote (na ordem do PDF)</p>
                <ul className="divide-y divide-slate-100">
                  {plan.map((d) => (
                    <li key={d.key} className="px-3 py-2">
                      <label className="flex items-center gap-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={d.selected}
                          disabled={d.required || (d.key === 'termo_biometria_lgpd' && options.biometricConsent === 'nao_autoriza')}
                          onChange={(e) => setSelection((s) => ({ ...s, [d.key]: e.target.checked }))}
                        />
                        <span className="flex-1">{d.label}</span>
                        {d.required && <span className="text-[10px] text-slate-400 flex items-center gap-0.5"><Lock size={10} /> obrigatório</span>}
                      </label>
                      {d.needsItems && d.selected && (
                        <textarea
                          value={itemsText}
                          onChange={(e) => setItemsText(e.target.value)}
                          placeholder="Itens entregues (equipamentos, uniformes, EPIs com nº do CA)"
                          rows={2}
                          className="mt-1.5 w-full text-xs border border-slate-200 rounded-lg p-2"
                        />
                      )}
                      {d.consent && (
                        <div className="mt-1.5 ml-6 flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                          <span className="font-semibold">Escolha da pessoa:</span>
                          {[['autoriza', 'Autoriza'], ['nao_autoriza', 'Não autoriza'], ['', 'Marcar no papel']].map(([v, l]) => (
                            <label key={v || 'blank'} className="flex items-center gap-1">
                              <input
                                type="radio"
                                name={`consent-${d.consent.field}`}
                                checked={(options[d.consent.field] || '') === v}
                                onChange={() => setOptions((o) => ({ ...o, [d.consent.field]: v || undefined }))}
                              />
                              {l}
                            </label>
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                  {tab === 'clt' && (
                    <li className="px-3 py-2 text-[11px] text-slate-500">
                      Vale-transporte: {person.vtOpted ? 'opta pelo benefício' : 'não opta (a renúncia também é assinada)'} — conforme o cadastro.
                    </li>
                  )}
                  {!rules.aprovado && (
                    <li className="px-3 py-2 text-xs text-amber-800 bg-amber-50 flex flex-wrap items-center justify-between gap-2">
                      <span>{rules.titulo}: rascunho, ainda fora do PDF</span>
                      <button type="button" onClick={() => setShowRules(true)} className="font-semibold underline">Ler rascunho</button>
                    </li>
                  )}
                </ul>
              </div>

              {progress && (
                <p className="text-[11px] text-indigo-700 flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> {progress}</p>
              )}

              <div className="flex flex-wrap gap-2 justify-end">
                {meta?.status && (
                  <button onClick={handleDownload} disabled={busy} className="px-3 py-2 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg flex items-center gap-1.5 disabled:opacity-40">
                    <Download size={13} /> Baixar PDF{meta.status === 'assinado' ? ' assinado' : ''}
                  </button>
                )}
                {meta?.status && (
                  <label className={`px-3 py-2 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg flex items-center gap-1.5 cursor-pointer ${busy ? 'opacity-40 pointer-events-none' : ''}`}>
                    <Upload size={13} /> Anexar PDF assinado
                    <input type="file" accept="application/pdf" className="hidden" onChange={handleUploadSigned} />
                  </label>
                )}
                <button
                  onClick={handleGenerate}
                  disabled={busy || inactive || missing.length > 0}
                  className="px-3 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg flex items-center gap-1.5 disabled:opacity-40"
                >
                  {busy ? <Loader2 size={13} className="animate-spin" /> : <FileStack size={13} />} {meta?.status ? 'Gerar novamente' : 'Gerar PDF único'}
                </button>
              </div>

              <div className="text-[11px] bg-indigo-50/60 border border-indigo-100 rounded-lg p-2.5 text-slate-600 space-y-1">
                <p className="font-semibold text-indigo-800 flex items-center gap-1"><ShieldCheck size={12} /> Assinatura</p>
                <p><strong>Preferencial, gov.br:</strong> envie o PDF à pessoa; cada signatário assina o arquivo inteiro, uma vez, no Assinador gov.br (conta prata ou ouro). Depois anexe aqui o PDF assinado, sem editar nem reimprimir.</p>
                <p><strong>Alternativa, papel:</strong> imprima, colha a rubrica em todas as páginas e a assinatura na página final, digitalize e anexe.</p>
                <p className="flex flex-wrap gap-3">
                  <a href={GOVBR_SIGN_URL} target="_blank" rel="noreferrer" className="text-indigo-700 underline flex items-center gap-0.5">Assinatura gov.br <ExternalLink size={10} /></a>
                  <a href={ITI_VALIDATOR_URL} target="_blank" rel="noreferrer" className="text-indigo-700 underline flex items-center gap-0.5">Validar assinatura (ITI) <ExternalLink size={10} /></a>
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {person && (
        <section className="px-4 pb-4" aria-label="Outros documentos">
          <h3 className="text-sm font-bold text-slate-800 mb-1">Outros documentos</h3>
          <p className="text-xs text-slate-500 mb-3">Itens avulsos de {person.name}, fora do PDF de assinatura única.</p>
          {tab === 'estagio' && <DocumentosTab key={person.id} intern={person} onPrintDocument={onPrintInternDocument} onViewMinuta={onViewMinuta} />}
          {tab === 'pj' && <DocumentosProfissionaisTab key={person.id} professional={person} unit={unit} branding={branding} onChanged={load} />}
          {tab === 'clt' && <DocumentosFuncionariosTab key={person.id} employee={person} unit={unit} dependents={dependents} />}
        </section>
      )}

      {showRules && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-label={rules.titulo}>
          <div className="bg-white rounded-2xl shadow-2xl p-5 w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-base font-bold text-slate-800">{rules.titulo}</h3>
              <button onClick={() => setShowRules(false)} aria-label="Fechar" className="p-1.5 text-slate-400 hover:text-slate-700 rounded-full"><X size={18} /></button>
            </div>
            <p className="my-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">Rascunho versão {rules.versao}. Só entra no PDF de assinatura depois da aprovação do RH e do jurídico.</p>
            {rules.secoes.map((s, i) => (
              <div key={s.titulo} className="mb-4">
                <h4 className="text-sm font-bold text-slate-800 mb-1">{i + 1}. {s.titulo}</h4>
                <ul className="list-disc pl-5 space-y-1 text-sm text-slate-700">{s.itens.map((item) => <li key={item}>{item}</li>)}</ul>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
