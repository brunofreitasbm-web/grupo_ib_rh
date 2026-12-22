// Folha de estagiários: carga do mês e cálculo da bolsa. Fonte única da aba
// Financeiro e da Apuração Mensal, para os dois totais nunca divergirem.

import { supabase } from '../supabase';
import { mapInternFromDb, mapRecordFromDb, INTERN_SELECT_FIELDS } from './mappings';
import { dailyPayRate, absenceDeduction, payAfterAbsences, autoAbsenceDates, occurrenceCoveredDates, dateKeyBelem } from './cltCalculations';
import { internPunctualityOccurrences, punctualityDeduction } from './internPunctuality';
import { internShift } from '../config/shoppingHours';

export async function fetchInternPayrollData(monthKey, restrictedUnitIds = []) {
  const { data: internsData, error: internsErr } = await supabase
    .from('interns')
    .select(INTERN_SELECT_FIELDS)
    .order('name', { ascending: true });
  if (internsErr) throw internsErr;

  // Intervalo fechado no mês + paginação: sem limite superior e sem
  // paginar, o teto de 1000 linhas do Supabase cortava a folha de meses
  // passados (registros mais novos ocupavam a página).
  const [fy, fm] = monthKey.split('-').map(Number);
  const monthStart = `${monthKey}-01T00:00:00`;
  const nextMonth = fm === 12 ? `${fy + 1}-01` : `${fy}-${String(fm + 1).padStart(2, '0')}`;
  const monthEnd = `${nextMonth}-01T00:00:00`;
  const recordsData = [];
  for (let from = 0; ; from += 1000) {
    const { data: page, error: pageErr } = await supabase
      .from('records')
      .select('id, intern_id, intern_name, action, timestamp, justification, is_manual, geo, days_away')
      .gte('timestamp', monthStart)
      .lt('timestamp', monthEnd)
      .order('timestamp', { ascending: false })
      .order('id', { ascending: true })
      .range(from, from + 999);
    if (pageErr) throw pageErr;
    recordsData.push(...(page || []));
    if (!page || page.length < 1000) break;
  }

  // Escala do mês (intern_schedule_entries). Falha aqui não derruba a folha:
  // sem escala, a falta automática segue a regra antiga.
  const { data: scheduleData, error: scheduleErr } = await supabase
    .from('intern_schedule_entries')
    .select('intern_id, work_date, shift')
    .gte('work_date', `${monthKey}-01`)
    .lt('work_date', `${nextMonth}-01`);
  const schedMap = {};
  const shiftMap = {};
  if (!scheduleErr) {
    // Um dia pode ter 2 linhas (manhã e tarde): conta o dia uma vez só.
    for (const r of scheduleData || []) {
      const days = (schedMap[r.intern_id] ||= []);
      if (!days.includes(r.work_date)) days.push(r.work_date);
      const byDate = (shiftMap[r.intern_id] ||= {});
      (byDate[r.work_date] ||= []).push(r.shift);
    }
  }

  return {
    interns: (internsData || []).map(mapInternFromDb).filter((i) => !restrictedUnitIds.includes(i.unitId)),
    records: recordsData.map(mapRecordFromDb),
    scheduleByIntern: schedMap,
    scheduleShiftsByIntern: shiftMap,
  };
}

const effectiveEnd = (i) => i.contractTermination?.date || i.endDate || '9999-12-31';

export function calculateInternPayroll({ interns, records, scheduleByIntern = {}, scheduleShiftsByIntern = {} }, monthKey, filterUnit = 'all') {
  const [year, month] = monthKey.split('-').map(Number);
  const firstDay = `${monthKey}-01`;
  const lastDay = `${monthKey}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`;
  const filteredInterns = interns.filter((i) =>
    (filterUnit === 'all' || i.unitId === filterUnit)
    && (i.startDate || '0000-01-01') <= lastDay
    && effectiveEnd(i) >= firstDay);

  return filteredInterns.map(intern => {
    const allowance = Number(intern.allowance) || 0;
    const internRecords = records.filter(r => {
      if (r.internId !== intern.id) return false;
      if (!r.timestamp) return false;
      const dateStr = typeof r.timestamp === 'string' ? r.timestamp : new Date(r.timestamp).toISOString();
      const recordYearMonth = dateStr.substring(0, 7);
      return recordYearMonth === monthKey && (r.justification || (r.justificationDoc && Object.keys(r.justificationDoc).length > 0));
    });

    let medicalDays = 0;
    let deductibleDays = 0;
    const occurrenceDetails = [];

    internRecords.forEach(r => {
      const type = r.justificationDoc?.type || 'outros';
      const isMedical = type === 'atestado' || (r.justification && r.justification.toLowerCase().includes('atestado'));
      const days = Number(r.daysAway) || 0;

      if (isMedical) {
        medicalDays += days;
      } else {
        deductibleDays += days;
      }

      occurrenceDetails.push({
        date: new Date(r.timestamp).toLocaleDateString('pt-BR'),
        type: isMedical ? 'Atestado Médico' : (type === 'curso' ? 'Curso' : (type === 'academico' ? 'Acadêmico' : 'Outros')),
        desc: r.justification || 'Sem descrição',
        days,
        isMedical
      });
    });

    // Falta automática: dia sem entrada nem saída (autoAbsenceDates). Dias já
    // cobertos por ocorrência registrada não contam de novo.
    const presenceDates = records
      .filter(r => r.internId === intern.id && r.timestamp && ['entrada', 'saida'].includes(r.action) && !(Number(r.daysAway) > 0))
      .map(r => dateKeyBelem(new Date(r.timestamp).toISOString()));
    const coveredDates = internRecords.flatMap(r =>
      occurrenceCoveredDates(dateKeyBelem(new Date(r.timestamp).toISOString()), r.daysAway)
    );
    const autoAbsences = autoAbsenceDates({
      monthKey,
      startDate: intern.startDate,
      endDate: intern.contractTermination?.date || intern.endDate,
      presenceDates,
      coveredDates,
      scheduledDates: scheduleByIntern[intern.id] || null,
    });
    const manualDeductibleDays = deductibleDays;
    deductibleDays += autoAbsences.length;

    // Regra de negócio: 1/30 da bolsa declarada por dia de ausência não
    // justificada (dailyPayRate/absenceDeduction em cltCalculations).
    const dailyValue = dailyPayRate(allowance);
    const deductionValue = absenceDeduction(allowance, deductibleDays);
    const paymentAfterAbsences = payAfterAbsences(allowance, deductibleDays);

    // Atraso/saída antecipada acima de 15 min por marcação (sem compensação),
    // fora domingos. Desconto proporcional às horas esperadas do dia.
    const internAllRecords = records.filter(r => r.internId === intern.id);
    const punctuality = internPunctualityOccurrences({
      monthKey,
      records: internAllRecords,
      unitId: intern.unitId,
      shiftsByDate: scheduleShiftsByIntern[intern.id] || {},
      defaultShift: internShift(intern),
      coveredDates,
    });
    const lateDeductionValue = punctualityDeduction(allowance, punctuality);
    const finalPayment = Math.max(0, paymentAfterAbsences - lateDeductionValue);

    return {
      intern,
      allowance,
      medicalDays,
      deductibleDays,
      manualDeductibleDays,
      autoAbsences,
      dailyValue,
      deductionValue,
      occurrenceDetails,
      punctuality,
      lateDeductionValue,
      finalPayment
    };
  });
}
