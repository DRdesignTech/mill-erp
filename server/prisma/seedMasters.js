const {
  DEFAULT_MASTER_SERIES,
  SEED_VENDOR_TYPES,
  SEED_PRODUCT_CATEGORIES,
} = require('../src/configs/constants');
const env = require('../src/configs/env');
const { nextMasterCode } = require('../src/lib/prisma');
const { encryptSecret } = require('../src/utils/encryption');

async function seedMasterSeries(tx) {
  for (const s of DEFAULT_MASTER_SERIES) {
    await tx.numberSeries.upsert({
      where: {
        code_financialYear: { code: s.code, financialYear: 'ALL' },
      },
      update: {},
      create: {
        code: s.code,
        financialYear: 'ALL',
        prefix: s.prefix,
        lastNumber: 0,
        padding: s.padding,
      },
    });
  }
}

async function seedVendorTypes(tx) {
  const out = {};
  for (const name of SEED_VENDOR_TYPES) {
    const vt = await tx.vendorType.upsert({
      where: { name },
      update: {},
      create: { name, isActive: true },
    });
    out[name] = vt;
  }
  return out;
}

async function seedCategoriesAndStarterProducts(tx) {
  const categories = [];
  for (const cat of SEED_PRODUCT_CATEGORIES) {
    const category = await tx.productCategory.upsert({
      where: { name: cat.name },
      update: { displayOrder: cat.displayOrder },
      create: {
        code: cat.code,
        name: cat.name,
        displayOrder: cat.displayOrder,
        isActive: true,
      },
    });
    categories.push({ ...cat, id: category.id });

    const existingProduct = await tx.product.findUnique({
      where: {
        categoryId_name: { categoryId: category.id, name: cat.name },
      },
    });
    if (!existingProduct) {
      const code = await nextMasterCode(tx, 'PRD');
      await tx.product.create({
        data: {
          code,
          categoryId: category.id,
          name: cat.name,
          unit: cat.starterUnit || 'QUINTAL',
          minStock: 0,
          isActive: true,
        },
      });
    }
  }
  return categories;
}

async function seedDefaultWarehouse(tx) {
  const existingDefault = await tx.warehouse.findFirst({
    where: { isDefault: true },
  });
  if (existingDefault) {
    return existingDefault;
  }
  const existingByName = await tx.warehouse.findUnique({
    where: { name: 'Main Godown' },
  });
  if (existingByName) {
    return tx.warehouse.update({
      where: { id: existingByName.id },
      data: { isDefault: true, isActive: true },
    });
  }
  const code = await nextMasterCode(tx, 'WH');
  return tx.warehouse.create({
    data: {
      code,
      name: 'Main Godown',
      address: 'Mill Campus, MIDC Agro Processing Zone, Gondia - 441614, Maharashtra',
      isDefault: true,
      isActive: true,
    },
  });
}

