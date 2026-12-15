const { DEFAULT_IMPORT_SYNONYMS, normalizeHeaderText } = require('../src/utils/importSynonyms');

async function seedImportSynonyms(tx) {
  let created = 0;
  for (const item of DEFAULT_IMPORT_SYNONYMS) {
    const normalized = normalizeHeaderText(item.synonym);
    const existing = await tx.importFieldSynonym.findUnique({
      where: {
        fieldKey_synonym: {
          fieldKey: item.fieldKey,
          synonym: normalized,
        },
      },
    });
    if (!existing) {
      await tx.importFieldSynonym.create({
        data: {
          fieldKey: item.fieldKey,
          synonym: normalized,
          language: item.language,
          isSystem: true,
        },
      });
      created += 1;
    }
  }
  return created;
}

async function seedImports(tx) {
  const synonymsCreated = await seedImportSynonyms(tx);
  return { synonymsCreated };
}

module.exports = {
  seedImports,
  seedImportSynonyms,
};
