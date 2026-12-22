import { supabase } from '../supabase';
import { ADMISSIONAL_DOCUMENTS } from '../config/cltConstants';
import { PACKAGE_DOC_KEY, INTERN_PACKAGE_DOC_KEY } from '../config/contractPackages';
import { mapDependentFromDb } from './mappings';

// Regra única dos documentos de admissão. São dois grupos por vínculo:
//   person: documentos que a própria pessoa envia. Sem todos eles o cadastro
//           não é concluído nem validado pelo RH.
//   rh:     documentos que dependem do RH (ASO, contrato...). Aparecem como
//           pendência, mas não travam.

// Precisa bater com as chaves aceitas por attach_employee_self_registration_document.
const EMPLOYEE_DOC_KEYS = [
  'rg_cnh', 'cpf', 'ctps_digital', 'pis', 'comprovante_residencia', 'titulo_eleitor',
  'certificado_reservista', 'certidao_nascimento_casamento', 'certidao_cpf_dependentes',
  'cartao_vacinacao_filhos', 'comprovante_escolaridade', 'foto_3x4',
];

export const EMPLOYEE_ADMISSION_DOCS = ADMISSIONAL_DOCUMENTS.filter((d) => EMPLOYEE_DOC_KEYS.includes(d.key));

// `aliases`: chave usada quando o próprio RH anexa o mesmo documento.
export const PROFESSIONAL_ADMISSION_DOCS = [
  { key: 'cartao_cnpj', label: 'Cartão CNPJ', aliases: ['cnpj'] },
  { key: 'contrato_social', label: 'Contrato Social (ou Requerimento de Empresário)' },
  { key: 'carteira_conselho', label: 'Carteira do Conselho Profissional', aliases: ['conselho'] },
  { key: 'comprovante_endereco', label: 'Comprovante de Endereço' },
  { key: 'doc_identidade_representante', label: 'Documento de Identidade do Representante Legal' },
];

const DOCS = {
  clt: { person: EMPLOYEE_ADMISSION_DOCS, rh: ADMISSIONAL_DOCUMENTS.filter((d) => !EMPLOYEE_DOC_KEYS.includes(d.key)) },
  estagio: {
    person: [{ key: 'documentos', label: 'RG e CPF' }, { key: 'matricula', label: 'Comprovante de Matrícula' }],
    rh: [
      { key: 'tce', label: 'Termo de Compromisso (TCE)' }, { key: 'pae', label: 'Plano de Atividades (PAE)' },
      { key: 'ficha', label: 'Ficha Cadastral' }, { key: 'seguro', label: 'Apólice de Seguro' },
    ],
  },
  pj: { person: PROFESSIONAL_ADMISSION_DOCS, rh: [{ key: 'contrato', label: 'Contrato de Prestação de Serviços' }] },
};

// Estes não fazem parte do pacote de assinatura única.
const OUTSIDE_PACKAGE = ['aso_admissional', 'seguro'];

// O que falta, em nomes legíveis. `packageSigned`: o pacote de contratação
// assinado já contém os contratos e termos.
export function pendingAdmissionDocs(type, { person, dependents = [], docKeys = [], packageSigned = false }) {
  const has = (d) => [d.key, ...(d.aliases || [])].some((k) => docKeys.includes(k));
  const pending = (list) => list.filter((d) => (!d.required || d.required(person, dependents)) && !has(d));
  return {
    missing: pending(DOCS[type].person).map((d) => d.label),
    rhPending: pending(DOCS[type].rh).filter((d) => !packageSigned || OUTSIDE_PACKAGE.includes(d.key)).map((d) => d.label),
  };
}

const read = async (query) => {
  const { data, error } = await query;
  if (error) throw error;
  return data;
};

export async function fetchPendingAdmissionDocs(type, person) {
  if (type === 'estagio') {
    const row = await read(supabase.from('interns').select('documents').eq('id', person.id).single());
    const documents = row?.documents || {};
    return pendingAdmissionDocs(type, {
      person, docKeys: Object.keys(documents), packageSigned: documents[INTERN_PACKAGE_DOC_KEY]?.status === 'assinado',
    });
  }
  const [table, column] = type === 'clt' ? ['employee_documents', 'employee_id'] : ['professional_documents', 'professional_id'];
  const [docs, dependents] = await Promise.all([
    read(supabase.from(table).select('doc_key, meta').eq(column, person.id)),
    type === 'clt' ? read(supabase.from('employee_dependents').select('*').eq('employee_id', person.id)) : [],
  ]);
  return pendingAdmissionDocs(type, {
    person,
    dependents: (dependents || []).map(mapDependentFromDb),
    docKeys: (docs || []).map((d) => d.doc_key),
    packageSigned: (docs || []).find((d) => d.doc_key === PACKAGE_DOC_KEY)?.meta?.status === 'assinado',
  });
}

// Usado por todos os botões "Validar": devolve { error } quando falta documento
// da pessoa, ou { warning } com as pendências do RH.
export async function checkBeforeValidation(type, person) {
  const { missing, rhPending } = await fetchPendingAdmissionDocs(type, person);
  if (missing.length) return { error: `Ainda não dá para validar. Faltam: ${missing.join(', ')}. Anexe no dossiê ou nos documentos da pessoa.` };
  return { warning: rhPending.length ? `\n\nPendências do RH (não impedem a validação): ${rhPending.join(', ')}.` : '' };
}
