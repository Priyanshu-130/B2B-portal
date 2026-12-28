import PDFDocument from 'pdfkit';

export interface InvoicePdfData {
  invoiceNumber: string;
  financialYear: string;
  issuedAt: string;
  dueDate: string | null;
  placeOfSupply: string;
  isInterstate: boolean;
  paymentStatus: string;
  sellerName: string;
  sellerGstin: string | null;
  sellerAddress: string | null;
  buyerName: string;
  buyerGstin: string | null;
  buyerAddress: string | null;
  subtotal: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  taxTotal: number;
  grandTotal: number;
  paidAmount: number;
  items: Array<{
    sku: string;
    description: string;
    hsnCode: string | null;
    quantity: number;
    unitPrice: number;
    taxableValue: number;
    cgstRate: number;
    cgstAmount: number;
    sgstRate: number;
    sgstAmount: number;
    igstRate: number;
    igstAmount: number;
    lineTotal: number;
  }>;
}

function money(n: number): string {
  return `INR ${n.toFixed(2)}`;
}

export function generateInvoicePdfBuffer(data: InvoicePdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 45 });
    const chunks: Buffer[] = [];

    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header
    doc.fontSize(18).font('Helvetica-Bold').text('TAX INVOICE (GST)', { align: 'center' });
    doc.moveDown(0.5);

    doc.fontSize(10).font('Helvetica');
    const topY = doc.y;

    // Seller Block
    doc.font('Helvetica-Bold').text(data.sellerName, 45, topY);
    doc.font('Helvetica');
    if (data.sellerGstin) doc.text(`GSTIN: ${data.sellerGstin}`);
    if (data.sellerAddress) doc.text(data.sellerAddress, { width: 240 });

    // Invoice Meta Block
    doc.font('Helvetica-Bold').text(`Invoice #: ${data.invoiceNumber}`, 330, topY);
    doc.font('Helvetica');
    doc.text(`Financial Year: ${data.financialYear}`, 330);
    doc.text(`Issued Date: ${new Date(data.issuedAt).toISOString().slice(0, 10)}`, 330);
    if (data.dueDate) doc.text(`Due Date: ${data.dueDate}`, 330);
    doc.text(`Place of Supply (State): ${data.placeOfSupply}`, 330);
    doc.text(`Payment Status: ${data.paymentStatus}`, 330);

    doc.moveDown(1.2);
    doc.moveTo(45, doc.y).lineTo(550, doc.y).stroke('#CBD5E1');
    doc.moveDown(0.6);

    // Buyer Block
    doc.font('Helvetica-Bold').text('Bill To:', 45);
    doc.font('Helvetica').text(data.buyerName);
    if (data.buyerGstin) doc.text(`Buyer GSTIN: ${data.buyerGstin}`);
    if (data.buyerAddress) doc.text(data.buyerAddress);

    doc.moveDown(1);

    // Line items table header
    const tableY = doc.y;
    doc.font('Helvetica-Bold').fontSize(9);
    doc.text('SKU / Item', 45, tableY, { width: 170 });
    doc.text('HSN', 220, tableY, { width: 55 });
    doc.text('Qty', 278, tableY, { width: 35, align: 'right' });
    doc.text('Rate', 318, tableY, { width: 65, align: 'right' });
    doc.text('Taxable', 388, tableY, { width: 70, align: 'right' });
    doc.text('Total', 465, tableY, { width: 85, align: 'right' });

    doc.moveTo(45, tableY + 14).lineTo(550, tableY + 14).stroke('#94A3B8');
    doc.y = tableY + 20;

    doc.font('Helvetica').fontSize(9);
    for (const item of data.items) {
      const rowY = doc.y;
      doc.text(`${item.description} (${item.sku})`, 45, rowY, { width: 170 });
      doc.text(item.hsnCode || '-', 220, rowY, { width: 55 });
      doc.text(String(item.quantity), 278, rowY, { width: 35, align: 'right' });
      doc.text(item.unitPrice.toFixed(2), 318, rowY, { width: 65, align: 'right' });
      doc.text(item.taxableValue.toFixed(2), 388, rowY, { width: 70, align: 'right' });
      doc.text(item.lineTotal.toFixed(2), 465, rowY, { width: 85, align: 'right' });
      doc.moveDown(0.7);
    }

    doc.moveDown(0.5);
    doc.moveTo(45, doc.y).lineTo(550, doc.y).stroke('#CBD5E1');
    doc.moveDown(0.8);

    // Totals & GST Summary
    const summaryX = 330;
    doc.fontSize(10).font('Helvetica');
    doc.text(`Taxable Subtotal: ${money(data.subtotal)}`, summaryX, doc.y, { align: 'right', width: 220 });
    if (data.isInterstate) {
      doc.text(`IGST: ${money(data.igstTotal)}`, summaryX, doc.y, { align: 'right', width: 220 });
    } else {
      doc.text(`CGST: ${money(data.cgstTotal)}`, summaryX, doc.y, { align: 'right', width: 220 });
      doc.text(`SGST: ${money(data.sgstTotal)}`, summaryX, doc.y, { align: 'right', width: 220 });
    }
    doc.font('Helvetica-Bold');
    doc.text(`Grand Total: ${money(data.grandTotal)}`, summaryX, doc.y + 4, { align: 'right', width: 220 });
    doc.font('Helvetica');
    doc.text(`Paid Amount: ${money(data.paidAmount)}`, summaryX, doc.y + 4, { align: 'right', width: 220 });
    const balanceDue = Math.max(0, data.grandTotal - data.paidAmount);
    doc.font('Helvetica-Bold').text(`Balance Due: ${money(balanceDue)}`, summaryX, doc.y + 4, {
      align: 'right',
      width: 220,
    });

    doc.moveDown(2);
    doc
      .fontSize(8)
      .font('Helvetica')
      .fillColor('#64748B')
      .text('This is a computer-generated GST Tax Invoice. No signature is required.', 45, doc.y, {
        align: 'center',
      });

    doc.end();
  });
}
