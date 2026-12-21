// XOLOLO 2026-12-21 — regression tests para el bug recurrente CRM:
// prospect de Querétaro se asignaba a Fernanda (Morelos) porque el
// match de state era exact-match sensible a acentos / case / abreviaturas.

const {
  normalizeState,
  stateMatches,
  stateInList,
  STATE_ALIASES,
  chooseConsultantForTicket,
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

// ---------------------------------------------------------------------
// Regression tests end-to-end del motor (bug 2026-12-21):
// `web_form` NUNCA debe caer a explicit_portfolio ni stickiness_user.
// ---------------------------------------------------------------------

describe('chooseConsultantForTicket — fuente web_form ignora stickiness', () => {
  const enrique = {
    userId: 'enrique-uid',
    email: 'enrique@xololo.mx',
    displayName: 'Enrique Arias',
    specialties: { states: ['Querétaro'], communities: [], topics: [] },
    isActive: true,
  };
  const fernanda = {
    userId: 'fernanda-uid',
    email: 'fernanda@xololo.mx',
    displayName: 'Rocío Fernanda Guerrero',
    specialties: { states: ['Morelos'], communities: ['opf'], topics: [] },
    isActive: true,
  };
  const pool = [enrique, fernanda];

  test('web_form con requester.userId y state=Querétaro → Enrique por state (ignora stickiness)', async () => {
    const ticket = {
      source: 'web_form',
      requester: {
        email: 'salvaborrego007@gmail.com',
        userId: 'salva-sharetribe-uid', // user existe pero NO es seller real
      },
      linkedSeller: null, // ya filtrado por el fix de toSellerSnapshot
      context: { state: 'Querétaro' },
    };
    const r = await chooseConsultantForTicket(ticket, { poolOverride: pool });
    expect(r.reason).toBe('state');
    expect(r.consultant.userId).toBe('enrique-uid');
  });

  test('web_form SIN state pero con topic → cae a topic, nunca a explicit', async () => {
    const ticket = {
      source: 'web_form',
      requester: { email: 'x@y.com' },
      context: { topic: 'otro' },
    };
    const r = await chooseConsultantForTicket(ticket, { poolOverride: pool });
    // Sin topic en specialties de los 2 → cae a no_match o fallback.
    // Importante: NO explicit_portfolio ni stickiness_user.
    expect(['no_match', 'fallback', 'topic']).toContain(r.reason);
  });

  test('seller_support SÍ puede caer a explicit_portfolio (regla original)', async () => {
    // Este path requiere mock del seller-consultant storage; verificamos
    // al menos que source='seller_support' NO es cortocircuitado por el
    // nuevo gate. Si no hay sellerUserId, igual aplica las demás reglas.
    const ticket = {
      source: 'seller_support',
      requester: { email: 'z@y.com' }, // sin userId → no entra regla 0
      context: { state: 'Querétaro' },
    };
    const r = await chooseConsultantForTicket(ticket, { poolOverride: pool });
    expect(r.reason).toBe('state');
    expect(r.consultant.userId).toBe('enrique-uid');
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
