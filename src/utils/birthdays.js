// Aniversariantes do mês (Dashboard), a partir da lista única da equipe.

// month: 0 a 11. Lê os pedaços da data como texto para não depender de fuso.
export function birthdaysOfMonth(people, month) {
  return people
    .filter((p) => p.active && /^\d{4}-\d{2}-\d{2}/.test(p.birthdate || '') && Number(p.birthdate.slice(5, 7)) === month + 1)
    .map((p) => ({ ...p, birthDay: Number(p.birthdate.slice(8, 10)) }))
    .sort((a, b) => a.birthDay - b.birthDay || a.name.localeCompare(b.name, 'pt-BR'));
}

export const withoutBirthdate = (people) => people.filter((p) => p.active && !p.birthdate);
