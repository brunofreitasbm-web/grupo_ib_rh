// Pontualidade de estagiários: atraso na entrada e saída antecipada com
// tolerância por marcação, sem compensação (passou da tolerância, conta o
// tempo inteiro). Domingos ficam de fora. Só avalia dias com batida de
// entrada; dia sem batida nenhuma já é falta automática (autoAbsenceDates).
import { dateKeyBelem, dailyPayRate } from './cltCalculations';
import { SHIFT_WINDOWS, isShoppingUnit } from '../config/shoppingHours';

export const INTERN_TOLERANCE_MINUTES = 15;

// Minutos desde 00:00 no fuso de Belém.
function minutesOfDayBelem(isoTimestamp) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Belem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(isoTimestamp));
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return Number(map.hour) * 60 + Number(map.minute);
}

function weekdayOfDateKey(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

// records: batidas do estagiário ({ action, timestamp }).
// shiftsByDate: { 'AAAA-MM-DD': ['Manhã','Tarde'] } da escala; dia ausente usa
// defaultShift. Unidade fora de shopping não tem janela: retorna [].
export function internPunctualityOccurrences({
  monthKey, records, unitId, shiftsByDate = {}, defaultShift = 'Manhã',
  toleranceMinutes = INTERN_TOLERANCE_MINUTES,
  coveredDates = [],
  today = dateKeyBelem(new Date().toISOString()),
}) {
  if (!isShoppingUnit(unitId)) return [];
  const covered = new Set(coveredDates);
  const byDay = new Map();
  for (const r of records) {
    if (!r.timestamp || !['entrada', 'saida'].includes(r.action)) continue;
    const key = dateKeyBelem(new Date(r.timestamp).toISOString());
    if (!key.startsWith(monthKey)) continue;
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push({ action: r.action, min: minutesOfDayBelem(new Date(r.timestamp).toISOString()) });
  }

  const out = [];
  for (const date of [...byDay.keys()].sort()) {
    if (date >= today || covered.has(date) || weekdayOfDateKey(date) === 0) continue;
    const marks = byDay.get(date);
    const entradas = marks.filter((m) => m.action === 'entrada').map((m) => m.min);
    if (!entradas.length) continue;
    const saidas = marks.filter((m) => m.action === 'saida').map((m) => m.min);

    const shifts = (shiftsByDate[date] && shiftsByDate[date].length ? shiftsByDate[date] : [defaultShift])
      .filter((s) => SHIFT_WINDOWS[s]);
    if (!shifts.length) continue;
    const start = Math.min(...shifts.map((s) => SHIFT_WINDOWS[s].start)) * 60;
    const end = Math.max(...shifts.map((s) => SHIFT_WINDOWS[s].end)) * 60;
    const windowMinutes = end - start;

    const lateRaw = Math.min(...entradas) - start;
    const lateMinutes = lateRaw > toleranceMinutes ? Math.min(lateRaw, windowMinutes) : 0;
    let earlyMinutes = 0;
    if (saidas.length) {
      const earlyRaw = end - Math.max(...saidas);
      earlyMinutes = earlyRaw > toleranceMinutes ? Math.min(earlyRaw, windowMinutes) : 0;
    }
    if (lateMinutes || earlyMinutes) out.push({ date, lateMinutes, earlyMinutes, windowMinutes });
  }
  return out;
}

// Desconto proporcional: diária (bolsa/30) × minutos faltantes / minutos da janela.
export function punctualityDeduction(monthlyPay, occurrences) {
  const daily = dailyPayRate(monthlyPay);
  return occurrences.reduce(
    (sum, o) => sum + daily * Math.min(1, (o.lateMinutes + o.earlyMinutes) / o.windowMinutes),
    0,
  );
}
