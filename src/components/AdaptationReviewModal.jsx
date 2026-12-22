import React, { useState } from 'react';
import { X, Trash2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useBackLayers } from '../hooks/useBackHandler';
import { ADAPTATION_ITEMS, ADAPTATION_LEVELS } from '../config/adaptation';
import { saveAdaptationReview, deleteAdaptationReview } from '../utils/adaptation';

const fmtDay = (d) => String(d).slice(0, 10).split('-').reverse().join('/');

// Avaliação de adaptação de uma pessoa: cor por item, observação e histórico.
export default function AdaptationReviewModal({ row, unitName, authorName, onClose, onChanged }) {
  const { person, history } = row;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Belem' });
  const [levels, setLevels] = useState({});
  const [note, setNote] = useState('');
  const [date, setDate] = useState(today);
  const [saving, setSaving] = useState(false);
  useBackLayers([{ active: true, back: onClose }]);

  const run = async (action, done) => {
    setSaving(true);
    try {
      await action();
      toast.success(done);
      await onChanged();
      return true;
    } catch (err) {
      console.error('Erro na avaliação de adaptação:', err);
      toast.error('Não foi possível salvar. Tente de novo.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!Object.values(levels).some(Boolean)) { toast.error('Escolha a cor de pelo menos um item.'); return; }
    if (await run(() => saveAdaptationReview(person, { levels, note, date, authorName }), 'Avaliação salva.')) onClose();
  };

  const handleDelete = (review) => {
    if (!window.confirm(`Apagar a avaliação de ${fmtDay(review.review_date)}?`)) return;
    run(() => deleteAdaptationReview(review.id), 'Avaliação apagada.');
  };

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-label={`Adaptação de ${person.name}`}>
      <div className="bg-white rounded-2xl shadow-2xl p-5 w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-bold text-slate-800">{person.name}</h3>
            <p className="text-xs text-slate-500">{[person.role, unitName].filter(Boolean).join(' • ')}</p>
          </div>
          <button onClick={onClose} aria-label="Fechar" className="p-1.5 text-slate-400 hover:text-slate-700 rounded-full"><X size={18} /></button>
        </div>

        <form onSubmit={handleSave} className="space-y-3">
          {ADAPTATION_ITEMS.map((item) => (
            <div key={item.key} className="flex flex-wrap items-center justify-between gap-2" role="group" aria-label={item.label}>
              <span className="text-xs font-semibold text-slate-700">{item.label}</span>
              <div className="flex gap-1">
                {Object.entries(ADAPTATION_LEVELS).map(([key, level]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={levels[item.key] === key}
                    onClick={() => setLevels((l) => ({ ...l, [item.key]: l[item.key] === key ? null : key }))}
                    className={`px-3 py-2 rounded-lg text-xs font-semibold border ${levels[item.key] === key ? level.solid : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'}`}
                  >
                    {level.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <label className="block text-xs font-semibold text-slate-700">
            Observação
            <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} rows={2} className="mt-1 w-full p-2 border border-slate-300 rounded-lg text-xs font-normal" />
          </label>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <label className="text-xs font-semibold text-slate-700">
              Data
              <input type="date" required max={today} value={date} onChange={(e) => setDate(e.target.value)} className="mt-1 block p-2 border border-slate-300 rounded-lg text-xs font-normal" />
            </label>
            <button type="submit" disabled={saving} className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold disabled:opacity-50 flex items-center gap-1.5">
              {saving && <Loader2 size={13} className="animate-spin" />} Salvar avaliação
            </button>
          </div>
          <p className="text-[11px] text-slate-500">Item deixado em branco mantém a cor da última avaliação.</p>
        </form>

        <h4 className="mt-5 mb-2 text-xs font-bold text-slate-700">Histórico</h4>
        {history.length === 0 ? <p className="text-xs text-slate-400">Ainda sem avaliações.</p> : (
          <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
            {history.map((r) => (
              <li key={r.id} className="p-3 text-xs flex items-start justify-between gap-2">
                <div className="space-y-1.5">
                  <p className="font-semibold text-slate-700">{fmtDay(r.review_date)}{r.author_name ? ` • ${r.author_name}` : ''}</p>
                  <div className="flex flex-wrap gap-1">
                    {ADAPTATION_ITEMS.filter((i) => r[i.key]).map((i) => (
                      <span key={i.key} className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${ADAPTATION_LEVELS[r[i.key]].badge}`}>{i.label}: {ADAPTATION_LEVELS[r[i.key]].label}</span>
                    ))}
                  </div>
                  {r.note && <p className="text-slate-600 whitespace-pre-wrap">{r.note}</p>}
                </div>
                <button onClick={() => handleDelete(r)} disabled={saving} aria-label={`Apagar avaliação de ${fmtDay(r.review_date)}`} className="p-2 text-red-600 hover:bg-red-50 rounded-lg shrink-0"><Trash2 size={14} /></button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
