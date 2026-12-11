import { SEED_PRODUCTS } from '@/dummyData/products';

// Calibrate opening stock so all 32 products are positive, with 4 varieties below minStockKg (low-stock alerts!)
const LOW_STOCK_IDS = new Set(['prd-3', 'prd-11', 'prd-22', 'prd-29']);

export const SEED_OPENING_STOCK = SEED_PRODUCTS.map((p, idx) => {
  const whId = p.category === 'Paddy' || p.category === 'Wheat' ? 'wh-1' : p.category.includes('Dal') ? 'wh-3' : 'wh-2';
  const qtyKg = LOW_STOCK_IDS.has(p.id)
    ? Math.max(400, Math.round(p.minStockKg * 0.6))
    : p.minStockKg + 3500 + (idx % 5) * 900;
  return {
    id: `op-${idx + 1}`,
    date: '2026-04-01',
    productId: p.id,
    warehouseId: whId,
    quantity: qtyKg / 100,
    unit: 'Quintal',
    qtyKg,
  };
});

export const SEED_STOCK_MOVEMENTS = [
  {
    id: 'mv-1',
    date: '2026-10-12',
    movementType: 'Transfer',
    productId: 'prd-5',
    fromWarehouseId: 'wh-1',
    toWarehouseId: 'wh-2',
    quantity: 12,
    unit: 'Quintal',
    qtyKg: 1200,
    reference: 'TRF/26-27/0001',
    remarks: 'Shifted sorted HMT Kolam to finished goods godown',
    createdBy: 'usr-sm',
  },
  {
    id: 'mv-2',
    date: '2026-11-08',
    movementType: 'Adjustment',
    productId: 'prd-1',
    warehouseId: 'wh-1',
    direction: 'Decrease',
    quantity: 1.45,
    unit: 'Quintal',
    qtyKg: 145,
    reference: 'ADJ/26-27/0001',
    reason: 'Seasonal drying & moisture shrinkage in Kharif paddy stack',
    remarks: 'Physical stock audit November',
    createdBy: 'usr-sm',
  },
  {
    id: 'mv-3',
    date: '2026-11-24',
    movementType: 'Inward',
    productId: 'prd-18',
    warehouseId: 'wh-3',
    quantity: 15,
    unit: 'Quintal',
    qtyKg: 1500,
    reference: 'INW/26-27/0009',
    remarks: 'Direct store receipt from local grading unit',
    createdBy: 'usr-sm',
  },
];

export const SEED_PRODUCTION_BATCHES = [
  {
    id: 'prod-1',
    batchNumber: 'MILL/26-27/0014',
    date: '2026-11-18',
    warehouseId: 'wh-1',
    rawProductId: 'prd-1',
    rawProductName: 'HMT Paddy (Kharif)',
    rawInputKg: 5000,
    finishedProductId: 'prd-5',
    finishedProductName: 'HMT Kolam Raw Rice',
    finishedOutputKg: 3350,
    byProducts: [
      { productId: 'prd-32', name: 'Broken Rice (Kanki)', qtyKg: 350 },
      { productId: 'prd-30', name: 'Rice Bran (Konda)', qtyKg: 400 },
      { productId: 'prd-31', name: 'Paddy Husk (Bhusa)', qtyKg: 750 },
    ],
    wastageKg: 150,
    yieldPercent: 67.0,
    status: 'Completed',
    remarks: 'Standard huller + polisher run shift A',
    createdBy: 'usr-sm',
  },
  {
    id: 'prod-2',
    batchNumber: 'MILL/26-27/0015',
    date: '2026-11-28',
    warehouseId: 'wh-3',
    rawProductId: 'prd-25',
    rawProductName: 'Toor Whole (Arhar)',
    rawInputKg: 3000,
    finishedProductId: 'prd-26',
    finishedProductName: 'Toor Dal Fatka (Polished)',
    finishedOutputKg: 2190,
    byProducts: [
      { productId: 'prd-30', name: 'Rice Bran / Chuni Equivalent', qtyKg: 360 },
      { productId: 'prd-31', name: 'Pulse Husk', qtyKg: 330 },
    ],
    wastageKg: 120,
    yieldPercent: 73.0,
    status: 'Completed',
    remarks: 'Sortex dal milling batch',
    createdBy: 'usr-sm',
  },
  {
    id: 'prod-3',
    batchNumber: 'MILL/26-27/0016',
    date: '2026-12-04',
    warehouseId: 'wh-1',
    rawProductId: 'prd-2',
    rawProductName: 'Sona Masoori Paddy',
    rawInputKg: 4000,
    finishedProductId: 'prd-6',
    finishedProductName: 'Sona Masoori Raw Rice',
    finishedOutputKg: 0,
    byProducts: [],
    wastageKg: 0,
    yieldPercent: 0,
    status: 'In Progress',
    remarks: 'Steaming & milling currently underway',
    createdBy: 'usr-sm',
  },
];
