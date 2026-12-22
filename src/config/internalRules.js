// Regras e Normas por vínculo. RASCUNHO: enquanto `aprovado` for false, o texto
// aparece em Contratos apenas para revisão e NÃO entra no PDF de assinatura.
// Depois do ok do RH e do jurídico, troque `aprovado` para true no vínculo.
//
// O texto de PJ fala de resultado, segurança e sigilo. Não use nele termos de
// subordinação (jornada, falta, advertência, uniforme obrigatório, ordens).

export const RULES_DOC_KEY = 'regras_normas';

const ATENDIMENTO_CRIANCAS = [
  'Tratar toda criança e família com respeito, paciência e linguagem adequada, sem discriminação de qualquer tipo.',
  'Nunca deixar uma criança sem a supervisão de um adulto responsável.',
  'É proibido qualquer castigo físico, humilhação, ameaça ou exposição da criança.',
  'Entregar a criança somente ao responsável ou à pessoa autorizada por ele.',
  'Comunicar imediatamente à coordenação qualquer acidente, sinal de maus-tratos ou situação de risco. Suspeita de violência é comunicada também ao Conselho Tutelar, como manda a lei.',
];

const SIGILO = [
  'Dados de crianças, famílias, colegas e da empresa são sigilosos, durante e depois do vínculo.',
  'Prontuários, laudos e dados de saúde só podem ser acessados por quem precisa deles para o atendimento.',
  'Não enviar documentos ou dados de pacientes por aplicativos ou e-mails pessoais.',
  'Senhas são pessoais e não podem ser emprestadas.',
  'Qualquer vazamento, perda ou acesso indevido deve ser avisado imediatamente (Lei nº 13.709/2018, LGPD).',
];

const IMAGEM = [
  'É proibido fotografar, filmar ou gravar crianças e famílias sem autorização por escrito do responsável e da coordenação.',
  'É proibido publicar imagens, casos ou comentários sobre pacientes em redes sociais, mesmo sem citar nomes.',
];

