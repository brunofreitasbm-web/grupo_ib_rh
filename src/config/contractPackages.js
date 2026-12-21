// Composição do pacote de contratação (PDF único por pessoa) do menu
// "Contratos". Cada tipo lista, em ordem de leitura, os documentos que podem
// entrar no pacote:
//   required: true  -> sempre entra e não pode ser desmarcado
//   when(person)    -> regra que decide se o item já vem marcado
//   options         -> escolhas da pessoa que o RH registra antes de gerar
//                      (consentimentos específicos e destacados — LGPD)
//
// Documentos não especificados pelo RH ficam em PENDING_DOCUMENTS: aparecem
// na tela como "pendente de definição" e não entram no PDF.

export const PACKAGE_DOC_KEY = 'pacote-contratacao';
export const INTERN_PACKAGE_DOC_KEY = 'pacote_contratacao';

export const PACKAGE_STATUS = {
  sem_pacote: { label: 'Sem pacote', className: 'bg-slate-100 text-slate-600' },
  gerado: { label: 'Pronto para assinar', className: 'bg-amber-100 text-amber-800' },
  assinado: { label: 'Assinado', className: 'bg-emerald-100 text-emerald-800' },
  desatualizado: { label: 'Desatualizado', className: 'bg-rose-100 text-rose-700' },
};

export const CONTRACT_PACKAGE_TYPES = {
  estagio: {
    label: 'Estágio',
    title: 'Pacote de Contratação — Estágio',
    docs: [
      { key: 'tce', label: 'Termo de Compromisso de Estágio (TCE)', required: true },
      { key: 'pae', label: 'Plano de Atividades do Estagiário (PAE)', required: true },
      { key: 'ficha', label: 'Ficha Cadastral do Estagiário', required: true },
    ],
  },
  pj: {
    label: 'PJ',
    title: 'Pacote de Contratação — Prestação de Serviços (PJ)',
    docs: [
      { key: 'contrato', label: 'Contrato de Prestação de Serviços', required: true },
    ],
  },
  clt: {
    label: 'CLT',
    title: 'Pacote de Contratação — Contrato de Trabalho (CLT)',
    docs: [
      { key: 'contrato_experiencia', label: 'Contrato de Experiência', required: true, appliesTo: (e) => e.contractType === 'experiencia' },
      { key: 'contrato_indeterminado', label: 'Contrato de Trabalho por Prazo Indeterminado', required: true, appliesTo: (e) => e.contractType === 'indeterminado' },
      { key: 'ficha_registro', label: 'Ficha de Registro de Empregado', required: true },
      { key: 'acordo_banco_horas', label: 'Acordo de Banco de Horas', when: (e) => !!e.hoursBank },
      { key: 'acordo_compensacao', label: 'Acordo Individual de Compensação de Horas', when: () => false },
      { key: 'opcao_vt', label: 'Declaração de Opção de Vale-Transporte', required: true },
      { key: 'autorizacao_desconto', label: 'Termo de Autorização de Descontos em Folha', when: () => true },
      { key: 'termo_confidencialidade', label: 'Termo de Confidencialidade (Sigilo)', required: true },
      { key: 'termo_regulamento_interno', label: 'Termo de Ciência do Regulamento Interno', required: true },
      { key: 'termo_equipamentos', label: 'Termo de Entrega de Equipamentos, Uniformes e EPI', when: () => true, needsItems: true },
      {
        key: 'autorizacao_uso_imagem', label: 'Termo de Autorização de Uso de Imagem e Voz', when: () => true,
        consent: { field: 'imageConsent', label: 'Uso de imagem e voz', yes: 'autoriza', no: 'nao_autoriza' },
      },
      {
        key: 'termo_biometria_lgpd', label: 'Termo de Consentimento — Biometria Facial (LGPD)', when: () => true,
        consent: { field: 'biometricConsent', label: 'Biometria facial para o ponto', yes: 'autoriza', no: 'nao_autoriza' },
      },
      { key: 'declaracao_dependentes_ir', label: 'Declaração de Dependentes para Imposto de Renda', required: true },
    ],
  },
};

// Itens que o RH citou e ainda não foram especificados (não presumir).
export const PENDING_DOCUMENTS = {
  estagio: ['Documentos extras do estágio (a definir pelo RH)'],
  pj: ['Documentos extras do PJ (a definir pelo RH)'],
  clt: [],
};

// Tipos de contrato CLT sem modelo próprio ainda: o pacote sai sem o
// contrato principal e a tela avisa.
export const CLT_CONTRACT_TYPES_WITHOUT_TEMPLATE = ['tempo_determinado', 'intermitente', 'aprendiz'];
