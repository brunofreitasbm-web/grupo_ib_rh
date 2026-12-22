import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { BRANDING } from '../../config/branding';
import { fmtBRL } from '../../utils/payrollShared';
import { fetchInternPayrollData, calculateInternPayroll } from '../../utils/internPayroll';
import FolhaEstagiariosPanel from '../finance/FolhaEstagiariosPanel';
import ApuracaoFuncionariosTab from './ApuracaoFuncionariosTab';
import ProducaoProfissionaisTab from './ProducaoProfissionaisTab';

function ApuracaoEstagiarios({ filterUnit, restrictedUnitIds, units, monthKey, onSummary }) {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setData(null);
    setFailed(false);
    try {
      const result = await fetchInternPayrollData(monthKey, restrictedUnitIds);
      setData({ monthKey, result });
    } catch (err) {
      console.error('Erro ao carregar apuração de estágio:', err);
      toast.error('Não foi possível carregar a apuração de estágio.');
      setFailed(true);
    }
  }, [monthKey, restrictedUnitIds]);
  useEffect(() => { load(); }, [load]);

  const items = useMemo(
    () => (data?.monthKey === monthKey ? calculateInternPayroll(data.result, monthKey, filterUnit) : null),
    [data, monthKey, filterUnit]
  );
  useEffect(() => {
    if (failed) onSummary({ error: true });
    else if (items) onSummary({ count: items.length, total: items.reduce((s, i) => s + i.finalPayment, 0) });
  }, [items, failed, onSummary]);

  if (failed) {
    return (
      <div className="p-6 text-center text-xs text-red-700">
        Não foi possível carregar a apuração de estágio.{' '}
        <button onClick={load} className="font-semibold underline">Tentar de novo</button>
      </div>
    );
  }
  if (!items) return <p className="p-6 text-center text-xs text-slate-400">Carregando…</p>;
  return <FolhaEstagiariosPanel items={items} monthKey={monthKey} units={units} />;
}

const BLOCKS = [
  { key: 'clt', label: 'CLT', hint: 'Salário-base menos faltas injustificadas', bar: 'border-l-indigo-500', title: 'text-indigo-800', Component: ApuracaoFuncionariosTab, enabled: !!BRANDING.showEmployeesModule },
  { key: 'estagio', label: 'Estágio', hint: 'Bolsa menos faltas e atrasos', bar: 'border-l-blue-500', title: 'text-blue-800', Component: ApuracaoEstagiarios, enabled: true },
  { key: 'pj', label: 'PJ', hint: 'Honorários por módulos entregues', bar: 'border-l-teal-500', title: 'text-teal-800', Component: ProducaoProfissionaisTab, enabled: !!BRANDING.showProfessionalsModule },
].filter((b) => b.enabled);

// Apuração Mensal: os três vínculos na mesma tela, um bloco para cada, com o
// mesmo mês e a mesma unidade. Cada bloco usa o cálculo que já existia.
export default function ApuracaoGeralTab({ filterUnit, restrictedUnitIds = [], units = [] }) {
  const [monthKey, setMonthKey] = useState(() => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Belem' }).slice(0, 7));
  const [closed, setClosed] = useState({});
  const [summaries, setSummaries] = useState({});

  const onSummary = useMemo(() => Object.fromEntries(
    BLOCKS.map((b) => [b.key, (value) => setSummaries((prev) => ({ ...prev, [b.key]: value }))])
  ), []);

  const changeMonth = (value) => {
    if (!value) return; // campo limpo: mantém o mês atual
    setSummaries({});
    setMonthKey(value);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
          Mês
          <input type="month" value={monthKey} onChange={(e) => changeMonth(e.target.value)} className="p-2 border border-gray-300 rounded-lg text-xs bg-white" />
        </label>
        <dl className="flex flex-wrap gap-2">
          {BLOCKS.map((b) => {
            const s = summaries[b.key];
            return (
              <div key={b.key} className={`px-3 py-2 border border-slate-200 border-l-4 ${b.bar} rounded-lg`}>
                <dt className="text-[11px] font-semibold text-slate-600">{b.label}{s && !s.error ? ` · ${s.count} pessoa(s)` : ''}</dt>
                <dd className="text-sm font-bold text-slate-900">{!s ? '…' : s.error ? 'Não carregou' : fmtBRL(s.total)}</dd>
              </div>
            );
          })}
        </dl>
      </div>

      {BLOCKS.map(({ key, label, hint, bar, title, Component }) => (
        <section key={key} aria-label={`Apuração ${label}`} className={`border border-slate-200 border-l-4 ${bar} rounded-xl overflow-hidden`}>
          <button
            type="button"
            onClick={() => setClosed((c) => ({ ...c, [key]: !c[key] }))}
            aria-expanded={!closed[key]}
            className="w-full flex items-center gap-2 px-4 py-3 bg-slate-50 text-left hover:bg-slate-100"
          >
            {closed[key] ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
            <span className={`text-sm font-bold ${title}`}>{label}</span>
            <span className="text-xs text-slate-500">{hint}</span>
          </button>
          <div style={{ display: closed[key] ? 'none' : 'block' }}>
            <Component
              filterUnit={filterUnit}
              restrictedUnitIds={restrictedUnitIds}
              units={units}
              branding={BRANDING}
              monthKey={monthKey}
              onSummary={onSummary[key]}
            />
          </div>
        </section>
      ))}
    </div>
  );
}
