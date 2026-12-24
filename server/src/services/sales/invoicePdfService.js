const PDFDocument = require('pdfkit');
const { formatCalendarDate } = require('../../utils/dates');
const { formatMoney } = require('../../utils/money');
const { GST_STATES } = require('../../utils/gstStates');
const { amountInWordsIndia } = require('./gstCalculator');
const { getCompanyProfile } = require('../finance/financeSettingsService');
const { getStorageDriver } = require('../../lib/storage/storageFactory');
const { prisma } = require('../../lib/prisma');

function formatMoneyINR(val) {
  const num = formatMoney(val || 0);
  const [intPart, decPart] = num.split('.');
  const lastThree = intPart.slice(-3);
  const rest = intPart.slice(0, -3);
  const formattedInt = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${lastThree}` : lastThree;
  return `Rs. ${formattedInt}.${decPart}`;
}

function stateLabel(code) {
  if (!code) return '-';
  const info = GST_STATES[String(code).padStart(2, '0')];
  return info ? `${info.name.replace(/\b\w/g, (c) => c.toUpperCase())} (${code})` : code;
}

/**
 * Generates an A4 or A5 Tax Invoice / Bill of Supply PDF buffer using pdfkit.
 * Layout is intentionally isolated in this module for easy visual adjustments.
 */
async function generateInvoicePdfBuffer(invoice, { pageSize = 'A4', watermarkDraft = false, companyProfile = null } = {}) {
  const profile = companyProfile || (await getCompanyProfile());
  const normalizedSize = String(pageSize || 'A4').toUpperCase() === 'A5' ? 'A5' : 'A4';
  const isCompact = normalizedSize === 'A5';

  let logoBuffer = null;
  if (profile.logoStorageKey) {
    try {
      const driver = getStorageDriver();
      logoBuffer = await driver.readBuffer(profile.logoStorageKey);
    } catch {
      logoBuffer = null;
    }
  }

  // Group tax breakdown by GST rate for GST summary box
  const taxBuckets = new Map();
  for (const line of invoice.lines || []) {
    const rateKey = String(line.gstRate || '0.00');
    const prev = taxBuckets.get(rateKey) || { taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    taxBuckets.set(rateKey, {
      taxable: prev.taxable + Number(line.taxableAmount || 0),
      cgst: prev.cgst + Number(line.cgstAmount || 0),
      sgst: prev.sgst + Number(line.sgstAmount || 0),
      igst: prev.igst + Number(line.igstAmount || 0),
    });
  }

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: normalizedSize,
      margin: isCompact ? 24 : 36,
      bufferPages: true,
    });

    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const margin = doc.page.margins.left;
    const width = doc.page.width - margin * 2;
    const docTitleText = invoice.documentTitle === 'BILL_OF_SUPPLY' ? 'BILL OF SUPPLY' : 'TAX INVOICE';
    const baseFont = isCompact ? 8 : 9.5;
    const smallFont = isCompact ? 7 : 8;

    // Optional DRAFT watermark on unapproved previews
    if (watermarkDraft) {
      doc.save();
      doc.fillColor('#E5E7EB').fontSize(isCompact ? 42 : 64).font('Helvetica-Bold');
      doc.rotate(-35, { origin: [doc.page.width / 2, doc.page.height / 2] });
      doc.text('DRAFT', doc.page.width / 2 - 110, doc.page.height / 2 - 30, { align: 'center', width: 220 });
      doc.restore();
    }

    // Header
    const headerTop = doc.y;
    let textX = margin;
    if (logoBuffer) {
      try {
        doc.image(logoBuffer, margin, headerTop, { width: isCompact ? 42 : 56 });
        textX = margin + (isCompact ? 50 : 66);
      } catch {
        textX = margin;
      }
    }

    doc.fillColor('#111827').font('Helvetica-Bold').fontSize(isCompact ? 12 : 15);
    doc.text(profile.companyName || 'Mill ERP', textX, headerTop, { width: width - (textX - margin) - 140 });
    doc.font('Helvetica').fontSize(smallFont).fillColor('#374151');
    if (profile.legalName) doc.text(profile.legalName, textX);
    if (profile.address) doc.text(profile.address, textX, doc.y, { width: width - (textX - margin) - 140 });
    doc.text(
      `GSTIN: ${profile.gstin || '-'}   |   State: ${stateLabel(profile.stateCode)}   |   Ph: ${profile.phone || '-'}`,
      textX
    );

    // Top-right title & voucher metadata box
    doc.font('Helvetica-Bold').fontSize(isCompact ? 11 : 13).fillColor('#111827');
    doc.text(docTitleText, margin + width - 150, headerTop, { width: 150, align: 'right' });
    doc.font('Helvetica').fontSize(smallFont).fillColor('#374151');
    doc.text(`Invoice #: ${invoice.invoiceNumber || `DRAFT-${invoice.id.slice(0, 8)}`}`, margin + width - 170, headerTop + 18, { width: 170, align: 'right' });
    doc.text(`Date: ${formatCalendarDate(invoice.invoiceDate)}`, margin + width - 170, doc.y, { width: 170, align: 'right' });
    doc.text(`Due Date: ${formatCalendarDate(invoice.dueDate)}`, margin + width - 170, doc.y, { width: 170, align: 'right' });
    if (invoice.vehicleNumber) {
      doc.text(`Vehicle: ${invoice.vehicleNumber}`, margin + width - 170, doc.y, { width: 170, align: 'right' });
    }

    doc.moveDown(1.2);
    const dividerY = Math.max(doc.y, headerTop + (isCompact ? 56 : 70));
    doc.moveTo(margin, dividerY).lineTo(margin + width, dividerY).strokeColor('#D1D5DB').stroke();
    doc.y = dividerY + 8;

    // Billing & Shipping blocks
    const colW = (width - 12) / 2;
    const addrY = doc.y;
    doc.font('Helvetica-Bold').fontSize(baseFont).fillColor('#111827').text('Bill To:', margin, addrY, { width: colW });
    doc.font('Helvetica').fontSize(smallFont).fillColor('#374151');
    doc.text(invoice.customer?.name || '-', margin, doc.y, { width: colW });
    doc.text(invoice.billingAddress || '-', margin, doc.y, { width: colW });
    doc.text(`GSTIN: ${invoice.customerGstin || 'Unregistered'}`, margin, doc.y, { width: colW });
    doc.text(`Place of Supply: ${stateLabel(invoice.placeOfSupplyState)} (${invoice.supplyType})`, margin, doc.y, { width: colW });
    const leftEnd = doc.y;

    doc.font('Helvetica-Bold').fontSize(baseFont).fillColor('#111827').text('Ship To:', margin + colW + 12, addrY, { width: colW });
    doc.font('Helvetica').fontSize(smallFont).fillColor('#374151');
    doc.text(invoice.shippingAddress || invoice.billingAddress || '-', margin + colW + 12, doc.y, { width: colW });
    doc.text(`Payment Status: ${invoice.paymentStatus || 'UNPAID'}`, margin + colW + 12, doc.y + 4, { width: colW });
    const rightEnd = doc.y;

    doc.y = Math.max(leftEnd, rightEnd) + 10;

    // Line items table
    const cols = isCompact
      ? [
          { label: '#', w: 18, align: 'left' },
          { label: 'Item / HSN', w: width - 250, align: 'left' },
          { label: 'Qty', w: 46, align: 'right' },
          { label: 'Rate', w: 50, align: 'right' },
          { label: 'Disc', w: 38, align: 'right' },
          { label: 'Tax%', w: 32, align: 'right' },
          { label: 'Total', w: 66, align: 'right' },
        ]
      : [
          { label: '#', w: 22, align: 'left' },
          { label: 'Item Description & HSN', w: width - 332, align: 'left' },
          { label: 'Qty / Unit', w: 66, align: 'right' },
          { label: 'Rate', w: 62, align: 'right' },
          { label: 'Disc', w: 50, align: 'right' },
          { label: 'Taxable', w: 62, align: 'right' },
          { label: 'GST%', w: 36, align: 'right' },
          { label: 'Line Total', w: 70, align: 'right' },
        ];

    function drawTableRow(cells, y, { header = false } = {}) {
      if (header) {
        doc.rect(margin, y, width, 18).fill('#F3F4F6');
        doc.fillColor('#111827').font('Helvetica-Bold').fontSize(smallFont);
      } else {
        doc.fillColor('#1F2937').font('Helvetica').fontSize(smallFont);
      }
      let cx = margin + 4;
      cells.forEach((txt, i) => {
        const w = cols[i].w - 6;
        doc.text(String(txt ?? ''), cx, y + 4, { width: w, align: cols[i].align });
        cx += cols[i].w;
      });
      const nextY = y + 18;
      doc.moveTo(margin, nextY).lineTo(margin + width, nextY).strokeColor('#E5E7EB').stroke();
      return nextY;
    }

    let ty = drawTableRow(cols.map((c) => c.label), doc.y, { header: true });
    for (const line of invoice.lines || []) {
      const desc = `${line.productName || line.product?.name || ''}${line.hsnCode ? ` (HSN ${line.hsnCode})` : ''}`;
      const cells = isCompact
        ? [
            line.lineNo,
            desc,
            `${line.quantity} ${line.unit}`,
            formatMoney(line.rate),
            formatMoney(line.discountAmount),
            `${line.gstRate}%`,
            formatMoney(line.lineTotal),
          ]
        : [
            line.lineNo,
            desc,
            `${line.quantity} ${line.unit}`,
            formatMoney(line.rate),
            formatMoney(line.discountAmount),
            formatMoney(line.taxableAmount),
            `${line.gstRate}%`,
            formatMoney(line.lineTotal),
          ];
      ty = drawTableRow(cells, ty);
    }

    doc.y = ty + 8;

    // Totals + Tax Summary side by side
    const blockY = doc.y;
    const summaryW = width * 0.52;
    doc.font('Helvetica-Bold').fontSize(smallFont).fillColor('#111827').text('Tax Summary by Rate', margin, blockY);
    doc.font('Helvetica').fontSize(smallFont).fillColor('#374151');
    let sy = doc.y + 3;
    for (const [rate, b] of taxBuckets.entries()) {
      doc.text(
        `GST ${rate}%: Taxable ${formatMoneyINR(b.taxable)} | CGST ${formatMoney(b.cgst)} | SGST ${formatMoney(b.sgst)} | IGST ${formatMoney(b.igst)}`,
        margin,
        sy,
        { width: summaryW }
      );
      sy += 12;
    }

    doc.moveDown(0.5);
    doc.font('Helvetica-Bold').fontSize(smallFont).fillColor('#111827').text('Amount in Words:', margin, Math.max(doc.y, sy + 6), { width: summaryW });
    doc.font('Helvetica').fontSize(smallFont).fillColor('#374151').text(amountInWordsIndia(invoice.grandTotal), margin, doc.y, { width: summaryW });

    const leftFooterY = doc.y;

    // Right financial totals box
    const totalsX = margin + summaryW + 16;
    const totalsW = width - summaryW - 16;
    let fy = blockY;
    const juteBoriVal = Number(invoice.juteBoriCharges || 0);
    const totalRows = [
      ['Taxable Value', formatMoneyINR(invoice.taxableTotal)],
      ['CGST Output', formatMoneyINR(invoice.cgstTotal)],
      ['SGST Output', formatMoneyINR(invoice.sgstTotal)],
      ['IGST Output', formatMoneyINR(invoice.igstTotal)],
      ...(juteBoriVal > 0 ? [['Jute / Bori Charge', formatMoneyINR(juteBoriVal)]] : []),
      ['Charges (Transport/Loading/Other)', formatMoneyINR(juteBoriVal > 0 ? Number(invoice.chargesTotal || 0) - juteBoriVal : invoice.chargesTotal)],
      ['Round Off', invoice.roundOff || '0.00'],
      ['Grand Total', formatMoneyINR(invoice.grandTotal)],
      ['Payments Received', formatMoneyINR(invoice.receivedAmount || 0)],
      ['Balance Due', formatMoneyINR(invoice.balanceAmount ?? invoice.grandTotal)],
    ];
    for (const [label, val] of totalRows) {
      const bold = label === 'Grand Total' || label === 'Balance Due';
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(smallFont).fillColor('#111827');
      doc.text(label, totalsX, fy, { width: totalsW * 0.62, align: 'left' });
      doc.text(val, totalsX + totalsW * 0.62, fy, { width: totalsW * 0.38, align: 'right' });
      fy += 13;
    }

    doc.y = Math.max(leftFooterY, fy) + 12;
    doc.moveTo(margin, doc.y).lineTo(margin + width, doc.y).strokeColor('#D1D5DB').stroke();
    doc.y += 8;

    // Bank Details, Terms & Authorised Signatory
    const botY = doc.y;
    doc.font('Helvetica-Bold').fontSize(smallFont).fillColor('#111827').text('Company Bank Details', margin, botY, { width: colW });
    doc.font('Helvetica').fontSize(smallFont).fillColor('#374151');
    if (profile.defaultBankAccount) {
      doc.text(`${profile.defaultBankAccount.bankName} (${profile.defaultBankAccount.branch || 'Main'})`, margin, doc.y, { width: colW });
      doc.text(`A/C: ****${profile.defaultBankAccount.accountLast4}  |  IFSC: ${profile.defaultBankAccount.ifsc}`, margin, doc.y, { width: colW });
      if (profile.defaultBankAccount.upiId) doc.text(`UPI: ${profile.defaultBankAccount.upiId}`, margin, doc.y, { width: colW });
    } else {
      doc.text('Bank account details as per mill records', margin, doc.y, { width: colW });
    }
    if (profile.termsAndConditions) {
      doc.moveDown(0.5);
      doc.font('Helvetica-Bold').fontSize(smallFont).text('Terms & Conditions:', margin, doc.y, { width: colW });
      doc.font('Helvetica').fontSize(smallFont).text(profile.termsAndConditions, margin, doc.y, { width: colW });
    }

    doc.font('Helvetica-Bold').fontSize(smallFont).fillColor('#111827')
      .text(`For ${profile.companyName || 'Mill ERP'}`, margin + colW + 12, botY, { width: colW, align: 'right' });
    doc.font('Helvetica').fontSize(smallFont).fillColor('#374151')
      .text(profile.signatureName || 'Authorised Signatory', margin + colW + 12, botY + 38, { width: colW, align: 'right' });

    doc.end();
  });
}

async function generateInvoicePdfWithPrisma(invoice, options = {}) {
  const client = options.tx || prisma;
  let profile = await getCompanyProfile(options.tx || null);
  if (!profile.defaultBankAccount) {
    const bank = await client.companyBankAccount.findFirst({ where: { isActive: true }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] });
    if (bank) profile = { ...profile, defaultBankAccount: bank };
  }
  return generateInvoicePdfBuffer(invoice, { ...options, companyProfile: profile });
}

module.exports = {
  generateInvoicePdfBuffer,
  generateInvoicePdfWithPrisma,
};
