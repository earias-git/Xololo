// XOLOLO ADR-012 — Catálogo LOCKED de municipios de zona fronteriza
// para estímulo IVA 8%.
//
// Fuentes normativas:
//   - Decreto de estímulos fiscales región fronteriza NORTE (DEFRFN):
//     DOF 31-dic-2018, modificado DOF 30-dic-2020 + DOF 21-dic-2023 +
//     DOF 31-dic-2025 (prórroga hasta 31-dic-2026).
//   - Decreto de estímulos fiscales región fronteriza SUR (DEFRFS):
//     DOF 30-dic-2020, prorrogado hasta 31-dic-2026.
//   - Vigencia 2027: Sheinbaum firmó decreto de prórroga el 11-dic-2026
//     (anuncio presidencial); pendiente publicación DOF al 17-dic-2026.
//     Follow-up: monitorear DOF del 20-dic-2026 al 10-ene-2027.
//
// IMPORTANTE: estar en un municipio del catálogo NO basta para aplicar
// IVA 8%. El contribuyente ADEMÁS debe estar inscrito al "Padrón de
// beneficiarios del estímulo para la región fronteriza" ante el SAT
// (regla 11.4.1 RMF 2026), con renovación anual antes del 31-mar.
//
// Usos del catálogo:
//   1. isFronteraCandidate(municipio, estado) — heurística UX para
//      mostrar banner "Puedes aplicar IVA 8% si estás inscrito al
//      Padrón". NO activa el 8% por sí solo.
//   2. Validación OPS en el flujo de verificación (Fase B) — el
//      municipio declarado debe estar en este catálogo + CSF SAT debe
//      confirmar domicilio ahí + acuse de inscripción al Padrón.
//
// LOCKED: modificar la lista requiere (a) actualizar ADR-012, (b)
// citar el DOF que agrega/quita municipio, (c) opinión fiscalista.
// La lista debe espejar lo que publique Gigstack al parsear CSF
// cuando esté disponible.

