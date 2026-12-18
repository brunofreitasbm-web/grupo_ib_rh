import { fmtDate, fmtMoney, esc, buildDocumentHeaderHtml, getMissingContractFields } from './professionalContract';

// Termo de Encerramento do Contrato de Prestação de Serviços (Profissionais PJ).
// Vinculado ao contrato emitido por ./professionalContract: cita sua data e as
// Cláusulas 2ª, 4ª, 4ª-A, 5ª, 6ª, 7ª e 7ª-A. Natureza estritamente civil e
// quitação ampla, para blindagem contra pedido de reconhecimento de vínculo.
// É uma MINUTA — exige revisão jurídica antes da assinatura.

export const TERMINATION_MODALITIES = {
  distrato: {
    label: 'Distrato amigável (mútuo acordo)',
    title: 'Termo de Distrato de Contrato de Prestação de Serviços',
    legalBasis: 'art. 472 do Código Civil',
  },
  denuncia: {
    label: 'Denúncia com aviso prévio',
    title: 'Termo de Encerramento por Denúncia Imotivada com Aviso Prévio',
    legalBasis: 'art. 473 do Código Civil e Cláusula 6ª do Contrato',
  },
  motivada: {
    label: 'Rescisão motivada (descumprimento)',
    title: 'Termo de Rescisão Contratual por Descumprimento',
    legalBasis: 'arts. 474 e 475 do Código Civil e Cláusula 6ª do Contrato',
  },
};

export const addDays = (isoDate, days) => {
  if (!isoDate) return '';
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  d.setDate(d.getDate() + Number(days || 0));
  return d.toISOString().slice(0, 10);
};

export const getMissingTerminationFields = (professional, form) => {
  const f = form || {};
  const missing = getMissingContractFields(professional);
  if (!TERMINATION_MODALITIES[f.modality]) missing.push('Modalidade de encerramento');
  if (!f.terminationDate) missing.push('Data de encerramento');
  if (f.modality === 'denuncia') {
    if (!f.noticeDate) missing.push('Data da notificação');
    if (!f.initiator) missing.push('Parte que iniciou a denúncia');
  }
  if (f.modality === 'motivada' && !String(f.reason || '').trim()) missing.push('Motivo da rescisão');
  return missing;
};

