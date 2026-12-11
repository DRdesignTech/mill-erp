import { VENDOR_TYPES, PAYMENT_TERMS } from '@/utils/constants';
import { createSeededRng, seededPick } from '@/dummyData/seedRandom';

const VENDOR_NAMES = [
  ['Shree Ganesh Agro Mandi', 'Ramesh Agrawal', 'Gondia Mandi Yard, Shop 12, MH'],
  ['Kisan Bandhu Arhatiya', 'Suresh Tiwari', 'Tumsar Krishi Upaj Mandi, MH'],
  ['Narmada Grain Suppliers', 'Harish Patel', 'Jabalpur Krishi Mandi, MP'],
  ['Vidarbha Paddy Traders', 'Prakash Bhoyar', 'Bhandara Road Yard, MH'],
  ['Balaji Dal & Grain Co.', 'Manoj Sharma', 'Katni Grain Market, MP'],
  ['Annapurna Agro Traders', 'Dinesh Gupta', 'Raipur Fafadih Mandi, CG'],
  ['Mahalaxmi Commission Agent', 'Vijay Bansal', 'Amravati APMC Yard, MH'],
  ['Satpura Pulses Syndicate', 'Kailash Verma', 'Chhindwara Mandi, MP'],
  ['Godavari Paddy Agency', 'Narsaiah Reddy', 'Nizamabad Grain Yard, TS'],
  ['Jai Hind Krishi Kendra', 'Ashok Deshpande', 'Nagpur Kalamna Market, MH'],
  ['Surya Grain Merchants', 'Raghavendra Rao', 'Warangal Enumamula Mandi, TS'],
  ['Chhattisgarh Rice Brokers', 'Pankaj Agrawal', 'Dhamtari Mandi Yard, CG'],
  ['Malwa Pulses Mandi', 'Devendra Chouhan', 'Indore Chhawni Mandi, MP'],
  ['Lakshmi Narayana Traders', 'Venkatesh Iyer', 'Kakinada Grain Port Road, AP'],
  ['Bansal & Sons Arhatiya', 'Nitin Bansal', 'Akola APMC Plot 44, MH'],
  ['Kaveri Agro Produce', 'Subhash Kulkarni', 'Latur Dal Mandi, MH'],
  ['Pragati Farmers Co-op', 'Ganpatrao Shinde', 'Wardha APMC Market, MH'],
  ['Om Sai Grain Agency', 'Sanjay Chawla', 'Bilaspur Vyapar Vihar, CG'],
  ['Hindustan Pulse Traders', 'Alok Jain', 'Bhopal Karond Mandi, MP'],
  ['Deccan Paddy Corporation', 'Shrinivas Naik', 'Karimnagar Mandi, TS'],
  ['Saraswati Dal Suppliers', 'Mohanlal Khandelwal', 'Kota Bhamashah Mandi, RJ'],
  ['Vindhya Agro Mart', 'Rajendra Dubey', 'Rewa Krishi Yard, MP'],
  ['Tirupati Grain Brokers', 'Sureshwar Reddy', 'Guntur Grain Market, AP'],
  ['Navrang Mandi Traders', 'Deepak Kabra', 'Yavatmal APMC Shop 8, MH'],
  ['Krishak Mitra Agro', 'Brijesh Yadav', 'Seoni Grain Mandi, MP'],
];

const BANKS = ['State Bank of India', 'HDFC Bank', 'Bank of Baroda', 'ICICI Bank', 'Punjab National Bank'];
const IFSC_PREFIX = ['SBIN000', 'HDFC000', 'BARB0GO', 'ICIC000', 'PUNB012'];
const STATE_CODES = ['27', '27', '23', '27', '23', '22', '27', '23', '36', '27'];

function buildVendors() {
  const rng = createSeededRng(1001);
  return VENDOR_NAMES.map(([name, contactPerson, address], idx) => {
    const code = STATE_CODES[idx % STATE_CODES.length];
    const letter = String.fromCharCode(65 + (idx % 26));
    const num4 = String(1100 + idx * 37).slice(0, 4);
    const pan = `AAB${letter}V${num4}${String.fromCharCode(65 + ((idx + 3) % 26))}`;
    const gstin = `${code}${pan}1Z${(idx % 9) + 1}`;
    const bankIdx = idx % BANKS.length;
    return {
      id: `vnd-${idx + 1}`,
      code: `VND-${String(idx + 1).padStart(3, '0')}`,
      name,
      contactPerson,
      mobile: `98${String(10000000 + idx * 123457).slice(0, 8)}`,
      email: `accounts@${name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12)}.in`,
      address,
      stateCode: code,
      gstin,
      pan,
      bankName: BANKS[bankIdx],
      bankAccount: `3040${String(10000000 + idx * 7919).slice(0, 8)}`,
      ifsc: `${IFSC_PREFIX[bankIdx]}${String(100 + idx).padStart(4, '0').slice(0, 4)}`,
      vendorType: seededPick(rng, VENDOR_TYPES),
      openingBalancePaise: idx < 6 ? (idx + 1) * 2500000 : 0, // credit balance owed to vendor
      paymentTerms: seededPick(rng, PAYMENT_TERMS),
      status: 'Active',
    };
  });
}

export const SEED_VENDORS = buildVendors();
