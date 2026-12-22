import React from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';

// Autocadastro com documento que não subiu: mostra quais faltam e reenvia.
export default function RegistrationDocsRetry({ docs, files, onFile, onRetry, submitting, progressLabel }) {
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-2xl shadow-lg border border-gray-200 p-6">
        <AlertTriangle size={36} className="mx-auto text-amber-500 mb-3" aria-hidden="true" />
        <h2 className="text-lg font-bold text-gray-800 text-center mb-1">Falta enviar {docs.length} documento(s)</h2>
        <p className="text-sm text-gray-600 text-center mb-4">Seus dados já foram salvos. O cadastro só é concluído com todos os documentos.</p>
        <ul className="space-y-2 mb-4">
          {docs.map((d) => (
            <li key={d.key} className="border border-red-200 bg-red-50 rounded-lg p-3 flex items-center justify-between gap-3">
              <div className="min-w-0 text-xs">
                <p className="font-semibold text-gray-800">{d.label}</p>
                <p className="text-gray-600 truncate">{files[d.key]?.name}</p>
                <p className="text-red-700">{d.error}</p>
              </div>
              <label className="shrink-0 cursor-pointer text-xs font-semibold text-gray-700 bg-white border border-gray-300 rounded-lg px-3 py-2 hover:bg-gray-50">
                Trocar
                <input type="file" accept="image/jpeg,image/jpg,image/png,application/pdf" onChange={onFile(d.key)} className="hidden" />
              </label>
            </li>
          ))}
        </ul>
        <button type="button" onClick={onRetry} disabled={submitting} className="w-full py-2.5 bg-indigo-600 text-white rounded-lg font-semibold text-sm hover:bg-indigo-700 disabled:opacity-60 flex items-center justify-center gap-2">
          {submitting ? <><Loader2 size={16} className="animate-spin" /> {progressLabel}</> : 'Reenviar o que falta'}
        </button>
        <p className="text-xs text-gray-500 text-center mt-3">Não feche esta tela antes de terminar. Se não conseguir, entregue os documentos que faltam ao RH.</p>
      </div>
    </div>
  );
}
