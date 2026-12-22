import { supabase } from '../supabase';
import { ADAPTATION_ITEMS, ADAPTATION_TYPES } from '../config/adaptation';

const PERSON_COLUMN = { clt: 'employee_id', estagio: 'intern_id', pj: 'professional_id' };

const personKey = (row) => {
  const type = Object.keys(PERSON_COLUMN).find((t) => row[PERSON_COLUMN[t]]);
  return type ? `${type}:${row[PERSON_COLUMN[type]]}` : '';
};

// A tabela só existe depois que a mudança do banco for publicada.
export const isMissingTable = (error) => ['PGRST205', '42P01'].includes(error?.code);

// Da avaliação mais nova para a mais antiga.
export async function fetchAdaptationReviews() {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('adaptation_reviews').select('*')
      .order('review_date', { ascending: false }).order('created_at', { ascending: false }).order('id')
      .range(from, from + 999);
    if (error) throw error;
    all.push(...(data || []).map((r) => ({ ...r, personKey: personKey(r) })));
    if (!data || data.length < 1000) return all;
  }
}

export async function saveAdaptationReview(person, { levels, note, date, authorName }) {
  const row = { [PERSON_COLUMN[person.type]]: person.id, unit_id: person.unitId, review_date: date, note: note.trim() || null, author_name: authorName || null };
  for (const { key } of ADAPTATION_ITEMS) row[key] = levels[key] || null;
  const { error } = await supabase.from('adaptation_reviews').insert([row]);
  if (error) throw error;
}

export async function deleteAdaptationReview(id) {
  const { data, error } = await supabase.from('adaptation_reviews').delete().eq('id', id).select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('Avaliação não encontrada ou sem permissão para apagar.');
}

// Situação atual de cada pessoa: em cada item vale a avaliação mais recente que
// o preencheu. Ordem: mais vermelhos, mais amarelos, sem avaliação, tudo verde.
export function adaptationRows(people, reviews, types = ADAPTATION_TYPES) {
  const byPerson = new Map();
  for (const r of reviews) {
    if (!byPerson.has(r.personKey)) byPerson.set(r.personKey, []);
    byPerson.get(r.personKey).push(r);
  }
  const rank = (row) => (row.reds ? 0 : row.yellows ? 1 : row.history.length ? 3 : 2);
  return people
    .filter((p) => p.active && types.includes(p.type))
    .map((person) => {
      const history = byPerson.get(person.key) || [];
      const levels = Object.fromEntries(ADAPTATION_ITEMS.map(({ key }) => [key, history.find((r) => r[key])?.[key] || null]));
      const count = (level) => Object.values(levels).filter((l) => l === level).length;
      return { person, history, levels, reds: count('vermelho'), yellows: count('amarelo') };
    })
    .sort((a, b) => rank(a) - rank(b) || b.reds - a.reds || b.yellows - a.yellows || a.person.name.localeCompare(b.person.name, 'pt-BR'));
}
