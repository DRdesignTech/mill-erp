import { createContext } from 'react';
import {
  LuBadgeIndianRupee,
  LuBanknote,
  LuBoxes,
  LuBuilding2,
  LuCalendarDays,
  LuClipboardList,
  LuCreditCard,
  LuFileText,
  LuHash,
  LuLandmark,
  LuMapPin,
  LuPackage,
  LuPercent,
  LuPhone,
  LuTruck,
  LuUserRound,
  LuWarehouse,
  LuWeight,
  LuSettings,
  LuMail,
} from 'react-icons/lu';

export const ModalFormContext = createContext(false);

const FIELD_ICONS = [
  [/date|period|year/i, LuCalendarDays],
  [/email/i, LuMail],
  [/phone|mobile|contact number/i, LuPhone],
  [/gst|pan|tax|hsn/i, LuFileText],
  [/amount|rate|price|payment|balance|expense|commission|salary|rupee|₹|refund/i, LuBadgeIndianRupee],
  [/bank|account|ifsc|upi|branch/i, LuLandmark],
  [/vendor|supplier|customer|payee|person|manager|driver|in-charge|user|name/i, LuUserRound],
  [/product|variety|item|sku/i, LuPackage],
  [/quantity|qty|weight|capacity|kg|quintal|ton/i, LuWeight],
  [/location|address|place|mandi/i, LuMapPin],
  [/vehicle|transporter|truck/i, LuTruck],
  [/category|type|status|reason|rule|option|permission/i, LuClipboardList],
  [/percent|rate %|tax %|discount/i, LuPercent],
  [/code|number|no\.|reference|voucher|invoice|bill|row|header/i, LuHash],
  [/warehouse|godown|storage/i, LuWarehouse],
  [/template|mapping|column|document|note|remarks/i, LuFileText],
  [/setting|configuration/i, LuSettings],
  [/method|mode|card/i, LuCreditCard],
  [/cash|cheque|check/i, LuBanknote],
  [/company|mill|organization/i, LuBuilding2],
];

const TITLE_ICONS = [
  [/warehouse|godown/i, LuWarehouse],
  [/stock|inventory/i, LuBoxes],
  [/product|variety/i, LuPackage],
  [/batch/i, LuClipboardList],
  [/vendor|supplier|customer|user|transporter|vehicle|party/i, LuUserRound],
  [/bank|account|ledger/i, LuLandmark],
  [/payment|expense|refund|return|receipt|sales/i, LuBadgeIndianRupee],
  [/import|upload|mapping|template|row|column|voucher|note|bill|invoice/i, LuFileText],
  [/setting|rule|policy|threshold|approval|permission/i, LuSettings],
  [/period|date|year/i, LuCalendarDays],
  [/opening balance|balance/i, LuBanknote],
];

export function getFieldIcon(label) {
  if (typeof label !== 'string') return null;
  return FIELD_ICONS.find(([pattern]) => pattern.test(label))?.[1] || LuFileText;
}

export function getFieldPlaceholder(label, type = 'text') {
  if (typeof label !== 'string' || ['date', 'checkbox', 'radio', 'file', 'hidden'].includes(type)) return undefined;
  const cleanLabel = label.replace(/\s*\([^)]*\)/g, '').replace(/\s*\/\s*.*/, '').replace(/[#:?]/g, '').trim().toLowerCase();
  if (!cleanLabel) return undefined;
  if (/password/i.test(label)) return `Enter ${cleanLabel}`;
  if (type === 'number') return `Enter ${cleanLabel}`;
  if (/email/i.test(label)) return 'name@example.com';
  if (/phone|mobile/i.test(label)) return 'Enter phone number';
  if (/address|location|mandi/i.test(label)) return 'Enter address or location';
  if (/name|person|vendor|supplier|customer|payee/i.test(label)) return `Enter ${cleanLabel}`;
  if (/code|gstin|pan|ifsc|sku|vehicle/i.test(label)) return `Enter ${cleanLabel}`;
  return `Enter ${cleanLabel}`;
}

export function getTitleIcon(title) {
  if (typeof title !== 'string') return null;
  return TITLE_ICONS.find(([pattern]) => pattern.test(title))?.[1] || LuFileText;
}
