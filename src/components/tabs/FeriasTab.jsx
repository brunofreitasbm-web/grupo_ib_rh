import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useBackLayers } from '../../hooks/useBackHandler';
import { ArrowLeft, Printer, Plus, X, RefreshCw } from 'lucide-react';
import { supabase } from '../../supabase';
import {
  mapEmployeeFromDb, EMPLOYEE_LIST_FIELDS,
  mapOccurrenceFromDb,
  mapVacationPeriodFromDb, mapVacationPeriodToDb,
  mapVacationScheduleFromDb, mapVacationScheduleToDb,
  mapHolidayFromDb, getFriendlyDbErrorMessage, mapInternFromDb, INTERN_SELECT_FIELDS,
} from '../../utils/mappings';
import { buildVacationPeriods, validateVacationFractions, validateVacationStart, vacationDeadlines } from '../../utils/cltCalculations';
import { employeeVacationSummary, internRecessSummary, sortVacationRows, VACATION_SITUATION } from '../../utils/vacationOverview';
import { PERSON_TYPES } from '../../utils/teamRoster';
import { getEmployeeDocumentHtml } from '../../utils/cltDocuments';
import { openPrintWindow } from '../../utils/documentPrint';
import { BRANDING } from '../../config/branding';
import { toast } from 'sonner';

const STATUS_LABEL = {
  em_aquisicao: 'Em aquisição', adquirido: 'Adquirido — a programar', parcialmente_gozado: 'Parcialmente gozado',
  gozado: 'Gozado', vencido: 'Vencido', zerado: 'Zerado (afastamento > 6 meses)',
};
const STATUS_BADGE = {
  em_aquisicao: 'bg-slate-100 text-slate-700', adquirido: 'bg-amber-100 text-amber-800',
  parcialmente_gozado: 'bg-sky-100 text-sky-800', gozado: 'bg-emerald-100 text-emerald-800',
  vencido: 'bg-red-100 text-red-800', zerado: 'bg-slate-200 text-slate-600',
};

const fmtDay = (d) => String(d).slice(0, 10).split('-').reverse().join('/');

