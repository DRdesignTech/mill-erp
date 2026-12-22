const crypto = require('crypto');
const { diceSimilarity } = require('./headerMapper');
const { nextMasterCode } = require('../../lib/prisma');
const { logActivity } = require('../activity.service');
const { normalizeUnit, normalizeNumericValue } = require('./valueNormalizer');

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
  const [vendors, products, vendorAliases, productAliases, categories] = await Promise.all([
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
    tx.productCategory.findMany({
      orderBy: [{ displayOrder: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, code: true, name: true, isActive: true },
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

  const categoriesByNorm = new Map();
  let defaultCategory = null;
  for (const cat of categories) {
    const norm = normalizeEntityName(cat.name);
    if (norm && (!categoriesByNorm.has(norm) || cat.isActive)) {
      categoriesByNorm.set(norm, cat);
    }
    if (!defaultCategory && cat.isActive) {
      defaultCategory = cat;
    }
  }
  if (!defaultCategory && categories.length > 0) {
    defaultCategory = categories[0];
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
    categoriesByNorm,
    defaultCategory,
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

function registerProductInContext(product, ctx) {
  const catName = product.category?.name || '';
  const enriched = {
    ...product,
    categoryName: catName,
    normName: normalizeEntityName(product.name),
    normCategory: normalizeEntityName(catName),
  };
  ctx.productsById.set(enriched.id, enriched);
  ctx.productsByCode.set(enriched.code.toLowerCase(), enriched);

  const list = ctx.productsByNormName.get(enriched.normName) || [];
  if (!list.some((p) => p.id === enriched.id)) {
    list.push(enriched);
    ctx.productsByNormName.set(enriched.normName, list);
  }
  if (enriched.normCategory) {
    const combo = `${enriched.normCategory} ${enriched.normName}`.trim();
    const comboList = ctx.productsByNormName.get(combo) || [];
    if (!comboList.some((p) => p.id === enriched.id)) {
      comboList.push(enriched);
      ctx.productsByNormName.set(combo, comboList);
    }
  }
  if (enriched.isActive && !ctx.activeProducts.some((p) => p.id === enriched.id)) {
    ctx.activeProducts.push(enriched);
  }
  return enriched;
}

function buildCategoryCodeCandidate(rawName) {
  const alpha = String(rawName || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 6);
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${alpha || 'CAT'}-${suffix}`.slice(0, 20);
}

/**
 * Ensures a product referenced by an Excel import row exists in the product catalog.
 * If the product name does not match any existing product or alias, it automatically
 * creates the category (if needed) and product, updates matcherCtx in-place, and logs activity.
 */
async function ensureProductForImportRow(
  tx,
  mappedInput,
  { matcherCtx, actorUserId = null, fileId = null, ip = null, requestId = null }
) {
  if (!mappedInput || mappedInput.productId) {
    return { product: null, created: false };
  }
  const cleanName = String(mappedInput.productNameRaw || '').trim();
  if (!cleanName) {
    return { product: null, created: false };
  }
  // Never auto-create products from Excel formulas, object strings, pure numbers, or header labels
  if (
    cleanName.startsWith('=') ||
    /\[object\s+object\]/i.test(cleanName) ||
    /^[\d.,\s%₹/-]+$/.test(cleanName) ||
    /^(grand\s*total|sub\s*total|total|no\.?\s*of\s*lots|payment\s*status|category|product\s*\/\s*variety)$/i.test(cleanName)
  ) {
    return { product: null, created: false };
  }

  const rawCategory = String(mappedInput.categoryRaw || '').trim();
  const existingMatch = resolveProductMatch(
    { explicitProductId: null, rawProductName: cleanName, rawCategory: rawCategory || null },
    matcherCtx
  );
  if (existingMatch.product) {
    return { product: existingMatch.product, created: false };
  }

  // 1. Resolve or create ProductCategory
  if (!matcherCtx.categoriesByNorm) {
    matcherCtx.categoriesByNorm = new Map();
  }
  let category = null;
  if (rawCategory) {
    const normCat = normalizeEntityName(rawCategory);
    category = matcherCtx.categoriesByNorm.get(normCat) || null;
    if (!category) {
      category = await tx.productCategory.findFirst({
        where: { name: { equals: rawCategory, mode: 'insensitive' } },
        select: { id: true, code: true, name: true, isActive: true },
      });
      if (!category) {
        const catCode = buildCategoryCodeCandidate(rawCategory);
        category = await tx.productCategory.create({
          data: {
            code: catCode,
            name: rawCategory.slice(0, 80),
            displayOrder: 0,
            isActive: true,
            createdById: actorUserId,
            updatedById: actorUserId,
          },
          select: { id: true, code: true, name: true, isActive: true },
        });
      }
      matcherCtx.categoriesByNorm.set(normCat, category);
    }
  } else {
    category = matcherCtx.defaultCategory || null;
    if (!category) {
      category = await tx.productCategory.findFirst({
        where: { isActive: true },
        orderBy: [{ displayOrder: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, code: true, name: true, isActive: true },
      });
    }
    if (!category) {
      category = await tx.productCategory.create({
        data: {
          code: 'GENERAL',
          name: 'General',
          displayOrder: 0,
          isActive: true,
          createdById: actorUserId,
          updatedById: actorUserId,
        },
        select: { id: true, code: true, name: true, isActive: true },
      });
      matcherCtx.categoriesByNorm.set('general', category);
    }
    matcherCtx.defaultCategory = category;
  }

  // 2. Check DB directly to guard against concurrent inserts
  const dbDup = await tx.product.findFirst({
    where: {
      categoryId: category.id,
      name: { equals: cleanName, mode: 'insensitive' },
    },
    include: { category: { select: { id: true, code: true, name: true } } },
  });
  if (dbDup) {
    return { product: registerProductInContext(dbDup, matcherCtx), created: false };
  }

  // 3. Determine unit, bagWeightKg, and optional standardRate from row
  const unit = (mappedInput.unit && ['KG', 'QUINTAL', 'TON', 'BAG'].includes(mappedInput.unit))
    ? mappedInput.unit
    : (normalizeUnit(mappedInput.unitRaw) || 'QUINTAL');

  let bagWeightKg = null;
  if (unit === 'BAG' && mappedInput.bagWeightKg) {
    const bwNorm = normalizeNumericValue(mappedInput.bagWeightKg, { allowZero: false, allowNegative: false, decimalPlaces: 3 });
    if (!bwNorm.empty && !bwNorm.errorCode) bagWeightKg = bwNorm.value;
  }

  let standardRate = null;
  const rawRate = mappedInput.rate ?? mappedInput.rateRaw;
  if (rawRate !== null && rawRate !== undefined && String(rawRate).trim() !== '') {
    const rateNorm = normalizeNumericValue(rawRate, { allowZero: false, allowNegative: false, decimalPlaces: 2 });
    if (!rateNorm.empty && !rateNorm.errorCode) standardRate = rateNorm.value;
  }

  const code = await nextMasterCode(tx, 'PRD');
  const createdProduct = await tx.product.create({
    data: {
      code,
      categoryId: category.id,
      name: cleanName.slice(0, 120),
      unit,
      bagWeightKg,
      standardRate,
      minStock: 0,
      isActive: true,
      createdById: actorUserId,
      updatedById: actorUserId,
    },
    include: { category: { select: { id: true, code: true, name: true } } },
  });

  await logActivity(tx, {
    userId: actorUserId,
    action: 'PRODUCT_CREATED',
    entityType: 'product',
    entityId: createdProduct.id,
    after: {
      code: createdProduct.code,
      name: createdProduct.name,
      category: category.name,
      unit: createdProduct.unit,
      standardRate: createdProduct.standardRate !== null ? String(createdProduct.standardRate) : null,
      source: 'EXCEL_IMPORT',
      importFileId: fileId,
    },
    ip,
    requestId,
  });

  return { product: registerProductInContext(createdProduct, matcherCtx), created: true };
}

module.exports = {
  normalizeEntityName,
  loadMatcherContext,
  getFuzzyVendorSuggestions,
  getFuzzyProductSuggestions,
  resolveVendorMatch,
  resolveProductMatch,
  ensureProductForImportRow,
};
