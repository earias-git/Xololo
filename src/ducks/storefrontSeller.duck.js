import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';

import { createImageVariantConfig } from '../util/sdkLoader';
import { storableError } from '../util/errors';
import { apiBaseUrl } from '../util/api';
import { filterSearchable } from '../util/variants';

// XOLOLO: fetch del seller cuyo slug matchea el subdominio, más sus
// listings publicados. Se dispara al montar la StorefrontPage.
//
// El seller se resuelve por el endpoint /api/seller-by-slug que usa
// Integration API (la Marketplace SDK del cliente no tiene users.query).
// Los listings sí se piden con la SDK del cliente normal.

// XOLOLO 2026-12-16 — perPage sube de 12 a 100 para que el storefront
// muestre TODOS los listings del seller sin necesidad de mandar al
// buyer a /s (SearchPage pierde el branding del seller). Marketplace
// chico — sellers tienen <100 publicados; si alguno supera, pedir
// paginación aquí (no reintroducir link a SearchPage).
const RECENT_LISTINGS_LIMIT = 100;

const commonListingsQuery = authorId => ({
  authorId,
  include: ['author', 'images'],
  'fields.image': ['variants.listing-card', 'variants.listing-card-2x'],
  ...createImageVariantConfig('listing-card', 400, 1),
  ...createImageVariantConfig('listing-card-2x', 800, 1),
  perPage: RECENT_LISTINGS_LIMIT,
  // XOLOLO: ver nota en landingListings.duck.js — la Marketplace API
  // responde invertido para createdAt. 'createdAt' sin prefijo devuelve
  // los más recientes primero, que es lo que el storefront muestra.
  sort: 'createdAt',
});

const fetchSellerPayloadCreator = async (slug, { extra: sdk, rejectWithValue }) => {
  try {
    const sellerRes = await fetch(
      `${apiBaseUrl()}/api/seller-by-slug?slug=${encodeURIComponent(slug)}`
    );
    if (sellerRes.status === 404) {
      return rejectWithValue({ notFound: true });
    }
    if (!sellerRes.ok) {
      return rejectWithValue({ status: sellerRes.status });
    }
    const { seller } = await sellerRes.json();

    // En paralelo, listings del seller para el catálogo del storefront.
    const listingsRes = await sdk.listings.query(commonListingsQuery(seller.id));

    return {
      seller,
      // XOLOLO (variantes · PR 4): excluir children del grupo del
      // storefront público. Solo masters/simples salen como cards.
      listings: {
        data: filterSearchable(listingsRes.data.data || []),
        included: listingsRes.data.included || [],
      },
    };
  } catch (err) {
    return rejectWithValue(storableError(err));
  }
};

export const fetchStorefrontSellerThunk = createAsyncThunk(
  'storefrontSeller/fetchSeller',
  fetchSellerPayloadCreator
);

const initialState = {
  seller: null,
  listings: null,
  inProgress: false,
  notFound: false,
  error: null,
};

const storefrontSellerSlice = createSlice({
  name: 'storefrontSeller',
  initialState,
  reducers: {
    // XOLOLO: hidrata el seller desde SSR (server/dataLoader.js resuelve el
    // seller por slug con Integration API y lo deja en initialState) para
    // que los meta tags de OG salgan en el HTML inicial — crawlers de
    // WhatsApp/FB/X no corren JS y necesitan el logo ya en <head>.
    hydrateStorefrontSeller(state, action) {
      state.seller = action.payload || null;
      state.inProgress = false;
      state.notFound = !action.payload;
    },
  },
  extraReducers: builder => {
    builder
      .addCase(fetchStorefrontSellerThunk.pending, state => {
        state.inProgress = true;
        state.error = null;
        state.notFound = false;
      })
      .addCase(fetchStorefrontSellerThunk.fulfilled, (state, action) => {
        state.inProgress = false;
        state.seller = action.payload.seller;
        state.listings = action.payload.listings;
      })
      .addCase(fetchStorefrontSellerThunk.rejected, (state, action) => {
        state.inProgress = false;
        if (action.payload?.notFound) {
          state.notFound = true;
        } else {
          state.error = action.payload;
        }
      });
  },
});

export default storefrontSellerSlice.reducer;

export const { hydrateStorefrontSeller } = storefrontSellerSlice.actions;

export const fetchStorefrontSeller = slug => dispatch =>
  dispatch(fetchStorefrontSellerThunk(slug)).unwrap();

// Selector helpers para transformar listings al shape que usa el grid
// del storefront (similar a FeaturedListings del landing, mismo componente).
const TONES = ['terracotta', 'butter', 'lilac', 'cocoa', 'sand', 'moss', 'rose', 'steel'];

const imageUrlFromListing = (listing, included) => {
  const imageRef = listing.relationships?.images?.data?.[0];
  if (!imageRef) return null;
  const image = included.find(i => i.type === 'image' && i.id.uuid === imageRef.id.uuid);
  const variants = image?.attributes?.variants;
  return variants?.['listing-card-2x']?.url || variants?.['listing-card']?.url || null;
};

const listingToItem = (listing, included, idx) => {
  const slug =
    listing.attributes.title
      ?.toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'listing';
  const pub = listing.attributes.publicData || {};
  const listingType = pub.listingType;
  const kind = listingType === 'product' ? 'product' : 'service';
  return {
    id: listing.id.uuid,
    kind,
    name: listing.attributes.title,
    price: listing.attributes.price?.amount ? listing.attributes.price.amount / 100 : undefined,
    imageUrl: imageUrlFromListing(listing, included),
    tone: TONES[idx % TONES.length],
    href: `/l/${slug}/${listing.id.uuid}`,
    // XOLOLO 2026-12-16: categoryLevel1 para filtros locales en el
    // catálogo del storefront (pills). El filtrado se hace client-side
    // sobre el array ya cargado — no navega a SearchPage.
    categoryLevel1: pub.categoryLevel1 || null,
  };
};

export const selectStorefrontSeller = state => state.storefrontSeller?.seller || null;
export const selectStorefrontInProgress = state => !!state.storefrontSeller?.inProgress;
export const selectStorefrontNotFound = state => !!state.storefrontSeller?.notFound;
export const selectStorefrontListings = state => {
  const listings = state.storefrontSeller?.listings;
  if (!listings?.data?.length) return [];
  return listings.data.map((l, i) => listingToItem(l, listings.included, i));
};

// XOLOLO: distingue "nunca se intentó fetch" (null) de "fetch completado,
// quizá con 0 resultados" (objeto con data[]). Lo usa StorefrontPage para
// decidir si re-disparar el thunk client-side después de un SSR hydrate
// que trajo seller pero no listings (ver dataLoader.js).
export const selectStorefrontListingsFetched = state =>
  state.storefrontSeller?.listings !== null && state.storefrontSeller?.listings !== undefined;