// Abre com todo mundo (CLT e recesso do estágio) e a unidade em destaque; o clique
// no nome leva ao lançamento. Férias dos Funcionários CLT: períodos aquisitivo/concessivo derivados de
// buildVacationPeriods (art. 130 CLT) e sincronizados em employee_vacation_periods;
// programação de frações validada por validateVacationFractions (art. 134 §1).
export default function FeriasTab({ filterUnit, restrictedUnitIds = [], units = [], isActive = true, onOpenRecess }) {
  const [employees, setEmployees] = useState([]);
  const [interns, setInterns] = useState([]);
  const [failed, setFailed] = useState(false);
  const [situation, setSituation] = useState('todas');
  const [occurrences, setOccurrences] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [periods, setPeriods] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState('');
  const [syncing, setSyncing] = useState(false);

  const [showScheduleForm, setShowScheduleForm] = useState(false);

  // Botão/gesto voltar do celular: fecha a subtela mais interna (ver hooks/useBackHandler).
  useBackLayers([
    { active: showScheduleForm, back: () => setShowScheduleForm(false) },
    { active: !!selectedId, back: () => setSelectedId('') }
  ]);
  const [scheduleForm, setScheduleForm] = useState({ periodId: '', startDate: '', days: 30, abonoDays: 0 });
  const [saving, setSaving] = useState(false);

  const fetchAll = useCallback(async () => {
    try {
      const orThrow = ({ data, error }) => { if (error) throw error; return data || []; };
      const [empData, internData, occData, holData, perData, schData] = await Promise.all([
        BRANDING.showEmployeesModule ? supabase.from('employees').select(EMPLOYEE_LIST_FIELDS).then(orThrow) : [],
        supabase.from('interns').select(INTERN_SELECT_FIELDS).then(orThrow),
        supabase.from('employee_occurrences').select('*').limit(5000).then(orThrow),
        supabase.from('holidays').select('*').then(orThrow),
        supabase.from('employee_vacation_periods').select('*').then(orThrow),
        supabase.from('employee_vacation_schedules').select('*').order('start_date', { ascending: false }).then(orThrow),
      ]);
      setEmployees(empData.map(mapEmployeeFromDb).filter((e) => !restrictedUnitIds.includes(e.unitId) && e.status !== 'desligado' && e.registrationStatus !== 'pending_validation'));
      setInterns(internData.map(mapInternFromDb).filter((i) => !restrictedUnitIds.includes(i.unitId) && i.active !== false && i.registrationStatus !== 'pending_validation'));
      setOccurrences(occData.map(mapOccurrenceFromDb));
      setHolidays(holData.map(mapHolidayFromDb));
      setPeriods(perData.map(mapVacationPeriodFromDb));
      setSchedules(schData.map(mapVacationScheduleFromDb));
      setFailed(false);
    } catch (err) {
      console.error('Erro ao carregar férias:', err);
      toast.error('Erro ao carregar dados de férias.');
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [restrictedUnitIds]);

  // A aba fica montada em segundo plano: recarrega sempre que volta a ser vista.
  useEffect(() => { if (isActive) fetchAll(); }, [fetchAll, isActive]);

  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Belem' });
  const rows = useMemo(() => sortVacationRows([
    ...employees.map((e) => employeeVacationSummary(e, { occurrences, periods, schedules }, today)),
    ...interns.map((i) => internRecessSummary(i, today)),
  ].filter((r) => filterUnit === 'all' || r.unitId === filterUnit)), [employees, interns, occurrences, periods, schedules, filterUnit, today]);
  const visibleRows = rows.filter((r) => situation === 'todas' || r.situation === situation);
  const unitName = (id) => units.find((u) => u.id === id)?.name || 'Sem unidade';

  const selectedEmployee = employees.find((e) => e.id === selectedId) || null;

  const computedPeriods = useMemo(() => {
    if (!selectedEmployee) return [];
    return buildVacationPeriods(selectedEmployee, occurrences.filter((o) => o.employeeId === selectedEmployee.id));
  }, [selectedEmployee, occurrences]);

  const persistedPeriods = periods.filter((p) => p.employeeId === selectedId);
  const employeeSchedules = schedules.filter((s) => s.employeeId === selectedId);

  // Sincroniza os períodos calculados com a tabela (upsert por acquisitionStart).
  const handleSync = async () => {
    if (!selectedEmployee) return;
    setSyncing(true);
    try {
      const rows = computedPeriods.map((p) => mapVacationPeriodToDb({ ...p }));
      const { error } = await supabase.from('employee_vacation_periods').upsert(rows, { onConflict: 'employee_id,acquisition_start' });
      if (error) throw error;
      toast.success('Períodos de férias sincronizados.');
      fetchAll();
    } catch (err) {
      console.error('Erro ao sincronizar períodos de férias:', err);
      toast.error(getFriendlyDbErrorMessage(err));
    } finally {
      setSyncing(false);
    }
  };

  const openScheduleForm = (period) => {
    setScheduleForm({ periodId: period.id, startDate: '', days: Math.min(30, period.daysEntitled || 30), abonoDays: 0 });
    setShowScheduleForm(true);
  };

  const handleScheduleSubmit = async (e) => {
    e.preventDefault();
    const period = persistedPeriods.find((p) => p.id === scheduleForm.periodId);
    if (!period) { toast.error('Sincronize os períodos antes de programar férias.'); return; }
    if (!scheduleForm.startDate) { toast.error('Informe a data de início.'); return; }

    const existingFractions = employeeSchedules.filter((s) => s.periodId === period.id && s.status !== 'cancelado')
      .map((s) => ({ days: s.days, abonoDays: s.abonoDays }));
    const allFractions = [...existingFractions, { days: Number(scheduleForm.days), abonoDays: Number(scheduleForm.abonoDays) }];
    const fractionCheck = validateVacationFractions(allFractions, period.daysEntitled);
    if (!fractionCheck.valid) { toast.error(fractionCheck.errors.join(' ')); return; }

    const startCheck = validateVacationStart(scheduleForm.startDate, holidays, selectedEmployee);
    if (!startCheck.valid) { toast.error(startCheck.reason); return; }

    const days = Number(scheduleForm.days);
    const endDate = new Date(new Date(`${scheduleForm.startDate}T00:00:00`).getTime() + (days - 1) * 86400000).toISOString().slice(0, 10);
    const deadlines = vacationDeadlines(scheduleForm.startDate, period.acquisitionEnd);

    setSaving(true);
    try {
      const { error } = await supabase.from('employee_vacation_schedules').insert([mapVacationScheduleToDb({
        periodId: period.id, employeeId: selectedId, startDate: scheduleForm.startDate, endDate, days,
        abonoDays: Number(scheduleForm.abonoDays) || 0, noticeIssuedAt: new Date().toISOString().slice(0, 10),
        paymentDue: deadlines.paymentBy, status: 'planejado',
      })]);
      if (error) throw error;
      toast.success('Fração de férias programada.');
      setShowScheduleForm(false);
      fetchAll();
    } catch (err) {
      console.error('Erro ao programar férias:', err);
      toast.error(getFriendlyDbErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handlePrint = (type, schedule, period) => {
    const unit = units.find((u) => u.id === selectedEmployee.unitId);
    const html = getEmployeeDocumentHtml(type, {
      employee: selectedEmployee, unit, branding: BRANDING, dependents: [],
      extra: { ...schedule, acquisitionStart: period.acquisitionStart, acquisitionEnd: period.acquisitionEnd },
    });
    openPrintWindow(html, `${type === 'aviso_ferias' ? 'Aviso' : 'Recibo'} de Férias - ${selectedEmployee.name}`);
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center py-12">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
      </div>
    );
  }

  if (failed) {
    return (
      <div className="p-8 text-center text-xs text-red-700">
        Não foi possível carregar as férias.{' '}
        <button onClick={fetchAll} className="font-semibold underline">Tentar de novo</button>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-xl shadow-md overflow-hidden">
      {!selectedEmployee ? (
        <>
          <div className="p-4 border-b border-gray-200 bg-gray-50 flex items-center gap-2 flex-wrap">
            {[['todas', 'Todas'], ['vencida', 'Vencidas'], ['vencendo', 'Vencendo em 90 dias'], ['em_dia', 'Em dia'], ['sem_admissao', 'Sem data de início']].map(([key, label]) => {
              const count = key === 'todas' ? rows.length : rows.filter((r) => r.situation === key).length;
              if (key === 'sem_admissao' && count === 0) return null;
              return (
                <button
                  key={key}
                  onClick={() => setSituation(key)}
                  aria-pressed={situation === key}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${situation === key ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-400'}`}
                >
                  {label} ({count})
                </button>
              );
            })}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-gray-50 text-gray-600 border-b border-gray-100">
                  <th className="p-3 font-semibold">Nome</th>
                  <th className="p-3 font-semibold">Unidade</th>
                  <th className="p-3 font-semibold">Vínculo</th>
                  <th className="p-3 font-semibold">Período</th>
                  <th className="p-3 font-semibold text-center">Saldo (dias)</th>
                  <th className="p-3 font-semibold">Prazo limite</th>
                  <th className="p-3 font-semibold">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {visibleRows.length === 0 ? (
                  <tr><td colSpan={7} className="p-8 text-center text-gray-400">Ninguém nesta situação.</td></tr>
                ) : visibleRows.map((r) => (
                  <tr key={`${r.type}:${r.id}`} className="hover:bg-slate-50">
                    <td className="p-3">
                      <button
                        onClick={() => (r.type === 'clt' ? setSelectedId(r.id) : onOpenRecess?.(r))}
                        className="font-semibold text-indigo-700 hover:underline text-left"
                        title={r.type === 'clt' ? 'Ver períodos e programar férias' : 'Lançar dias de recesso'}
                      >
                        {r.name}
                      </button>
                    </td>
                    <td className="p-3 font-bold text-slate-800">{unitName(r.unitId)}</td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${PERSON_TYPES[r.type].badge}`}>{PERSON_TYPES[r.type].label}</span>
                      {r.type === 'estagio' && <div className="text-[10px] text-slate-500 mt-0.5">Recesso</div>}
                    </td>
                    <td className="p-3 text-slate-600 whitespace-nowrap">{r.periodStart ? `${fmtDay(r.periodStart)} a ${r.periodEnd ? fmtDay(r.periodEnd) : '—'}` : '—'}</td>
                    <td className="p-3 text-center font-semibold text-slate-800">{r.balance ?? '—'}</td>
                    <td className="p-3 text-slate-600">{r.deadline ? fmtDay(r.deadline) : '—'}</td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${VACATION_SITUATION[r.situation].badge}`}>{VACATION_SITUATION[r.situation].label}</span>
                      {r.nextStart && <div className="text-[10px] text-slate-600 mt-0.5">Programada para {fmtDay(r.nextStart)}</div>}
                      {r.noRecords && <div className="text-[10px] text-slate-500 mt-0.5">Nenhuma férias lançada no sistema</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="p-3 text-[11px] text-slate-500 border-t border-slate-100">
            Clique no nome para lançar. O saldo soma os períodos completos ainda não gozados. Profissionais PJ não têm férias.
          </p>
        </>
      ) : (
        <>
          <div className="p-4 border-b border-gray-200 bg-gray-50 flex items-center gap-3 flex-wrap">
            <button onClick={() => setSelectedId('')} className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg flex items-center gap-1.5">
              <ArrowLeft size={13} /> Todos
            </button>
            <div>
              <h3 className="text-sm font-bold text-slate-800">{selectedEmployee.name}</h3>
              <p className="text-xs text-slate-500">{unitName(selectedEmployee.unitId)}</p>
            </div>
          </div>
        <div className="p-4 space-y-4">
          <div className="flex justify-end">
            <button onClick={handleSync} disabled={syncing} className="px-3 py-2 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg flex items-center gap-1.5 disabled:opacity-50">
              <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} /> Sincronizar períodos
            </button>
          </div>

          <div className="space-y-3">
            {computedPeriods.map((p) => {
              const persisted = persistedPeriods.find((pp) => pp.acquisitionStart === p.acquisitionStart);
              const periodSchedules = persisted ? employeeSchedules.filter((s) => s.periodId === persisted.id) : [];
              return (
                <div key={p.acquisitionStart} className="border border-slate-200 rounded-xl p-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <p className="text-xs font-semibold text-gray-800">
                        Aquisitivo {fmtDay(p.acquisitionStart)} a {fmtDay(p.acquisitionEnd)} — Concessivo até {fmtDay(p.concessionEnd)}
                      </p>
                      <p className="text-[10px] text-gray-500">
                        Direito: {p.daysEntitled} dias {p.unjustifiedAbsences > 0 ? `(${p.unjustifiedAbsences} falta(s) injustificada(s))` : ''}
                        {p.isDouble && <span className="text-red-600 font-semibold"> • Férias em dobro (art. 137)</span>}
                      </p>
                    </div>
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded ${STATUS_BADGE[p.status] || STATUS_BADGE.em_aquisicao}`}>
                      {STATUS_LABEL[p.status] || p.status}
                    </span>
                  </div>

                  {persisted && ['adquirido', 'parcialmente_gozado', 'vencido'].includes(p.status) && (
                    <button onClick={() => openScheduleForm(persisted)} className="mt-2 text-[10px] font-semibold text-indigo-700 underline flex items-center gap-1">
                      <Plus size={11} /> Programar fração de férias
                    </button>
                  )}

                  {periodSchedules.length > 0 && (
                    <table className="w-full text-left border-collapse text-[10px] mt-2">
                      <thead>
                        <tr className="text-gray-500">
                          <th className="p-1">Início</th><th className="p-1">Fim</th><th className="p-1">Dias</th><th className="p-1">Abono</th><th className="p-1">Status</th><th className="p-1 text-right">Documentos</th>
                        </tr>
                      </thead>
                      <tbody>
                        {periodSchedules.map((s) => (
                          <tr key={s.id} className="border-t border-slate-100">
                            <td className="p-1">{fmtDay(s.startDate)}</td>
                            <td className="p-1">{fmtDay(s.endDate)}</td>
                            <td className="p-1">{s.days}</td>
                            <td className="p-1">{s.abonoDays}</td>
                            <td className="p-1">{s.status}</td>
                            <td className="p-1 text-right">
                              <button onClick={() => handlePrint('aviso_ferias', s, persisted)} className="text-indigo-600 hover:text-indigo-800 mr-2" title="Imprimir aviso"><Printer size={12} className="inline" /> Aviso</button>
                              <button onClick={() => handlePrint('recibo_ferias', s, persisted)} className="text-indigo-600 hover:text-indigo-800" title="Imprimir recibo"><Printer size={12} className="inline" /> Recibo</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        </>
      )}

      {showScheduleForm && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl p-5 w-full max-w-sm relative">
            <button onClick={() => setShowScheduleForm(false)} className="absolute top-4 right-4 text-gray-400 hover:text-gray-600"><X size={18} /></button>
            <h3 className="text-sm font-bold text-gray-800 mb-4">Programar Fração de Férias</h3>
            <form onSubmit={handleScheduleSubmit} className="space-y-3">
              <div>
                <label className="block text-[10px] font-medium text-gray-500 mb-1">Data de início</label>
                <input type="date" required value={scheduleForm.startDate} onChange={(e) => setScheduleForm({ ...scheduleForm, startDate: e.target.value })} className="w-full p-2 border border-gray-300 rounded-lg text-xs" />
              </div>
              <div>
                <label className="block text-[10px] font-medium text-gray-500 mb-1">Dias corridos</label>
                <input type="number" min={5} max={30} required value={scheduleForm.days} onChange={(e) => setScheduleForm({ ...scheduleForm, days: e.target.value })} className="w-full p-2 border border-gray-300 rounded-lg text-xs" />
              </div>
              <div>
                <label className="block text-[10px] font-medium text-gray-500 mb-1">Dias de abono pecuniário (opcional, art. 143)</label>
                <input type="number" min={0} max={10} value={scheduleForm.abonoDays} onChange={(e) => setScheduleForm({ ...scheduleForm, abonoDays: e.target.value })} className="w-full p-2 border border-gray-300 rounded-lg text-xs" />
              </div>
              <button type="submit" disabled={saving} className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2 rounded-lg text-xs disabled:opacity-50">
                {saving ? 'Salvando...' : 'Programar'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