export const INTERNAL_RULES = {
  clt: {
    aprovado: false,
    versao: '0.1',
    titulo: 'Regras e Normas Internas: Funcionários CLT',
    secoes: [
      { titulo: 'Horários e ponto', itens: [
        'Cumprir a jornada e a escala combinadas no contrato.',
        'Registrar pessoalmente a entrada, o intervalo e a saída. É proibido registrar o ponto por outra pessoa.',
        'Se esquecer ou não conseguir registrar, avisar o RH no mesmo dia ou no dia útil seguinte.',
        'Horas extras e trocas de plantão precisam de autorização antes de acontecer.',
      ] },
      { titulo: 'Faltas, atrasos e atestados', itens: [
        'Avisar a coordenação o quanto antes, de preferência antes do início do turno.',
        'Entregar o atestado ao RH em até 48 horas após o início do afastamento, pessoalmente ou por meio digital.',
        'Faltas sem justificativa podem ser descontadas, conforme a lei.',
      ] },
      { titulo: 'Uniforme e apresentação', itens: [
        'Usar o uniforme e o crachá fornecidos pela empresa, limpos e em bom estado.',
        'Usar calçado fechado e evitar acessórios que possam machucar as crianças.',
        'Devolver uniforme, crachá e equipamentos ao final do contrato.',
      ] },
      { titulo: 'Conduta', itens: [
        'Manter respeito com colegas, crianças, famílias e lideranças. Assédio moral ou sexual e discriminação não são tolerados.',
        'É proibido trabalhar sob efeito de álcool ou drogas ilícitas.',
        'Cuidar dos materiais e ambientes e manter o local organizado.',
        'Denúncias podem ser feitas ao RH, com sigilo e sem retaliação.',
      ] },
      { titulo: 'Atendimento às crianças', itens: ATENDIMENTO_CRIANCAS },
      { titulo: 'Celular e uso de imagem', itens: ['Durante o atendimento, usar o celular somente quando necessário ao trabalho ou em emergência.', ...IMAGEM] },
      { titulo: 'Sigilo e proteção de dados', itens: SIGILO },
      { titulo: 'Segurança e saúde', itens: [
        'Seguir as orientações de segurança e usar os equipamentos de proteção fornecidos.',
        'Comunicar imediatamente todo acidente, mesmo sem ferimento.',
        'Realizar os exames ocupacionais e os treinamentos nas datas marcadas pela empresa.',
      ] },
      { titulo: 'Descumprimento', itens: ['O descumprimento pode gerar orientação, advertência, suspensão ou dispensa por justa causa, conforme a gravidade e a lei (art. 482 da CLT).'] },
    ],
  },
  estagio: {
    aprovado: false,
    versao: '0.1',
    titulo: 'Regras e Normas Internas: Estagiários',
    secoes: [
      { titulo: 'Horários e frequência', itens: [
        'Cumprir os horários do Termo de Compromisso, respeitando os limites da Lei nº 11.788/2008.',
        'Registrar pessoalmente a entrada e a saída. É proibido registrar por outra pessoa.',
        'Informar com antecedência as datas de provas, para a redução de carga horária prevista em lei.',
      ] },
      { titulo: 'Ausências', itens: [
        'Avisar o supervisor o quanto antes e apresentar comprovante, quando houver.',
        'Combinar com o supervisor a reposição de atividades, se for possível.',
      ] },
      { titulo: 'Uniforme e apresentação', itens: [
        'Usar o uniforme ou jaleco e a identificação combinados, limpos e em bom estado.',
        'Usar calçado fechado e evitar acessórios que possam machucar as crianças.',
      ] },
      { titulo: 'Aprendizado e conduta', itens: [
        'Realizar somente as atividades do Plano de Atividades, sempre com a orientação do supervisor.',
        'Não atender sozinho nem emitir laudos, diagnósticos ou orientações em nome da clínica.',
        'Participar dos cursos e das supervisões combinados e entregar os relatórios nos prazos.',
        'Manter respeito com todos. Assédio e discriminação não são tolerados e podem ser relatados ao RH, com sigilo.',
      ] },
      { titulo: 'Atendimento às crianças', itens: ATENDIMENTO_CRIANCAS },
      { titulo: 'Celular e uso de imagem', itens: ['Durante as atividades, usar o celular somente quando necessário ou em emergência.', ...IMAGEM] },
      { titulo: 'Sigilo e proteção de dados', itens: SIGILO },
      { titulo: 'Segurança', itens: ['Seguir as orientações de segurança e usar os equipamentos de proteção indicados.', 'Comunicar imediatamente todo acidente ao supervisor.'] },
      { titulo: 'Descumprimento', itens: ['O descumprimento pode gerar orientação por escrito e, em casos graves ou repetidos, o encerramento do estágio, com aviso à instituição de ensino.'] },
    ],
  },
  pj: {
    aprovado: false,
    versao: '0.1',
    titulo: 'Normas de Convivência e Segurança: Prestadores de Serviço',
    secoes: [
      { titulo: 'Autonomia', itens: [
        'A contratada presta os serviços com autonomia técnica e organização próprias, conforme o contrato. Este documento trata somente de segurança, sigilo e uso do espaço.',
        'Os horários de atendimento são combinados entre as partes, de acordo com a agenda das famílias e a disponibilidade das salas.',
        'Se não puder realizar um atendimento combinado, a contratada avisa a clínica para que a família seja informada.',
      ] },
      { titulo: 'Uso do espaço', itens: [
        'Identificar-se na recepção e respeitar as normas de circulação do local.',
        'Usar vestimenta compatível com as normas sanitárias e com a segurança das crianças.',
        'Conservar salas, equipamentos e materiais utilizados.',
      ] },
      { titulo: 'Atendimento às crianças', itens: ATENDIMENTO_CRIANCAS },
      { titulo: 'Registro profissional e ética', itens: [
        'Manter ativo o registro no conselho profissional e seguir o respectivo código de ética.',
        'Manter os registros técnicos dos atendimentos conforme as normas do conselho.',
        'Assédio e discriminação não são tolerados e podem ser relatados à administração, com sigilo.',
      ] },
      { titulo: 'Uso de imagem', itens: IMAGEM },
      { titulo: 'Sigilo e proteção de dados', itens: SIGILO },
      { titulo: 'Segurança', itens: ['Respeitar as normas de segurança e de biossegurança do local.', 'Comunicar imediatamente todo acidente à administração.'] },
      { titulo: 'Documentos fiscais', itens: ['Enviar a nota fiscal dos serviços pelo canal indicado, no prazo do contrato.'] },
      { titulo: 'Descumprimento', itens: ['O descumprimento é tratado conforme as cláusulas do contrato de prestação de serviços.'] },
    ],
  },
};

// Texto para o PDF único (somente depois de aprovado).
export function getInternalRulesHtml(type) {
  const rules = INTERNAL_RULES[type];
  return `
    <h2 style="text-align:center; font-size:15px; font-weight:800; text-transform:uppercase; color:#1f2937; margin-bottom:4px;">${rules.titulo}</h2>
    <p style="text-align:center; font-size:9px; color:#6b7280; margin-bottom:18px;">Versão ${rules.versao}</p>
    <div style="font-size:11px; line-height:1.7; color:#1f2937;">
      ${rules.secoes.map((s, i) => `<h3 style="font-size:12px; font-weight:700; margin:12px 0 4px;">${i + 1}. ${s.titulo}</h3><ul style="margin:0; padding-left:18px; list-style:disc;">${s.itens.map((t) => `<li>${t}</li>`).join('')}</ul>`).join('')}
    </div>
  `;
}
