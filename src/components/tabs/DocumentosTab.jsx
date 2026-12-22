import React from 'react';
import { Printer, Eye, Download } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../../supabase';

const btn = 'px-3 py-2 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg flex items-center gap-1.5 disabled:opacity-40';

// Documentos avulsos do estágio, dentro de Contratos (fora do pacote de
// assinatura única). `intern` já vem com o mapa `documents`.
export default function DocumentosTab({ intern, onPrintDocument, onViewMinuta }) {
  const tce = intern.documents?.tce;

  // A janela abre antes da busca, senão o navegador bloqueia como pop-up. O
  // arquivo entra por propriedade do elemento, nunca como texto no HTML.
  const openSavedTce = async (print) => {
    const win = window.open('', '_blank');
    if (!win) { toast.error('O navegador bloqueou a janela. Libere os pop-ups e tente de novo.'); return; }
    try {
      let content = tce.content;
      if (!content) {
        const { data, error } = await supabase.from('document_contents').select('content').eq('intern_id', intern.id).eq('doc_key', 'tce').single();
        if (error) throw error;
        content = data?.content;
      }
      if (!content) throw new Error('vazio');
      const isPdf = content.startsWith('data:application/pdf');
      win.document.title = 'Contrato de estágio';
      win.document.body.style.margin = '0';
      const media = win.document.createElement(isPdf ? 'iframe' : 'img');
      media.style.cssText = isPdf ? 'width:100%;height:100vh;border:0' : 'max-width:100%;display:block;margin:0 auto';
      if (print) media.onload = () => setTimeout(() => win.print(), 500);
      media.src = content;
      win.document.body.appendChild(media);
    } catch (err) {
      win.close();
      console.error('Erro ao abrir o TCE:', err);
      toast.error('Não foi possível abrir o contrato salvo.');
    }
  };

  const print = (type) => () => onPrintDocument(type, intern);
  const rows = [
    { label: 'Contrato assinado (TCE) salvo no dossiê', note: tce ? tce.name : 'Ainda não anexado', actions: [
      ['Ver', Eye, () => openSavedTce(false), !tce], ['Imprimir', Printer, () => openSavedTce(true), !tce],
    ] },
    { label: 'Minuta de contrato (TCE)', actions: [['Ver e baixar', Eye, () => onViewMinuta(intern)], ['Imprimir', Printer, print('tce')]] },
    { label: 'Plano de Atividades (PAE)', actions: [['Imprimir', Printer, print('pae')]] },
    { label: 'Ficha Cadastral', actions: [['Imprimir', Printer, print('ficha')]] },
    { label: 'Declaração de Vínculo', actions: [['Imprimir', Printer, print('declaracao')]] },
    { label: 'Relatório Individual', actions: [['Imprimir', Printer, print('relatorio_individual')], ['PDF', Download, print('download_relatorio_individual')]] },
  ];

  return (
    <ul className="border border-slate-200 rounded-xl divide-y divide-slate-100">
      {rows.map((r) => (
        <li key={r.label} className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs">
            <p className="font-semibold text-slate-800">{r.label}</p>
            {r.note && <p className="text-slate-500">{r.note}</p>}
          </div>
          <div className="flex gap-1.5">
            {r.actions.map(([label, Icon, onClick, disabled]) => (
              <button key={label} type="button" onClick={onClick} disabled={disabled} className={btn}><Icon size={13} /> {label}</button>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}
