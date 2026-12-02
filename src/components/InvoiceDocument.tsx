import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

/**
 * InvoiceDocument — the Wonderlands invoice, rendered exactly as the app
 * renders it on InvoiceDetailPage (the page whose DOM is printed to PDF).
 * Filing 31 extracts that view markup into one shared component so the
 * Invoice Builder can preview a from-zero invoice in the app's own format
 * while it is being built. The saved invoice still opens on
 * InvoiceDetailPage, which renders the same format from the same record.
 *
 * FROM block carries the founder correction of 2026-12-02:
 * "Florida Premier Outdoor Entertainment Company"
 * (not "Florida's Premier Pool Installation").
 */

export const INVOICE_FROM_TAGLINE = "Florida Premier Outdoor Entertainment Company";
export const INVOICE_FROM_NAME = "Wonderlands World Experience LLC";
export const INVOICE_FROM_EMAIL = "sales@wonderlandsworld.com";
export const INVOICE_FROM_PHONE = "(239) 257-0637";
export const INVOICE_DEFAULT_NOTES = "Thank you for choosing Wonderlands World Experience LLC!";

export const INVOICE_DEFAULT_PAYMENT_TERMS = `20% due same day of signing the contract . 35% due same day after permits are approved and when the excavator arrives to the house . 40% before concrete machine arrives and same day after excavations are completed . 10% due same day when the last inspection is approved It will be fully explained in the contract.`;

export interface InvoiceDocumentLine {
  description: string;
  quantity?: number | null;
  unit_price?: number | null;
  rate?: number | null;
  total?: number | null;
  amount?: number | null;
  image_url?: string | null;
}

export interface InvoiceDocumentData {
  invoice_number: string;
  customer_name: string;
  customer_email: string;
  customer_phone?: string | null;
  customer_address: string;
  invoice_date: string;
  due_date: string;
  line_items: InvoiceDocumentLine[];
  subtotal: number;
  tax_rate?: number | null;
  tax_amount?: number | null;
  discount_amount?: number | null;
  total_amount: number;
  payment_terms?: string | null;
  payment_status: string;
  notes?: string | null;
  sent_at?: string | null;
}

const getStatusColor = (status: string) => {
  switch (status) {
    case "draft":
      return "bg-gray-100 text-gray-800 border-gray-200";
    case "sent":
      return "bg-blue-100 text-blue-800 border-blue-200";
    case "paid":
      return "bg-green-100 text-green-800 border-green-200";
    case "overdue":
      return "bg-red-100 text-red-800 border-red-200";
    default:
      return "bg-gray-100 text-gray-800 border-gray-200";
  }
};

const lineRate = (item: InvoiceDocumentLine) => item.unit_price || item.rate || item.total || 0;
const lineAmount = (item: InvoiceDocumentLine) =>
  item.total || item.amount || (item.quantity || 1) * (item.unit_price || item.rate || 0);

