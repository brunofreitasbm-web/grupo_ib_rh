// Lista única da equipe (CLT, estágio e PJ), usada por Equipe, Dashboard e
// Adaptação. Só dados de contato e vínculo: nada de foto, biometria ou banco.

import { supabase } from '../supabase';
import { BRANDING } from '../config/branding';

export const PERSON_TYPES = {
  clt: { label: 'CLT', badge: 'bg-indigo-100 text-indigo-800', tab: 'clt_funcionarios', module: 'employees' },
  estagio: { label: 'Estágio', badge: 'bg-blue-100 text-blue-800', tab: 'estagiarios', module: 'interns' },
  pj: { label: 'PJ', badge: 'bg-teal-100 text-teal-800', tab: 'pj_profissionais', module: 'professionals' },
};

export const TEAM_STATUS = {
  ativo: { label: 'Ativo', badge: 'bg-emerald-100 text-emerald-800' },
  experiencia: { label: 'Em experiência', badge: 'bg-sky-100 text-sky-800' },
  ferias: { label: 'De férias', badge: 'bg-violet-100 text-violet-800' },
  afastado: { label: 'Afastado', badge: 'bg-amber-100 text-amber-800' },
  aviso_previo: { label: 'Aviso prévio', badge: 'bg-orange-100 text-orange-800' },
  contrato_vencido: { label: 'Contrato vencido', badge: 'bg-rose-100 text-rose-800' },
  a_validar: { label: 'Cadastro a validar', badge: 'bg-yellow-100 text-yellow-800' },
  inativo: { label: 'Inativo', badge: 'bg-slate-200 text-slate-600' },
};

const todayBelem = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Belem' });

export const activeTypes = () => [
  ...(BRANDING.showEmployeesModule ? ['clt'] : []),
  'estagio',
  ...(BRANDING.showProfessionalsModule ? ['pj'] : []),
];

const base = (type, row) => ({
  key: `${type}:${row.id}`,
  type,
  id: row.id,
  name: row.name || '',
  unitId: row.unit_id || '',
  phone: row.phone || '',
  email: row.email || '',
  birthdate: row.birthdate || '',
});

// Situação única para os três vínculos. `active` = conta como gente da casa hoje.
const withStatus = (person, status) => ({ ...person, status, active: !['inativo', 'a_validar'].includes(status) });

export function normalizeEmployee(e, today = todayBelem()) {
  const person = { ...base('clt', e), admission: e.admission_date || '', role: e.job_title || '', department: e.department || '' };
  if (e.status === 'desligado') return withStatus(person, 'inativo');
  if (e.registration_status === 'pending_validation') return withStatus(person, 'a_validar');
  if (['ferias', 'afastado', 'aviso_previo'].includes(e.status)) return withStatus(person, e.status);
  const trialEnd = e.experience_second_end || e.experience_first_end;
  if (e.contract_type === 'experiencia' && (!trialEnd || trialEnd >= today)) return withStatus(person, 'experiencia');
  return withStatus(person, 'ativo');
}

export function normalizeIntern(i, today = todayBelem()) {
  const person = { ...base('estagio', i), admission: i.start_date || '', role: i.course || '', department: i.shift || '' };
  if (i.active === false) return withStatus(person, 'inativo');
  if (i.registration_status === 'pending_validation') return withStatus(person, 'a_validar');
  return withStatus(person, i.end_date && i.end_date < today ? 'contrato_vencido' : 'ativo');
}

export function normalizeProfessional(p, today = todayBelem()) {
  const person = { ...base('pj', p), admission: p.contract_start || '', role: p.profession || '', department: p.specialties || '' };
  if (p.active === false) return withStatus(person, 'inativo');
  if (p.registration_status === 'pending_validation') return withStatus(person, 'a_validar');
  return withStatus(person, p.contract_end && p.contract_end < today ? 'contrato_vencido' : 'ativo');
}

const SOURCES = {
  clt: ['employees', 'id, unit_id, name, phone, email, birthdate, job_title, department, admission_date, contract_type, experience_first_end, experience_second_end, status, registration_status', normalizeEmployee],
  estagio: ['interns', 'id, unit_id, name, phone, email, birthdate, course, shift, start_date, end_date, active, registration_status', normalizeIntern],
  pj: ['professionals', 'id, unit_id, name, phone, email, birthdate, profession, specialties, contract_start, contract_end, active, registration_status', normalizeProfessional],
};

export async function fetchTeamRoster(restrictedUnitIds = []) {
  const lists = await Promise.all(activeTypes().map(async (type) => {
    const [table, fields, normalize] = SOURCES[type];
    const { data, error } = await supabase.from(table).select(fields).order('name');
    if (error) throw error;
    return (data || []).map((row) => normalize(row));
  }));
  return lists.flat()
    .filter((p) => !restrictedUnitIds.includes(p.unitId))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function filterRoster(people, { unit = 'all', type = 'all', status = 'atuais', search = '' } = {}) {
  const q = plain(search.trim());
  return people.filter((p) =>
    (unit === 'all' || p.unitId === unit)
    && (type === 'all' || p.type === type)
    && (status === 'todos' || (status === 'atuais' ? p.status !== 'inativo' : p.status === status))
    && (!q || plain(`${p.name} ${p.role} ${p.department} ${p.phone} ${p.email}`).includes(q)));
}

// Link do WhatsApp a partir do telefone digitado (com ou sem +55). null quando
// o número não tem DDD: melhor não abrir conversa com a pessoa errada.
export function whatsappUrl(phone) {
  let digits = String(phone || '').replace(/\D/g, '').replace(/^0+/, '');
  if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
  return /^55\d{10,11}$/.test(digits) ? `https://wa.me/${digits}` : null;
}
