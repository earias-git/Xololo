import { classifyPage } from './pageMeta';

export class LoggingAnalyticsHandler {
  trackPageView(url) {
    console.log('Analytics page view:', url); // eslint-disable-line no-console
  }
}

// Google Analytics 4 (GA4) using gtag.js script, which is included in util/includeScripts.js
export class GoogleAnalyticsHandler {
  trackPageView(canonicalPath, previousPath) {
    // GA4 property. Manually send page_view events
    // https://developers.google.com/analytics/devguides/collection/gtagjs/single-page-applications
    // Note 1: You should turn "Enhanced measurement" off.
    //         It attaches own listeners to elements and that breaks in-app navigation.
    // Note 2: If previousPath is null (just after page load), gtag script sends page_view event automatically.
    //         Only in-app navigation needs to be sent manually from SPA.
    // Note 3: Timeout is needed because gtag script picks up <title>,
    //         and location change event happens before initial rendering.
    //
    // XOLOLO 2026-12-01 — enriquecemos cada page_view con metadata
    // semántica (page_type, seller_slug, listing_id, etc.) para que
    // GA4 pueda reportar "visitas a storefronts" vs "visitas a listings"
    // vs "landing" sin tener que parsear URLs. Ver src/analytics/pageMeta.js
    // y la lista de dimensiones a registrar en GA4 Admin.
    const meta = classifyPage(canonicalPath);

    // Push al dataLayer para GTM (independiente de gtag) — así cualquier
    // tag configurado en GTM (Meta Pixel, TikTok Pixel, Ads, etc.) puede
    // leer los mismos campos sin duplicar lógica.
    if (typeof window !== 'undefined') {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({
        event: 'xololo_page_view',
        page_path: canonicalPath,
        ...meta,
      });
    }

    if (previousPath && window.gtag) {
      window.setTimeout(() => {
        window.gtag('event', 'page_view', {
          page_path: canonicalPath,
          ...meta,
        });
      }, 300);
    }
  }
}
