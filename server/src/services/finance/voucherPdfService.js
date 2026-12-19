const crypto = require('crypto');
const PDFDocument = require('pdfkit');
const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { formatCalendarDate } = require('../../utils/dates');
const { formatMoney } = require('../../utils/money');
const { amountInWordsIndia } = require('../sales/gstCalculator');
const { getCompanyProfile } = require('./financeSettingsService');
const { getStorageDriver } = require('../../lib/storage/storageFactory');

function formatMoneyINR(val) {
  const num = formatMoney(val || 0);
  const [intPart, decPart] = num.split('.');
  const neg = intPart.startsWith('-');
  const digits = neg ? intPart.slice(1) : intPart;
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3);
  const formattedInt = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${lastThree}` : lastThree;
  return `${neg ? '-' : ''}Rs. ${formattedInt}.${decPart}`;
}

async function renderVoucherPdfBuffer({
  title,
  voucherNumber,
  voucherDate,
  partyLabel,
  partyName,
  amount,
  paymentMode,
  bankLabel,
  utr,
  rrn,
  transactionId,
  instrumentNumber,
  allocations = [],
  balanceAfter = null,
  remarks = null,
  attachmentCount = 0,
  watermarkText = null,
  companyProfile = null,
}) {
  const profile = companyProfile || (await getCompanyProfile());

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const margin = doc.page.margins.left;
    const width = doc.page.width - margin * 2;

    if (watermarkText) {
      doc.save();
      doc.fillColor('#E5E7EB').fontSize(60).font('Helvetica-Bold');
      doc.rotate(-35, { origin: [doc.page.width / 2, doc.page.height / 2] });
      doc.text(watermarkText, doc.page.width / 2 - 140, doc.page.height / 2 - 30, { align: 'center', width: 280 });
      doc.restore();
    }

    // Company Header
    doc.fillColor('#111827').font('Helvetica-Bold').fontSize(15).text(profile.companyName || 'Mill ERP', margin, margin);
    doc.font('Helvetica').fontSize(8.5).fillColor('#374151');
    if (profile.legalName) doc.text(profile.legalName);
    if (profile.address) doc.text(profile.address, { width: width * 0.65 });
    if (profile.gstin) doc.text(`GSTIN: ${profile.gstin}`);

    // Voucher Title Box
    doc.font('Helvetica-Bold').fontSize(13).fillColor('#111827').text(title, margin, margin, { align: 'right', width });
    doc.font('Helvetica').fontSize(9).fillColor('#374151');
    doc.text(`Voucher No: ${voucherNumber || 'DRAFT'}`, margin, margin + 20, { align: 'right', width });
    doc.text(`Date: ${voucherDate ? formatCalendarDate(voucherDate) : '-'}`, margin, margin + 33, { align: 'right', width });

    doc.moveTo(margin, margin + 62).lineTo(margin + width, margin + 62).strokeColor('#D1D5DB').stroke();
    doc.y = margin + 74;

    // Party & Amount Summary
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#111827').text(`${partyLabel}: `, margin, doc.y, { continued: true });
    doc.font('Helvetica').text(partyName || '-');
    doc.moveDown(0.5);

    doc.font('Helvetica-Bold').fontSize(11).fillColor('#111827').text(`Amount: ${formatMoneyINR(amount)}`);
    doc.font('Helvetica-Oblique').fontSize(9).fillColor('#374151').text(`In Words: ${amountInWordsIndia(amount)}`);
    doc.moveDown(0.6);

    // Payment Mode & References
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#111827').text('Payment Details');
    doc.font('Helvetica').fontSize(9).fillColor('#374151');
    doc.text(`Mode: ${paymentMode || '-'}`);
    if (bankLabel) doc.text(`Bank Account: ${bankLabel}`);
    const refs = [
      utr ? `UTR: ${utr}` : null,
      rrn ? `RRN: ${rrn}` : null,
      transactionId ? `Txn ID: ${transactionId}` : null,
      instrumentNumber ? `Instrument No: ${instrumentNumber}` : null,
    ].filter(Boolean);
    if (refs.length > 0) doc.text(`References: ${refs.join('  |  ')}`);
    doc.moveDown(0.6);

    // Allocations Table
    if (allocations.length > 0) {
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#111827').text('Allocations');
      doc.moveDown(0.2);
      const startY = doc.y;
      doc.fontSize(8.5).text('Reference', margin, startY);
      doc.text('Amount', margin + width - 120, startY, { width: 120, align: 'right' });
      doc.moveTo(margin, startY + 12).lineTo(margin + width, startY + 12).strokeColor('#E5E7EB').stroke();
      doc.y = startY + 16;
      doc.font('Helvetica').fontSize(8.5);
      for (const a of allocations) {
        const y = doc.y;
        doc.text(a.label || a.targetId || '-', margin, y);
        doc.text(formatMoneyINR(a.amount), margin + width - 120, y, { width: 120, align: 'right' });
        doc.moveDown(0.4);
      }
      doc.moveDown(0.4);
    }

    if (balanceAfter !== null && balanceAfter !== undefined) {
      doc.font('Helvetica').fontSize(9).fillColor('#374151').text(`Unallocated Balance: ${formatMoneyINR(balanceAfter)}`);
    }
    if (remarks) {
      doc.font('Helvetica').fontSize(9).fillColor('#374151').text(`Remarks: ${remarks}`);
    }
    doc.moveDown(0.4);
    doc.font('Helvetica').fontSize(8.5).fillColor('#6B7280').text(`Supporting attachments: ${attachmentCount}`);

    // Signature lines
    const sigY = Math.max(doc.y + 40, doc.page.height - 100);
    doc.moveTo(margin, sigY).lineTo(margin + 150, sigY).strokeColor('#9CA3AF').stroke();
    doc.moveTo(margin + width - 150, sigY).lineTo(margin + width, sigY).strokeColor('#9CA3AF').stroke();
    doc.font('Helvetica').fontSize(8.5).fillColor('#374151');
    doc.text('Prepared By', margin, sigY + 6, { width: 150, align: 'center' });
    doc.text(profile.signatureName || 'Authorised Signatory', margin + width - 150, sigY + 6, { width: 150, align: 'center' });

    doc.end();
  });
}

async function storeImmutableVoucherAttachment({ ownerType, ownerId, kind, documentType, fileName, buffer, actorUserId }) {
  const driver = getStorageDriver();
  const stored = await driver.saveBuffer({
    buffer,
    originalName: fileName,
    mimeType: 'application/pdf',
  });
  const checksum = crypto.createHash('sha256').update(buffer).digest('hex');

  return prisma.attachment.create({
    data: {
      ownerType,
      ownerId,
      kind,
      documentType,
      originalName: fileName,
      storedKey: stored.storedKey || stored.key,
      url: stored.url || null,
      mimeType: 'application/pdf',
      sizeBytes: buffer.length,
      checksum,
      uploadedById: actorUserId || null,
    },
  });
}

async function getStoredAttachmentBuffer(ownerType, ownerId, kind) {
  const existing = await prisma.attachment.findFirst({
    where: { ownerType, ownerId, kind, deletedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  if (!existing) return null;
  try {
    const driver = getStorageDriver();
    const buffer = await driver.readBuffer(existing.storedKey);
    return { attachment: existing, buffer };
  } catch {
    return null;
  }
}

async function getReceiptVoucherPdf(receiptId, { actorUserId } = {}) {
  const receipt = await prisma.receipt.findUnique({
    where: { id: receiptId },
    include: {
      customer: { select: { name: true, code: true } },
      companyBankAccount: { select: { label: true, bankName: true, accountLast4: true } },
    },
  });
  if (!receipt) throw new AppError('NOT_FOUND', 'Receipt not found');

  const isDraft = ['DRAFT', 'PENDING_APPROVAL', 'REJECTED'].includes(receipt.status);
  const isCancelled = receipt.status === 'CANCELLED';
  const fileName = `${(receipt.receiptNumber || `receipt-${receipt.id.slice(0, 8)}`).replace(/[^a-zA-Z0-9_-]/g, '_')}${isCancelled ? '-CANCELLED' : ''}.pdf`;

  if (!isDraft) {
    const storedKind = isCancelled ? 'receipt_voucher_cancelled' : 'receipt_voucher';
    const cached = await getStoredAttachmentBuffer('RECEIPT', receipt.id, storedKind);
    if (cached) {
      return { fileName: cached.attachment.originalName, buffer: cached.buffer, cached: true, attachmentId: cached.attachment.id };
    }
  }

  const [allocations, attachmentCount] = await Promise.all([
    prisma.settlement.findMany({
      where: { sourceType: 'RECEIPT', sourceId: receipt.id, status: 'ACTIVE' },
      select: { targetId: true, amount: true },
    }),
    prisma.attachment.count({
      where: { ownerType: 'RECEIPT', ownerId: receipt.id, deletedAt: null, kind: { notIn: ['receipt_voucher', 'receipt_voucher_cancelled'] } },
    }),
  ]);

  const bankLabel = receipt.companyBankAccount
    ? `${receipt.companyBankAccount.label || receipt.companyBankAccount.bankName} (..${receipt.companyBankAccount.accountLast4 || ''})`
    : null;

  const buffer = await renderVoucherPdfBuffer({
    title: 'RECEIPT VOUCHER',
    voucherNumber: receipt.receiptNumber,
    voucherDate: receipt.receiptDate,
    partyLabel: 'Received From',
    partyName: receipt.customer?.name || '-',
    amount: receipt.receivedAmount,
    paymentMode: receipt.paymentMode,
    bankLabel,
    utr: receipt.utr,
    rrn: receipt.rrn,
    transactionId: receipt.transactionId,
    instrumentNumber: receipt.instrumentNumber,
    allocations: allocations.map((a) => ({ label: `Invoice ${a.targetId.slice(0, 8)}`, amount: a.amount })),
    balanceAfter: receipt.unallocatedAmount,
    remarks: receipt.remarks,
    attachmentCount,
    watermarkText: isCancelled ? 'CANCELLED' : isDraft ? 'DRAFT' : null,
  });

  if (!isDraft) {
    const storedKind = isCancelled ? 'receipt_voucher_cancelled' : 'receipt_voucher';
    const saved = await storeImmutableVoucherAttachment({
      ownerType: 'RECEIPT',
      ownerId: receipt.id,
      kind: storedKind,
      documentType: 'RECEIPT_VOUCHER',
      fileName,
      buffer,
      actorUserId,
    });
    return { fileName, buffer, cached: false, attachmentId: saved.id };
  }

  return { fileName, buffer, cached: false, attachmentId: null };
}

async function getPaymentVoucherPdf(paymentId, { actorUserId } = {}) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: {
      party: { select: { name: true, code: true } },
      companyBankAccount: { select: { label: true, bankName: true, accountLast4: true } },
    },
  });
  if (!payment) throw new AppError('NOT_FOUND', 'Payment not found');

  const isDraft = ['DRAFT', 'PENDING_APPROVAL', 'REJECTED'].includes(payment.status);
  const isCancelled = payment.status === 'CANCELLED';
  const fileName = `${(payment.paymentNumber || `payment-${payment.id.slice(0, 8)}`).replace(/[^a-zA-Z0-9_-]/g, '_')}${isCancelled ? '-CANCELLED' : ''}.pdf`;

  if (!isDraft) {
    const storedKind = isCancelled ? 'payment_voucher_cancelled' : 'payment_voucher';
    const cached = await getStoredAttachmentBuffer('PAYMENT', payment.id, storedKind);
    if (cached) {
      return { fileName: cached.attachment.originalName, buffer: cached.buffer, cached: true, attachmentId: cached.attachment.id };
    }
  }

  const [allocations, attachmentCount] = await Promise.all([
    prisma.settlement.findMany({
      where: { sourceType: 'PAYMENT', sourceId: payment.id, status: 'ACTIVE' },
      select: { targetId: true, amount: true },
    }),
    prisma.attachment.count({
      where: { ownerType: 'PAYMENT', ownerId: payment.id, deletedAt: null, kind: { notIn: ['payment_voucher', 'payment_voucher_cancelled'] } },
    }),
  ]);

  const bankLabel = payment.companyBankAccount
    ? `${payment.companyBankAccount.label || payment.companyBankAccount.bankName} (..${payment.companyBankAccount.accountLast4 || ''})`
    : null;

  const buffer = await renderVoucherPdfBuffer({
    title: payment.payeeType === 'CUSTOMER' ? 'REFUND VOUCHER' : 'PAYMENT VOUCHER',
    voucherNumber: payment.paymentNumber,
    voucherDate: payment.paymentDate,
    partyLabel: 'Paid To',
    partyName: payment.party?.name || '-',
    amount: payment.amount,
    paymentMode: payment.paymentMode,
    bankLabel,
    utr: payment.utr,
    rrn: payment.rrn,
    transactionId: payment.transactionId,
    instrumentNumber: payment.instrumentNumber,
    allocations: allocations.map((a) => ({ label: `Purchase ${a.targetId.slice(0, 8)}`, amount: a.amount })),
    balanceAfter: payment.unallocatedAmount,
    remarks: payment.remarks,
    attachmentCount,
    watermarkText: isCancelled ? 'CANCELLED' : isDraft ? 'DRAFT' : null,
  });

  if (!isDraft) {
    const storedKind = isCancelled ? 'payment_voucher_cancelled' : 'payment_voucher';
    const saved = await storeImmutableVoucherAttachment({
      ownerType: 'PAYMENT',
      ownerId: payment.id,
      kind: storedKind,
      documentType: 'PAYMENT_VOUCHER',
      fileName,
      buffer,
      actorUserId,
    });
    return { fileName, buffer, cached: false, attachmentId: saved.id };
  }

  return { fileName, buffer, cached: false, attachmentId: null };
}

module.exports = {
  formatMoneyINR,
  renderVoucherPdfBuffer,
  getReceiptVoucherPdf,
  getPaymentVoucherPdf,
};
