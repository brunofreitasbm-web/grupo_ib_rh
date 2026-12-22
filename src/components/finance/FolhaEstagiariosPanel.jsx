import React, { useMemo } from 'react';
import { Printer } from 'lucide-react';
import { fmtBRL, printPayrollDocument } from '../../utils/payrollShared';
import { escapeHtmlForDocument as esc } from '../../utils/helpers';
import { INTERN_TOLERANCE_MINUTES } from '../../utils/internPunctuality';

// Tabela da folha de estagiários (Financeiro e Apuração Mensal).
// items: resultado de calculateInternPayroll.
export default function FolhaEstagiariosPanel({ items, monthKey, units = [] }) {
  const unitName = (id) => units.find((u) => u.id === id)?.name || '—';
  const [year, month] = monthKey.split('-').map(Number);

  const totalPayrollValue = useMemo(() => {
    return items.reduce((sum, item) => sum + item.finalPayment, 0);
  }, [items]);

  const handleEmitirFolha = () => {
    const formattedMonth = `${month.toString().padStart(2, '0')}/${year}`;
    const bodyHtml = `
      <div style="display:flex;justify-content:space-between;align-items:center;background:#f0fdfa;border:1px solid #99f6e4;padding:12px 18px;border-radius:8px;margin-bottom:20px;">
        <div>
          <span style="font-size:11px;color:#115e59;font-weight:bold;text-transform:uppercase;display:block;">Total de Estagiários</span>
          <span style="font-size:14px;font-weight:bold;color:#134e4a;">${items.length} ${items.length === 1 ? 'estagiário' : 'estagiários'}</span>
        </div>
        <div style="text-align:right;">
          <span style="font-size:11px;color:#115e59;font-weight:bold;text-transform:uppercase;display:block;">Valor Total da Folha</span>
          <span style="font-size:18px;font-weight:bold;color:#134e4a;">${fmtBRL(totalPayrollValue)}</span>
        </div>
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:11px;margin-bottom:30px;">
        <thead>
          <tr style="background:#f1f5f9;color:#334155;text-transform:uppercase;font-size:10px;border-bottom:2px solid #cbd5e1;">
            <th style="padding:8px;text-align:left;">Nome Completo</th>
            <th style="padding:8px;text-align:left;">CPF</th>
            <th style="padding:8px;text-align:left;">Banco</th>
            <th style="padding:8px;text-align:center;">Agência</th>
            <th style="padding:8px;text-align:center;">Conta (CC)</th>
            <th style="padding:8px;text-align:left;">Chave Pix</th>
            <th style="padding:8px;text-align:center;">Faltas / Desconto (1/30)</th>
            <th style="padding:8px;text-align:right;">Valor Final Devido</th>
          </tr>
        </thead>
        <tbody>
          ${items.length === 0 ? `
            <tr><td colspan="8" style="padding:20px;text-align:center;color:#94a3b8;">Nenhum estagiário listado no período.</td></tr>
          ` : items.map((item, idx) => `
            <tr style="border-bottom:1px solid #e2e8f0;background:${idx % 2 === 0 ? '#ffffff' : '#f8fafc'};">
              <td style="padding:8px;font-weight:bold;color:#0f172a;">${esc(item.intern.name)}</td>
              <td style="padding:8px;color:#475569;">${esc(item.intern.cpf) || '—'}</td>
              <td style="padding:8px;color:#475569;">${esc(item.intern.bankName) || '—'}</td>
              <td style="padding:8px;text-align:center;color:#475569;">${esc(item.intern.bankAgency) || '—'}</td>
              <td style="padding:8px;text-align:center;color:#475569;">${esc(item.intern.bankAccount) || '—'}</td>
              <td style="padding:8px;color:#475569;word-break:break-all;">${esc(item.intern.pixKey) || '—'}</td>
              <td style="padding:8px;text-align:center;color:#b91c1c;">${(item.deductibleDays > 0 || item.lateDeductionValue > 0) ? `${item.deductibleDays}d • - ${fmtBRL(item.deductionValue + item.lateDeductionValue)}` : '—'}</td>
              <td style="padding:8px;text-align:right;font-weight:bold;color:#0f172a;font-size:12px;">${fmtBRL(item.finalPayment)}</td>
            </tr>
          `).join('')}
        </tbody>
        <tfoot>
          <tr style="background:#e2e8f0;font-weight:bold;border-top:2px solid #94a3b8;">
            <td colspan="7" style="padding:10px;text-align:right;text-transform:uppercase;font-size:11px;color:#1e293b;">TOTAL GERAL A PAGAR:</td>
            <td style="padding:10px;text-align:right;font-size:13px;color:#134e4a;">${fmtBRL(totalPayrollValue)}</td>
          </tr>
        </tfoot>
      </table>`;

    printPayrollDocument({
      title: 'Folha de Pagamento de Estagiários',
      subtitle: `Mês/Ano de Referência: ${formattedMonth}`,
      bodyHtml,
    });
  };

  return (
      <div className="p-4">
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 mb-4 text-xs text-slate-700 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <p><strong>Período de Referência:</strong> {month.toString().padStart(2, '0')}/{year} • <strong>Base de cálculo:</strong> bolsa declarada ÷ 30 dias = valor do dia.</p>
            <p className="mt-1 text-slate-500"><strong>Regra de Negócio:</strong> Atestados Médicos (com comprovante) abonam faltas e não possuem desconto. Dia sem nenhuma batida (entrada ou saída) é falta automática e, como cada ausência não justificada, desconta 1/30 da bolsa declarada. Hoje não entra na conta. Atraso na entrada ou saída antecipada acima de {INTERN_TOLERANCE_MINUTES} min (por marcação, sem compensação; domingos não contam) desconta proporcionalmente às horas do turno.</p>
          </div>
          <button
            onClick={handleEmitirFolha}
            className="flex items-center justify-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold shadow-sm transition-colors shrink-0"
          >
            <Printer size={15} /> Emitir folha de estagiários
          </button>
          <div className="bg-indigo-50 border border-indigo-200 rounded-lg px-3.5 py-2 text-right shrink-0">
            <span className="text-[10px] text-indigo-700 uppercase tracking-wider font-semibold block">Total Geral de Bolsas</span>
            <span className="text-base font-bold text-indigo-950">
              {fmtBRL(totalPayrollValue)}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto border border-gray-100 rounded-xl">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-gray-50 text-gray-600 uppercase tracking-wider border-b border-gray-100">
                <th className="p-3 font-semibold">Estagiário</th>
                <th className="p-3 font-semibold">Unidade</th>
                <th className="p-3 font-semibold">Bolsa/Auxílio</th>
                <th className="p-3 font-semibold">Ocorrências do Mês</th>
                <th className="p-3 font-semibold text-center">Dias Descontados</th>
                <th className="p-3 font-semibold text-right">Desconto (faltas + atrasos)</th>
                <th className="p-3 font-semibold text-right">Valor Final Devido</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {items.length === 0 ? (
                <tr>
                  <td colSpan="7" className="p-4 text-center text-gray-400">Nenhum estagiário correspondente aos filtros.</td>
                </tr>
              ) : (
                items.map(({ intern, allowance, medicalDays, deductibleDays, autoAbsences, dailyValue, deductionValue, occurrenceDetails, punctuality, lateDeductionValue, finalPayment }) => {
                  return (
                    <tr key={intern.id} className="hover:bg-slate-50 transition-colors">
                      <td className="p-3 font-medium text-gray-800">
                        <div className="font-bold">{intern.name}</div>
                        {intern.cpf && <div className="text-[10px] text-gray-400 font-normal">CPF: {intern.cpf}</div>}
                        {intern.bankName && <div className="text-[9px] text-gray-400 font-normal">{intern.bankName} • Ag {intern.bankAgency} • Cc {intern.bankAccount} {intern.pixKey ? `• Pix: ${intern.pixKey}` : ''}</div>}
                      </td>
                      <td className="p-3 text-slate-600">{intern.unitId ? unitName(intern.unitId) : '—'}</td>
                      <td className="p-3 font-semibold text-slate-800">
                        {fmtBRL(allowance)}
                        <div className="text-[9px] text-gray-400 font-normal">
                          Dia (1/30): {fmtBRL(dailyValue)}
                        </div>
                      </td>
                      <td className="p-3 max-w-xs">
                        {occurrenceDetails.length === 0 && autoAbsences.length === 0 && punctuality.length === 0 ? (
                          <span className="text-gray-400 italic text-[10px]">Sem ocorrências no mês</span>
                        ) : (
                          <div className="space-y-1">
                            {autoAbsences.length > 0 && (
                              <div className="p-1.5 rounded border text-[9px] bg-amber-50 border-amber-200 text-amber-900">
                                <strong>Falta automática, sem ponto ({autoAbsences.length}d):</strong>{' '}
                                {autoAbsences.map(d => d.slice(8) + '/' + d.slice(5, 7)).join(', ')}
                              </div>
                            )}
                            {punctuality.length > 0 && (
                              <div className="p-1.5 rounded border text-[9px] bg-orange-50 border-orange-200 text-orange-900">
                                <strong>Pontualidade (tolerância {INTERN_TOLERANCE_MINUTES} min):</strong>{' '}
                                {punctuality.map(o => [
                                  `${o.date.slice(8)}/${o.date.slice(5, 7)}`,
                                  o.lateMinutes ? `atraso ${o.lateMinutes} min` : null,
                                  o.earlyMinutes ? `saída ${o.earlyMinutes} min antes` : null,
                                ].filter(Boolean).join(' ')).join('; ')}
                              </div>
                            )}
                            {occurrenceDetails.map((occ, idx) => (
                              <div key={idx} className={`p-1.5 rounded border text-[9px] ${occ.isMedical ? 'bg-green-50 border-green-100 text-green-800' : 'bg-red-50 border-red-100 text-red-800'
                                }`}>
                                <strong>{occ.date} - {occ.type} ({occ.days}d):</strong> {occ.desc}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="p-3 text-center">
                        {deductibleDays > 0 ? (
                          <span className="bg-red-100 text-red-800 px-2 py-0.5 rounded-full font-bold text-[10px]">
                            -{deductibleDays} dias
                          </span>
                        ) : (
                          <span className="text-gray-400 italic">Nenhum</span>
                        )}
                        {medicalDays > 0 && (
                          <div className="text-[9px] text-green-600 font-medium mt-1">+{medicalDays}d abonados</div>
                        )}
                      </td>
                      <td className="p-3 text-right font-semibold text-red-700">
                        {(deductionValue + lateDeductionValue) > 0
                          ? `- ${fmtBRL(deductionValue + lateDeductionValue)}`
                          : <span className="text-gray-400 italic font-normal">—</span>}
                      </td>
                      <td className="p-3 text-right font-bold text-gray-900 text-sm">
                        {fmtBRL(finalPayment)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
  );
}
