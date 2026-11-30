import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useBackLayers } from '../../hooks/useBackHandler';
import { List, AlertTriangle, LogIn, LogOut, MapPin, FileText, Timer, Camera, X, Download } from 'lucide-react';
import { supabase } from '../../supabase';
import useInternPhotos from '../../hooks/useInternPhotos';
import { createDebounced, isAuditRecordEvent } from '../../utils/debounce';
import { mapInternFromDb, mapRecordFromDb, mapUnitFromDb, downloadNameForDataUrl, INTERN_SELECT_FIELDS } from '../../utils/mappings';
import { startOfWeek, formatDistance, formatDate, formatTime } from '../../utils/helpers';
import { BRANDING } from '../../config/branding';

const toDateKey = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseDateKey = (k) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export default function FrequenciaTab({ filterUnit, restrictedUnitIds = [] }) {
  const [interns, setInterns] = useState([]);
  const [records, setRecords] = useState([]);
  const [units, setUnits] = useState([]);
  const [loading, setLoading] = useState(true);

  const [viewMode, setViewMode] = useState('table'); // 'table' | 'timeline' | 'grade'
  const [gridScope, setGridScope] = useState('month'); // 'month' | 'week' (só na grade)
  const [weekStartStr, setWeekStartStr] = useState(() => toDateKey(startOfWeek()));
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`;
  }); // 'YYYY-MM'
  const [selectedRecordPhoto, setSelectedRecordPhoto] = useState(null);
  // Foto de cadastro (3x4) só é buscada quando o modal de comparação abre.
  const modalInternPhotos = useInternPhotos(selectedRecordPhoto ? [selectedRecordPhoto.internId] : []);
  const modalInternPhoto = selectedRecordPhoto ? modalInternPhotos[selectedRecordPhoto.internId] : null;
  const [viewDocBase64, setViewDocBase64] = useState(null);

  // Botão/gesto voltar do celular: fecha a subtela mais interna (ver hooks/useBackHandler).
  useBackLayers([
    { active: !!viewDocBase64, back: () => setViewDocBase64(null) },
    { active: !!selectedRecordPhoto, back: () => setSelectedRecordPhoto(null) },
    { active: viewMode !== 'table', back: () => setViewMode('table') }
  ]);
  const [viewDocName, setViewDocName] = useState('');
  const [viewDocType, setViewDocType] = useState('');
  const [photoLoading, setPhotoLoading] = useState(false);

  const handleOpenPhotoModal = async (record) => {
    if (!record.photo) {
      setPhotoLoading(true);
      try {
        const { data } = await supabase
          .from('records')
          .select('photo')
          .eq('id', record.id)
          .single();
        if (data?.photo) {
          record = { ...record, photo: data.photo };
        }
      } catch (e) {
        console.error('Erro ao carregar foto do registro:', e);
      } finally {
        setPhotoLoading(false);
      }
    }
    setSelectedRecordPhoto(record);
  };

  const LABOR = {
    maxDailyHours: 6,
    maxWeeklyHours: 30,
  };

  // Intervalo carregado: semana (só na grade semanal) ou mês selecionado.
  const rangeIsWeek = viewMode === 'grade' && gridScope === 'week';
  const range = useMemo(() => {
    if (rangeIsWeek) {
      const ws = parseDateKey(weekStartStr);
      const we = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + 7);
      return { start: ws.toISOString(), end: we.toISOString() };
    }
    const [y, m] = selectedMonth.split('-').map(Number);
    return {
      start: new Date(y, m - 1, 1).toISOString(),
      end: new Date(y, m, 1).toISOString(),
    };
  }, [rangeIsWeek, weekStartStr, selectedMonth]);

  const fetchData = useCallback(async () => {
    try {
      const { data: internsData } = await supabase
        .from('interns')
        .select(INTERN_SELECT_FIELDS)
        .order('name', { ascending: true });

      const { data: unitsData } = await supabase
        .from('units')
        .select('*')
        .order('name', { ascending: true });

      // Mês inteiro (hora local), paginado: o PostgREST limita cada consulta a 1000 linhas.
      const monthStart = range.start;
      const monthEnd = range.end;
      const PAGE = 1000;
      const MAX_PAGES = 20;
      let recordsData = [];
      for (let page = 0; page < MAX_PAGES; page++) {
        const { data: chunk, error } = await supabase
          .from('records')
          .select('id, intern_id, intern_name, action, justification, timestamp, is_manual, justification_doc, geo, days_away, created_at')
          .gte('timestamp', monthStart)
          .lt('timestamp', monthEnd)
          .order('timestamp', { ascending: false })
          .order('id', { ascending: false })
          .range(page * PAGE, page * PAGE + PAGE - 1);
        if (error) throw error;
        recordsData = recordsData.concat(chunk || []);
        if (!chunk || chunk.length < PAGE) break;
      }

      if (internsData) setInterns(internsData.map(mapInternFromDb).filter(i => !restrictedUnitIds.includes(i.unitId)));
      if (unitsData) setUnits(unitsData.map(mapUnitFromDb).filter(u => !restrictedUnitIds.includes(u.id)));
      if (recordsData) setRecords(recordsData.map(mapRecordFromDb).filter(r => !restrictedUnitIds.includes(r.geo?.unitId)));
    } catch (err) {
      console.error('Erro ao carregar frequencias:', err);
    } finally {
      setLoading(false);
    }
  }, [restrictedUnitIds, range]);

  useEffect(() => {
    const onRealtimeChange = createDebounced(() => fetchData());
    fetchData();

    const recordsChannel = supabase
      .channel('frequencia-records-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'records' }, (payload) => {
        if (isAuditRecordEvent(payload)) return;
        onRealtimeChange();
      })
      .subscribe();

    const internsChannel = supabase
      .channel('frequencia-interns-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'interns' }, onRealtimeChange)
      .subscribe();

    return () => {
      onRealtimeChange.cancel();
      supabase.removeChannel(recordsChannel);
      supabase.removeChannel(internsChannel);
    };
  }, [fetchData]);

  const unitName = (id) => units.find((u) => u.id === id)?.name || '—';

  const filteredRecords = useMemo(() => {
    return filterUnit === 'all'
      ? records
      : records.filter((r) => r.geo?.unitId === filterUnit);
  }, [records, filterUnit]);

  // Group records by date for the timeline
  const groupedRecordsByDate = useMemo(() => {
    const groups = {};
    filteredRecords.forEach((r) => {
      if (!r.timestamp) return;
      const dateKey = new Date(r.timestamp).toLocaleDateString('pt-BR');
      if (!groups[dateKey]) groups[dateKey] = [];
      groups[dateKey].push(r);
    });
    return Object.entries(groups).sort((a, b) => {
      const [dayA, monthA, yearA] = a[0].split('/').map(Number);
      const [dayB, monthB, yearB] = b[0].split('/').map(Number);
      return new Date(yearB, monthB - 1, dayB) - new Date(yearA, monthA - 1, dayA);
    });
  }, [filteredRecords]);

  // Calculate Hours Summary
  const hoursSummary = useMemo(() => {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const wStart = startOfWeek();

    const filteredInterns = interns.filter(i => filterUnit === 'all' || i.unitId === filterUnit);
    // Usado apenas como fallback para registros legados sem geo.unitId — casamento por ID
    // (nunca por nome, para evitar que um nome duplicado em outra unidade "vaze" horas indevidas).
    const filteredInternIds = new Set(filteredInterns.map(i => i.id));

    const daily = {};
    records.forEach((r) => {
      const matchesUnit = filterUnit === 'all'
        || r.geo?.unitId === filterUnit
        || (!r.geo?.unitId && filteredInternIds.has(r.internId));
      if (!matchesUnit) return;

      const d = new Date(r.timestamp);
      const dateKey = d.toLocaleDateString('pt-BR');
      const key = `${r.internName}|${dateKey}`;
      if (!daily[key]) daily[key] = { name: r.internName, day: new Date(d), events: [] };
      daily[key].events.push({ action: r.action, time: d.getTime() });
    });

    const per = {};
    Object.values(daily).forEach((g) => {
      g.events.sort((a, b) => a.time - b.time);
      let totalMs = 0;
      let lastEntradaTime = null;
      g.events.forEach((e) => {
        if (e.action === 'entrada') {
          if (lastEntradaTime === null) {
            lastEntradaTime = e.time;
          }
        } else if (e.action === 'saida') {
          if (lastEntradaTime !== null) {
            totalMs += (e.time - lastEntradaTime);
            lastEntradaTime = null;
          }
        }
      });
      const hrs = totalMs / (1000 * 60 * 60);
      if (hrs <= 0) return;
      const dayStart = new Date(g.day);
      dayStart.setHours(0, 0, 0, 0);
      if (!per[g.name]) per[g.name] = { today: 0, week: 0, month: 0 };
      per[g.name].month += hrs;
      if (dayStart.getTime() === todayStart.getTime()) per[g.name].today += hrs;
      if (dayStart >= wStart) per[g.name].week += hrs;
    });

    const rows = filteredInterns.map((i) => ({
      name: i.name,
      today: per[i.name]?.today || 0,
      week: per[i.name]?.week || 0,
      month: per[i.name]?.month || 0,
    }));
    
    if (filterUnit === 'all') {
      Object.keys(per).forEach((name) => {
        if (!rows.find((r) => r.name === name)) {
          rows.push({ name, today: per[name].today, week: per[name].week, month: per[name].month, removed: true });
        }
      });
    }
    rows.sort((a, b) => b.week - a.week);
    return rows;
  }, [records, interns, filterUnit]);

  // Grade: estagiários x dias (semana ou mês), com horas trabalhadas por dia.
  const gridData = useMemo(() => {
    let days = [];
    if (rangeIsWeek) {
      const ws = parseDateKey(weekStartStr);
      days = Array.from({ length: 7 }, (_, i) => new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + i));
    } else {
      const [y, m] = selectedMonth.split('-').map(Number);
      const count = new Date(y, m, 0).getDate();
      days = Array.from({ length: count }, (_, i) => new Date(y, m - 1, i + 1));
    }

    const visibleInterns = interns.filter((i) => filterUnit === 'all' || i.unitId === filterUnit);
    const visibleIds = new Set(visibleInterns.map((i) => i.id));
    const rowsById = new Map();
    visibleInterns.forEach((i) => rowsById.set(i.id, { id: i.id, name: i.name, events: {} }));

    records.forEach((r) => {
      if (!r.timestamp) return;
      const matchesUnit = filterUnit === 'all'
        || r.geo?.unitId === filterUnit
        || (!r.geo?.unitId && visibleIds.has(r.internId));
      if (!matchesUnit) return;
      let row = rowsById.get(r.internId);
      if (!row) {
        if (filterUnit !== 'all') return;
        row = { id: r.internId, name: r.internName, removed: true, events: {} };
        rowsById.set(r.internId, row);
      }
      const d = new Date(r.timestamp);
      const key = toDateKey(d);
      (row.events[key] = row.events[key] || []).push({ action: r.action, time: d.getTime() });
    });

    const rows = Array.from(rowsById.values()).map((row) => {
      const cells = {};
      let total = 0;
      Object.entries(row.events).forEach(([key, evs]) => {
        evs.sort((a, b) => a.time - b.time);
        let ms = 0;
        let open = null;
        let first = null;
        let last = null;
        let occ = false;
        evs.forEach((e) => {
          if (e.action === 'entrada') {
            if (open === null) open = e.time;
            if (first === null) first = e.time;
          } else if (e.action === 'saida') {
            if (open !== null) { ms += e.time - open; open = null; }
            last = e.time;
          } else if (e.action === 'ocorrencia') {
            occ = true;
          }
        });
        const hours = ms / 3600000;
        total += hours;
        cells[key] = { hours, first, last, occ, pending: open !== null };
      });
      return { ...row, cells, total };
    });
    rows.sort((a, b) => (a.removed ? 1 : 0) - (b.removed ? 1 : 0) || a.name.localeCompare(b.name, 'pt-BR'));
    return { days, rows };
  }, [records, interns, filterUnit, rangeIsWeek, weekStartStr, selectedMonth]);

  const handleExportCSV = () => {
    const headers = 'Data,Hora,Estagiário,Unidade,Movimentação,Distância (km),Justificativa\n';
    const csvContent = filteredRecords
      .map((r) => {
        const d = new Date(r.timestamp);
        const data = d.toLocaleDateString('pt-BR');
        const hora = d.toLocaleTimeString('pt-BR');
        const unidade = r.geo?.unitName ? `"${r.geo.unitName}"` : '';
        const dist = r.geo?.distanceKm != null ? r.geo.distanceKm : '';
        const just = r.justification ? `"${r.justification.replace(/"/g, '""')}"` : '';
        return `${data},${hora},"${r.internName}",${unidade},${r.action},${dist},${just}`;
      })
      .join('\n');

    const blob = new Blob([headers + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const unitSuffix = filterUnit === 'all' ? 'todas' : filterUnit;
    link.download = `frequencia_${BRANDING.id}_${unitSuffix}_${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
  };

  const handleDownloadOrOpenDoc = (base64, filename) => {
    const link = document.createElement('a');
    link.href = base64;
    link.download = downloadNameForDataUrl(filename, base64);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center py-12">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  const shiftWeek = (delta) => {
    const ws = parseDateKey(weekStartStr);
    setWeekStartStr(toDateKey(new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + delta * 7)));
  };
  const weekLabel = (() => {
    const ws = parseDateKey(weekStartStr);
    const we = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + 6);
    const f = (d) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    return `${f(ws)} a ${f(we)}/${we.getFullYear()}`;
  })();
  const rangeLabel = rangeIsWeek ? `a semana ${weekLabel}` : null;
  const fmtHM = (ms) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  const shiftMonth = (delta) => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    setSelectedMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };
  const monthLabel = (() => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const label = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    return label.charAt(0).toUpperCase() + label.slice(1);
  })();

  const renderHoursSummary = () => (
    <div className="bg-white rounded-xl shadow-md overflow-hidden">
      <div className="p-4 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-gray-700 flex items-center gap-2">
          <Timer size={20} /> Horas Acumuladas por Estagiário
        </h2>
        <span className="text-xs text-gray-500">Limites: {LABOR.maxDailyHours}h/dia • {LABOR.maxWeeklyHours}h/semana</span>
      </div>
      <div className="overflow-x-auto">
        {hoursSummary.length === 0 ? (
          <div className="p-8 text-center text-gray-500">Sem dados de horas ainda.</div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50 text-gray-600 text-sm uppercase tracking-wider border-b border-gray-200">
                <th className="p-4 font-medium">Estagiário</th>
                <th className="p-4 font-medium">Hoje</th>
                <th className="p-4 font-medium">Esta semana</th>
                {!rangeIsWeek && <th className="p-4 font-medium">{monthLabel}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {hoursSummary.map((row, idx) => {
                const overDay = row.today > LABOR.maxDailyHours;
                const overWeek = row.week > LABOR.maxWeeklyHours;
                return (
                  <tr key={idx} className="hover:bg-gray-50 transition-colors">
                    <td className="p-4 font-medium text-gray-800">
                      {row.name}
                      {row.removed && <span className="ml-2 text-[10px] bg-gray-200 text-gray-500 px-1.5 py-0.5 rounded">removido</span>}
                    </td>
                    <td className={`p-4 text-sm font-semibold ${overDay ? 'text-red-600' : 'text-gray-700'}`}>
                      {(row.today ?? 0).toFixed(1)}h {overDay && <AlertTriangle size={12} className="inline mb-0.5" />}
                    </td>
                    <td className={`p-4 text-sm font-semibold ${overWeek ? 'text-red-600' : 'text-gray-700'}`}>
                      {(row.week ?? 0).toFixed(1)}h / {LABOR.maxWeeklyHours}h
                      {overWeek && <AlertTriangle size={12} className="inline mb-0.5 ml-1" />}
                    </td>
                    {!rangeIsWeek && <td className="p-4 text-sm font-semibold text-gray-700">{(row.month ?? 0).toFixed(1)}h</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {renderHoursSummary()}

      <div className="bg-white rounded-xl shadow-md overflow-hidden">
        <div className="p-4 border-b border-gray-200 bg-gray-50 flex items-center justify-between flex-wrap gap-3">
          <h2 className="text-lg font-semibold text-gray-700 flex items-center gap-2">
            <List size={20} /> Histórico Sincronizado
            {filterUnit !== 'all' && (
              <span className="text-xs font-normal text-gray-500">• {unitName(filterUnit)}</span>
            )}
          </h2>
          <div className="flex gap-2 items-center ml-auto flex-wrap">
            {/* Seletor de mês */}
            {viewMode === 'grade' && (
              <div className="flex items-center bg-slate-200/70 p-0.5 rounded-lg border border-slate-300/40">
                {[['week', 'Semana'], ['month', 'Mês']].map(([k, label]) => (
                  <button key={k} type="button" onClick={() => setGridScope(k)}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-all ${
                      gridScope === k ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                    }`}>{label}</button>
                ))}
              </div>
            )}
            {rangeIsWeek ? (
              <div className="flex items-center gap-1 mr-2">
                <button type="button" onClick={() => shiftWeek(-1)} aria-label="Semana anterior"
                  className="px-2 py-1 text-xs font-semibold rounded-md border border-slate-300 bg-white hover:bg-slate-100">&lsaquo;</button>
                <span className="px-2 py-1 text-xs rounded-md border border-slate-300 bg-white">{weekLabel}</span>
                <button type="button" onClick={() => shiftWeek(1)} aria-label="Próxima semana"
                  className="px-2 py-1 text-xs font-semibold rounded-md border border-slate-300 bg-white hover:bg-slate-100">&rsaquo;</button>
              </div>
            ) : (
              <div className="flex items-center gap-1 mr-2">
                <button type="button" onClick={() => shiftMonth(-1)} aria-label="Mês anterior"
                  className="px-2 py-1 text-xs font-semibold rounded-md border border-slate-300 bg-white hover:bg-slate-100">&lsaquo;</button>
                <input type="month" value={selectedMonth} aria-label="Mês de referência"
                  onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
                  className="px-2 py-1 text-xs rounded-md border border-slate-300 bg-white" />
                <button type="button" onClick={() => shiftMonth(1)} aria-label="Próximo mês"
                  className="px-2 py-1 text-xs font-semibold rounded-md border border-slate-300 bg-white hover:bg-slate-100">&rsaquo;</button>
              </div>
            )}
            {/* Visualizer Toggle */}
            <div className="flex items-center bg-slate-200/70 p-0.5 rounded-lg border border-slate-300/40 mr-2">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-all ${
                  viewMode === 'table' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Tabela
              </button>
              <button
                type="button"
                onClick={() => setViewMode('timeline')}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-all ${
                  viewMode === 'timeline' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Timeline
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grade')}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-all ${
                  viewMode === 'grade' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Grade
              </button>
            </div>

            <button
              onClick={handleExportCSV}
              className="bg-blue-600 hover:bg-blue-700 text-white font-semibold py-1.5 px-3 rounded-lg text-xs transition-colors inline-flex items-center gap-1.5"
            >
              <Download size={15} /> Exportar CSV
            </button>
            <span className="bg-blue-100 text-blue-800 text-xs font-semibold px-2.5 py-0.5 rounded flex items-center">
              {filteredRecords.length} {filterUnit === 'all' ? 'registros na nuvem' : 'registros'}
            </span>
          </div>
        </div>

        {viewMode === 'grade' ? (
          gridData.rows.length === 0 ? (
            <div className="p-8 text-center text-gray-500">Nenhum estagiário para exibir.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="border-collapse text-xs w-full">
                <thead>
                  <tr className="bg-gray-50 text-gray-600 border-b border-gray-200">
                    <th className="p-2 text-left font-semibold sticky left-0 bg-gray-50 z-10 min-w-[160px]">Estagiário</th>
                    {gridData.days.map((d) => {
                      const weekend = d.getDay() === 0 || d.getDay() === 6;
                      return (
                        <th key={toDateKey(d)} className={`p-1 text-center font-semibold ${rangeIsWeek ? 'min-w-[90px]' : 'min-w-[44px]'} ${weekend ? 'bg-gray-100 text-gray-400' : ''}`}>
                          <div>{String(d.getDate()).padStart(2, '0')}</div>
                          <div className="text-[10px] font-normal">{d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}</div>
                        </th>
                      );
                    })}
                    <th className="p-2 text-center font-semibold">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {gridData.rows.map((row) => (
                    <tr key={row.id} className="hover:bg-gray-50">
                      <td className="p-2 font-medium text-gray-800 sticky left-0 bg-white z-10 whitespace-nowrap">
                        {row.name}
                        {row.removed && <span className="ml-2 text-[10px] bg-gray-200 text-gray-500 px-1.5 py-0.5 rounded">removido</span>}
                      </td>
                      {gridData.days.map((d) => {
                        const c = row.cells[toDateKey(d)];
                        const weekend = d.getDay() === 0 || d.getDay() === 6;
                        const over = c && c.hours > LABOR.maxDailyHours;
                        return (
                          <td key={toDateKey(d)}
                            title={c ? `${c.first ? fmtHM(c.first) : '--'} às ${c.last ? fmtHM(c.last) : '--'}` : ''}
                            className={`p-1 text-center align-middle ${weekend ? 'bg-gray-50' : ''} ${over ? 'text-red-600 font-semibold' : 'text-gray-700'}`}>
                            {c ? (
                              <>
                                {c.hours > 0 ? <div>{c.hours.toFixed(1)}h</div> : (c.pending ? <div className="text-amber-600">aberto</div> : null)}
                                {rangeIsWeek && c.first && (
                                  <div className="text-[10px] text-gray-400">{fmtHM(c.first)}{c.last ? `–${fmtHM(c.last)}` : ''}</div>
                                )}
                                {c.occ && <div className="text-[10px] text-orange-600 font-semibold">OC</div>}
                              </>
                            ) : <span className="text-gray-300">·</span>}
                          </td>
                        );
                      })}
                      <td className="p-2 text-center font-semibold text-gray-800">{row.total.toFixed(1)}h</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="p-3 text-[11px] text-gray-500">Horas por dia (entrada até saída). Passe o mouse na célula para ver o horário. OC = ocorrência. Vermelho = acima de {LABOR.maxDailyHours}h/dia.</p>
            </div>
          )
        ) : filteredRecords.length === 0 ? (
          <div className="p-8 text-center text-gray-500">Nenhum registro de frequência encontrado em {rangeIsWeek ? weekLabel : monthLabel}.</div>
        ) : viewMode === 'table' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50 text-gray-600 text-xs uppercase tracking-wider border-b border-gray-200">
                  <th className="p-3 font-semibold text-center w-14">Identificação</th>
                  <th className="p-3 font-semibold">Data / Hora</th>
                  <th className="p-3 font-semibold">Estagiário</th>
                  <th className="p-3 font-semibold">Unidade</th>
                  <th className="p-3 font-semibold">Movimentação</th>
                  <th className="p-3 font-semibold">Local</th>
                  <th className="p-3 font-semibold">Justificativa</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {filteredRecords.map((record) => (
                  <tr key={record.id} className="hover:bg-gray-50 transition-colors text-xs">
                    <td className="p-3 whitespace-nowrap text-center">
                      {record.photo || record.geo?.type === 'facial' || (!record.isManual && record.action !== 'ocorrencia') ? (
                        <button
                          type="button"
                          onClick={() => handleOpenPhotoModal(record)}
                          className="w-10 h-10 rounded-full overflow-hidden border border-slate-200 hover:ring-2 hover:ring-blue-500 transition-all flex items-center justify-center bg-slate-100 mx-auto"
                          title="Clique para ampliar foto de biometria"
                        >
                          {record.photo ? (
                            <img src={record.photo} alt="Face check" className="w-full h-full object-cover" />
                          ) : (
                            <Camera size={16} className="text-slate-400" />
                          )}
                        </button>
                      ) : record.isManual ? (
                        <span
                          className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-amber-50 text-amber-700 border border-dashed border-amber-300 text-[8px] font-bold mx-auto leading-none"
                          title="Bateu ponto sem Controle Facial (Manual)"
                        >
                          MANUAL
                        </span>
                      ) : (
                        <span className="text-[10px] text-gray-400 italic">sem foto</span>
                      )}
                    </td>
                    <td className="p-3 whitespace-nowrap text-gray-700">
                      <div className="font-semibold">{formatDate(record.timestamp)}</div>
                      <div className="text-gray-500">{formatTime(record.timestamp)}</div>
                    </td>
                    <td className="p-3 font-medium text-gray-800">{record.internName}</td>
                    <td className="p-3 text-gray-600">{record.geo?.unitName || '—'}</td>
                    <td className="p-3">
                      <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold ${
                        record.action === 'ocorrencia' 
                          ? 'bg-amber-100 text-amber-800' 
                          : record.action === 'entrada' ? 'bg-green-100 text-green-800' : 'bg-orange-100 text-orange-800'
                      }`}>
                        {record.action === 'ocorrencia' 
                          ? <AlertTriangle size={10} /> 
                          : record.action === 'entrada' ? <LogIn size={10} /> : <LogOut size={10} />}
                        {record.action === 'ocorrencia' 
                          ? 'Ocorrência' 
                          : record.action === 'entrada' ? 'Entrada' : 'Saída'}
                      </span>
                    </td>
                    <td className="p-3">
                      {record.geo ? (
                        <span
                          className="inline-flex items-center gap-1 text-emerald-700 font-medium"
                          title={`Lat ${record.geo.lat}, Lng ${record.geo.lng} (precisão ~${record.geo.accuracy}m)`}
                        >
                          <MapPin size={10} />
                          {record.geo.distanceM != null ? `${Math.round(record.geo.distanceM)} m` : formatDistance(record.geo.distanceKm)}
                        </span>
                      ) : (
                        <span className="text-gray-400 italic text-[10px]">sem GPS</span>
                      )}
                    </td>
                    <td className="p-3 text-gray-600 max-w-xs">
                      <div className="truncate font-medium text-gray-800" title={record.justification}>
                        {record.justification || <span className="text-gray-400 italic">Sem anotações</span>}
                      </div>
                      {record.justificationDoc && (
                        <button
                          type="button"
                          onClick={() => {
                            setViewDocBase64(record.justificationDoc.content);
                            setViewDocName(record.justificationDoc.name);
                            setViewDocType(`Comprovante: ${record.justificationDoc?.type ? record.justificationDoc.type.toUpperCase() : 'DOCUMENTO'}`);
                          }}
                          className="inline-flex items-center gap-1 text-[9px] text-indigo-600 hover:text-indigo-800 font-semibold mt-1 bg-indigo-50 border border-indigo-100 rounded px-1.5 py-0.5 transition-colors shadow-sm"
                          title="Clique para abrir comprovante de ocorrência"
                        >
                          <FileText size={10} />
                          Anexo: {record.justificationDoc?.type ? record.justificationDoc.type.toUpperCase() : 'DOCUMENTO'} ({record.justificationDoc?.size || 'Anexo'})
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          /* Timeline view: Grouped vertically by Date */
          <div className="p-6 space-y-8 bg-slate-50/50">
            {groupedRecordsByDate.map(([dateStr, dayRecords]) => (
              <div key={dateStr} className="space-y-4">
                {/* Date separator */}
                <div className="sticky top-0 bg-white/80 backdrop-blur-sm z-10 py-1.5 px-3 rounded-lg border border-slate-200/50 shadow-sm w-fit">
                  <span className="text-xs font-extrabold text-blue-800 tracking-wide uppercase">{dateStr}</span>
                </div>

                <div className="relative border-l-2 border-slate-200 ml-4 pl-6 space-y-6">
                  {dayRecords.map((record) => {
                    const isEntrada = record.action === 'entrada';
                    const isSaida = record.action === 'saida';
                    return (
                      <div key={record.id} className="relative group">
                        {/* Circle node indicator */}
                        <span className={`absolute -left-[35px] top-1.5 flex items-center justify-center w-6 h-6 rounded-full border-2 bg-white transition-all group-hover:scale-110 shadow-sm ${
                          isEntrada 
                            ? 'border-green-500 text-green-600' 
                            : isSaida ? 'border-orange-500 text-orange-600' : 'border-amber-500 text-amber-600'
                        }`}>
                          {isEntrada ? <LogIn size={11} /> : isSaida ? <LogOut size={11} /> : <AlertTriangle size={11} />}
                        </span>

                        {/* Content card */}
                        <div className="bg-white border border-slate-100 rounded-xl p-4 shadow-sm hover:shadow-md transition-all duration-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-gray-800 text-xs sm:text-sm">{record.internName}</span>
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold ${
                                isEntrada 
                                  ? 'bg-green-50 text-green-700 border border-green-150' 
                                  : isSaida ? 'bg-orange-50 text-orange-700 border border-orange-150' : 'bg-amber-50 text-amber-700 border border-amber-150'
                              }`}>
                                {isEntrada ? 'Entrada' : isSaida ? 'Saída' : 'Ocorrência'}
                              </span>
                              <span className="text-gray-500 text-[10px] font-semibold bg-slate-100 px-2 py-0.5 rounded-md">
                                {formatTime(record.timestamp)}
                              </span>
                            </div>
                            <div className="text-[11px] text-gray-500 font-medium flex items-center gap-2">
                              <span>Unidade: {record.geo?.unitName || '—'}</span>
                              {record.geo ? (
                                <span className="inline-flex items-center gap-0.5 text-emerald-700 font-bold bg-emerald-50/50 px-1.5 py-0.2 rounded border border-emerald-100/30">
                                  <MapPin size={9} />
                                  {record.geo.distanceM != null ? `${Math.round(record.geo.distanceM)}m` : formatDistance(record.geo.distanceKm)}
                                </span>
                              ) : (
                                <span className="text-gray-400 italic">sem GPS</span>
                              )}
                            </div>
                            {record.justification && (
                              <p className="text-[11px] text-gray-600 bg-slate-50/80 p-2 rounded-lg border border-slate-200/40 mt-1 max-w-xl">
                                <strong>Justificativa:</strong> {record.justification}
                              </p>
                            )}
                            {record.justificationDoc && (
                              <button
                                type="button"
                                onClick={() => {
                                  setViewDocBase64(record.justificationDoc.content);
                                  setViewDocName(record.justificationDoc.name);
                                  setViewDocType(`Comprovante: ${record.justificationDoc?.type ? record.justificationDoc.type.toUpperCase() : 'DOCUMENTO'}`);
                                }}
                                className="inline-flex items-center gap-1 text-[9px] text-indigo-600 hover:text-indigo-800 font-semibold mt-1.5 bg-indigo-50 border border-indigo-100 rounded px-2 py-0.5 transition-colors shadow-sm"
                              >
                                <FileText size={10} />
                                Anexo: {record.justificationDoc?.type ? record.justificationDoc.type.toUpperCase() : 'DOCUMENTO'} ({record.justificationDoc?.size || 'Anexo'})
                              </button>
                            )}
                          </div>

                          <div className="shrink-0 flex items-center gap-2 ml-auto sm:ml-0">
                            {record.photo || record.geo?.type === 'facial' || (!record.isManual && record.action !== 'ocorrencia') ? (
                              <button
                                type="button"
                                onClick={() => handleOpenPhotoModal(record)}
                                className="relative w-12 h-16 rounded-lg overflow-hidden border border-slate-200 hover:ring-2 hover:ring-blue-500 transition-all flex items-center justify-center bg-slate-50 shadow-sm"
                                title="Visualizar Foto Facial"
                              >
                                {record.photo ? (
                                  <img src={record.photo} alt="Face check" className="w-full h-full object-cover" />
                                ) : (
                                  <Camera size={18} className="text-slate-400" />
                                )}
                                <div className="absolute inset-0 bg-black/20 opacity-0 hover:opacity-100 transition-opacity flex items-center justify-center">
                                  <Camera size={12} className="text-white" />
                                </div>
                              </button>
                            ) : record.isManual ? (
                              <span
                                className="inline-flex items-center justify-center w-12 h-12 rounded-lg bg-amber-50 text-amber-700 border border-dashed border-amber-300 text-[8px] font-extrabold text-center leading-none p-1.5"
                                title="Bateu ponto sem Controle Facial (Manual)"
                              >
                                MANUAL
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Local Photo Modal */}
      {selectedRecordPhoto && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fade-in animate-once">
          <div className={`bg-white rounded-2xl shadow-2xl p-6 w-full ${modalInternPhoto ? 'max-w-2xl' : 'max-w-sm'} relative transition-all duration-300`}>
            <button
              onClick={() => setSelectedRecordPhoto(null)}
              className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 transition-colors bg-gray-50 rounded-full p-1 border border-gray-100"
            >
              <X size={18} />
            </button>
            <div className="text-center mb-4">
              <h3 className="text-base font-bold text-gray-800 flex items-center justify-center gap-1.5">
                <Camera size={18} className="text-blue-500" /> Biometria de Reconhecimento
              </h3>
            </div>

            {modalInternPhoto ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-4">
                <div className="flex flex-col items-center">
                  <span className="text-[11px] font-semibold text-slate-500 mb-1.5">Foto do Cadastro</span>
                  <div className="aspect-[3/4] w-36 bg-slate-100 rounded-xl overflow-hidden border border-slate-200 shadow-sm flex items-center justify-center">
                    <img
                      src={modalInternPhoto}
                      alt="Cadastro"
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>
                <div className="flex flex-col items-center">
                  <span className="text-[11px] font-semibold text-slate-500 mb-1.5">Biometria do Ponto</span>
                  <div className="aspect-[3/4] w-36 bg-slate-100 rounded-xl overflow-hidden border border-slate-200 shadow-sm flex items-center justify-center">
                    <img
                      src={selectedRecordPhoto.photo}
                      alt="Reconhecimento"
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="aspect-[4/3] w-full bg-slate-100 rounded-xl overflow-hidden border border-slate-200 mb-4 flex items-center justify-center">
                <img
                  src={selectedRecordPhoto.photo}
                  alt="Reconhecimento"
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            <div className="bg-slate-50 rounded-xl p-3 text-[11px] space-y-1.5 text-slate-600 border border-gray-100">
              <p><strong>Estagiário:</strong> {selectedRecordPhoto.internName}</p>
              <p><strong>Data/Hora:</strong> {formatDate(selectedRecordPhoto.timestamp)} às {formatTime(selectedRecordPhoto.timestamp)}</p>
              <p><strong>Operação:</strong> {selectedRecordPhoto.action === 'entrada' ? 'Entrada' : 'Saída'}</p>
            </div>
          </div>
        </div>
      )}

      {/* Local Document View Modal */}
      {viewDocBase64 && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl p-5 w-full max-w-2xl relative h-[85vh] flex flex-col">
            <button
              onClick={() => setViewDocBase64(null)}
              className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 transition-colors z-10 bg-white rounded-full p-1.5 border border-gray-200 shadow-sm"
            >
              <X size={18} />
            </button>
            <div className="mb-4">
              <h3 className="text-base font-bold text-gray-800">{viewDocType}</h3>
              <p className="text-xs text-gray-500 truncate">{viewDocName}</p>
            </div>
            <div className="flex-1 w-full bg-slate-100 rounded-xl overflow-hidden border border-slate-200 relative mb-4">
              {viewDocBase64.startsWith('data:application/pdf') ? (
                <iframe
                  src={viewDocBase64}
                  className="w-full h-full border-none"
                  title={viewDocName}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center p-2 bg-slate-200">
                  <img
                    src={viewDocBase64}
                    alt={viewDocName}
                    className="max-w-full max-h-full object-contain rounded shadow"
                  />
                </div>
              )}
            </div>
            <div className="flex justify-between items-center gap-3">
              <span className="text-[10px] text-gray-400">Armazenamento digital seguro.</span>
              <button
                type="button"
                onClick={() => handleDownloadOrOpenDoc(viewDocBase64, viewDocName)}
                className="bg-blue-600 hover:bg-blue-700 text-white font-semibold py-1.5 px-3 rounded-lg text-xs transition-colors inline-flex items-center gap-1"
              >
                <Download size={13} /> Baixar Arquivo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
