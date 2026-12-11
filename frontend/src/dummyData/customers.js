import { PAYMENT_TERMS } from '@/utils/constants';
import { createSeededRng, seededPick } from '@/dummyData/seedRandom';

const CUSTOMER_LIST = [
  ['Metro Wholesale Grocers', 'Anil Sethi', 'Nagpur Sitabuldi Wholesale Market, MH', '27', 80000000],
  ['Reliance Freshmart Distributors', 'Karan Malhotra', 'Pune Market Yard Gultekdi, MH', '27', 120000000],
  ['Deccan SuperBazaar Pvt Ltd', 'Farhan Qureshi', 'Hyderabad Begum Bazar, TS', '36', 90000000],
  ['Shree Krishna Rice Emporium', 'Narendra Modi-Choudhary', 'Raipur Gudhiyari Road, CG', '22', 60000000],
  ['Bharat Kirana & Provision', 'Vivek Agarwal', 'Amravati Rajkamal Chowk, MH', '27', 50000000],
  ['Sagar Food Chains', 'Rohan Kulkarni', 'Thane APMC Vashi Sector 19, MH', '27', 150000000],
  ['Jalaram Dal & Rice Depot', 'Hitesh Shah', 'Ahmedabad Kalupur Grain Market, GJ', '24', 75000000],
  ['Central India Caterers', 'Meenakshi Joshi', 'Bhopal MP Nagar Zone II, MP', '23', 45000000],
  ['Khandelwal Grain House', 'Pradeep Khandelwal', 'Indore Siyaganj Market, MP', '23', 65000000],
  ['Royal Biryani & Hospitality', 'Imran Siddiqui', 'Nagpur Dharampeth, MH', '27', 40000000],
  ['Vardhaman Trading Corp', 'Sumit Jain', 'Solapur APMC Yard, MH', '27', 70000000],
  ['Mahaveer Provision Stores', 'Rishabh Lodha', 'Jabalpur Wright Town, MP', '23', 45000000],
  ['Golden Harvest Exports', 'Siddharth Mehta', 'Navi Mumbai Vashi Grain Market, MH', '27', 180000000],
  ['Nizamabad Rice Mart', 'Praveen Reddy', 'Secunderabad General Bazar, TS', '36', 55000000],
  ['Gondia Retail Mart', 'Yogesh Rahangdale', 'Gondia Civil Lines, MH', '27', 35000000],
  ['Swastik Food Distributors', 'Tarun Garg', 'Bilaspur Gol Bazar, CG', '22', 60000000],
  ['Ambika Pulse Depot', 'Bhavesh Patel', 'Surat Sahara Darwaja, GJ', '24', 80000000],
  ['Panchsheel Co-op Stores', 'Smita Gaikwad', 'Aurangabad Mondha Market, MH', '27', 50000000],
  ['Annadata Ration & Grains', 'Lalit Tiwari', 'Rewa Venkat Road, MP', '23', 40000000],
  ['Sunrise Agro Retailers', 'Gaurav Singhal', 'Akola Tilak Road, MH', '27', 55000000],
];

function buildCustomers() {
  const rng = createSeededRng(2002);
  return CUSTOMER_LIST.map(([name, contactPerson, address, stateCode, creditLimitPaise], idx) => {
    const letter = String.fromCharCode(65 + (idx % 26));
    const num4 = String(2200 + idx * 41).slice(0, 4);
    const pan = `AABC${letter}${num4}${String.fromCharCode(65 + ((idx + 5) % 26))}`;
    const gstin = `${stateCode}${pan}1Z${(idx % 9) + 1}`;
    return {
      id: `cust-${idx + 1}`,
      code: `CUST-${String(idx + 1).padStart(3, '0')}`,
      name,
      contactPerson,
      mobile: `97${String(20000000 + idx * 135791).slice(0, 8)}`,
      email: `billing@${name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12)}.in`,
      billingAddress: address,
      shippingAddress: address,
      stateCode,
      gstin,
      creditLimitPaise,
      openingBalancePaise: idx < 5 ? (idx + 1) * 3000000 : 0, // debit balance receivable
      paymentTerms: seededPick(rng, PAYMENT_TERMS),
      status: 'Active',
    };
  });
}

export const SEED_CUSTOMERS = buildCustomers();
