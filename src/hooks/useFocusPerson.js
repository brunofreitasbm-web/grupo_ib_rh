import { useEffect, useRef } from 'react';

// Abre o cadastro/lançamento de uma pessoa quando a tela é chamada a partir de
// outra (Equipe, Férias). focus = { id, nonce }: o nonce muda a cada clique, então
// clicar de novo na mesma pessoa reabre, e recarregar a lista não.
export default function useFocusPerson(focus, list, open) {
  const doneRef = useRef(null);
  useEffect(() => {
    if (!focus?.id || doneRef.current === focus.nonce) return;
    const person = list.find((p) => p.id === focus.id);
    if (!person) return;
    doneRef.current = focus.nonce;
    open(person);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, list]);
}
