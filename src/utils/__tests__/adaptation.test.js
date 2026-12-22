import { describe, it, expect, vi } from 'vitest';

vi.mock('../../supabase', () => ({ supabase: {} }));
const { adaptationRows, isMissingTable } = await import('../adaptation');

const p = (type, id, name, active = true) => ({ key: `${type}:${id}`, type, id, name, active });
const people = [p('clt', '1', 'Verde'), p('estagio', '1', 'Sem avaliação'), p('pj', '1', 'Vermelho'), p('clt', '2', 'Amarelo'), p('clt', '3', 'Saiu', false)];
// Da mais nova para a mais antiga, como vem do banco.
const reviews = [
  { personKey: 'pj:1', review_date: '2026-12-10', uniforme: 'vermelho' },
  { personKey: 'clt:2', review_date: '2026-12-09', cursos: 'amarelo' },
  { personKey: 'clt:1', review_date: '2026-12-08', uniforme: 'verde' },
  { personKey: 'clt:1', review_date: '2026-11-01', uniforme: 'vermelho', horarios: 'verde' },
];

describe('níveis de adaptação', () => {
  it('vale a avaliação mais nova de cada item, e o vermelho aparece primeiro', () => {
    const rows = adaptationRows(people, reviews);
    expect(rows.map((r) => r.person.name)).toEqual(['Vermelho', 'Amarelo', 'Sem avaliação', 'Verde']);
    expect(rows[3].levels).toEqual({ organizacao: null, comportamento: null, uniforme: 'verde', cursos: null, horarios: 'verde' });
    expect(rows[3].history).toHaveLength(2);
  });
  it('PJ pode ser desligado', () => {
    expect(adaptationRows(people, reviews, ['clt', 'estagio']).map((r) => r.person.type)).not.toContain('pj');
  });
  it('reconhece o banco ainda sem a tabela', () => {
    expect(isMissingTable({ code: 'PGRST205' })).toBe(true);
    expect(isMissingTable({ code: '42501' })).toBe(false);
  });
});
