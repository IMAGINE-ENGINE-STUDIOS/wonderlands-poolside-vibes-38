import { useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Search, Plus, Trash2, Upload, Save, Eye, Receipt, FileSignature, CheckCircle2, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import SurveyQuoteTool from "./SurveyQuoteTool";
import InvoiceGenerator from "./InvoiceGenerator";
import { saveQuoteSnapshot, writeQuoteWip, type SavedQuoteSnapshot } from "@/components/quote/quoteGallery";
import { unionContractLines, splitEquipFeat, openContractPage, contractDocForDiscipline, stashQuoteLinesForInvoice, stashQuoteDocTypeForInvoice } from "@/lib/contractLink";
import { resolveDiscipline, getDisciplineConfig } from "@/lib/quoteDisciplines";
import { cacheCustomerFromQuote } from "@/hooks/useCustomerCache";

/**
 * Quote Builder — build a quote FROM ZERO in the Command Center.
 *
 * Starts blank: a customer (existing or new), one main product and any
 * number of added-feature lines. Every product/line enters two ways:
 *   (a) loaded from the catalogue (pools + products tables — name, image
 *       and price come in), or
 *   (b) created from zero (typed name, uploaded image, typed price).
 *
 * The builder writes the SAME shapes the rest of the system already uses,
 * so the three document tools stay connected:
 *   - Save Quote inserts a `user_quotations` record in exactly the shape
 *     SurveyQuoteTool.saveQuotationToDatabase writes (the record the
 *     Quotes tab lists), and files a gallery snapshot of the same quote.
 *   - "Open in Quote Studio" seeds SurveyQuoteTool through its own
 *     work-in-progress restore channel, so the document, the PDF and the
 *     studio's own Generate Invoice / Create Contract buttons are the
 *     app's exact instant-quote output — never a redraw.
 *   - "Generate Invoice" opens the shared InvoiceGenerator with the saved
 *     quote's id (the QuoteDetailPage path); the invoice row carries
 *     `quotation_id`, and the builder stashes the quote's lines under the
 *     new invoice id exactly like the studio does, so the invoice view
 *     can build the contract from the union of both documents.
 *   - "Create Contract" runs the shared contractLink helpers on the
 *     quote's lines (unioned with the linked invoice's lines when one
 *     exists) and opens the standalone contract page pre-filled — the
 *     same computation as SurveyQuoteTool.handleCreateContract.
 */

interface BuilderLine {
  id: string;
  name: string;
  price: number;
  image?: string;
  source: "catalogue" | "zero";
}

interface CatalogProduct {
  key: string;
  name: string;
  price: number;
  image?: string;
  category?: string;
  source: "pools_table" | "products_table";
}

interface CustomerHit {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  address?: string | null;
}

const PRODUCT_TYPES = [
  "Sauna", "Kitchen", "Pool", "Spa", "Lanai", "Solar", "Screen Enclosure",
  "Fencing", "Gate", "Cover", "Paver", "Turf", "Landscaping", "General",
];

const money = (n: number) => `$${(Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Price field that edits as plain text and commits on blur/Enter — the
 *  same pattern the quote studio uses (controlled number inputs fight
 *  the iOS keyboard). */
const PriceInput = ({ value, onCommit, className }: { value: number; onCommit: (n: number) => void; className?: string }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft !== null ? draft : (Number.isFinite(value) ? String(value) : "");
  return (
    <Input
      type="text"
      inputMode="decimal"
      value={shown}
      onFocus={(e) => { setDraft(Number.isFinite(value) ? String(value) : ""); const el = e.target; requestAnimationFrame(() => el.select()); }}
      onChange={(e) => setDraft(e.target.value.replace(/[^0-9.]/g, ""))}
      onBlur={() => { if (draft !== null) { onCommit(draft.trim() === "" ? 0 : (Number(draft) || 0)); setDraft(null); } }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
      className={className}
    />
  );
};

const readImageFile = (file: File, apply: (dataUrl: string) => void) => {
  const reader = new FileReader();
  reader.onload = () => apply(String(reader.result || ""));
  reader.readAsDataURL(file);
};

/** The "What's included" list the quote record carries — mirrors
 *  SurveyQuoteTool.getIncludedItems source for source. */
const includedItemsFor = (discipline: string, productType: string): string[] => {
  const cfg = getDisciplineConfig(discipline as any);
  if (cfg && discipline !== "sauna") return cfg.includes;
  if (productType === "Sauna" || productType.toLowerCase() === "sauna") {
    return [
      "Kiln-dried wood construction & stainless hardware",
      "Heater, sauna stones & control unit",
      "Interior LED lighting",
      "Ergonomic benches",
      "Ventilation system",
      "Delivery, permits & installation by the Wonderlands installer network",
    ];
  }
  return ["LED lights", "Pentair pool equipment", "Salt system", "FREE Finish of choice (included in pool price - promotional offer)"];
};

const AdminQuoteBuilder = () => {
  const { user } = useAuth();
  const { toast } = useToast();

  // Customer
  const [customer, setCustomer] = useState({ name: "", email: "", phone: "", address: "" });
  const [customerTerm, setCustomerTerm] = useState("");
  const [customerHits, setCustomerHits] = useState<CustomerHit[]>([]);

  // Main product
  const [productType, setProductType] = useState("Sauna");
  const [product, setProduct] = useState<{ name: string; price: number; image?: string; source: "catalogue" | "zero" }>({ name: "", price: 0, source: "zero" });

  // Added-feature lines
  const [lines, setLines] = useState<BuilderLine[]>([]);

  // Catalogue (pools + products, the unified pattern from StandardizedProductManager)
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [catalogTerm, setCatalogTerm] = useState("");
  const [catalogTarget, setCatalogTarget] = useState<"main" | "new-line" | string>("new-line");

  // Dates & saved state
  const [quoteDate, setQuoteDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [savedQuoteId, setSavedQuoteId] = useState<string | null>(null);
  const [linkedInvoice, setLinkedInvoice] = useState<{ id: string; invoice_number: string } | null>(null);
  const [saving, setSaving] = useState(false);

  // Studio / invoice dialogs
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioSeed, setStudioSeed] = useState<{ customProduct: any; extras: any } | null>(null);
  const [invoiceOpen, setInvoiceOpen] = useState(false);

  const extrasTotal = useMemo(() => lines.reduce((s, l) => s + (Number(l.price) || 0), 0), [lines]);
  const total = (Number(product.price) || 0) + extrasTotal;

  const discipline = useMemo(
    () => resolveDiscipline({ pool: null, customProduct: { type: productType, name: product.name }, extras: { productType: productType.toLowerCase() } }),
    [productType, product.name]
  );

  const extrasForStudio = useMemo(() => ({
    productType: productType.toLowerCase(),
    extrasTotal,
    totalPrice: total,
    extrasBreakdown: lines.map((l) => ({ name: l.name, price: Number(l.price) || 0, ...(l.image ? { image: l.image } : {}) })),
  }), [productType, lines, extrasTotal, total]);

  /* ---------------- catalogue ---------------- */
  const loadCatalog = async () => {
    if (catalogLoaded) return;
    try {
      const [{ data: poolsData }, { data: productsData }] = await Promise.all([
        supabase.from("pools").select("id, model, price, image_url, category").eq("is_active", true).order("model", { ascending: true }).limit(1000),
        supabase.from("products").select("id, name, price, image_url, category").eq("is_active", true).order("name", { ascending: true }).limit(1000),
      ]);
      const unified: CatalogProduct[] = [
        ...((poolsData || []) as any[]).map((p) => ({ key: `pool-${p.id}`, name: p.model, price: Number(p.price) || 0, image: p.image_url || undefined, category: p.category || "Pool", source: "pools_table" as const })),
        ...((productsData || []) as any[]).map((p) => ({ key: `prod-${p.id}`, name: p.name, price: Number(p.price) || 0, image: p.image_url || undefined, category: p.category || undefined, source: "products_table" as const })),
      ];
      setCatalog(unified);
      setCatalogLoaded(true);
    } catch (error) {
      console.error("Catalogue load failed:", error);
      toast({ title: "Catalogue unavailable", description: "Products could not be loaded; you can still create every line from zero.", variant: "destructive" });
    }
  };

  useEffect(() => { void loadCatalog(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const catalogResults = useMemo(() => {
    const term = catalogTerm.trim().toLowerCase();
    if (!term) return [];
    return catalog.filter((p) => p.name.toLowerCase().includes(term)).slice(0, 12);
  }, [catalog, catalogTerm]);

  const applyCatalogProduct = (p: CatalogProduct) => {
    if (catalogTarget === "main") {
      setProduct({ name: p.name, price: p.price, image: p.image, source: "catalogue" });
    } else if (catalogTarget === "new-line") {
      setLines((prev) => [...prev, { id: crypto.randomUUID(), name: p.name, price: p.price, image: p.image, source: "catalogue" }]);
    } else {
      setLines((prev) => prev.map((l) => (l.id === catalogTarget ? { ...l, name: p.name, price: p.price, image: p.image, source: "catalogue" } : l)));
    }
    setCatalogTerm("");
  };

  /* ---------------- customers ---------------- */
  const searchCustomers = async (term: string) => {
    setCustomerTerm(term);
    if (term.trim().length < 2) { setCustomerHits([]); return; }
    const { data, error } = await supabase
      .from("customer_cache" as any)
      .select("id, name, email, phone, address")
      .or(`name.ilike.%${term.trim()}%,email.ilike.%${term.trim()}%`)
      .limit(10);
    if (!error && data) setCustomerHits(data as unknown as CustomerHit[]);
  };

  const pickCustomer = (c: CustomerHit) => {
    setCustomer({ name: c.name || "", email: c.email || "", phone: c.phone || "", address: c.address || "" });
    setCustomerHits([]);
    setCustomerTerm("");
  };

  /* ---------------- snapshot / studio ---------------- */
  const buildSnapshot = (): Omit<SavedQuoteSnapshot, "id" | "savedAt"> => ({
    label: `${product.name || "Custom Quote"}${customer.name ? ` — ${customer.name}` : ""}`,
    total,
    productName: product.name || "Custom Quote",
    surveyData: {
      name: customer.name, email: customer.email, phone: customer.phone, address: customer.address,
      yardSize: "", soilType: "", accessWidth: "", utilityLines: "", specialRequests: "",
      timeline: "", budget: "", deckWidth: "3",
    },
    selectedOptions: [],
    editableTexts: {},
    editablePrices: {},
    editableQuoteAmount: total,
    hiddenSections: [],
    customItems: [],
    imageOverrides: {},
    imageCropSettings: {},
    mainImage: product.image || "",
    pool: null,
    customProduct: { name: product.name, price: Number(product.price) || 0, type: productType, image: product.image },
    extras: extrasForStudio,
  });

  const openStudio = () => {
    if (!product.name.trim()) {
      toast({ title: "Product required", description: "Load a catalogue product or create the main product from zero first." });
      return;
    }
    // Seed the studio through its own work-in-progress restore channel:
    // the snapshot is filed in the quote gallery and written as the WIP
    // draft under the exact signature the studio computes from these
    // props, so opening lands on the finished quote document.
    const snap = saveQuoteSnapshot(user?.id, buildSnapshot());
    const seed = {
      customProduct: { name: product.name, price: Number(product.price) || 0, type: productType, image: product.image },
      extras: extrasForStudio,
    };
    if (snap) {
      const signature = [seed.customProduct.name || "", seed.customProduct.type || "", seed.extras.productType || ""].join("|");
      writeQuoteWip(user?.id, signature, snap);
    }
    setStudioSeed(seed);
    setStudioOpen(true);
  };

  /* ---------------- save the record ---------------- */
  const saveQuote = async () => {
    if (!customer.name.trim() || !customer.email.trim()) {
      toast({ title: "Customer required", description: "The quote record needs the customer's name and email.", variant: "destructive" });
      return;
    }
    if (!product.name.trim()) {
      toast({ title: "Product required", description: "Load a catalogue product or create the main product from zero first.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const id = crypto.randomUUID();
      const { error } = await supabase.from("user_quotations").insert({
        id,
        user_id: user?.id || null,
        name: customer.name,
        email: customer.email,
        phone: customer.phone || null,
        address: customer.address || null,
        yard_size: null,
        soil_type: null,
        access_width: null,
        utility_lines: null,
        special_requests: null,
        timeline: null,
        budget: null,
        pool_model: product.name,
        pool_price: Number(product.price) || 0,
        pool_category: productType,
        selected_options: lines.map((l) => ({ name: l.name, description: "", price: Number(l.price) || 0, quantity: 1, unit_price: Number(l.price) || 0 })),
        total_quote_amount: total,
        recommendations: includedItemsFor(discipline, productType),
        uploaded_image_url: null,
        processed_image_url: null,
        gala_user_id: null,
        status: "pending",
      } as any);
      if (error) throw error;
      // File the same quote in the studio gallery and cache the customer,
      // exactly as the studio's own save does.
      saveQuoteSnapshot(user?.id, buildSnapshot());
      cacheCustomerFromQuote({ name: customer.name, email: customer.email, phone: customer.phone, address: customer.address, quoteAmount: total, poolModel: product.name });
      setSavedQuoteId(id);
      toast({ title: "Quote Saved", description: "The quote is filed with the other quotes, unsent. It can now generate its invoice and its contract." });
    } catch (error) {
      console.error("Quote Builder save failed:", error);
      toast({ title: "Save Failed", description: "The quote could not be saved. Please try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  /* ---------------- connections: invoice + contract ---------------- */
  const builderLineItems = () => [
    { description: product.name, quantity: 1, unit_price: Number(product.price) || 0, total: Number(product.price) || 0 },
    ...lines.map((l) => ({ description: l.name, quantity: 1, unit_price: Number(l.price) || 0, total: Number(l.price) || 0 })),
  ];

  const refreshLinkedInvoice = async () => {
    if (!savedQuoteId) return;
    const { data } = await supabase
      .from("invoices")
      .select("id, invoice_number")
      .eq("quotation_id", savedQuoteId)
      .order("created_at", { ascending: false })
      .limit(1);
    if (data && data.length) setLinkedInvoice(data[0] as any);
  };

  useEffect(() => { void refreshLinkedInvoice(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [savedQuoteId]);

  const handleInvoiceCreated = async (invoiceId: string) => {
    // Same bookkeeping the studio performs when it generates an invoice:
    // the quote's final line list and contract doc type are stashed under
    // the invoice id so the invoice view builds the contract from the
    // union of both documents.
    stashQuoteLinesForInvoice(invoiceId, builderLineItems());
    stashQuoteDocTypeForInvoice(invoiceId, contractDocForDiscipline(discipline));
    await refreshLinkedInvoice();
    toast({ title: "Invoice Created", description: "The invoice is linked to this quote." });
  };

  const createContract = async () => {
    if (!savedQuoteId) return;
    const quoteLines = builderLineItems().map((l) => ({ description: l.description, quantity: l.quantity }));
    let invoiceLines: { description: string; quantity: number }[] = [];
    let proposalNo: string | undefined;
    if (linkedInvoice) {
      proposalNo = linkedInvoice.invoice_number;
      const { data } = await supabase.from("invoices").select("line_items").eq("id", linkedInvoice.id).single();
      const rawItems = (data as any)?.line_items;
      if (Array.isArray(rawItems)) {
        invoiceLines = rawItems.map((li: any) => ({ description: String(li?.description || ""), quantity: Number(li?.quantity) || 1 }));
      }
    }
    const { lines: unioned } = unionContractLines(quoteLines, invoiceLines);
    const { equip, feat } = splitEquipFeat(unioned);
    const proposalDateSource = quoteDate ? new Date(`${quoteDate}T12:00:00`) : new Date();
    openContractPage({
      clientName: customer.name,
      clientEmail: customer.email,
      projectAddress: customer.address,
      clientAddress: customer.address,
      proposalNo,
      proposalDate: proposalDateSource.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
      contractPrice: `$${Math.round(Number(total) || 0).toLocaleString()}`,
      equip,
      feat,
      doc: contractDocForDiscipline(discipline),
    });
  };

  /* ---------------- render helpers ---------------- */
  const catalogPicker = (
    <div className="relative">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" />
        <Input
          value={catalogTerm}
          onChange={(e) => setCatalogTerm(e.target.value)}
          placeholder="Search the catalogue — pools and products…"
          className="pl-9 bg-white text-black"
        />
      </div>
      {catalogResults.length > 0 && (
        <div className="absolute z-20 mt-1 w-full max-h-72 overflow-y-auto rounded-md border border-neutral-200 bg-white shadow-lg">
          {catalogResults.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => applyCatalogProduct(p)}
              className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-neutral-50"
            >
              {p.image ? <img src={p.image} alt="" className="h-9 w-9 rounded object-cover border border-neutral-200" /> : <span className="h-9 w-9 rounded bg-neutral-100 border border-neutral-200" />}
              <span className="flex-1 min-w-0">
                <span className="block truncate text-sm font-medium text-black">{p.name}</span>
                <span className="block text-xs text-neutral-500">{p.category || p.source.replace("_", " ")}</span>
              </span>
              <span className="text-sm font-semibold text-black">{money(p.price)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  const imagePicker = (image: string | undefined, apply: (img: string) => void) => (
    <div className="flex items-center gap-2">
      {image ? <img src={image} alt="" className="h-10 w-10 rounded object-cover border border-neutral-200" /> : <span className="h-10 w-10 rounded bg-neutral-100 border border-neutral-200" />}
      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-neutral-700 hover:text-black">
        <Upload className="h-3.5 w-3.5" /> Upload image
        <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) readImageFile(f, apply); e.target.value = ""; }} />
      </label>
      <Input value={image && !image.startsWith("data:") ? image : ""} placeholder="…or paste an image URL" className="h-8 text-xs bg-white text-black" onChange={(e) => apply(e.target.value)} />
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Customer */}
      <Card className="border border-neutral-200 bg-white shadow-sm">
        <CardHeader>
          <CardTitle className="text-black text-base">Customer</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="relative max-w-md">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" />
              <Input value={customerTerm} onChange={(e) => void searchCustomers(e.target.value)} placeholder="Search existing customers…" className="pl-9 bg-white text-black" />
            </div>
            {customerHits.length > 0 && (
              <div className="absolute z-20 mt-1 w-full rounded-md border border-neutral-200 bg-white shadow-lg">
                {customerHits.map((c) => (
                  <button key={c.id} type="button" onClick={() => pickCustomer(c)} className="block w-full px-3 py-2 text-left hover:bg-neutral-50">
                    <span className="block text-sm font-medium text-black">{c.name}</span>
                    <span className="block text-xs text-neutral-500">{c.email}{c.address ? ` · ${c.address}` : ""}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div><Label className="text-neutral-700">Name</Label><Input value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} className="bg-white text-black" placeholder="Customer name" /></div>
            <div><Label className="text-neutral-700">Email</Label><Input value={customer.email} onChange={(e) => setCustomer({ ...customer, email: e.target.value })} className="bg-white text-black" placeholder="customer@email.com" /></div>
            <div><Label className="text-neutral-700">Phone</Label><Input value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} className="bg-white text-black" placeholder="Phone" /></div>
            <div><Label className="text-neutral-700">Address</Label><Input value={customer.address} onChange={(e) => setCustomer({ ...customer, address: e.target.value })} className="bg-white text-black" placeholder="Project address" /></div>
          </div>
          <div className="max-w-xs">
            <Label className="text-neutral-700">Quote date</Label>
            <Input type="date" value={quoteDate} onChange={(e) => setQuoteDate(e.target.value)} className="bg-white text-black" />
          </div>
        </CardContent>
      </Card>

      {/* Main product */}
      <Card className="border border-neutral-200 bg-white shadow-sm">
        <CardHeader>
          <CardTitle className="text-black text-base">Main Product</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <Label className="text-neutral-700">Product type</Label>
              <Select value={productType} onValueChange={setProductType}>
                <SelectTrigger className="bg-white text-black"><SelectValue /></SelectTrigger>
                <SelectContent>{PRODUCT_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="md:col-span-2">
              <Label className="text-neutral-700">Load from catalogue</Label>
              <div onFocus={() => setCatalogTarget("main")}>{catalogPicker}</div>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div className="md:col-span-2"><Label className="text-neutral-700">Product name</Label><Input value={product.name} onChange={(e) => setProduct({ ...product, name: e.target.value, source: product.source })} className="bg-white text-black" placeholder="e.g. Timberline Outdoor Sauna — Harvia Collection" /></div>
            <div><Label className="text-neutral-700">Base price</Label><PriceInput value={product.price} onCommit={(n) => setProduct({ ...product, price: n })} className="bg-white text-black" /></div>
          </div>
          {imagePicker(product.image, (img) => setProduct({ ...product, image: img || undefined }))}
          {product.source === "catalogue" && <p className="text-xs text-neutral-500">Loaded from the catalogue — name, image and price came in with it. Edit any of them and the quote uses your values.</p>}
        </CardContent>
      </Card>

      {/* Added features */}
      <Card className="border border-neutral-200 bg-white shadow-sm">
        <CardHeader>
          <CardTitle className="text-black text-base">Added Features</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div onFocus={() => setCatalogTarget("new-line")}>
            <Label className="text-neutral-700">Load a feature from the catalogue</Label>
            {catalogPicker}
          </div>
          {lines.map((line) => (
            <div key={line.id} className="rounded-md border border-neutral-200 p-3 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                <div className="md:col-span-2"><Label className="text-neutral-700">Feature</Label><Input value={line.name} onChange={(e) => setLines(lines.map((l) => (l.id === line.id ? { ...l, name: e.target.value } : l)))} className="bg-white text-black" /></div>
                <div className="flex items-end gap-2">
                  <div className="flex-1"><Label className="text-neutral-700">Price</Label><PriceInput value={line.price} onCommit={(n) => setLines(lines.map((l) => (l.id === line.id ? { ...l, price: n } : l)))} className="bg-white text-black" /></div>
                  <Button type="button" variant="outline" size="icon" onClick={() => setLines(lines.filter((l) => l.id !== line.id))}><Trash2 className="h-4 w-4" /></Button>
                </div>
              </div>
              {imagePicker(line.image, (img) => setLines(lines.map((l) => (l.id === line.id ? { ...l, image: img || undefined } : l))))}
            </div>
          ))}
          <Button type="button" variant="outline" onClick={() => setLines([...lines, { id: crypto.randomUUID(), name: "", price: 0, source: "zero" }])}>
            <Plus className="h-4 w-4 mr-2" /> Create a feature from zero
          </Button>
        </CardContent>
      </Card>

      {/* Summary + actions */}
      <Card className="border border-neutral-200 bg-white shadow-sm">
        <CardContent className="pt-6 space-y-4">
          <div className="space-y-1 text-sm text-black">
            <div className="flex justify-between"><span className="text-neutral-600">Base Price</span><span>{money(product.price)}</span></div>
            <div className="flex justify-between"><span className="text-neutral-600">Total Added Features</span><span>{money(extrasTotal)}</span></div>
            <div className="flex justify-between border-t border-neutral-200 pt-2 text-base font-semibold"><span>Total Investment</span><span>{money(total)}</span></div>
          </div>
          {savedQuoteId && (
            <div className="flex items-center gap-2 rounded-md bg-green-50 border border-green-200 px-3 py-2 text-sm text-green-900">
              <CheckCircle2 className="h-4 w-4" />
              Quote saved{linkedInvoice ? ` · Invoice ${linkedInvoice.invoice_number} linked` : ""}. It now generates its invoice and its contract.
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => void saveQuote()} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />} Save Quote
            </Button>
            <Button variant="outline" onClick={openStudio}>
              <Eye className="h-4 w-4 mr-2" /> Open in Quote Studio — Preview & PDF
            </Button>
            <Button variant="outline" disabled={!savedQuoteId} onClick={() => setInvoiceOpen(true)}>
              <Receipt className="h-4 w-4 mr-2" /> Generate Invoice
            </Button>
            <Button variant="outline" disabled={!savedQuoteId} onClick={() => void createContract()}>
              <FileSignature className="h-4 w-4 mr-2" /> Create Contract
            </Button>
          </div>
          {!savedQuoteId && <p className="text-xs text-neutral-500">Save the quote first — the invoice and the contract generate from the saved record, so the customer, lines and totals carry across.</p>}
        </CardContent>
      </Card>

      {/* The app's own quote studio, seeded with this builder's quote */}
      {studioSeed && (
        <SurveyQuoteTool
          pool={null}
          isOpen={studioOpen}
          onClose={() => setStudioOpen(false)}
          customProduct={studioSeed.customProduct}
          extras={studioSeed.extras}
        />
      )}

      {/* The system's shared quote → invoice generator */}
      {savedQuoteId && (
        <InvoiceGenerator
          isOpen={invoiceOpen}
          onClose={() => setInvoiceOpen(false)}
          quotationId={savedQuoteId}
          onCreated={(invoiceId) => { void handleInvoiceCreated(invoiceId); }}
        />
      )}
    </div>
  );
};

export default AdminQuoteBuilder;
