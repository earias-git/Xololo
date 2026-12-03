const helmet = require('helmet');
const crypto = require('crypto');

const dev = process.env.REACT_APP_ENV === 'development';
const self = "'self'";
const unsafeInline = "'unsafe-inline'";
const unsafeEval = "'unsafe-eval'";
const data = 'data:';
const blob = 'blob:';
const devImagesMaybe = dev ? ['*.localhost:8000'] : [];
const baseUrl = process.env.REACT_APP_SHARETRIBE_SDK_BASE_URL || 'https://flex-api.sharetribe.com';
// Asset Delivery API is using a different domain than other Sharetribe APIs
// cdn.st-api.com
// If assetCdnBaseUrl is used to initialize SDK (for proxy purposes), then that URL needs to be in CSP
const assetCdnBaseUrl = process.env.REACT_APP_SHARETRIBE_SDK_ASSET_CDN_BASE_URL;
const fileStorageDomain =
  process.env.FILE_STORAGE_DOMAIN || 'sharetribe-prod-core-files.s3.eu-west-1.amazonaws.com';

exports.generateCSPNonce = (req, res, next) => {
  // Asynchronously generate a unique nonce for each request.
  crypto.randomBytes(32, (err, randomBytes) => {
    if (err) {
      // If there was a problem, bail.
      next(err);
    } else {
      // Save the nonce, as a hex string, to `res.locals` for later.
      res.locals.cspNonce = randomBytes.toString('hex');
      next();
    }
  });
};

// Default CSP whitelist.
//
// NOTE: Do not change these in the customizations, make custom
// additions within the exported function in the bottom of this file.
const defaultDirectives = {
  baseUri: [self],
  defaultSrc: [self],
  childSrc: [blob],
  connectSrc: [
    self,
    baseUrl,
    assetCdnBaseUrl,
    fileStorageDomain,
    '*.st-api.com',
    'maps.googleapis.com',
    'places.googleapis.com',
    '*.tiles.mapbox.com',
    'api.mapbox.com',
    'events.mapbox.com',

    // Google Analytics
    // TODO: Signals support needs more work
    // https://developers.google.com/tag-platform/security/guides/csp
    '*.google-analytics.com',
    '*.analytics.google.com',
    '*.googletagmanager.com',
    '*.g.doubleclick.net',
    '*.google.com',

    // Plausible analytics
    'plausible.io',
    '*.plausible.io',

    'fonts.googleapis.com',
    // XOLOLO: necesario para que el editor "Diseños para Imprimir"
    // pueda `fetch()` los .woff2 de Google Fonts y embeberlos como
    // data: URL dentro del SVG exportado (sub-commit 3).
    'fonts.gstatic.com',

    'sentry.io',
    '*.sentry.io',
    '*.stripe.com',

    // XOLOLO 2026-12-03: Facebook Pixel (fbq) hace fetch/POST a
    // facebook.com/tr y connect.facebook.net/signals/config.
    'https://www.facebook.com',
    'connect.facebook.net',
  ],
  fontSrc: [self, data, 'assets-sharetribecom.sharetribe.com', 'fonts.gstatic.com'],
  // XOLOLO 2026-12-03: Facebook Pixel (fbq) hace POST a facebook.com/tr
  // para reportar eventos. form-action 'self' lo bloqueaba (report-only)
  // y ensuciaba la consola del buyer. Autorizar explícitamente.
  formAction: [self, 'https://www.facebook.com'],
  frameSrc: [
    self,
    '*.stripe.com',
    '*.youtube-nocookie.com',
    'https://bid.g.doubleclick.net',
    'https://td.doubleclick.net',
    // XOLOLO 2026-12-03: Facebook Pixel abre un iframe oculto
    // facebook.com/.../ para su tracking fallback cuando el
    // navegador bloquea la imagen 1×1. Permitirlo para que el
    // pixel reporte conversions correctamente.
    'https://www.facebook.com',
  ],
  imgSrc: [
    self,
    data,
    blob,
    ...devImagesMaybe,
    '*.imgix.net',
    'sharetribe.imgix.net', // Safari 9.1 didn't recognize asterisk rule.

    // Styleguide placeholder images
    'picsum.photos',
    '*.picsum.photos',

    'api.mapbox.com',
    'maps.googleapis.com',
    '*.gstatic.com',
    '*.googleapis.com',
    '*.ggpht.com',

    // Giphy
    '*.giphy.com',

    // Google Analytics
    '*.google-analytics.com',
    '*.analytics.google.com',
    '*.googletagmanager.com',
    '*.g.doubleclick.net',
    '*.google.com',
    'google.com',

    // Youtube (static image)
    '*.ytimg.com',

    // Stripe
    '*.stripe.com',

    // XOLOLO 2026-12-03: Facebook Pixel usa una imagen 1×1 contra
    // facebook.com/tr?id=... como fallback no-JS.
    'https://www.facebook.com',
  ],
  scriptSrc: [
    self,
    (req, res) => `'nonce-${res.locals.cspNonce}'`,
    unsafeEval,
    'maps.googleapis.com',
    'api.mapbox.com',
    '*.googletagmanager.com',
    '*.google-analytics.com',
    'www.googleadservices.com',
    '*.g.doubleclick.net',
    'js.stripe.com',
    // Plausible analytics
    'plausible.io',
    // XOLOLO 2026-12-03: Facebook Pixel (fbevents.js).
    'connect.facebook.net',
  ],
  styleSrc: [self, unsafeInline, 'fonts.googleapis.com', 'api.mapbox.com'],
};

/**
 * Middleware for creating a Content Security Policy
 *
 * @param {String} reportUri URL where the browser will POST the
 * policy violation reports
 *
 * @param {Boolean} reportOnly In the report mode, requests are only
 * reported to the report URL instead of blocked
 */
exports.csp = (reportUri, reportOnly) => {
  // ================ START CUSTOM CSP URLs ================ //

  // Add custom CSP whitelisted URLs here. See commented example
  // below. For format specs and examples, see:
  // https://content-security-policy.com/

  // Example: extend default img directive with custom domain
  // const { imgSrc = [self] } = defaultDirectives;
  // const exampleImgSrc = imgSrc.concat('my-custom-domain.example.com');

  const customDirectives = {
    // Example: Add custom directive override
    // imgSrc: exampleImgSrc,
  };

  // ================ END CUSTOM CSP URLs ================ //

  // Helmet v4 expects every value to be iterable so strings or booleans are not supported directly
  // If we want to add block-all-mixed-content directive we need to add empty array to directives
  // See Helmet's default directives:
  // https://github.com/helmetjs/helmet/blob/bdb09348c17c78698b0c94f0f6cc6b3968cd43f9/middlewares/content-security-policy/index.ts#L51

  const directives = Object.assign({ reportUri: [reportUri] }, defaultDirectives, customDirectives);
  if (!reportOnly && !dev) {
    directives.upgradeInsecureRequests = [];
  }

  // See: https://helmetjs.github.io/docs/csp/
  return helmet.contentSecurityPolicy({
    useDefaults: false,
    directives,
    reportOnly,
  });
};