// Nombres normalizados en MAYÚSCULAS sin acentos para match
// case-/accent-insensitive del UX. El display label conserva acentos.
const normalize = str =>
  String(str || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

// ============================================================
// REGIÓN FRONTERIZA NORTE (43 municipios) — DEFRFN
// ============================================================

const NORTE = {
  'BAJA CALIFORNIA': [
    'Ensenada',
    'Mexicali',
    'Playas de Rosarito',
    'Tecate',
    'Tijuana',
    'San Quintín',
  ],
  SONORA: [
    'Agua Prieta',
    'Altar',
    'Caborca',
    'Cananea',
    'General Plutarco Elías Calles',
    'Naco',
    'Nogales',
    'Puerto Peñasco',
    'San Luis Río Colorado',
    'Santa Cruz',
    'Sáric',
  ],
  CHIHUAHUA: [
    'Ascensión',
    'Coyame del Sotol',
    'Guadalupe',
    'Janos',
    'Juárez',
    'Manuel Benavides',
    'Ojinaga',
    'Praxedis G. Guerrero',
  ],
  COAHUILA: [
    'Acuña',
    'Guerrero',
    'Hidalgo',
    'Jiménez',
    'Nava',
    'Ocampo',
    'Piedras Negras',
    'Zaragoza',
  ],
  'NUEVO LEÓN': ['Anáhuac'],
  TAMAULIPAS: [
    'Camargo',
    'Guerrero',
    'Gustavo Díaz Ordaz',
    'Matamoros',
    'Mier',
    'Miguel Alemán',
    'Nuevo Laredo',
    'Reynosa',
    'Río Bravo',
    'Valle Hermoso',
  ],
};

// ============================================================
// REGIÓN FRONTERIZA SUR (22 municipios) — DEFRFS
// ============================================================

const SUR = {
  CAMPECHE: ['Calakmul', 'Candelaria'],
  CHIAPAS: [
    'Amatenango de la Frontera',
    'Benemérito de las Américas',
    'Cacahoatán',
    'Frontera Comalapa',
    'Frontera Hidalgo',
    'Las Margaritas',
    'La Trinitaria',
    'Maravilla Tenejapa',
    'Marqués de Comillas',
    'Mazapa de Madero',
    'Metapa',
    'Motozintla',
    'Ocosingo',
    'Palenque',
    'Suchiate',
    'Tapachula',
    'Tuxtla Chico',
    'Unión Juárez',
  ],
  'QUINTANA ROO': ['Othón P. Blanco'],
  TABASCO: ['Balancán', 'Tenosique'],
};

// Build sets normalizados para lookup O(1).
const normalizedPairs = new Set();
const estadosFronterizos = new Set();

const addRegion = region => {
  Object.entries(region).forEach(([estado, municipios]) => {
    const estadoNorm = normalize(estado);
    estadosFronterizos.add(estadoNorm);
    municipios.forEach(m => {
      normalizedPairs.add(`${estadoNorm}|${normalize(m)}`);
    });
  });
};
addRegion(NORTE);
addRegion(SUR);

// Lista plana con labels para dropdowns.
export const MUNICIPIOS_FRONTERIZOS_NORTE = NORTE;
export const MUNICIPIOS_FRONTERIZOS_SUR = SUR;

export const ESTADOS_CON_FRONTERA = Array.from(estadosFronterizos).sort();

/**
 * ¿Un (municipio, estado) está en el catálogo de zona fronteriza?
 * Match case- y accent-insensitive.
 */
export const isMunicipioFronterizo = (municipio, estado) => {
  if (!municipio || !estado) return false;
  const key = `${normalize(estado)}|${normalize(municipio)}`;
  return normalizedPairs.has(key);
};

/**
 * Devuelve qué región (norte/sur/null) cubre al (municipio, estado).
 * Útil para auditoría OPS (saber qué decreto citar en la aprobación).
 */
export const getRegionFronteriza = (municipio, estado) => {
  if (!isMunicipioFronterizo(municipio, estado)) return null;
  const estadoNorm = normalize(estado);
  const municipioNorm = normalize(municipio);
  // Norte
  for (const [est, mList] of Object.entries(NORTE)) {
    if (normalize(est) !== estadoNorm) continue;
    if (mList.some(m => normalize(m) === municipioNorm)) return 'norte';
  }
  for (const [est, mList] of Object.entries(SUR)) {
    if (normalize(est) !== estadoNorm) continue;
    if (mList.some(m => normalize(m) === municipioNorm)) return 'sur';
  }
  return null;
};

/**
 * Heurística de UX: el seller declara estar en zona fronteriza. NO
 * activa IVA 8% — solo decide si mostramos el banner de invitación a
 * verificar con OPS (Fase B).
 */
export const isFronteraCandidate = profile => {
  if (!profile) return false;
  return isMunicipioFronterizo(profile.municipioFiscal, profile.estadoFiscal);
};

/**
 * Gate real: ¿el seller está autorizado a seleccionar IVA 8% en el
 * wizard HOY? Requiere verificación OPS vigente (Fase B).
 *
 * En Fase A siempre devuelve false porque fronteraVerified aún no se
 * captura ni se activa.
 */
export const isFronteraEligible = profile => {
  if (!profile?.fronteraVerified) return false;
  if (!profile.fronteraVerifiedUntil) return false;
  try {
    const until = new Date(profile.fronteraVerifiedUntil);
    return until > new Date();
  } catch (_) {
    return false;
  }
};

/**
 * Para el display OPS (Fase B): "candidato automático / no coincide /
 * ya verificado / expirado".
 */
export const describeFronteraStatus = profile => {
  if (!profile) return { kind: 'no_profile' };
  if (isFronteraEligible(profile)) {
    return { kind: 'verified', until: profile.fronteraVerifiedUntil };
  }
  if (profile.fronteraVerifiedUntil) {
    try {
      const until = new Date(profile.fronteraVerifiedUntil);
      if (until <= new Date()) return { kind: 'expired', until: profile.fronteraVerifiedUntil };
    } catch (_) {}
  }
  if (isFronteraCandidate(profile)) {
    return { kind: 'candidate', region: getRegionFronteriza(profile.municipioFiscal, profile.estadoFiscal) };
  }
  return { kind: 'no_match' };
};
