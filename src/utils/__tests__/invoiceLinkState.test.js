import { describe, it, expect, vi } from 'vitest';

vi.mock('../../supabase', () => ({ supabase: {} }));
const { invoiceLinkState } = await import('../payrollShared');

describe('invoiceLinkState — validade do link de NF', () => {
  const now = new Date('2026-12-22T12:00:00Z').getTime();
  it('sem aviso', () => expect(invoiceLinkState(undefined, now)).toBe('sem_aviso'));
  it('usa expiresAt quando existe', () => {
    expect(invoiceLinkState({ sentAt: '2026-11-20T12:00:00Z', expiresAt: '2027-01-04T12:00:00Z' }, now)).toBe('valido');
    expect(invoiceLinkState({ sentAt: '2026-10-01T12:00:00Z', expiresAt: '2026-11-15T12:00:00Z' }, now)).toBe('vencido');
  });
  it('avisos antigos, sem data de validade, valiam 15 dias', () => {
    expect(invoiceLinkState({ sentAt: '2026-11-06T19:50:00Z' }, now)).toBe('vencido');
    expect(invoiceLinkState({ sentAt: '2026-12-10T12:00:00Z' }, now)).toBe('valido');
  });
});
