import { useState } from 'react';
import { supabase } from '../supabase';
import { fileToBase64 } from '../utils/mappings';

// Envio dos documentos do autocadastro (CLT e PJ). O cadastro já existe quando
// os arquivos sobem: se algum falhar, guarda o acesso de envio e a lista do que
// faltou, para reenviar só esses sem refazer o cadastro.
export function useRegistrationDocs({ rpc, idParam, errorMessage, onProgress }) {
  const [pending, setPending] = useState(null); // { id, token, docs: [{ key, label, error }] }

  const send = async ({ id, token, docs }, files) => {
    const failed = [];
    for (let i = 0; i < docs.length; i++) {
      const { key, label } = docs[i];
      const file = files[key];
      onProgress(`Enviando documento ${i + 1} de ${docs.length}: ${label}...`);
      try {
        const { error } = await supabase.rpc(rpc, {
          [idParam]: id,
          p_token: token,
          p_doc_key: key,
          p_content: await fileToBase64(file),
          p_meta: { name: file.name, size: (file.size / 1024).toFixed(1) + ' KB', type: key, uploadedAt: new Date().toISOString() },
        });
        if (error) throw error;
      } catch (err) {
        console.error(`Falha ao enviar o documento ${key}:`, err);
        failed.push({ key, label, error: errorMessage(err) });
      }
    }
    setPending(failed.length ? { id, token, docs: failed } : null);
    return failed.length === 0;
  };

  return { pending, send };
}
