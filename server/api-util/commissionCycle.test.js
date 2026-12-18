// XOLOLO ADR-013 PR D — tests del ciclo quincenal.

const {
  cycleIdFor,
  cycleWindow,
  filterEntriesForCycle,
  summarizeByConsultant,
  currentCycleId,
  nextCycleId,
  prevCycleId,
} = require('./commissionCycle');

describe('cycleIdFor', () => {
  test('día 1 → ciclo -15', () => {
    expect(cycleIdFor('2027-03-01T00:00:00Z')).toBe('2027-03-15');
  });
  test('día 15 inclusive → ciclo -15', () => {
    expect(cycleIdFor('2027-03-15T23:59:59Z')).toBe('2027-03-15');
  });
  test('día 16 → ciclo -30', () => {
    expect(cycleIdFor('2027-03-16T00:00:00Z')).toBe('2027-03-30');
  });
  test('día 28 → ciclo -30', () => {
    expect(cycleIdFor('2027-02-28T23:00:00Z')).toBe('2027-02-30');
  });
  test('fecha inválida → null', () => {
    expect(cycleIdFor('nope')).toBeNull();
  });
});

describe('cycleWindow', () => {
  test('-15: inclusive 1 al 15 del mes', () => {
    const w = cycleWindow('2027-03-15');
    expect(w.start).toBe('2027-03-01T00:00:00.000Z');
    expect(w.end).toBe('2027-03-15T23:59:59.999Z');
  });
  test('-30 marzo: 16 al 31', () => {
    const w = cycleWindow('2027-03-30');
    expect(w.start).toBe('2027-03-16T00:00:00.000Z');
    expect(w.end).toBe('2027-03-31T23:59:59.999Z');
  });
  test('-30 febrero no bisiesto: 16 al 28', () => {
    const w = cycleWindow('2027-02-30');
    expect(w.end).toBe('2027-02-28T23:59:59.999Z');
  });
  test('-30 febrero bisiesto: 16 al 29', () => {
    const w = cycleWindow('2028-02-30');
    expect(w.end).toBe('2028-02-29T23:59:59.999Z');
  });
  test('cycleId inválido → lanza', () => {
    expect(() => cycleWindow('2027-03-20')).toThrow(/cycle_invalid/);
  });
});

describe('filterEntriesForCycle', () => {
  const entries = [
    { entryId: 'a', invoicePaidAtIso: '2027-03-05T12:00:00Z' },
    { entryId: 'b', invoicePaidAtIso: '2027-03-15T23:59:59Z' },
    { entryId: 'c', invoicePaidAtIso: '2027-03-16T00:00:00Z' },
    { entryId: 'd', invoicePaidAtIso: '2027-03-29T10:00:00Z' },
    { entryId: 'e', invoicePaidAtIso: '2027-04-01T00:00:00Z' },
    { entryId: 'f', invoicePaidAtIso: null },
  ];

  test('ciclo -15 captura día 1 al 15', () => {
    const r = filterEntriesForCycle(entries, '2027-03-15');
    expect(r.map(e => e.entryId)).toEqual(['a', 'b']);
  });
  test('ciclo -30 captura día 16 al 31', () => {
    const r = filterEntriesForCycle(entries, '2027-03-30');
    expect(r.map(e => e.entryId)).toEqual(['c', 'd']);
  });
  test('entries sin invoicePaidAtIso se ignoran', () => {
    const r = filterEntriesForCycle([...entries], '2027-03-30');
    expect(r.find(e => e.entryId === 'f')).toBeUndefined();
  });
});

describe('summarizeByConsultant', () => {
  const entries = [
    {
      entryId: 'a',
      consultantUserId: 'cx-1',
      modoPago: 'factura',
      status: 'pending_payment',
      grossCommissionSubunits: 40560,
      baseSubunits: 34966,
      ivaChargedSubunits: 5594,
      retentionIsrSubunits: 0,
      retentionIvaSubunits: 0,
      netPayableSubunits: 40560,
    },
    {
      entryId: 'b',
      consultantUserId: 'cx-1',
      modoPago: 'factura',
      status: 'pending_payment',
      grossCommissionSubunits: 10140,
      baseSubunits: 8742,
      ivaChargedSubunits: 1398,
      retentionIsrSubunits: 0,
      retentionIvaSubunits: 0,
      netPayableSubunits: 10140,
    },
    {
      entryId: 'c',
      consultantUserId: 'cx-2',
      modoPago: 'honorarios',
      status: 'pending_payment',
      grossCommissionSubunits: 23760,
      baseSubunits: 20483,
      ivaChargedSubunits: 3277,
      retentionIsrSubunits: 2048,
      retentionIvaSubunits: 2185,
      netPayableSubunits: 19527,
    },
  ];

  test('agrupa por consultor y suma correctamente', () => {
    const rows = summarizeByConsultant(entries);
    expect(rows).toHaveLength(2);
    // Orden: mayor neto primero. cx-1 = 50700; cx-2 = 19527.
    expect(rows[0].consultantUserId).toBe('cx-1');
    expect(rows[0].entriesCount).toBe(2);
    expect(rows[0].grossCommissionSubunits).toBe(40560 + 10140);
    expect(rows[0].netPayableSubunits).toBe(50700);
    expect(rows[0].pendingCount).toBe(2);
    expect(rows[1].consultantUserId).toBe('cx-2');
    expect(rows[1].retentionIsrSubunits).toBe(2048);
    expect(rows[1].netPayableSubunits).toBe(19527);
  });

  test('entryIds incluidos para bulk mark-paid', () => {
    const rows = summarizeByConsultant(entries);
    expect(rows[0].entryIds).toEqual(['a', 'b']);
    expect(rows[1].entryIds).toEqual(['c']);
  });
});

describe('navegación de ciclos', () => {
  test('nextCycleId desde -15 va a -30 del mismo mes', () => {
    expect(nextCycleId('2027-03-15')).toBe('2027-03-30');
  });
  test('nextCycleId desde -30 va a -15 del mes siguiente', () => {
    expect(nextCycleId('2027-03-30')).toBe('2027-04-15');
  });
  test('nextCycleId cruza año (diciembre → enero)', () => {
    expect(nextCycleId('2027-12-30')).toBe('2028-01-15');
  });
  test('prevCycleId desde -30 va a -15 del mismo mes', () => {
    expect(prevCycleId('2027-03-30')).toBe('2027-03-15');
  });
  test('prevCycleId desde -15 va a -30 del mes previo', () => {
    expect(prevCycleId('2027-03-15')).toBe('2027-02-30');
  });
  test('prevCycleId cruza año (enero → diciembre)', () => {
    expect(prevCycleId('2027-01-15')).toBe('2026-12-30');
  });
  test('currentCycleId usa la fecha de hoy', () => {
    // Fecha fija para test determinístico.
    const march1 = new Date('2027-03-01T10:00:00Z');
    expect(currentCycleId(march1)).toBe('2027-03-15');
    const march16 = new Date('2027-03-16T10:00:00Z');
    expect(currentCycleId(march16)).toBe('2027-03-30');
  });
});
