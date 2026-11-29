// XOLOLO 2026-11-29 — smoke test que blinda los CTAs de los 3 bands
// de la landing (VerifiedBand, XololearBand, UsedGoodsBand) contra
// regresión a rutas rotas.
//
// Historial del bug:
//   - Sprint reunión Mario (2026-11-06): /p/verified → 404. Fix: /verified.
//   - 2026-11-29: regresión — los 3 bands tenían hrefs a /p/* (CMSPage
//     hosteado de Sharetribe) que NO existen: /p/verified, /p/como-funciona,
//     /p/como-vender-segunda-mano.
//
// Invariantes blindadas:
//   1. Ningún band renderea un href que empiece con '/p/' (todas las
//      rutas CMS /p/:pageId son hospedadas y no están bajo control del
//      repo — propensos a 404).
//   2. Los hrefs no-signup y no-s? de los bands apuntan a rutas que
//      existen en routeConfiguration.js.
//
// Si alguien añade un nuevo href /p/* a un band, este test revienta y
// obliga a: a) crear la página en Sharetribe Console y documentarlo, o
// b) apuntar a una ruta real del repo.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

const readBand = file =>
  fs.readFileSync(path.join(ROOT, 'src', 'components', file), 'utf8');

const extractHrefs = js => {
  const hrefs = new Set();
  const re = /href=['"`]([^'"`]+)['"`]/g;
  let m;
  while ((m = re.exec(js))) hrefs.add(m[1]);
  return [...hrefs];
};

// Rutas reales registradas en src/routing/routeConfiguration.js que
// los bands sí pueden usar. Mantenemos solo las que tienen sentido como
// destino de un CTA de landing.
const ALLOWED_PATHS = new Set([
  '/',
  '/s', // SearchPage con query params
  '/planes',
  '/verified',
  '/tiendas-verified',
  '/nosotros',
  '/signup',
  '/login',
  '/cotizar-envio',
  // XOLOLO 2026-11-29 — páginas explicativas dedicadas de bands.
  '/xololear',
  '/vende-usado',
]);

const isAllowed = href => {
  // Fragmentos y query params no cuentan para el match de ruta.
  const base = href.split('?')[0].split('#')[0];
  // '/s?pub_* o '/s/...' → OK, es SearchPage
  if (base === '/s' || base.startsWith('/s?')) return true;
  if (ALLOWED_PATHS.has(base)) return true;
  // Permitir URLs externas (http/https) y mailto/tel — son otros flujos.
  if (/^(https?|mailto|tel):/.test(href)) return true;
  // Anchor-only (empieza con #) es intra-page scroll — OK.
  if (href.startsWith('#')) return true;
  return false;
};

describe('landing bands — CTAs blindados', () => {
  const bands = [
    ['VerifiedBand/VerifiedBand.js', 'VerifiedBand'],
    ['XololearBand/XololearBand.js', 'XololearBand'],
    ['UsedGoodsBand/UsedGoodsBand.js', 'UsedGoodsBand'],
  ];

  for (const [file, name] of bands) {
    describe(name, () => {
      const js = readBand(file);
      const hrefs = extractHrefs(js);

      test('no contiene ningún href a /p/* (CMS hosteado propenso a 404)', () => {
        const pRoutes = hrefs.filter(h => h.startsWith('/p/'));
        expect(pRoutes).toEqual([]);
      });

      test('cada href apunta a una ruta real o es externo/anchor', () => {
        const broken = hrefs.filter(h => !isAllowed(h));
        if (broken.length) {
          // eslint-disable-next-line no-console
          console.error(`[${name}] hrefs no reconocidos:`, broken);
        }
        expect(broken).toEqual([]);
      });
    });
  }
});
