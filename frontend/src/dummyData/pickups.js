import { SEED_PURCHASES } from '@/dummyData/purchases';
import { SEED_VENDORS } from '@/dummyData/vendors';
import { SEED_TRANSPORTERS } from '@/dummyData/transporters';
import { SEED_WAREHOUSES } from '@/dummyData/warehouses';
import { formatVoucherNumber } from '@/utils/formatters';
import { VOUCHER_PREFIXES } from '@/utils/constants';

const PICKUP_STAFF = [
  { name: 'Vikram Pawar', mobile: '9822000004' },
  { name: 'Akash Thakre', mobile: '9822110011' },
  { name: 'Dnyaneshwar Raut', mobile: '9822110012' },
  { name: 'Rameshwar Bisen', mobile: '9822110013' },
];

function buildPickups() {
  const approvedPurchases = SEED_PURCHASES.filter((p) => p.status === 'Approved');
  const pickups = [];

  for (let i = 0; i < 30; i++) {
    const pur = approvedPurchases[i % approvedPurchases.length];
    const vendor = SEED_VENDORS.find((v) => v.id === pur.vendorId) || SEED_VENDORS[0];
    const line = pur.lines[0];
    const trn = SEED_TRANSPORTERS[i % SEED_TRANSPORTERS.length];
    const veh = trn.vehicles[i % trn.vehicles.length];
    const staff = PICKUP_STAFF[i % PICKUP_STAFF.length];
    const wh = SEED_WAREHOUSES[i % 2]; // Godown A or B

    let status = 'Delivered';
    if (i >= 20 && i <= 23) status = 'In Transit';
    else if (i >= 24 && i <= 26) status = 'Picked Up';
    else if (i >= 27) status = 'Pending';

    const orderedWeightKg = line.weightKg;
    // Slight realistic weighbridge variance on some deliveries
    const variance = i % 4 === 0 ? -12.5 : i % 5 === 0 ? 8.0 : 0;
    const actualWeightKg = status === 'Delivered' ? Math.round((orderedWeightKg + variance) * 1000) / 1000 : 0;

    pickups.push({
      id: `pkp-${i + 1}`,
      pickupNumber: formatVoucherNumber(VOUCHER_PREFIXES.pickup, i + 1),
      purchaseId: pur.id,
      purchaseVoucher: pur.voucherNumber,
      vendorId: pur.vendorId,
      pickupPerson: staff.name,
      pickupMobile: staff.mobile,
      transporterId: trn.id,
      vehicleNumber: veh.vehicleNumber,
      driverName: veh.driverName,
      driverMobile: veh.driverMobile,
      pickupLocation: vendor.address,
      warehouseId: wh.id,
      deliveryLocation: wh.name,
      pickupDate: pur.date,
      pickupDateTime: `${pur.date}T11:30:00+05:30`,
      deliveredAt: status === 'Delivered' ? `${pur.date}T17:45:00+05:30` : null,
      productId: line.productId,
      productName: line.productName,
      quantity: line.quantity,
      unit: line.unit,
      orderedWeightKg,
      actualWeightKg,
      weighbridgeSlip:
        status === 'Delivered'
          ? {
              name: `weighbridge-${i + 1}.jpg`,
              size: 198400,
              type: 'image/jpeg',
              uploadedAt: `${pur.date}T17:40:00+05:30`,
            }
          : null,
      status,
      remarks: variance < 0 ? 'Slight moisture weight loss in transit' : 'Standard mandi collection',
      createdBy: 'usr-pe',
      createdAt: `${pur.date}T09:45:00+05:30`,
    });
  }

  return pickups;
}

export const SEED_PICKUPS = buildPickups();
