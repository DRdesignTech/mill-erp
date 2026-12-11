// 32 rice, paddy, wheat, pulses & milling by-product varieties
export const SEED_PRODUCTS = [
  // Paddy (4)
  { id: 'prd-1', sku: 'PAD-HMT-01', name: 'HMT Paddy (Kharif)', category: 'Paddy', hsn: '100610', defaultUnit: 'Quintal', gstRate: 0, defaultRatePerQuintalPaise: 235000, minStockKg: 5000 },
  { id: 'prd-2', sku: 'PAD-SON-02', name: 'Sona Masoori Paddy', category: 'Paddy', hsn: '100610', defaultUnit: 'Quintal', gstRate: 0, defaultRatePerQuintalPaise: 248000, minStockKg: 4000 },
  { id: 'prd-3', sku: 'PAD-BAS-03', name: '1121 Basmati Paddy', category: 'Paddy', hsn: '100610', defaultUnit: 'Quintal', gstRate: 0, defaultRatePerQuintalPaise: 385000, minStockKg: 3500 },
  { id: 'prd-4', sku: 'PAD-IR6-04', name: 'IR-64 Parboiled Paddy', category: 'Paddy', hsn: '100610', defaultUnit: 'Quintal', gstRate: 0, defaultRatePerQuintalPaise: 218000, minStockKg: 6000 },

  // Raw Rice (3)
  { id: 'prd-5', sku: 'RAW-HMT-05', name: 'HMT Kolam Raw Rice', category: 'Raw Rice', hsn: '100630', defaultUnit: 'Quintal', gstRate: 5, defaultRatePerQuintalPaise: 465000, minStockKg: 3000 },
  { id: 'prd-6', sku: 'RAW-SON-06', name: 'Sona Masoori Raw Rice', category: 'Raw Rice', hsn: '100630', defaultUnit: 'Quintal', gstRate: 5, defaultRatePerQuintalPaise: 485000, minStockKg: 3000 },
  { id: 'prd-7', sku: 'RAW-LAC-07', name: 'Lachkari Kolam Raw Rice', category: 'Raw Rice', hsn: '100630', defaultUnit: 'Quintal', gstRate: 5, defaultRatePerQuintalPaise: 510000, minStockKg: 2500 },

  // Basmati Rice (4)
  { id: 'prd-8', sku: 'BAS-112-08', name: '1121 Steam Basmati Rice', category: 'Basmati Rice', hsn: '100630', defaultUnit: 'Quintal', gstRate: 5, defaultRatePerQuintalPaise: 840000, minStockKg: 2500 },
  { id: 'prd-9', sku: 'BAS-SEL-09', name: '1121 Golden Sella Basmati', category: 'Basmati Rice', hsn: '100630', defaultUnit: 'Quintal', gstRate: 5, defaultRatePerQuintalPaise: 790000, minStockKg: 2000 },
  { id: 'prd-10', sku: 'BAS-150-10', name: '1509 White Sella Basmati', category: 'Basmati Rice', hsn: '100630', defaultUnit: 'Quintal', gstRate: 5, defaultRatePerQuintalPaise: 710000, minStockKg: 2000 },
  { id: 'prd-11', sku: 'BAS-TIB-11', name: 'Basmati Tibar', category: 'Basmati Rice', hsn: '100630', defaultUnit: 'Quintal', gstRate: 5, defaultRatePerQuintalPaise: 560000, minStockKg: 1500 },

  // Non-Basmati Rice (3)
  { id: 'prd-12', sku: 'NBR-SWN-12', name: 'Swarna Steam Rice', category: 'Non-Basmati Rice', hsn: '100630', defaultUnit: 'Quintal', gstRate: 5, defaultRatePerQuintalPaise: 360000, minStockKg: 4000 },
  { id: 'prd-13', sku: 'NBR-IR6-13', name: 'IR-64 Parboiled Rice', category: 'Non-Basmati Rice', hsn: '100630', defaultUnit: 'Quintal', gstRate: 5, defaultRatePerQuintalPaise: 345000, minStockKg: 3500 },
  { id: 'prd-14', sku: 'NBR-JAI-14', name: 'Jai Shri Ram Rice', category: 'Non-Basmati Rice', hsn: '100630', defaultUnit: 'Quintal', gstRate: 5, defaultRatePerQuintalPaise: 535000, minStockKg: 2000 },

  // Wheat (2)
  { id: 'prd-15', sku: 'WHT-SHB-15', name: 'MP Sharbati Wheat', category: 'Wheat', hsn: '100199', defaultUnit: 'Quintal', gstRate: 0, defaultRatePerQuintalPaise: 315000, minStockKg: 3000 },
  { id: 'prd-16', sku: 'WHT-LOK-16', name: 'Lokwan Milling Wheat', category: 'Wheat', hsn: '100199', defaultUnit: 'Quintal', gstRate: 0, defaultRatePerQuintalPaise: 278000, minStockKg: 3500 },

  // Chana Dal (3)
  { id: 'prd-17', sku: 'CHN-RAW-17', name: 'Desi Chana Whole', category: 'Chana Dal', hsn: '071320', defaultUnit: 'Quintal', gstRate: 0, defaultRatePerQuintalPaise: 590000, minStockKg: 2500 },
  { id: 'prd-18', sku: 'CHN-DAL-18', name: 'Chana Dal Sortex', category: 'Chana Dal', hsn: '071320', defaultUnit: 'Quintal', gstRate: 5, defaultRatePerQuintalPaise: 725000, minStockKg: 2500 },
  { id: 'prd-19', sku: 'CHN-BES-19', name: 'Chana Dal Bold', category: 'Chana Dal', hsn: '071320', defaultUnit: 'Quintal', gstRate: 5, defaultRatePerQuintalPaise: 760000, minStockKg: 1500 },

  // Moong Dal (3)
  { id: 'prd-20', sku: 'MNG-WHL-20', name: 'Green Moong Whole', category: 'Moong Dal', hsn: '071331', defaultUnit: 'Quintal', gstRate: 0, defaultRatePerQuintalPaise: 820000, minStockKg: 2000 },
  { id: 'prd-21', sku: 'MNG-DHU-21', name: 'Moong Dal Dhuli (Yellow)', category: 'Moong Dal', hsn: '071331', defaultUnit: 'Quintal', gstRate: 5, defaultRatePerQuintalPaise: 985000, minStockKg: 2000 },
  { id: 'prd-22', sku: 'MNG-CHL-22', name: 'Moong Dal Chilka', category: 'Moong Dal', hsn: '071331', defaultUnit: 'Quintal', gstRate: 5, defaultRatePerQuintalPaise: 910000, minStockKg: 1500 },

  // Masoor Dal (2)
  { id: 'prd-23', sku: 'MSR-WHL-23', name: 'Masoor Whole (Red Lentil)', category: 'Masoor Dal', hsn: '071340', defaultUnit: 'Quintal', gstRate: 0, defaultRatePerQuintalPaise: 640000, minStockKg: 2000 },
  { id: 'prd-24', sku: 'MSR-MLK-24', name: 'Masoor Dal Malka', category: 'Masoor Dal', hsn: '071340', defaultUnit: 'Quintal', gstRate: 5, defaultRatePerQuintalPaise: 785000, minStockKg: 2000 },

  // Toor Dal (3)
  { id: 'prd-25', sku: 'TOR-WHL-25', name: 'Toor Whole (Arhar)', category: 'Toor Dal', hsn: '071360', defaultUnit: 'Quintal', gstRate: 0, defaultRatePerQuintalPaise: 940000, minStockKg: 2500 },
  { id: 'prd-26', sku: 'TOR-FAT-26', name: 'Toor Dal Fatka (Polished)', category: 'Toor Dal', hsn: '071360', defaultUnit: 'Quintal', gstRate: 5, defaultRatePerQuintalPaise: 1290000, minStockKg: 2200 },
  { id: 'prd-27', sku: 'TOR-UNP-27', name: 'Toor Dal Unpolished', category: 'Toor Dal', hsn: '071360', defaultUnit: 'Quintal', gstRate: 5, defaultRatePerQuintalPaise: 1210000, minStockKg: 1800 },

  // Urad Dal (2)
  { id: 'prd-28', sku: 'URD-WHL-28', name: 'Black Urad Whole', category: 'Urad Dal', hsn: '071331', defaultUnit: 'Quintal', gstRate: 0, defaultRatePerQuintalPaise: 870000, minStockKg: 2000 },
  { id: 'prd-29', sku: 'URD-GOT-29', name: 'Urad Dal Gota (White)', category: 'Urad Dal', hsn: '071331', defaultUnit: 'Quintal', gstRate: 5, defaultRatePerQuintalPaise: 1140000, minStockKg: 1800 },

  // By-Products (3)
  { id: 'prd-30', sku: 'BYP-BRN-30', name: 'Rice Bran (Konda)', category: 'By-Product', hsn: '230240', defaultUnit: 'Quintal', gstRate: 5, defaultRatePerQuintalPaise: 185000, minStockKg: 1000 },
  { id: 'prd-31', sku: 'BYP-HSK-31', name: 'Paddy Husk (Bhusa)', category: 'By-Product', hsn: '121300', defaultUnit: 'Ton', gstRate: 0, defaultRatePerQuintalPaise: 42000, minStockKg: 2000 },
  { id: 'prd-32', sku: 'BYP-BRK-32', name: 'Broken Rice (Kanki)', category: 'By-Product', hsn: '100640', defaultUnit: 'Quintal', gstRate: 5, defaultRatePerQuintalPaise: 245000, minStockKg: 1200 },
];
