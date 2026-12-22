import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Cake, ChevronLeft, ChevronRight } from 'lucide-react';
import { fetchTeamRoster, activeTypes, PERSON_TYPES } from '../../utils/teamRoster';
import { birthdaysOfMonth, withoutBirthdate } from '../../utils/birthdays';
import { adaptationRows, fetchAdaptationReviews, isMissingTable } from '../../utils/adaptation';
import { ADAPTATION_ITEMS, ADAPTATION_LEVELS } from '../../config/adaptation';
import AdaptationReviewModal from '../AdaptationReviewModal';

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const LEVEL_FILTERS = [['todos', 'Todos'], ['vermelho', 'Com vermelho'], ['amarelo', 'Com amarelo'], ['sem', 'Sem avaliação']];

const TypeBadge = ({ type }) => (
  <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${PERSON_TYPES[type].badge}`}>{PERSON_TYPES[type].label}</span>
);

// Dashboard da seção Geral: equipe por unidade, aniversários do mês e níveis de
// adaptação, com CLT, estágio e PJ juntos.
export default function DashboardGeralTab({ filterUnit, restrictedUnitIds = [], units = [], isActive = true, authorName = '', onOpenPerson }) {
  const todayKey = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Belem' });
  const currentMonth = Number(todayKey.slice(5, 7)) - 1;
  const [people, setPeople] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [reviewsState, setReviewsState] = useState('ok'); // 'ok' | 'missing' | 'error'
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [month, setMonth] = useState(currentMonth);
  const [level, setLevel] = useState('todos');
  const [selectedKey, setSelectedKey] = useState('');

  const loadReviews = useCallback(async () => {
    try {
      setReviews(await fetchAdaptationReviews());
      setReviewsState('ok');
    } catch (err) {
      if (!isMissingTable(err)) console.error('Erro ao carregar adaptação:', err);
      setReviewsState(isMissingTable(err) ? 'missing' : 'error');
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const [roster] = await Promise.all([fetchTeamRoster(restrictedUnitIds), loadReviews()]);
      setPeople(roster);
      setFailed(false);
    } catch (err) {
      console.error('Erro ao carregar dashboard:', err);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [restrictedUnitIds, loadReviews]);

  // A aba fica montada em segundo plano: recarrega sempre que volta a ser vista.
  useEffect(() => { if (isActive) load(); }, [load, isActive]);

  const unitName = (id) => units.find((u) => u.id === id)?.name || 'Sem unidade';
  const scoped = useMemo(() => people.filter((p) => filterUnit === 'all' || p.unitId === filterUnit), [people, filterUnit]);
  const birthdays = useMemo(() => birthdaysOfMonth(scoped, month), [scoped, month]);
  const noBirthdate = useMemo(() => withoutBirthdate(scoped), [scoped]);
  const adaptation = useMemo(() => adaptationRows(scoped, reviews), [scoped, reviews]);
  const matches = {
    todos: () => true,
    vermelho: (r) => r.reds > 0,
    amarelo: (r) => r.yellows > 0,
    sem: (r) => r.history.length === 0,
  };
  const visibleAdaptation = adaptation.filter(matches[level]);
  const selected = adaptation.find((r) => r.person.key === selectedKey);

  if (loading) return <p className="py-12 text-center text-xs text-slate-400">Carregando…</p>;
  if (failed) {
    return (
      <div className="py-12 text-center text-xs text-red-700">
        Não foi possível carregar o Dashboard. <button onClick={load} className="font-semibold underline">Tentar de novo</button>
      </div>
    );
  }

  const types = activeTypes();
  const active = scoped.filter((p) => p.active);
  const pendingCount = scoped.filter((p) => p.status === 'a_validar').length;
  const count = (unitId, type) => active.filter((p) => (!unitId || p.unitId === unitId) && (!type || p.type === type)).length;
  const unitIds = [...new Set(active.map((p) => p.unitId))].sort((a, b) => unitName(a).localeCompare(unitName(b), 'pt-BR'));

  const levelPill = (value) => (value
    ? <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${ADAPTATION_LEVELS[value].badge}`}>{ADAPTATION_LEVELS[value].label}</span>
    : <span className="text-slate-300" title="Sem avaliação">—</span>);

  return (
    <>
    <div className="space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section aria-label="Equipe por unidade">
          <h3 className="text-sm font-bold text-slate-800 mb-3">Equipe por unidade</h3>
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <th className="p-3 text-left font-semibold">Unidade</th>
                  {types.map((t) => <th key={t} className="p-3 text-right font-semibold">{PERSON_TYPES[t].label}</th>)}
                  <th className="p-3 text-right font-semibold">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {unitIds.map((id) => (
                  <tr key={id || 'sem'}>
                    <td className="p-3 font-semibold text-slate-800">{unitName(id)}</td>
                    {types.map((t) => <td key={t} className="p-3 text-right text-slate-600">{count(id, t)}</td>)}
                    <td className="p-3 text-right font-bold text-slate-800">{count(id)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t border-slate-200 font-bold text-slate-900 tabular-nums">
                  <td className="p-3">Total</td>
                  {types.map((t) => <td key={t} className="p-3 text-right">{count(null, t)}</td>)}
                  <td className="p-3 text-right text-sm">{active.length}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          {pendingCount > 0 && <p className="mt-2 text-xs text-slate-500">Mais {pendingCount} cadastro(s) a validar, ainda fora do total.</p>}
        </section>

        <section aria-label="Aniversários">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2"><Cake size={16} className="text-pink-600" aria-hidden="true" /> Aniversários</h3>
            <div className="flex items-center gap-1 text-xs font-semibold text-slate-700">
              <button onClick={() => setMonth((m) => (m + 11) % 12)} aria-label="Mês anterior" className="p-2 rounded-lg hover:bg-slate-100"><ChevronLeft size={14} /></button>
              <span className="w-20 text-center">{MONTHS[month]}</span>
              <button onClick={() => setMonth((m) => (m + 1) % 12)} aria-label="Próximo mês" className="p-2 rounded-lg hover:bg-slate-100"><ChevronRight size={14} /></button>
            </div>
          </div>
          <ul className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {birthdays.length === 0 && <li className="p-6 text-center text-xs text-slate-400">Ninguém faz aniversário neste mês.</li>}
            {birthdays.map((p) => {
              const isToday = month === currentMonth && p.birthDay === Number(todayKey.slice(8, 10));
              return (
                <li key={p.key} className={`flex items-center gap-3 px-3 py-2.5 text-xs ${isToday ? 'bg-pink-50' : ''}`}>
                  <span className="w-7 text-center text-base font-bold text-slate-800 tabular-nums">{p.birthDay}</span>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-slate-800">{p.name}{isToday ? ' (hoje)' : ''}</p>
                    <p className="text-slate-500">{unitName(p.unitId)}</p>
                  </div>
                  <TypeBadge type={p.type} />
                </li>
              );
            })}
          </ul>
          {noBirthdate.length > 0 && (
            <details className="mt-2 text-xs text-slate-500">
              <summary className="cursor-pointer">{noBirthdate.length} pessoa(s) sem data de nascimento no cadastro</summary>
              <ul className="mt-1 space-y-1 pl-4">
                {noBirthdate.map((p) => <li key={p.key}><button onClick={() => onOpenPerson?.(p)} className="text-indigo-700 hover:underline">{p.name}</button></li>)}
              </ul>
            </details>
          )}
        </section>
      </div>

      <section aria-label="Níveis de adaptação">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-bold text-slate-800">Níveis de adaptação</h3>
          {reviewsState === 'ok' && (
            <div className="flex flex-wrap gap-1">
              {LEVEL_FILTERS.map(([key, label]) => (
                <button key={key} onClick={() => setLevel(key)} aria-pressed={level === key} className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${level === key ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'}`}>
                  {label} ({adaptation.filter(matches[key]).length})
                </button>
              ))}
            </div>
          )}
        </div>
        {reviewsState === 'missing' && <p className="p-6 text-center text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl">Esta parte ainda não está ativa. Ela começa a funcionar assim que a atualização do banco de dados for liberada.</p>}
        {reviewsState === 'error' && <p className="p-6 text-center text-xs text-red-700">Não foi possível carregar as avaliações. <button onClick={loadReviews} className="font-semibold underline">Tentar de novo</button></p>}
        {reviewsState === 'ok' && (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 border-b border-slate-200 text-left">
                  <th className="p-3 font-semibold">Nome</th>
                  <th className="p-3 font-semibold">Unidade</th>
                  {ADAPTATION_ITEMS.map((i) => <th key={i.key} className="p-3 font-semibold">{i.label}</th>)}
                  <th className="p-3 font-semibold">Última avaliação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleAdaptation.length === 0 && <tr><td colSpan={ADAPTATION_ITEMS.length + 3} className="p-6 text-center text-slate-400">Ninguém neste filtro.</td></tr>}
                {visibleAdaptation.map((r) => (
                  <tr key={r.person.key} className="hover:bg-slate-50">
                    <td className="p-3">
                      <button onClick={() => setSelectedKey(r.person.key)} className="font-semibold text-indigo-700 hover:underline text-left mr-2" title="Avaliar e ver histórico">{r.person.name}</button>
                      <TypeBadge type={r.person.type} />
                    </td>
                    <td className="p-3 text-slate-600">{unitName(r.person.unitId)}</td>
                    {ADAPTATION_ITEMS.map((i) => <td key={i.key} className="p-3">{levelPill(r.levels[i.key])}</td>)}
                    <td className="p-3 text-slate-600 whitespace-nowrap">
                      {r.history[0] ? r.history[0].review_date.split('-').reverse().join('/') : <button onClick={() => setSelectedKey(r.person.key)} className="font-semibold text-indigo-700 hover:underline">Avaliar</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
      {selected && (
        <AdaptationReviewModal key={selected.person.key} row={selected} unitName={unitName(selected.person.unitId)} authorName={authorName} onClose={() => setSelectedKey('')} onChanged={loadReviews} />
      )}
    </>
  );
}
