import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import {
  ArrowDown,
  ArrowUp,
  FileText,
  ImagePlus,
  Loader2,
  PackagePlus,
  Plus,
  Save,
  ScrollText,
  Search,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import InvoiceDocument, {
  INVOICE_DEFAULT_NOTES,
  type InvoiceDocumentData,
} from "@/components/InvoiceDocument";
import {
  openContractPage,
  readStashedQuoteLines,
  splitEquipFeat,
  stashQuoteLinesForInvoice,
  unionContractLines,
} from "@/lib/contractLink";

/**
 * Invoice Builder (Filing 31) — builds an invoice FROM ZERO in the Command
 * Center, in the app's own invoice format.
 *
 * - Starts blank: no source quote required.
 * - Customer: pick an existing customer (from past invoices / quotes) or
 *   type a new one.
 * - Lines two ways: LOAD ANY PRODUCT from the `products` catalogue (name,
 *   image and price come in) or CREATE FROM ZERO (name, uploaded image,
 *   typed price). Both mix freely; qty/rate editable; lines reorderable.
 * - Save writes a real `invoices` record on the system's own shapes:
 *   number from the generate_invoice_number RPC, pre-generated UUID,
 *   paid_amount 0, status 'draft', payment_status 'unpaid', unsent —
 *   the same insert SurveyQuoteTool / InvoiceGenerator perform. The saved
 *   invoice lists in Invoices and opens on InvoiceDetailPage, whose DOM
 *   is the printed PDF.
 * - Connections (founder, 2026-12-02): a saved invoice generates its
 *   QUOTE (a user_quotations record on the quote system's own shapes,
 *   linked back via invoices.quotation_id, its lines stashed for the
 *   contract union) and its CONTRACT (the system's existing
 *   lib/contractLink handoff to public/contract.html).
 */

interface BuilderLine {
  key: string;
  description: string;
  quantity: number;
  unit_price: number;
  image_url: string | null;
  source: "catalog" | "custom";
  product_id?: string;
}

interface CustomerOption {
  name: string;
  email: string;
  phone: string;
  address: string;
}

interface CatalogProduct {
  id: string;
  name: string;
  price: number;
  image_url: string | null;
  category: string | null;
  brand: string | null;
}

interface SavedInvoice {
  id: string;
  invoice_number: string;
  total_amount: number;
  quotation_id: string | null;
}

const DEFAULT_TERMS_CONDITIONS =
  "Payment is due within 30 days. Late payments may incur additional fees.";

const todayPlus = (days: number) => new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().split("T")[0];

let lineSeq = 0;
const newLine = (partial: Partial<BuilderLine> = {}): BuilderLine => ({
  key: `line-${++lineSeq}`,
  description: "",
  quantity: 1,
  unit_price: 0,
  image_url: null,
  source: "custom",
  ...partial,
});

const AdminInvoiceBuilder = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  // Customer
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [customerSearch, setCustomerSearch] = useState("");
  const [customer, setCustomer] = useState({ name: "", email: "", phone: "", address: "" });

  // Dates & terms
  const [invoiceDate, setInvoiceDate] = useState(todayPlus(0));
  const [dueDate, setDueDate] = useState(todayPlus(15));
  const [paymentTerms, setPaymentTerms] = useState("");
  const [notes, setNotes] = useState(INVOICE_DEFAULT_NOTES);
  const [taxRate, setTaxRate] = useState(0);
  const [discountAmount, setDiscountAmount] = useState(0);

  // Lines
  const [lines, setLines] = useState<BuilderLine[]>([]);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});

  // Catalog picker
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);

  // Save / connections
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<SavedInvoice | null>(null);
  const [generatingQuote, setGeneratingQuote] = useState(false);
  const [expectedNumber, setExpectedNumber] = useState<string | null>(null);

  /* ---------- loads ---------- */

  useEffect(() => {
    (async () => {
      // Existing customers: dedupe past invoice + quote customers by email.
      const byEmail = new Map<string, CustomerOption>();
      const add = (c: CustomerOption) => {
        const key = (c.email || c.name).trim().toLowerCase();
        if (key && !byEmail.has(key)) byEmail.set(key, c);
      };
      const [inv, quo] = await Promise.all([
        supabase.from("invoices").select("customer_name, customer_email, customer_phone, customer_address").order("created_at", { ascending: false }).limit(500),
        supabase.from("user_quotations").select("name, email, phone, address").order("created_at", { ascending: false }).limit(500),
      ]);
      (inv.data || []).forEach((r) =>
        add({ name: r.customer_name || "", email: r.customer_email || "", phone: r.customer_phone || "", address: r.customer_address || "" })
      );
      (quo.data || []).forEach((r) =>
        add({ name: r.name || "", email: r.email || "", phone: r.phone || "", address: r.address || "" })
      );
      setCustomers([...byEmail.values()].sort((a, b) => a.name.localeCompare(b.name)));

      // Expected next number (preview only — the RPC assigns the real one on save).
      const year = new Date().getFullYear();
      const prefix = `INV-${year}-`;
      const { data } = await supabase
        .from("invoices")
        .select("invoice_number")
        .like("invoice_number", `${prefix}%`)
        .order("invoice_number", { ascending: false })
        .limit(1);
      let next = 1;
      if (data && data.length > 0) {
        const n = parseInt(String(data[0].invoice_number).replace(prefix, ""), 10);
        if (!isNaN(n)) next = n + 1;
      }
      setExpectedNumber(`${prefix}${String(next).padStart(5, "0")}`);
    })();
  }, []);

  const loadCatalog = async (term: string) => {
    setCatalogLoading(true);
    try {
      let q = supabase
        .from("products")
        .select("id, name, price, image_url, category, brand")
        .order("name", { ascending: true })
        .limit(60);
      if (term.trim()) q = q.ilike("name", `%${term.trim()}%`);
      const { data, error } = await q;
      if (error) throw error;
      setCatalog((data || []) as CatalogProduct[]);
    } catch (e) {
      console.error("Catalog load failed", e);
      toast({ title: "Error", description: "Failed to load the product catalog", variant: "destructive" });
    } finally {
      setCatalogLoading(false);
    }
  };

  useEffect(() => {
    if (!catalogOpen) return;
    const t = setTimeout(() => loadCatalog(catalogSearch), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogOpen, catalogSearch]);

  /* ---------- totals (same math as InvoiceDetailPage.calculateTotals) ---------- */

  const totals = useMemo(() => {
    const subtotal = lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unit_price) || 0), 0);
    const taxable = Math.max(0, subtotal - (Number(discountAmount) || 0));
    const taxAmount = (taxable * (Number(taxRate) || 0)) / 100;
    const total = subtotal - (Number(discountAmount) || 0) + taxAmount;
    return { subtotal, taxAmount, total };
  }, [lines, discountAmount, taxRate]);

  const recordLines: { description: string; quantity: number; unit_price: number; total: number; image_url?: string }[] =
    useMemo(
      () =>
        lines.map((l) => ({
          description: l.description,
          quantity: Number(l.quantity) || 1,
          unit_price: Number(l.unit_price) || 0,
          total: (Number(l.quantity) || 0) * (Number(l.unit_price) || 0),
          ...(l.image_url ? { image_url: l.image_url } : {}),
        })),
      [lines]
    );

  const previewInvoice: InvoiceDocumentData = {
    invoice_number: saved?.invoice_number || expectedNumber || `INV-${new Date().getFullYear()}-…`,
    customer_name: customer.name || "Customer name",
    customer_email: customer.email,
    customer_phone: customer.phone,
    customer_address: customer.address,
    invoice_date: invoiceDate,
    due_date: dueDate,
    line_items: recordLines,
    subtotal: totals.subtotal,
    tax_rate: taxRate,
    tax_amount: totals.taxAmount,
    discount_amount: discountAmount,
    total_amount: totals.total,
    payment_terms: paymentTerms,
    payment_status: "unpaid",
    notes,
    sent_at: null,
  };

  /* ---------- line ops ---------- */

  const updateLine = (key: string, patch: Partial<BuilderLine>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const removeLine = (key: string) => setLines((prev) => prev.filter((l) => l.key !== key));

  const moveLine = (key: string, dir: -1 | 1) =>
    setLines((prev) => {
      const i = prev.findIndex((l) => l.key === key);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const addCatalogProduct = (p: CatalogProduct) => {
    setLines((prev) => [
      ...prev,
      newLine({
        description: p.name,
        unit_price: Number(p.price) || 0,
        image_url: p.image_url,
        source: "catalog",
        product_id: p.id,
      }),
    ]);
    setCatalogOpen(false);
    toast({ title: "Product added", description: p.name });
  };

  const handleImageUpload = async (key: string, file: File | undefined) => {
    if (!file) return;
    setUploadingKey(key);
    try {
      const ext = file.name.split(".").pop() || "jpg";
      const path = `invoice-lines/${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from("product-images").upload(path, file);
      if (error) throw error;
      const { data } = supabase.storage.from("product-images").getPublicUrl(path);
      updateLine(key, { image_url: data.publicUrl });
    } catch (e) {
      console.error("Image upload failed", e);
      toast({ title: "Error", description: (e as Error).message || "Image upload failed", variant: "destructive" });
    } finally {
      setUploadingKey(null);
    }
  };

  /* ---------- save ---------- */

  const handleSave = async () => {
    if (!customer.name.trim() || !customer.email.trim() || !customer.address.trim()) {
      toast({ title: "Missing customer", description: "Name, email and address are required.", variant: "destructive" });
      return;
    }
    if (lines.length === 0 || lines.some((l) => !l.description.trim())) {
      toast({ title: "Missing lines", description: "Add at least one line with a description.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const { data: numberData, error: rpcError } = await supabase.rpc("generate_invoice_number");
      if (rpcError) throw rpcError;
      const invoiceNumber = (numberData as string) || `INV-${Date.now()}`;
      const invoiceId = crypto.randomUUID();

      const record = {
        id: invoiceId,
        paid_amount: 0,
        invoice_number: invoiceNumber,
        quotation_id: null,
        user_id: user?.id || null,
        customer_name: customer.name.trim(),
        customer_email: customer.email.trim(),
        customer_phone: customer.phone.trim(),
        customer_address: customer.address.trim(),
        invoice_date: invoiceDate,
        due_date: dueDate,
        line_items: JSON.parse(JSON.stringify(recordLines)),
        subtotal: totals.subtotal,
        tax_rate: Number(taxRate) || 0,
        tax_amount: totals.taxAmount,
        discount_amount: Number(discountAmount) || 0,
        total_amount: totals.total,
        payment_terms: paymentTerms.trim() || "Net 30",
        notes,
        terms_conditions: DEFAULT_TERMS_CONDITIONS,
        status: "draft",
        payment_status: "unpaid",
        created_by: user?.id || null,
      };

      const { error } = await supabase.from("invoices").insert([record]);
      if (error) throw error;

      // Same local stash the quote tool keeps, so the invoice page's
      // fallback read finds this invoice on this device too.
      try {
        localStorage.setItem(`ww_invoice_${invoiceId}`, JSON.stringify({ ...record, sent_at: null }));
      } catch { /* storage blocked — server copy exists */ }

      setSaved({ id: invoiceId, invoice_number: invoiceNumber, total_amount: totals.total, quotation_id: null });
      toast({ title: "Invoice created", description: `${invoiceNumber} saved as an unpaid draft.` });
    } catch (e) {
      console.error("Invoice save failed", e);
      toast({ title: "Error", description: (e as Error).message || "Failed to create invoice", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  /* ---------- connections: invoice -> quote ---------- */

  const handleGenerateQuote = async () => {
    if (!saved) return;
    setGeneratingQuote(true);
    try {
      // Mirror the quote system's own shapes (SurveyQuoteTool): the first
      // line is the main product (pool_model / pool_price); the rest are
      // selected_options feature lines {name, description, price, quantity,
      // unit_price}. The quote total is the pre-tax net; a discount becomes
      // the system's own "Special pricing adjustment" reconciliation line.
      const first = recordLines[0];
      const rest = recordLines.slice(1);
      const options = rest.map((l) => ({
        name: l.description,
        description: "",
        price: l.total,
        quantity: l.quantity,
        unit_price: l.unit_price,
      }));
      const quoteTotal = Math.round((totals.subtotal - (Number(discountAmount) || 0)) * 100) / 100;
      const producedSum = (first?.total || 0) + options.reduce((s, o) => s + o.price, 0);
      const diff = Math.round((quoteTotal - producedSum) * 100) / 100;
      if (Math.abs(diff) >= 0.01) {
        options.push({
          name: diff < 0 ? "Special pricing adjustment" : "Additional scope adjustment",
          description: "",
          price: diff,
          quantity: 1,
          unit_price: diff,
        });
      }

      const quoteId = crypto.randomUUID();
      const { error } = await supabase.from("user_quotations").insert({
        id: quoteId,
        user_id: user?.id || null,
        name: customer.name.trim(),
        email: customer.email.trim(),
        phone: customer.phone.trim() || null,
        address: customer.address.trim(),
        pool_model: first?.description || null,
        pool_price: first?.total || 0,
        pool_category: null,
        selected_options: JSON.parse(JSON.stringify(options)),
        total_quote_amount: quoteTotal,
        status: "pending",
        uploaded_image_url: null,
        processed_image_url: first?.image_url || null,
        gala_user_id: null,
      });
      if (error) throw error;

      // Keep the link on the invoice record itself.
      const { error: linkError } = await supabase
        .from("invoices")
        .update({ quotation_id: quoteId })
        .eq("id", saved.id);
      if (linkError) throw linkError;

      // Bookkeeping the contract handoff reads: this quote's lines, stashed
      // under the invoice id, so Create Contract unions quote + invoice.
      stashQuoteLinesForInvoice(
        saved.id,
        recordLines.map((l) => ({ description: l.description, quantity: l.quantity }))
      );

      setSaved({ ...saved, quotation_id: quoteId });
      toast({ title: "Quote generated", description: "The quote is linked to this invoice." });
    } catch (e) {
      console.error("Quote generation failed", e);
      toast({ title: "Error", description: (e as Error).message || "Failed to generate quote", variant: "destructive" });
    } finally {
      setGeneratingQuote(false);
    }
  };

  /* ---------- connections: invoice -> contract (existing system path) ---------- */

  const handleGenerateContract = () => {
    if (!saved) return;
    const { lines: unionLines } = unionContractLines(readStashedQuoteLines(saved.id), recordLines);
    const { equip, feat } = splitEquipFeat(unionLines);
    openContractPage({
      clientName: customer.name.trim(),
      clientEmail: customer.email.trim(),
      projectAddress: customer.address.trim(),
      clientAddress: customer.address.trim(),
      proposalNo: saved.invoice_number,
      proposalDate: new Date(invoiceDate).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
      contractPrice: `$${Math.round(Number(saved.total_amount) || 0).toLocaleString()}`,
      equip,
      feat,
    });
  };

  const filteredCustomers = useMemo(() => {
    const t = customerSearch.trim().toLowerCase();
    if (!t) return customers.slice(0, 8);
    return customers
      .filter((c) => c.name.toLowerCase().includes(t) || c.email.toLowerCase().includes(t))
      .slice(0, 8);
  }, [customers, customerSearch]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-black">Invoice Builder</h2>
        <p className="text-neutral-600">
          Build an invoice from zero — load any catalog product or create a line with its own image and
          price. It saves as a real invoice in the Wonderlands format.
        </p>
      </div>

      <div className="grid gap-6 xl:grid-cols-2 items-start">
        {/* ------- form column ------- */}
        <div className="space-y-6">
          {/* Customer */}
          <Card className="border border-neutral-200 bg-white shadow-sm">
            <CardHeader>
              <CardTitle className="text-black">Customer</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label>Existing customer</Label>
                <div className="relative">
                  <Search className="absolute left-2 top-2.5 h-4 w-4 text-neutral-400" />
                  <Input
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Search past customers by name or email…"
                    className="pl-8"
                  />
                </div>
                {filteredCustomers.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {filteredCustomers.map((c) => (
                      <Button
                        key={c.email || c.name}
                        size="sm"
                        variant="outline"
                        onClick={() => setCustomer({ name: c.name, email: c.email, phone: c.phone, address: c.address })}
                      >
                        {c.name}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Customer Name *</Label>
                  <Input value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} placeholder="Jane Doe" />
                </div>
                <div>
                  <Label>Email *</Label>
                  <Input type="email" value={customer.email} onChange={(e) => setCustomer({ ...customer, email: e.target.value })} placeholder="jane@example.com" />
                </div>
                <div>
                  <Label>Phone</Label>
                  <Input value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} placeholder="(555) 123-4567" />
                </div>
                <div>
                  <Label>Address *</Label>
                  <Input value={customer.address} onChange={(e) => setCustomer({ ...customer, address: e.target.value })} placeholder="123 Main St, City, State, ZIP" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Invoice Date</Label>
                  <Input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
                </div>
                <div>
                  <Label>Due Date</Label>
                  <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Lines */}
          <Card className="border border-neutral-200 bg-white shadow-sm">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-black">Lines</CardTitle>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setCatalogOpen(true)}>
                  <PackagePlus className="h-4 w-4 mr-2" />
                  Load Product
                </Button>
                <Button size="sm" onClick={() => setLines((prev) => [...prev, newLine()])}>
                  <Plus className="h-4 w-4 mr-2" />
                  Create From Zero
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {lines.length === 0 && (
                <p className="text-sm text-neutral-500 py-4 text-center">
                  No lines yet. Load a catalog product or create one from zero.
                </p>
              )}
              {lines.map((line, idx) => (
                <div key={line.key} className="border border-neutral-200 rounded-lg p-3 space-y-3">
                  <div className="flex items-center gap-3">
                    {line.image_url ? (
                      <img src={line.image_url} alt="" className="h-12 w-12 rounded object-cover border" />
                    ) : (
                      <div className="h-12 w-12 rounded border bg-neutral-50 flex items-center justify-center text-neutral-300">
                        <ImagePlus className="h-5 w-5" />
                      </div>
                    )}
                    <div className="flex-1">
                      <Input
                        value={line.description}
                        onChange={(e) => updateLine(line.key, { description: e.target.value })}
                        placeholder="Product or service name"
                      />
                    </div>
                    <Badge variant="secondary">{line.source === "catalog" ? "Catalog" : "Custom"}</Badge>
                    <div className="flex flex-col">
                      <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => moveLine(line.key, -1)} disabled={idx === 0}>
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => moveLine(line.key, 1)} disabled={idx === lines.length - 1}>
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <Button size="icon" variant="ghost" className="text-destructive" onClick={() => removeLine(line.key)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="grid grid-cols-4 gap-3 items-end">
                    <div>
                      <Label className="text-xs">Qty</Label>
                      <Input
                        type="number"
                        min="0"
                        value={line.quantity}
                        onChange={(e) => updateLine(line.key, { quantity: parseFloat(e.target.value) || 0 })}
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Price / Rate ($)</Label>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.unit_price}
                        onChange={(e) => updateLine(line.key, { unit_price: parseFloat(e.target.value) || 0 })}
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Amount ($)</Label>
                      <Input value={((Number(line.quantity) || 0) * (Number(line.unit_price) || 0)).toFixed(2)} disabled />
                    </div>
                    <div>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        ref={(el) => { fileInputs.current[line.key] = el; }}
                        onChange={(e) => handleImageUpload(line.key, e.target.files?.[0])}
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        className="w-full"
                        onClick={() => fileInputs.current[line.key]?.click()}
                        disabled={uploadingKey === line.key}
                      >
                        {uploadingKey === line.key ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <ImagePlus className="h-4 w-4 mr-2" />}
                        {line.image_url ? "Change Image" : "Add Image"}
                      </Button>
                      {line.image_url && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="w-full text-destructive"
                          onClick={() => updateLine(line.key, { image_url: null })}
                        >
                          <X className="h-3.5 w-3.5 mr-1" /> Remove image
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Terms / totals */}
          <Card className="border border-neutral-200 bg-white shadow-sm">
            <CardHeader>
              <CardTitle className="text-black">Terms & Totals</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label>Payment Terms (one line each)</Label>
                <Textarea
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  rows={4}
                  placeholder={"30% on signature\n40% when the engineering plans are finished\n30% when the permits are approved"}
                />
              </div>
              <div>
                <Label>Notes</Label>
                <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Tax Rate (%)</Label>
                  <Input type="number" min="0" step="0.1" value={taxRate} onChange={(e) => setTaxRate(parseFloat(e.target.value) || 0)} />
                </div>
                <div>
                  <Label>Discount ($)</Label>
                  <Input type="number" min="0" step="0.01" value={discountAmount} onChange={(e) => setDiscountAmount(parseFloat(e.target.value) || 0)} />
                </div>
              </div>
              <div className="space-y-1 max-w-sm ml-auto text-sm">
                <div className="flex justify-between"><span>Subtotal:</span><span className="font-semibold">${totals.subtotal.toFixed(2)}</span></div>
                <div className="flex justify-between"><span>Tax:</span><span className="font-semibold">${totals.taxAmount.toFixed(2)}</span></div>
                <div className="flex justify-between"><span>Discount:</span><span className="font-semibold">-${(Number(discountAmount) || 0).toFixed(2)}</span></div>
                <div className="flex justify-between text-lg font-bold border-t pt-2"><span>Total:</span><span>${totals.total.toFixed(2)}</span></div>
              </div>
            </CardContent>
          </Card>

          {/* Actions */}
          {!saved ? (
            <div className="flex justify-end">
              <Button onClick={handleSave} disabled={saving} size="lg">
                {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
                Save Invoice
              </Button>
            </div>
          ) : (
            <Card className="border border-green-200 bg-green-50 shadow-sm">
              <CardContent className="pt-6 space-y-4">
                <p className="font-semibold text-green-900">
                  {saved.invoice_number} saved — unpaid, unsent, listed under Invoices.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => navigate(`/admin/invoices/${saved.id}`)}>
                    <FileText className="h-4 w-4 mr-2" /> Open Invoice
                  </Button>
                  <Button variant="outline" onClick={handleGenerateContract}>
                    <ScrollText className="h-4 w-4 mr-2" /> Generate Contract
                  </Button>
                  {saved.quotation_id ? (
                    <Button variant="outline" onClick={() => navigate(`/admin/quotes/${saved.quotation_id}`)}>
                      <FileText className="h-4 w-4 mr-2" /> View Linked Quote
                    </Button>
                  ) : (
                    <Button variant="outline" onClick={handleGenerateQuote} disabled={generatingQuote}>
                      {generatingQuote ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <UserPlus className="h-4 w-4 mr-2" />}
                      Generate Quote
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setSaved(null);
                      setLines([]);
                      setCustomer({ name: "", email: "", phone: "", address: "" });
                    }}
                  >
                    <Plus className="h-4 w-4 mr-2" /> New Invoice
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* ------- live preview column ------- */}
        <div className="xl:sticky xl:top-4">
          <p className="text-sm font-semibold text-neutral-500 uppercase mb-2">
            Live preview — the app's invoice format{saved ? "" : " · number assigned on save"}
          </p>
          <InvoiceDocument invoice={previewInvoice} />
        </div>
      </div>

      {/* Catalog picker */}
      <Dialog open={catalogOpen} onOpenChange={setCatalogOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Load a Product</DialogTitle>
            <DialogDescription>Pick any product from the catalog — its name, image and price come into the line.</DialogDescription>
          </DialogHeader>
          <div className="relative">
            <Search className="absolute left-2 top-2.5 h-4 w-4 text-neutral-400" />
            <Input value={catalogSearch} onChange={(e) => setCatalogSearch(e.target.value)} placeholder="Search products…" className="pl-8" />
          </div>
          {catalogLoading ? (
            <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>
          ) : catalog.length === 0 ? (
            <p className="text-sm text-neutral-500 py-8 text-center">No products found.</p>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              {catalog.map((p) => (
                <button
                  key={p.id}
                  onClick={() => addCatalogProduct(p)}
                  className="text-left border border-neutral-200 rounded-lg overflow-hidden hover:border-primary transition-colors"
                >
                  {p.image_url ? (
                    <img src={p.image_url} alt="" className="h-28 w-full object-cover" />
                  ) : (
                    <div className="h-28 w-full bg-neutral-100 flex items-center justify-center text-neutral-300">
                      <ImagePlus className="h-6 w-6" />
                    </div>
                  )}
                  <div className="p-2">
                    <p className="text-sm font-medium leading-tight line-clamp-2">{p.name}</p>
                    <p className="text-sm font-semibold mt-1">${(Number(p.price) || 0).toLocaleString()}</p>
                    {(p.brand || p.category) && (
                      <p className="text-xs text-neutral-500">{[p.brand, p.category].filter(Boolean).join(" · ")}</p>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminInvoiceBuilder;