export const getProfessionalTerminationHtml = (professional, unit, branding, form, contractDate) => {
  const p = professional || {};
  const u = unit || {};
  const f = form || {};
  const mod = TERMINATION_MODALITIES[f.modality] || TERMINATION_MODALITIES.distrato;

  const unitRazaoSocial = u.razaoSocial || u.razao_social || branding?.legalEntityName || '';
  const unitCnpj = u.cnpj || branding?.cnpj || '';
  const unitAddress = u.address || u.endereco || branding?.documentLocation || '';
  const unitDisplayName = u.name || u.nome || u.buttonLabel || branding?.displayName || '';
  const unitLogo = u.logoUrl || u.logo_url || branding?.logoPath || '';
  const unitEmail = u.email || u.contactEmail || u.contact_email || branding?.contactEmail || '';
  const noticeDays = p.noticeDays === '' || p.noticeDays == null ? 30 : p.noticeDays;
  const refDate = contractDate || p.contractStart || '';

  const modalityClause = {
    distrato: `As partes, de comum acordo, resolvem encerrar o Contrato a partir de <strong>${fmtDate(f.terminationDate)}</strong>,
      nos termos do ${mod.legalBasis}, sem aplicação de multa, indenização ou penalidade de qualquer natureza a qualquer das partes,
      dispensado o aviso prévio previsto na Cláusula 6ª do Contrato.`,
    denuncia: `A ${f.initiator === 'contratada' ? 'CONTRATADA' : 'CONTRATANTE'} notificou a outra parte, em
      <strong>${fmtDate(f.noticeDate)}</strong>, de sua decisão de denunciar o Contrato sem necessidade de justificativa, na forma da
      Cláusula 6ª, com aviso prévio de <strong>${esc(String(noticeDays))} dias</strong>. O Contrato permanece vigente até
      <strong>${fmtDate(f.terminationDate)}</strong>, data em que se encerra de pleno direito, sem multa, nos termos do ${mod.legalBasis}.`,
    motivada: `A CONTRATANTE rescinde o Contrato, com efeitos a partir de <strong>${fmtDate(f.terminationDate)}</strong>, em razão de descumprimento de
      obrigação essencial, conforme o ${mod.legalBasis}, pelo seguinte motivo: <em>${esc(f.reason)}</em>. A rescisão independe de aviso prévio,
      ressalvado à CONTRATANTE o direito de apurar e cobrar perdas e danos (art. 475 do Código Civil).`,
  }[f.modality] || '';

  const settlementClause = f.pendingModules || f.settlementValue
    ? `Encontram-se pendentes de apuração ${f.pendingModules ? `<strong>${esc(String(f.pendingModules))}</strong> Módulo(s) Assistencial(is) entregue(s) até a data de encerramento` : 'Módulos Assistenciais entregues até a data de encerramento'}${f.settlementValue ? `, no valor estimado de <strong>${fmtMoney(f.settlementValue)}</strong>` : ''}, a serem pagos mediante emissão de Nota Fiscal, no prazo e forma da Cláusula 4ª do Contrato.`
    : 'Os Módulos Assistenciais efetivamente entregues até a data de encerramento serão pagos mediante emissão de Nota Fiscal, no prazo e forma da Cláusula 4ª do Contrato.';

  const quitacao = f.modality === 'motivada'
    ? `Cumprido o acerto final, a CONTRATADA dá plena, geral e irrevogável quitação à CONTRATANTE quanto ao objeto do Contrato e a qualquer pretensão de natureza trabalhista, previdenciária ou indenizatória dele decorrente (arts. 320 e 840 do Código Civil). Fica ressalvado à CONTRATANTE o direito de reclamar perdas e danos decorrentes do descumprimento.`
    : `Cumprido o acerto final, as partes dão-se, reciprocamente, plena, geral e irrevogável quitação quanto ao objeto do Contrato, nada mais tendo a reclamar uma da outra, a qualquer título, seja de natureza civil, trabalhista, previdenciária, tributária ou indenizatória (arts. 320 e 840 do Código Civil).`;

  const enderecoCompleto = [
    p.enderecoLogradouro, p.enderecoNumero && `nº ${p.enderecoNumero}`, p.enderecoComplemento,
    p.enderecoBairro, p.enderecoCidade, p.enderecoUf, p.enderecoCep && `CEP ${p.enderecoCep}`,
  ].filter(Boolean).map(esc).join(', ');

  const cell = 'border: 1px solid #d1d5db; padding: 5px;';
  const para = 'margin: 10px 0;';
  let n = 0;
  const clause = (title, body) => `<p style="${para}"><strong>CLÁUSULA ${++n}ª — ${title}.</strong> ${body}</p>`;

  const clauses = [
    clause('DO ENCERRAMENTO', modalityClause),
    clause('DA RATIFICAÇÃO DA NATUREZA CIVIL', `As partes reconhecem e ratificam que, durante toda a vigência do Contrato, a relação foi de natureza exclusivamente civil
      (arts. 593 e seguintes do Código Civil e art. 442-B da CLT), com plena autonomia técnica e organizacional da CONTRATADA, sem subordinação jurídica,
      pessoalidade, habitualidade ou exclusividade (Cláusulas 2ª e 3ª), e que os registros de execução tinham finalidade exclusivamente fiscal e de conferência
      de entregas, não constituindo controle de ponto ou jornada (Cláusula 4ª-A).`),
    clause('DA INEXISTÊNCIA DE VERBAS TRABALHISTAS', `Em razão da natureza civil da relação, o encerramento não gera, em nenhuma hipótese, aviso prévio indenizado nos moldes celetistas,
      13º salário, férias acrescidas de 1/3, FGTS e multa de 40%, horas extras, adicionais, descanso semanal remunerado ou qualquer outra verba de natureza trabalhista.`),
    clause('DO ACERTO FINAL', settlementClause),
    clause('DA QUITAÇÃO', quitacao),
    clause('DAS DECLARAÇÕES DA CONTRATADA', `A CONTRATADA declara que: (i) recolheu e é a única responsável pelos tributos e encargos de sua atividade (Cláusula 5ª); (ii) não possui
      empregados ou prepostos com créditos a reclamar da CONTRATANTE em razão do Contrato, assumindo integral responsabilidade por eventuais pretensões de terceiros
      vinculados a ela; e (iii) firma este termo de forma livre, esclarecida e sem qualquer coação.`),
    clause('DA DEVOLUÇÃO DE BENS, ACESSOS E DOCUMENTOS', `A CONTRATADA obriga-se a devolver, até a data de encerramento, crachás, chaves, materiais e quaisquer bens da CONTRATANTE em seu poder.
      A CONTRATANTE revogará, na mesma data, o PIN, o acesso ao quiosque e demais credenciais de sistemas atribuídas à CONTRATADA.`),
    clause('DAS OBRIGAÇÕES QUE SOBREVIVEM', `Subsistem após o encerramento, por prazo indeterminado, as obrigações de sigilo e de proteção de dados pessoais (Cláusula 7ª e Lei nº 13.709/2018).
      A CONTRATADA obriga-se a concluir a documentação técnica e os registros em prontuário dos atendimentos realizados e a colaborar com a transição dos pacientes sob seus
      cuidados, observadas as normas éticas do respectivo conselho profissional, de modo a evitar descontinuidade ou abandono assistencial.`),
    ...(f.nonSolicitation !== false ? [clause('DA NÃO CAPTAÇÃO', `Pelo prazo de 12 (doze) meses a contar do encerramento, a CONTRATADA não captará, para si ou para terceiros, pacientes/clientes
      atendidos por intermédio da CONTRATANTE, nem aliciará seus colaboradores e prestadores, ressalvada a livre escolha do paciente quanto ao profissional que deseja consultar.`)] : []),
    clause('DA ASSINATURA ELETRÔNICA E DAS COMUNICAÇÕES', `Este termo será assinado eletronicamente mediante Certificado Digital ICP-Brasil tipo A1, em nome da CONTRATADA (e-CNPJ) e/ou de seu representante legal (e-CPF),
      nos termos do art. 10, §1º, da MP nº 2.200-2/2001. As comunicações decorrentes do encerramento far-se-ão pelos e-mails oficiais
      (CONTRATANTE: <strong>${esc(unitEmail) || 'a informar'}</strong>; CONTRATADA: <strong>${esc(p.email) || 'a informar'}</strong>).`),
    clause('DO FORO', `Aplica-se o foro eleito no Contrato, comarca de ${esc(branding?.documentLocation) || esc(unitAddress)}.`),
  ].join('\n');

  return `
    <div style="font-family: 'Inter', Arial, sans-serif; font-size: 10px; line-height: 1.6; color: #1f2937; padding: 15px;">
      ${buildDocumentHeaderHtml({ unitLogo, unitDisplayName, unitRazaoSocial, unitCnpj, unitAddress })}
      <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:6px;padding:8px 10px;margin-bottom:16px;font-size:9px;color:#92400e;">
        <strong>MINUTA GERADA AUTOMATICAMENTE.</strong> Este documento deve ser revisado por profissional jurídico antes de qualquer assinatura.
      </div>
      <div style="text-align: center; margin-bottom: 15px;">
        <h2 style="margin: 0; font-size: 13px; font-weight: 800; color: #111827; text-transform: uppercase;">${esc(mod.title)}</h2>
        <p style="margin: 2px 0 0; font-size: 8px; color: #6b7280;">Vinculado ao Contrato de Prestação de Serviços firmado em ${fmtDate(refDate)}</p>
      </div>

      <table style="border-collapse: collapse; margin-bottom: 12px; font-size: 9px; width: 100%;">
        <tr style="background-color: #f0fdfa;"><td style="border: 1px solid #99f6e4; padding: 5px; font-weight: bold;" colspan="2">CONTRATANTE</td></tr>
        <tr><td style="${cell} font-weight: bold; width: 25%;">Razão Social:</td><td style="${cell}">${esc(unitRazaoSocial)}</td></tr>
        <tr><td style="${cell} font-weight: bold;">CNPJ:</td><td style="${cell}">${esc(unitCnpj)}</td></tr>
      </table>
      <table style="border-collapse: collapse; margin-bottom: 12px; font-size: 9px; width: 100%;">
        <tr style="background-color: #f0fdfa;"><td style="border: 1px solid #99f6e4; padding: 5px; font-weight: bold;" colspan="2">CONTRATADA (PESSOA JURÍDICA)</td></tr>
        <tr><td style="${cell} font-weight: bold; width: 25%;">Razão Social:</td><td style="${cell}">${esc(p.razaoSocial)}</td></tr>
        <tr><td style="${cell} font-weight: bold;">CNPJ:</td><td style="${cell}">${esc(p.cnpj)}</td></tr>
        <tr><td style="${cell} font-weight: bold;">Endereço:</td><td style="${cell}">${enderecoCompleto}</td></tr>
        <tr><td style="${cell} font-weight: bold;">Representada por:</td><td style="${cell}">${esc(p.repName)}, CPF ${esc(p.repCpf)}</td></tr>
      </table>

      <p style="${para}"><strong>PREÂMBULO.</strong> As partes acima qualificadas celebraram Contrato de Prestação de Serviços em
      ${fmtDate(refDate)} ("Contrato") e, por este instrumento, formalizam seu encerramento, nos termos a seguir.</p>

      ${clauses}
      ${f.notes ? `<p style="${para} font-style: italic; color:#6b7280;">Observações: ${esc(f.notes)}</p>` : ''}

      <div style="margin-top: 40px; text-align: center; font-size: 9px;"><p>${esc(branding?.documentLocation) || ''}, ${new Date().toLocaleDateString('pt-BR')}.</p></div>
      <table style="width: 100%; margin-top: 50px; font-size: 9px;">
        <tr>
          <td style="width: 50%; text-align: center;"><div style="border-top: 1px solid #1f2937; width: 80%; margin: 0 auto; padding-top: 4px;">${esc(unitRazaoSocial)}<br/>CONTRATANTE</div></td>
          <td style="width: 50%; text-align: center;"><div style="border-top: 1px solid #1f2937; width: 80%; margin: 0 auto; padding-top: 4px;">${esc(p.repName)}<br/>CONTRATADA (${esc(p.razaoSocial)})</div></td>
        </tr>
      </table>
      <div style="margin-top: 40px; border-top: 1px solid #e5e7eb; padding-top: 10px; text-align: center; font-size: 8px; color: #9ca3af;">
        ${esc(unitRazaoSocial)} • Minuta gerada eletronicamente — sujeita a revisão jurídica antes da assinatura.
      </div>
    </div>
  `;
};