const InvoiceDocument = ({ invoice }: { invoice: InvoiceDocumentData }) => {
  return (
    <Card className="print:shadow-none" data-invoice-content>
      <CardContent className="p-0">
        {/* Invoice Header - Company Info */}
        <div className="bg-gradient-to-r from-primary to-coral p-8 text-white">
          <div className="flex justify-between items-start">
            <div>
              <img
                loading="lazy"
                decoding="async"
                src="/wonderlands-branding/02222bf9-70e0-46ee-9772-cacbabb3e9c2.webp"
                alt="Wonderlands Logo"
                className="h-16 mb-4 object-contain"
              />
              <h1 className="text-4xl font-bold mb-2">INVOICE</h1>
              <p className="text-xl opacity-90">{invoice.invoice_number}</p>
            </div>
            <div className="text-right">
              <Badge className={getStatusColor(invoice.payment_status) + " text-sm px-3 py-1 mb-2"}>
                {invoice.payment_status.toUpperCase()}
              </Badge>
              <p className="text-sm opacity-90 mt-2">
                Invoice Date: {new Date(invoice.invoice_date).toLocaleDateString()}
              </p>
              <p className="text-sm opacity-90">Due Date: {new Date(invoice.due_date).toLocaleDateString()}</p>
            </div>
          </div>
        </div>

        <div className="p-8">
          {/* Bill To Section */}
          <div className="grid grid-cols-2 gap-8 mb-8">
            <div>
              <h3 className="text-sm font-semibold text-muted-foreground uppercase mb-2">Bill To</h3>
              <p className="font-semibold text-lg">{invoice.customer_name}</p>
              <p className="text-sm text-muted-foreground">{invoice.customer_email}</p>
              {invoice.customer_phone && (
                <p className="text-sm text-muted-foreground">{invoice.customer_phone}</p>
              )}
              <p className="text-sm text-muted-foreground mt-1 whitespace-pre-line">{invoice.customer_address}</p>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-muted-foreground uppercase mb-2">From</h3>
              <p className="font-semibold text-lg">{INVOICE_FROM_NAME} </p>
              <p className="text-sm text-muted-foreground">{INVOICE_FROM_TAGLINE}</p>
              <p className="text-sm text-muted-foreground">{INVOICE_FROM_EMAIL}</p>
              <p className="text-sm text-muted-foreground">{INVOICE_FROM_PHONE}</p>
            </div>
          </div>

          {/* Line Items Table */}
          <div className="mb-8">
            <table className="w-full">
              <thead>
                <tr className="border-b-2 border-primary">
                  <th className="text-left py-3 font-semibold">Description</th>
                  <th className="text-center py-3 font-semibold w-24">Qty</th>
                  <th className="text-right py-3 font-semibold w-32">Rate</th>
                  <th className="text-right py-3 font-semibold w-32">Amount</th>
                </tr>
              </thead>
              <tbody>
                {invoice.line_items?.map((item, index) => (
                  <tr key={index} className="border-b border-gray-200">
                    <td className="py-3">{item.description}</td>
                    <td className="text-center py-3">{item.quantity || 1}</td>
                    <td className="text-right py-3">${lineRate(item).toLocaleString()}</td>
                    <td className="text-right py-3 font-semibold">${lineAmount(item).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Totals */}
          <div className="flex justify-end mb-8">
            <div className="w-80">
              <div className="flex justify-between py-2 border-b">
                <span className="text-muted-foreground">Subtotal</span>
                <span className="font-semibold">${invoice.subtotal.toLocaleString()}</span>
              </div>
              {(invoice.discount_amount || 0) > 0 && (
                <div className="flex justify-between py-2 border-b bg-green-50">
                  <span className="text-green-700 font-semibold">Discount</span>
                  <span className="font-bold text-green-600">
                    -${(invoice.discount_amount || 0).toLocaleString()}
                  </span>
                </div>
              )}
              {(invoice.tax_amount || 0) > 0 && (
                <div className="flex justify-between py-2 border-b">
                  <span className="text-muted-foreground">Tax ({invoice.tax_rate}%)</span>
                  <span className="font-semibold">${(invoice.tax_amount || 0).toLocaleString()}</span>
                </div>
              )}
              <div className="flex justify-between py-3 bg-gradient-to-r from-primary/10 to-coral/10 px-4 rounded-lg mt-2">
                <span className="text-lg font-bold">Total Due</span>
                <span className="text-2xl font-bold text-primary">${invoice.total_amount.toLocaleString()}</span>
              </div>
            </div>
          </div>

          {/* Payment Terms */}
          <div className="mb-8 pb-8 border-b">
            <h3 className="text-sm font-semibold text-muted-foreground uppercase mb-3">Payment Terms</h3>
            <div className="bg-muted/30 p-4 rounded-lg">
              <p className="text-sm whitespace-pre-line">
                {invoice.payment_terms || INVOICE_DEFAULT_PAYMENT_TERMS}
              </p>
            </div>
            {invoice.sent_at && (
              <div className="mt-4">
                <h3 className="text-sm font-semibold text-muted-foreground uppercase mb-2">Sent Date</h3>
                <p className="text-sm">{new Date(invoice.sent_at).toLocaleDateString()}</p>
              </div>
            )}
          </div>

          {/* Notes */}
          {invoice.notes && (
            <div className="mb-6">
              <h3 className="text-sm font-semibold text-muted-foreground uppercase mb-2">Notes</h3>
              <p className="text-sm whitespace-pre-line">{invoice.notes}</p>
            </div>
          )}

          {/* Footer */}
          <div className="text-center pt-6 border-t">
            <p className="text-sm text-muted-foreground">
              Thank you for building your dream patio with Wonderlands World!
            </p>
            <p className="text-xs text-muted-foreground mt-1">Questions? Contact us at sales@wonderlandsworld.com</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};

export default InvoiceDocument;