async function seedSampleMasters(tx, vendorTypes, options = {}) {
  const isProd = env.NODE_ENV === 'production';
  const enabled = options.seedSampleMasters !== undefined ? options.seedSampleMasters : env.SEED_SAMPLE_MASTERS;
  if (isProd || !enabled) {
    return { vendors: 0, customers: 0, transporters: 0, companyBanks: 0 };
  }

  let vendorsCreated = 0;
  let customersCreated = 0;
  let transportersCreated = 0;
  let companyBanksCreated = 0;

  const existingVendorCount = await tx.party.count({ where: { type: 'VENDOR' } });
  if (existingVendorCount === 0) {
    const sampleVendors = [
      ['Shree Ganesh Agro Mandi', 'Ramesh Agrawal', '9822100001', 'Gondia', 'Maharashtra', '441614', '27AABCS1101A1Z1', 'AABCS1101A', 'Market Vendor', 7],
      ['Kisan Bandhu Arhatiya', 'Suresh Tiwari', '9822100002', 'Tumsar', 'Maharashtra', '441912', '27AABCK1102B1Z2', 'AABCK1102B', 'Market Vendor', 7],
      ['Narmada Grain Suppliers', 'Harish Patel', '9425100003', 'Jabalpur', 'Madhya Pradesh', '482001', '23AABCN1103C1Z3', 'AABCN1103C', 'Supplier', 15],
      ['Vidarbha Paddy Traders', 'Prakash Bhoyar', '9822100004', 'Bhandara', 'Maharashtra', '441904', '27AABCV1104D1Z4', 'AABCV1104D', 'Market Vendor', 7],
      ['Balaji Dal & Grain Co.', 'Manoj Sharma', '9425100005', 'Katni', 'Madhya Pradesh', '483501', '23AABCB1105E1Z5', 'AABCB1105E', 'Supplier', 15],
      ['Annapurna Agro Traders', 'Dinesh Gupta', '9826100006', 'Raipur', 'Chhattisgarh', '492001', '22AABCA1106F1Z6', 'AABCA1106F', 'Supplier', 10],
      ['Mahalaxmi Commission Agent', 'Vijay Bansal', '9822100007', 'Amravati', 'Maharashtra', '444601', '27AABCM1107G1Z7', 'AABCM1107G', 'Market Vendor', 7],
      ['Satpura Pulses Syndicate', 'Kailash Verma', '9425100008', 'Chhindwara', 'Madhya Pradesh', '480001', '23AABCS1108H1Z8', 'AABCS1108H', 'Supplier', 15],
      ['Godavari Paddy Agency', 'Narsaiah Reddy', '9848100009', 'Nizamabad', 'Telangana', '503001', '36AABCG1109J1Z9', 'AABCG1109J', 'Supplier', 15],
      ['Pragati Farmers Co-op', 'Ganpatrao Shinde', '9822100010', 'Wardha', 'Maharashtra', '442001', '27AABCP1110K1Z1', 'AABCP1110K', 'Farmer', 0],
    ];

    for (let i = 0; i < sampleVendors.length; i++) {
      const [name, contactPerson, mobile, city, state, pincode, gstin, pan, vtName, terms] = sampleVendors[i];
      const code = await nextMasterCode(tx, 'VND');
      const acctNum = `309482710${String(i + 1).padStart(2, '0')}`;
      const party = await tx.party.create({
        data: {
          code,
          type: 'VENDOR',
          name,
          contactPerson,
          mobile,
          city,
          state,
          pincode,
          gstin,
          pan,
          vendorTypeId: vendorTypes[vtName].id,
          paymentTermsDays: terms,
          openingBalance: 0,
        },
      });
      await tx.partyBankAccount.create({
        data: {
          partyId: party.id,
          accountHolder: name,
          bankName: 'State Bank of India',
          branch: `${city} Main`,
          accountNumberEnc: encryptSecret(acctNum),
          accountLast4: acctNum.slice(-4),
          ifsc: 'SBIN0000376',
          isPrimary: true,
        },
      });
      vendorsCreated++;
    }
  }

  const existingCustomerCount = await tx.party.count({ where: { type: 'CUSTOMER' } });
  if (existingCustomerCount === 0) {
    const sampleCustomers = [
      ['Metro Wholesale Grocers', 'Anil Sethi', '9720100001', 'Nagpur', 'Maharashtra', '440001', '27AABCM2101A1Z1', 'AABCM2101A', 800000, 15],
      ['Reliance Freshmart Distributors', 'Karan Malhotra', '9720100002', 'Pune', 'Maharashtra', '411037', '27AABCR2102B1Z2', 'AABCR2102B', 1200000, 30],
      ['Deccan SuperBazaar Pvt Ltd', 'Farhan Qureshi', '9748100003', 'Hyderabad', 'Telangana', '500012', '36AABCD2103C1Z3', 'AABCD2103C', 900000, 15],
      ['Shree Krishna Rice Emporium', 'Narendra Choudhary', '9726100004', 'Raipur', 'Chhattisgarh', '492001', '22AABCS2104D1Z4', 'AABCS2104D', 600000, 15],
      ['Bharat Kirana & Provision', 'Vivek Agarwal', '9720100005', 'Amravati', 'Maharashtra', '444601', '27AABCB2105E1Z5', 'AABCB2105E', 500000, 7],
      ['Jalaram Dal & Rice Depot', 'Hitesh Shah', '9724100006', 'Ahmedabad', 'Gujarat', '380001', '24AABCJ2106F1Z6', 'AABCJ2106F', 750000, 15],
      ['Central India Caterers', 'Meenakshi Joshi', '9725100007', 'Bhopal', 'Madhya Pradesh', '462011', '23AABCC2107G1Z7', 'AABCC2107G', 450000, 15],
      ['Gondia Retail Mart', 'Yogesh Rahangdale', '9720100008', 'Gondia', 'Maharashtra', '441601', '27AABCG2108H1Z8', 'AABCG2108H', 350000, 0],
    ];

    for (const [name, contactPerson, mobile, city, state, pincode, gstin, pan, creditLimit, terms] of sampleCustomers) {
      const code = await nextMasterCode(tx, 'CUS');
      const addr = `${city}, ${state} - ${pincode}`;
      await tx.party.create({
        data: {
          code,
          type: 'CUSTOMER',
          name,
          contactPerson,
          mobile,
          city,
          state,
          pincode,
          gstin,
          pan,
          billingAddress: addr,
          shippingAddress: addr,
          creditLimit,
          paymentTermsDays: terms,
          openingBalance: 0,
        },
      });
      customersCreated++;
    }
  }

  const existingTransporterCount = await tx.party.count({ where: { type: 'TRANSPORTER' } });
  if (existingTransporterCount === 0) {
    const sampleTransporters = [
      {
        name: 'Vidarbha Golden Roadways',
        contactPerson: 'Balwant Singh Gill',
        mobile: '9823112201',
        city: 'Gondia',
        state: 'Maharashtra',
        pincode: '441614',
        gstin: '27AABCV1122A1Z4',
        vehicles: [
          { vehicleNumber: 'MH-35-AB-4412', vehicleType: '12-Wheeler Truck', driverName: 'Raju Yadav', driverMobile: '9823112211' },
          { vehicleNumber: 'MH-35-CD-8821', vehicleType: '10-Wheeler Truck', driverName: 'Salim Khan', driverMobile: '9823112212' },
        ],
      },
      {
        name: 'Narmada Freight Carriers',
        contactPerson: 'Rakesh Tiwari',
        mobile: '9425112202',
        city: 'Jabalpur',
        state: 'Madhya Pradesh',
        pincode: '482001',
        gstin: '23AABCN3344B1Z2',
        vehicles: [
          { vehicleNumber: 'MP-20-GA-7734', vehicleType: '14-Wheeler Trailer', driverName: 'Dharmendra Patel', driverMobile: '9425112221' },
        ],
      },
      {
        name: 'Chhattisgarh Agro Logistics',
        contactPerson: 'Pradeep Sahu',
        mobile: '9826112203',
        city: 'Raipur',
        state: 'Chhattisgarh',
        pincode: '492099',
        gstin: '22AABCC5566C1Z9',
        vehicles: [
          { vehicleNumber: 'CG-04-JB-5120', vehicleType: '10-Wheeler Truck', driverName: 'Mahesh Nishad', driverMobile: '9826112231' },
        ],
      },
    ];

    for (const tr of sampleTransporters) {
      const code = await nextMasterCode(tx, 'TRN');
      const party = await tx.party.create({
        data: {
          code,
          type: 'TRANSPORTER',
          name: tr.name,
          contactPerson: tr.contactPerson,
          mobile: tr.mobile,
          city: tr.city,
          state: tr.state,
          pincode: tr.pincode,
          gstin: tr.gstin,
          openingBalance: 0,
        },
      });
      await tx.partyVehicle.createMany({
        data: tr.vehicles.map((v) => ({ ...v, partyId: party.id })),
      });
      transportersCreated++;
    }
  }

  const existingBankCount = await tx.companyBankAccount.count();
  if (existingBankCount === 0) {
    await tx.companyBankAccount.createMany({
      data: [
        {
          label: 'HDFC Main Current Account',
          bankName: 'HDFC Bank Ltd.',
          branch: 'Gondia Main Branch',
          accountNumberEnc: encryptSecret('50200084729104'),
          accountLast4: '9104',
          ifsc: 'HDFC0001245',
          upiId: 'demomill@hdfcbank',
          accountType: 'CURRENT',
          openingBalance: 0,
          isDefault: true,
        },
        {
          label: 'SBI Cash Credit Account',
          bankName: 'State Bank of India',
          branch: 'Civil Lines, Gondia',
          accountNumberEnc: encryptSecret('30948271650'),
          accountLast4: '1650',
          ifsc: 'SBIN0000376',
          upiId: 'demomill@sbi',
          accountType: 'CASH_CREDIT',
          openingBalance: 0,
          isDefault: false,
        },
      ],
    });
    companyBanksCreated = 2;
  }

  return {
    vendors: vendorsCreated,
    customers: customersCreated,
    transporters: transportersCreated,
    companyBanks: companyBanksCreated,
  };
}

module.exports = {
  seedMasterSeries,
  seedVendorTypes,
  seedCategoriesAndStarterProducts,
  seedDefaultWarehouse,
  seedSampleMasters,
};
