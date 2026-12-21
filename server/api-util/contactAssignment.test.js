// XOLOLO 2026-12-21 — regression tests para el bug recurrente CRM:
// prospect de Querétaro se asignaba a Fernanda (Morelos) porque el
// match de state era exact-match sensible a acentos / case / abreviaturas.

const {
  normalizeState,
  stateMatches,
  stateInList,
  STATE_ALIASES,
} = require('./contactAssignment');

describe('normalizeState — acentos, case, aliases', () => {
  test('Mismo estado con/sin acento es equivalente', () => {
    expect(normalizeState('Querétaro')).toBe(normalizeState('Queretaro'));
    expect(normalizeState('Michoacán')).toBe(normalizeState('Michoacan'));
  });
  test('Case insensitive', () => {
    expect(normalizeState('QUERÉTARO')).toBe(normalizeState('querétaro'));
  });
  test('Trim', () => {
    expect(normalizeState('  Jalisco  ')).toBe(normalizeState('Jalisco'));
  });
  test('Alias Qro → Querétaro', () => {
    expect(normalizeState('Qro')).toBe(normalizeState('Querétaro'));
    expect(normalizeState('qro')).toBe(normalizeState('Queretaro'));
  });
  test('Alias CDMX → Ciudad de México', () => {
    expect(normalizeState('CDMX')).toBe(normalizeState('Ciudad de México'));
    expect(normalizeState('DF')).toBe(normalizeState('Ciudad de Mexico'));
  });
  test('Alias EdoMex → Estado de México', () => {
    expect(normalizeState('EdoMex')).toBe(normalizeState('Estado de México'));
    expect(normalizeState('Edo Mex')).toBe(normalizeState('Estado de Mexico'));
  });
  test('Vacío / null → cadena vacía', () => {
    expect(normalizeState('')).toBe('');
    expect(normalizeState(null)).toBe('');
    expect(normalizeState(undefined)).toBe('');
  });
});

describe('stateMatches — simetría del bug CRM', () => {
  test('Querétaro ≡ Queretaro (sin acento)', () => {
    expect(stateMatches('Querétaro', 'Queretaro')).toBe(true);
  });
  test('Qro ≡ Querétaro', () => {
    expect(stateMatches('Qro', 'Querétaro')).toBe(true);
  });
  test('Querétaro ≠ Morelos', () => {
    expect(stateMatches('Querétaro', 'Morelos')).toBe(false);
  });
  test('vacío no matchea nada', () => {
    expect(stateMatches('', 'Querétaro')).toBe(false);
    expect(stateMatches('Querétaro', '')).toBe(false);
  });
});

describe('stateInList — regresión del bug Fernanda vs Enrique', () => {
  const enriqueStates = ['Querétaro']; // con acento (del select)
  const fernandaStates = ['Morelos'];

  test('Ticket "Querétaro" → Enrique matchea', () => {
    expect(stateInList(enriqueStates, 'Querétaro')).toBe(true);
  });
  test('Ticket "Querétaro" → Fernanda NO matchea', () => {
    expect(stateInList(fernandaStates, 'Querétaro')).toBe(false);
  });
  test('Ticket "Queretaro" (sin acento) → Enrique SIGUE matcheando (el bug core)', () => {
    expect(stateInList(enriqueStates, 'Queretaro')).toBe(true);
  });
  test('Ticket "Qro" (abreviatura) → Enrique matchea', () => {
    expect(stateInList(enriqueStates, 'Qro')).toBe(true);
  });
  test('Consultor guardó "Queretaro" sin acento, ticket "Querétaro" → sigue matcheando', () => {
    expect(stateInList(['Queretaro'], 'Querétaro')).toBe(true);
  });
  test('Lista vacía no matchea', () => {
    expect(stateInList([], 'Querétaro')).toBe(false);
    expect(stateInList(null, 'Querétaro')).toBe(false);
  });
});

describe('STATE_ALIASES — abreviaturas comunes LOCKED', () => {
  test('incluye qro, cdmx, edomex, bcs, bc, slp, nl, qroo', () => {
    expect(STATE_ALIASES.qro).toBe('queretaro');
    expect(STATE_ALIASES.cdmx).toBe('ciudad de mexico');
    expect(STATE_ALIASES.edomex).toBe('estado de mexico');
    expect(STATE_ALIASES.bcs).toBe('baja california sur');
    expect(STATE_ALIASES.bc).toBe('baja california');
    expect(STATE_ALIASES.slp).toBe('san luis potosi');
    expect(STATE_ALIASES.nl).toBe('nuevo leon');
    expect(STATE_ALIASES.qroo).toBe('quintana roo');
  });
});
