const { diceSimilarity } = require('./headerMapper');

function normalizeEntityName(raw) {
  return String(raw || '')
    .replace(/\u00A0/g, ' ')
    .toLowerCase()
    .replace(/[._/\\()[\]{}:;,'"-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Loads active/inactive vendors, products, and learned aliases into lookup maps once per file job.
 */
async function loadMatcherContext(tx) {
  const [vendors, products, vendorAliases, productAliases] = await Promise.all([
    tx.party.findMany({
      where: { type: 'VENDOR' },
      select: { id: true, code: true, name: true, isActive: true, state: true, gstin: true },
    }),
    tx.product.findMany({
      include: { category: { select: { id: true, code: true, name: true } } },
    }),
    tx.vendorAlias.findMany({
      include: { party: { select: { id: true, code: true, name: true, isActive: true } } },
    }),
    tx.productAlias.findMany({
      include: { product: { include: { category: { select: { id: true, code: true, name: true } } } } },
    }),
  ]);

  const vendorsById = new Map();
  const vendorsByCode = new Map();
  const vendorsByNormName = new Map();
  const activeVendors = [];

  for (const v of vendors) {
    vendorsById.set(v.id, v);
    vendorsByCode.set(v.code.toLowerCase(), v);
    const norm = normalizeEntityName(v.name);
    if (norm && (!vendorsByNormName.has(norm) || v.isActive)) {
      vendorsByNormName.set(norm, v);
    }
    if (v.isActive) {
      activeVendors.push({ ...v, normName: norm });
    }
  }

  const vendorAliasesByNorm = new Map();
  for (const va of vendorAliases) {
    const norm = normalizeEntityName(va.alias);
    if (norm && !vendorAliasesByNorm.has(norm)) {
      vendorAliasesByNorm.set(norm, { ...va, vendorId: va.partyId, rawName: va.alias });
    }
  }

  const productsById = new Map();
  const productsByCode = new Map();
  const productsByNormName = new Map();
  const activeProducts = [];

  for (const p of products) {
    const catName = p.category?.name || '';
    const enriched = {
      ...p,
      categoryName: catName,
      normName: normalizeEntityName(p.name),
      normCategory: normalizeEntityName(catName),
    };
    productsById.set(p.id, enriched);
    productsByCode.set(p.code.toLowerCase(), enriched);

    const list = productsByNormName.get(enriched.normName) || [];
    list.push(enriched);
    productsByNormName.set(enriched.normName, list);

    // Also allow "Category - Product" or "Category Product" exact name match
    if (enriched.normCategory) {
      const combo = `${enriched.normCategory} ${enriched.normName}`.trim();
      const comboList = productsByNormName.get(combo) || [];
      comboList.push(enriched);
      productsByNormName.set(combo, comboList);
    }

    if (p.isActive) {
      activeProducts.push(enriched);
    }
  }

  const productAliasesByNorm = new Map();
  for (const pa of productAliases) {
    const norm = normalizeEntityName(pa.alias);
    if (!norm) continue;
    const list = productAliasesByNorm.get(norm) || [];
    list.push({
      ...pa,
      rawName: pa.alias,
      categoryHint: null,
      product: productsById.get(pa.productId) || null,
    });
    productAliasesByNorm.set(norm, list);
  }

  return {
    vendorsById,
    vendorsByCode,
    vendorsByNormName,
    activeVendors,
    vendorAliasesByNorm,
    productsById,
    productsByCode,
    productsByNormName,
    activeProducts,
    productAliasesByNorm,
  };
}

function getFuzzyVendorSuggestions(rawName, ctx, limit = 3) {
  const norm = normalizeEntityName(rawName);
  if (!norm) return [];
  return ctx.activeVendors
    .map((v) => {
      let score = diceSimilarity(norm, v.normName);
      if (v.normName.includes(norm) || norm.includes(v.normName)) {
        score = Math.max(score, 0.8);
      }
      return { id: v.id, code: v.code, name: v.name, score: Number(score.toFixed(2)) };
    })
    .filter((s) => s.score >= 0.4)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

function getFuzzyProductSuggestions(rawName, categoryRaw, ctx, limit = 3) {
  const norm = normalizeEntityName(rawName);
  if (!norm) return [];
  const normCat = normalizeEntityName(categoryRaw);
  return ctx.activeProducts
    .map((p) => {
      let score = diceSimilarity(norm, p.normName);
      if (p.normName.includes(norm) || norm.includes(p.normName)) {
        score = Math.max(score, 0.8);
      }
      if (normCat && p.normCategory === normCat) {
        score = Math.min(1, score + 0.1);
      }
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        category: p.categoryName,
        unit: p.unit,
        score: Number(score.toFixed(2)),
      };
    })
    .filter((s) => s.score >= 0.35)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/**
 * Resolves a vendor by explicit ID, exact code/name, or saved alias. Fuzzy candidates are suggestions only.
 */
function resolveVendorMatch({ explicitVendorId = null, rawVendorName = null }, ctx) {
  if (explicitVendorId) {
    const v = ctx.vendorsById.get(explicitVendorId);
    if (!v) {
      return {
        vendor: null,
        errorCode: 'VENDOR_NOT_FOUND',
        message: 'Selected vendor ID does not exist',
        suggestions: [],
      };
    }
    if (!v.isActive) {
      return {
        vendor: v,
        errorCode: 'VENDOR_INACTIVE',
        message: `Vendor "${v.name}" (${v.code}) is inactive`,
        suggestions: getFuzzyVendorSuggestions(v.name, ctx),
      };
    }
    return { vendor: v, viaAlias: false };
  }

  const rawText = String(rawVendorName || '').trim();
  if (!rawText) {
    return {
      vendor: null,
      errorCode: 'VENDOR_NOT_FOUND',
      message: 'Vendor name is missing on row',
      suggestions: [],
    };
  }

  const byCode = ctx.vendorsByCode.get(rawText.toLowerCase());
  const byName = ctx.vendorsByNormName.get(normalizeEntityName(rawText));
  const exact = byCode || byName;

  if (exact) {
    if (!exact.isActive) {
      return {
        vendor: exact,
        errorCode: 'VENDOR_INACTIVE',
        message: `Vendor "${exact.name}" (${exact.code}) is inactive`,
        suggestions: getFuzzyVendorSuggestions(rawText, ctx),
      };
    }
    return { vendor: exact, viaAlias: false };
  }

  const alias = ctx.vendorAliasesByNorm.get(normalizeEntityName(rawText));
  if (alias) {
    const v = ctx.vendorsById.get(alias.vendorId);
    if (!v || !v.isActive) {
      return {
        vendor: v || null,
        errorCode: 'VENDOR_INACTIVE',
        message: `Aliased vendor "${v?.name || rawText}" is inactive`,
        suggestions: getFuzzyVendorSuggestions(rawText, ctx),
      };
    }
    return { vendor: v, viaAlias: true, aliasRawName: alias.rawName };
  }

  return {
    vendor: null,
    errorCode: 'VENDOR_NOT_FOUND',
    message: `No exact vendor or saved alias found for "${rawText}"`,
    suggestions: getFuzzyVendorSuggestions(rawText, ctx),
  };
}

/**
 * Resolves a product by explicit ID, exact code/name (+ optional category), or saved alias.
 */
function resolveProductMatch({ explicitProductId = null, rawProductName = null, rawCategory = null }, ctx) {
  if (explicitProductId) {
    const p = ctx.productsById.get(explicitProductId);
    if (!p) {
      return {
        product: null,
        errorCode: 'PRODUCT_NOT_FOUND',
        message: 'Selected product ID does not exist',
        suggestions: [],
      };
    }
    if (!p.isActive) {
      return {
        product: p,
        errorCode: 'PRODUCT_INACTIVE',
        message: `Product "${p.name}" (${p.code}) is inactive`,
        suggestions: getFuzzyProductSuggestions(p.name, rawCategory, ctx),
      };
    }
    return { product: p, viaAlias: false };
  }

  const rawText = String(rawProductName || '').trim();
  if (!rawText) {
    return {
      product: null,
      errorCode: 'PRODUCT_NOT_FOUND',
      message: 'Product/Variety name is missing on row',
      suggestions: [],
    };
  }

  const normCat = normalizeEntityName(rawCategory);
  const byCode = ctx.productsByCode.get(rawText.toLowerCase());
  let exact = byCode || null;

  if (!exact) {
    const candidates = ctx.productsByNormName.get(normalizeEntityName(rawText)) || [];
    if (candidates.length > 0) {
      if (normCat) {
        exact = candidates.find((c) => c.normCategory === normCat && c.isActive)
          || candidates.find((c) => c.normCategory === normCat)
          || candidates.find((c) => c.isActive)
          || candidates[0];
      } else {
        exact = candidates.find((c) => c.isActive) || candidates[0];
      }
    }
  }

  if (exact) {
    if (!exact.isActive) {
      return {
        product: exact,
        errorCode: 'PRODUCT_INACTIVE',
        message: `Product "${exact.name}" (${exact.code}) is inactive`,
        suggestions: getFuzzyProductSuggestions(rawText, rawCategory, ctx),
      };
    }
    return { product: exact, viaAlias: false };
  }

  const aliasCandidates = ctx.productAliasesByNorm.get(normalizeEntityName(rawText)) || [];
  if (aliasCandidates.length > 0) {
    const alias = (normCat && aliasCandidates.find((a) => normalizeEntityName(a.categoryHint) === normCat))
      || aliasCandidates[0];
    const p = alias.product || ctx.productsById.get(alias.productId);
    if (!p || !p.isActive) {
      return {
        product: p || null,
        errorCode: 'PRODUCT_INACTIVE',
        message: `Aliased product "${p?.name || rawText}" is inactive`,
        suggestions: getFuzzyProductSuggestions(rawText, rawCategory, ctx),
      };
    }
    return { product: p, viaAlias: true, aliasRawName: alias.rawName };
  }

  return {
    product: null,
    errorCode: 'PRODUCT_NOT_FOUND',
    message: `No exact product or saved alias found for "${rawText}"`,
    suggestions: getFuzzyProductSuggestions(rawText, rawCategory, ctx),
  };
}

module.exports = {
  normalizeEntityName,
  loadMatcherContext,
  getFuzzyVendorSuggestions,
  getFuzzyProductSuggestions,
  resolveVendorMatch,
  resolveProductMatch,
};
