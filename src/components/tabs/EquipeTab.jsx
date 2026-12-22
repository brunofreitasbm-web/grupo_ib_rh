import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Search, Mail, MessageCircle } from 'lucide-react';
import { fetchTeamRoster, filterRoster, activeTypes, whatsappUrl, PERSON_TYPES, TEAM_STATUS } from '../../utils/teamRoster';

const fmtDay = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '—');

// Equipe: CLT, estágio e PJ numa lista só, para montar a escala e decidir rápido.
// Clicar no nome abre o cadastro no módulo da pessoa.
export default function EquipeTab({ filterUnit, restrictedUnitIds = [], units = [], isActive = true, onOpenPerson }) {
  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [type, setType] = useState('all');
  const [status, setStatus] = useState('atuais');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    try {
      setPeople(await fetchTeamRoster(restrictedUnitIds));
      setFailed(false);
    } catch (err) {
      console.error('Erro ao carregar equipe:', err);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [restrictedUnitIds]);

  // A aba fica montada em segundo plano: recarrega sempre que volta a ser vista.
  useEffect(() => { if (isActive) load(); }, [load, isActive]);

  const unitName = (id) => units.find((u) => u.id === id)?.name || 'Sem unidade';
  const scoped = useMemo(() => filterRoster(people, { unit: filterUnit, status, search }), [people, filterUnit, status, search]);
  const rows = type === 'all' ? scoped : scoped.filter((p) => p.type === type);

  if (loading) return <p className="py-12 text-center text-xs text-slate-400">Carregando a equipe…</p>;
  if (failed) {
    return (
      <div className="py-12 text-center text-xs text-red-700">
        Não foi possível carregar a equipe.{' '}
        <button onClick={load} className="font-semibold underline">Tentar de novo</button>
      </div>
    );
  }

  const contact = (p) => {
    const wa = whatsappUrl(p.phone);
    return (
      <div className="space-y-0.5">
        {p.phone && (wa
          ? <a href={wa} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-emerald-700 hover:underline whitespace-nowrap" title="Abrir no WhatsApp"><MessageCircle size={12} className="shrink-0" /> {p.phone}</a>
          : <span className="text-slate-600">{p.phone}</span>)}
        {p.email && <a href={`mailto:${p.email}`} className="flex items-center gap-1 text-slate-600 hover:underline break-all"><Mail size={12} className="shrink-0" /> {p.email}</a>}
        {!p.phone && !p.email && <span className="text-slate-400">Sem contato</span>}
      </div>
    );
  };
  const typeBadge = (p) => <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${PERSON_TYPES[p.type].badge}`}>{PERSON_TYPES[p.type].label}</span>;
  const statusBadge = (p) => <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap ${TEAM_STATUS[p.status].badge}`}>{TEAM_STATUS[p.status].label}</span>;
  const nameButton = (p) => (
    <button onClick={() => onOpenPerson?.(p)} className="font-semibold text-indigo-700 hover:underline text-left" title="Abrir cadastro">{p.name}</button>
  );
  const role = (p) => (
    <>
      <span className="text-slate-800">{p.role || '—'}</span>
      {p.department && <div className="text-[11px] text-slate-500">{p.department}</div>}
    </>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nome, cargo ou contato" aria-label="Buscar na equipe" className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-xs" />
        </div>
        <div className="flex gap-1" role="group" aria-label="Vínculo">
          {['all', ...activeTypes()].map((t) => (
            <button
              key={t}
              onClick={() => setType(t)}
              aria-pressed={type === t}
              className={`px-3 py-2 rounded-lg text-xs font-semibold border ${type === t ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'}`}
            >
              {t === 'all' ? 'Todos' : PERSON_TYPES[t].label} ({t === 'all' ? scoped.length : scoped.filter((p) => p.type === t).length})
            </button>
          ))}
        </div>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status" className="p-2 border border-slate-300 rounded-lg text-xs bg-white">
          <option value="atuais">Equipe atual</option>
          {Object.entries(TEAM_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          <option value="todos">Todos, com inativos</option>
        </select>
      </div>

      {rows.length === 0 ? (
        <p className="py-10 text-center text-xs text-slate-400">Ninguém encontrado com estes filtros.</p>
      ) : (
        <>
          {/* Celular: um cartão por pessoa */}
          <ul className="md:hidden space-y-2">
            {rows.map((p) => (
              <li key={p.key} className="border border-slate-200 rounded-xl p-3 text-xs space-y-1.5">
                <div className="flex items-start justify-between gap-2">{nameButton(p)} {typeBadge(p)}</div>
                <p className="font-bold text-slate-800">{unitName(p.unitId)}</p>
                <div>{role(p)}</div>
                {contact(p)}
                <div className="flex items-center justify-between text-slate-500"><span>Desde {fmtDay(p.admission)}</span>{statusBadge(p)}</div>
              </li>
            ))}
          </ul>
          <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  {['Nome', 'Vínculo', 'Unidade', 'Cargo / setor', 'Admissão', 'Contato', 'Status'].map((h) => <th key={h} className="p-3 font-semibold">{h}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((p) => (
                  <tr key={p.key} className="hover:bg-slate-50 align-top">
                    <td className="p-3">{nameButton(p)}</td>
                    <td className="p-3">{typeBadge(p)}</td>
                    <td className="p-3 font-bold text-slate-800">{unitName(p.unitId)}</td>
                    <td className="p-3">{role(p)}</td>
                    <td className="p-3 text-slate-600 whitespace-nowrap">{fmtDay(p.admission)}</td>
                    <td className="p-3">{contact(p)}</td>
                    <td className="p-3">{statusBadge(p)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
