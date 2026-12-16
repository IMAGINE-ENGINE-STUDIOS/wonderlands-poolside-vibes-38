import { useEffect, useMemo, useRef, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Search, Save, Receipt, FileSignature, CheckCircle2, Loader2, Download, RotateCcw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import InvoiceGenerator from "./InvoiceGenerator";
import QuoteDocument, { type QuoteCustomItem, type QuoteSurveyData } from "@/components/quote/QuoteDocument";
import { saveQuoteSnapshot, type SavedQuoteSnapshot } from "@/components/quote/quoteGallery";
import { unionContractLines, splitEquipFeat, openContractPage, contractDocForDiscipline, stashQuoteLinesForInvoice, stashQuoteDocTypeForInvoice } from "@/lib/contractLink";
import { resolveDiscipline, getDisciplineConfig } from "@/lib/quoteDisciplines";
import { cacheCustomerFromQuote } from "@/hooks/useCustomerCache";
import { DEFAULT_SOLAR_INPUTS, type SolarQuoteInputs, type SolarQuoteLine } from "@/lib/solar/solarQuote";
import type { ImageCropSettings } from "./ImageUploadOverlay";

/**
 * Quote Builder (Filing 41 rework) — the document IS the form.
 *
 * The page opens on the actual quote document — the app's own
 * instant-quote format (QuoteDocument, the same render the quote
 * studio produces and the PDF is generated from) — EMPTY. There is
 * no separate form and no hand-off to a studio view: the customer,
 * the product, every line, the images and the total are edited in
 * place on the document itself, and what is on screen at any moment
 * is exactly the final file.
 *
 * The slim toolbar above the document only does what a document
 * cannot do for itself: search the customer cache, load a product
 * from the catalogue (pools + products — name, image and price come
 * in) as the main product or as a feature line, pick the product
 * type, and run the actions. Lines can also be created from zero
 * directly on the document (its own "add item" control in the Added
 * Features section), and every line's name, price and image is
 * edited on the document.
 *
 * Connections (unchanged shapes, Filing 32): Save Quote inserts a
 * `user_quotations` record in exactly the shape the quote studio's
 * save writes — with the document's own edited values (the product
 * name/base price read back from the document's edit fields, the
 * total the document shows) — and files the gallery snapshot.
 * Generate Invoice opens the shared InvoiceGenerator with the saved
 * quote's id (the invoice carries `quotation_id`); Create Contract
 * runs the shared contractLink helpers, exactly as before.
 */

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

/** The "What's included" list the quote record carries — mirrors
 *  QuoteDocument.getIncludedItems source for source. */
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

const emptySurveyData = (): QuoteSurveyData => ({
  name: "", email: "", phone: "", address: "",
  yardSize: "", soilType: "", accessWidth: "", utilityLines: "", specialRequests: "",
  timeline: "", budget: "", deckWidth: "3",
});

const AdminQuoteBuilder = () => {
  const { user } = useAuth();
  const { toast } = useToast();

  /* The document's own state — the same shape the quote studio keeps. */
  const [surveyData, setSurveyData] = useState<QuoteSurveyData>(emptySurveyData);
  const [productType, setProductType] = useState("Sauna");
  const [product, setProduct] = useState<{ name: string; price: number; image?: string; source: "catalogue" | "zero" }>({ name: "", price: 0, source: "zero" });
  const [customItems, setCustomItems] = useState<QuoteCustomItem[]>([]);
  const [editableTexts, setEditableTexts] = useState<Record<string, string>>({});
  const [editablePrices, setEditablePrices] = useState<Record<string, number>>({});
  const [hiddenSections, setHiddenSections] = useState<Set<string>>(new Set());
  const [hiddenLines, setHiddenLines] = useState<Set<string>>(new Set());
  const [imageOverrides, setImageOverrides] = useState<Record<string, string>>({});
  const [imageCropSettings, setImageCropSettings] = useState<Record<string, ImageCropSettings>>({});
  const [mainImage, setMainImage] = useState("");
  const [editableQuoteAmount, setEditableQuoteAmount] = useState(0);
  // True only when the admin types the total by hand on the document;
  // while false, the document total tracks the live calculation as
  // lines are added or prices edited (the studio's own rule).
  const totalTouchedRef = useRef(false);
  const [solarInputs, setSolarInputs] = useState<SolarQuoteInputs>(DEFAULT_SOLAR_INPUTS);
  const [solarLines, setSolarLines] = useState<SolarQuoteLine[]>([]);
  const [saunaSelected, setSaunaSelected] = useState(false);

  /* Toolbar state */
  const [customerTerm, setCustomerTerm] = useState("");
  const [customerHits, setCustomerHits] = useState<CustomerHit[]>([]);
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [catalogTerm, setCatalogTerm] = useState("");
  const [catalogTarget, setCatalogTarget] = useState<"main" | "line">("main");
  const [quoteDate, setQuoteDate] = useState(() => new Date().toISOString().split("T")[0]);

  /* Saved state / connections */
  const [savedQuoteId, setSavedQuoteId] = useState<string | null>(null);
  const [linkedInvoice, setLinkedInvoice] = useState<{ id: string; invoice_number: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [invoiceOpen, setInvoiceOpen] = useState(false);

  const discipline = useMemo(
    () => resolveDiscipline({ pool: null, customProduct: { type: productType, name: product.name }, extras: { productType: productType.toLowerCase() } }),
    [productType, product.name]
  );
  const disciplineCfg = useMemo(() => getDisciplineConfig(discipline as any), [discipline]);

  /* The document's edited values, read back from its edit fields —
   * the same reconciliation the studio's save performs. */
  const finalProductName = editableTexts["product-name"] ?? product.name;
  const finalBasePrice = editablePrices["base-price"] ?? (Number(product.price) || 0);
  const itemsTotal = useMemo(() => customItems.reduce((s, l) => s + (Number(l.price) || 0), 0), [customItems]);
  const calculatedTotal = finalBasePrice + itemsTotal;
  const finalTotal = editableQuoteAmount || calculatedTotal;

  // While the total has not been typed by hand, it tracks the live
  // calculation (the studio's seeded-total rule).
  useEffect(() => {
    if (!totalTouchedRef.current) setEditableQuoteAmount(calculatedTotal);
  }, [calculatedTotal]);

  const extrasForDocument = useMemo(() => ({
    productType: productType.toLowerCase(),
    extrasTotal: itemsTotal,
    totalPrice: finalTotal,
    extrasBreakdown: [] as any[],
  }), [productType, itemsTotal, finalTotal]);

  /* The studio's per-line erase helpers, with the same definitions the
   * studio keeps, fed by this builder's own state: the effective price
   * of an added-feature line, the sum of the erased ones, and the
   * erase/restore toggle (the total moves at once and is treated as
   * editor-set, exactly as in the studio). The builder's own lines are
   * custom items (removable in place), so its extras breakdown is
   * empty and the sum is 0 here — the document still renders the
   * studio's erase controls whenever a host feeds it breakdown or
   * option lines. */
  const extraLinePrice = (x: any, i: number): number => {
    const ep = editablePrices as Record<string, number>;
    let price = ep[`extra-${i}`] ?? x?.price;
    if (String(x?.name).includes('Screen Enclosure') && ep['enclosure-price'] != null) price = ep['enclosure-price'];
    else if (String(x?.name).includes('sq ft') && ep['paver-price'] != null) price = ep['paver-price'];
    return Number(price) || 0;
  };
  const hiddenExtrasSum = (): number =>
    ((extrasForDocument?.extrasBreakdown || []) as any[]).reduce(
      (s, x, i) => (hiddenLines.has(`extra-${i}`) ? s + extraLinePrice(x, i) : s),
      0
    );
  const handleToggleLine = (key: string, price: number) => {
    const erasing = !hiddenLines.has(key);
    setHiddenLines(prev => {
      const next = new Set(prev);
      if (erasing) next.add(key);
      else next.delete(key);
      return next;
    });
    totalTouchedRef.current = true;
    setEditableQuoteAmount(a => Math.max(0, (a || calculatedTotal) + (erasing ? -price : price)));
  };

  const customProductForDocument = useMemo(
    () => ({ name: product.name, price: Number(product.price) || 0, type: productType, image: product.image }),
    [product, productType]
  );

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
      toast({ title: "Catalogue unavailable", description: "Products could not be loaded; you can still create every line from zero on the document.", variant: "destructive" });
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
      // The document's own edits for a previous product no longer apply.
      setEditableTexts((prev) => { const next = { ...prev }; delete next["product-name"]; return next; });
      setEditablePrices((prev) => { const next = { ...prev }; delete next["base-price"]; return next; });
      if (p.image) setMainImage(p.image);
    } else {
      setCustomItems((prev) => [...prev, { id: crypto.randomUUID(), name: p.name, price: p.price, image: p.image }]);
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
    setSurveyData((prev) => ({ ...prev, name: c.name || "", email: c.email || "", phone: c.phone || "", address: c.address || "" }));
    setCustomerHits([]);
    setCustomerTerm("");
  };

  /* ---------------- document line handlers ---------------- */
  const handleAddCustomItem = () => {
    const id = (typeof crypto !== "undefined" && "randomUUID" in crypto)
      ? crypto.randomUUID()
      : `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setCustomItems((prev) => [...prev, { id, name: "Custom Item", price: 0 }]);
  };
  const handleUpdateCustomItem = (id: string, patch: Partial<QuoteCustomItem>) => {
    setCustomItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  };
  const handleRemoveCustomItem = (id: string) => {
    setCustomItems((prev) => prev.filter((i) => i.id !== id));
  };
  const handleImageOverride = (key: string, dataUrl: string) => {
    setImageOverrides((prev) => ({ ...prev, [key]: dataUrl }));
    if (key.startsWith("custom-")) {
      const id = key.slice("custom-".length);
      setCustomItems((prev) => prev.map((i) => (i.id === id ? { ...i, image: dataUrl } : i)));
    }
  };
  const handleCropChange = (key: string, settings: ImageCropSettings) => {
    setImageCropSettings((prev) => ({ ...prev, [key]: settings }));
  };

  const startOver = () => {
    setSurveyData(emptySurveyData());
    setProduct({ name: "", price: 0, source: "zero" });
    setCustomItems([]);
    setEditableTexts({});
    setEditablePrices({});
    setHiddenSections(new Set());
    setHiddenLines(new Set());
    setImageOverrides({});
    setImageCropSettings({});
    setMainImage("");
    totalTouchedRef.current = false;
    setEditableQuoteAmount(0);
    setSaunaSelected(false);
    setSavedQuoteId(null);
    setLinkedInvoice(null);
    setCustomerTerm("");
    setCatalogTerm("");
  };

  /* ---------------- snapshot / save ---------------- */
  const buildSnapshot = (): Omit<SavedQuoteSnapshot, "id" | "savedAt"> => ({
    label: `${finalProductName || "Custom Quote"}${surveyData.name ? ` — ${surveyData.name}` : ""}`,
    total: finalTotal,
    productName: finalProductName || "Custom Quote",
    surveyData: { ...surveyData },
    selectedOptions: [],
    editableTexts,
    editablePrices,
    editableQuoteAmount: finalTotal,
    hiddenSections: Array.from(hiddenSections),
    hiddenLines: Array.from(hiddenLines),
    customItems: customItems.map((i) => ({ ...i })),
    imageOverrides,
    imageCropSettings,
    mainImage: mainImage || "",
    pool: null,
    customProduct: { name: finalProductName, price: finalBasePrice, type: productType, image: product.image },
    extras: {
      productType: productType.toLowerCase(),
      extrasTotal: itemsTotal,
      totalPrice: finalTotal,
      extrasBreakdown: [],
    },
  });

  const saveQuote = async () => {
    if (!surveyData.name.trim() || !surveyData.email.trim()) {
      toast({ title: "Customer required", description: "Fill the customer's name and email on the document first.", variant: "destructive" });
      return;
    }
    if (!finalProductName.trim()) {
      toast({ title: "Product required", description: "Load a catalogue product or type the product name on the document first.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const id = crypto.randomUUID();
      const { error } = await supabase.from("user_quotations").insert({
        id,
        user_id: user?.id || null,
        name: surveyData.name,
        email: surveyData.email,
        phone: surveyData.phone || null,
        address: surveyData.address || null,
        yard_size: null,
        soil_type: null,
        access_width: null,
        utility_lines: null,
        special_requests: null,
        timeline: null,
        budget: null,
        pool_model: finalProductName,
        pool_price: finalBasePrice,
        pool_category: productType,
        selected_options: customItems.map((l) => ({ name: l.name, description: "", price: Number(l.price) || 0, quantity: 1, unit_price: Number(l.price) || 0 })),
        total_quote_amount: finalTotal,
        recommendations: includedItemsFor(discipline, productType),
        uploaded_image_url: null,
        processed_image_url: null,
        gala_user_id: null,
        status: "pending",
      } as any);
      if (error) throw error;
      // File the same quote in the quote gallery and cache the customer,
      // exactly as the studio's own save does.
      saveQuoteSnapshot(user?.id, buildSnapshot());
      cacheCustomerFromQuote({ name: surveyData.name, email: surveyData.email, phone: surveyData.phone, address: surveyData.address, quoteAmount: finalTotal, poolModel: finalProductName });
      setSavedQuoteId(id);
      toast({ title: "Quote Saved", description: "The quote is filed with the other quotes, unsent. It can now generate its invoice and its contract." });
    } catch (error) {
      console.error("Quote Builder save failed:", error);
      toast({ title: "Save Failed", description: "The quote could not be saved. Please try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  /* ---------------- PDF — the studio's own html2pdf call, on this document ---------------- */
  const downloadPdf = async () => {
    const quoteElement = document.querySelector("[data-quote-content]") as HTMLElement | null;
    if (!quoteElement) {
      // Never fail silently: a click with no visible result reads as a
      // dead button (defect #2 cure, 2026-12-15 — ported here from
      // SurveyQuoteTool.handleDownloadPDF, where it was first applied).
      toast({ title: "PDF failed", description: "The quote document is not on screen yet. Open the quote and try again.", variant: "destructive" });
      return;
    }
    if (downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      const html2pdf = (await import("html2pdf.js")).default;
      const rawName = (finalProductName || "Quote").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-");
      // Bound the raster exactly as the quote tool's cured handler does:
      // a flat scale of 2 over the whole quote document overflows the
      // canvas limits of mobile Safari (8192px per side, ~16.7M px total
      // area) on any tall quote, and generation dies there with nothing
      // to show for the click. Shrink the scale just enough for the
      // canvas to fit; ordinary quotes keep scale 2.
      const docW = quoteElement.scrollWidth || quoteElement.offsetWidth || 0;
      const docH = quoteElement.scrollHeight || quoteElement.offsetHeight || 0;
      const scale = Math.max(0.5, Math.min(2,
        8192 / Math.max(docH, 1),
        Math.sqrt(16777216 / Math.max(docW * docH, 1))));
      const opt = {
        margin: 0,
        filename: `Wonderlands-Quote-${rawName}.pdf`,
        image: { type: "jpeg" as const, quality: 0.98 },
        html2canvas: { scale, useCORS: true, backgroundColor: "#ffffff" },
        jsPDF: { unit: "mm", format: "a4", orientation: "portrait" as const },
        pagebreak: { mode: ["css", "legacy"] },
      };
      // A stalled image load can leave html2canvas waiting forever, which
      // latches this button's spinner for the rest of the session. Race
      // it: on a genuine stall the button frees up with the failure
      // toast below instead of dying in place.
      await Promise.race([
        html2pdf().set(opt).from(quoteElement).save(),
        new Promise<never>((_, reject) => {
          window.setTimeout(() => reject(new Error("PDF generation timed out")), 90000);
        }),
      ]);
      toast({ title: "PDF downloaded", description: "The quote was saved as a PDF file, exactly as shown." });
    } catch (error) {
      console.error("PDF download failed:", error);
      toast({ title: "PDF failed", description: "The PDF could not be generated. Please try again.", variant: "destructive" });
    } finally {
      setDownloadingPdf(false);
    }
  };

  /* ---------------- connections: invoice + contract ---------------- */
  const builderLineItems = () => [
    { description: finalProductName, quantity: 1, unit_price: finalBasePrice, total: finalBasePrice },
    ...customItems.map((l) => ({ description: l.name, quantity: 1, unit_price: Number(l.price) || 0, total: Number(l.price) || 0 })),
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
      clientName: surveyData.name,
      clientEmail: surveyData.email,
      projectAddress: surveyData.address,
      clientAddress: surveyData.address,
      proposalNo,
      proposalDate: proposalDateSource.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
      contractPrice: `$${Math.round(Number(finalTotal) || 0).toLocaleString()}`,
      equip,
      feat,
      doc: contractDocForDiscipline(discipline),
    });
  };

  return (
    <div className="space-y-6">
      {/* Toolbar — loading and actions only. The form is the document below. */}
      <Card className="border border-neutral-200 bg-white shadow-sm">
        <CardContent className="pt-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-black">Quote Builder</h3>
              <p className="text-sm text-neutral-600 max-w-2xl">
                The document below is the quote — the app's own instant-quote format, empty and ready.
                Type on it directly: customer, product, lines and total are edited in place, and what
                you see is exactly the final file. Use this toolbar only to find a customer, load a
                catalogue product, or run an action.
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={startOver} className="text-neutral-500">
              <RotateCcw className="h-4 w-4 mr-1" /> Start again (empty document)
            </Button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Customer search */}
            <div className="relative">
              <Label className="text-neutral-700">Find an existing customer</Label>
              <div className="relative mt-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" />
                <Input value={customerTerm} onChange={(e) => void searchCustomers(e.target.value)} placeholder="Search customers…" className="pl-9 bg-white text-black" />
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
              <p className="text-xs text-neutral-500 mt-1">…or type a new customer straight onto the document.</p>
            </div>

            {/* Catalogue load */}
            <div className="relative">
              <Label className="text-neutral-700">Load from the catalogue</Label>
              <div className="flex gap-2 mt-1 mb-2">
                <Button type="button" size="sm" variant={catalogTarget === "main" ? "default" : "outline"} onClick={() => setCatalogTarget("main")}>As the main product</Button>
                <Button type="button" size="sm" variant={catalogTarget === "line" ? "default" : "outline"} onClick={() => setCatalogTarget("line")}>As a feature line</Button>
              </div>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" />
                <Input value={catalogTerm} onChange={(e) => setCatalogTerm(e.target.value)} placeholder="Search pools and products…" className="pl-9 bg-white text-black" />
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
              <p className="text-xs text-neutral-500 mt-1">Name, image and price come in with it — then edit them on the document.</p>
            </div>

            {/* Type + date */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-neutral-700">Product type</Label>
                <Select value={productType} onValueChange={setProductType}>
                  <SelectTrigger className="bg-white text-black mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent>{PRODUCT_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-neutral-700">Quote date (for the contract)</Label>
                <Input type="date" value={quoteDate} onChange={(e) => setQuoteDate(e.target.value)} className="bg-white text-black mt-1" />
              </div>
            </div>
          </div>

          {savedQuoteId && (
            <div className="flex items-center gap-2 rounded-md bg-green-50 border border-green-200 px-3 py-2 text-sm text-green-900">
              <CheckCircle2 className="h-4 w-4" />
              Quote saved{linkedInvoice ? ` · Invoice ${linkedInvoice.invoice_number} linked` : ""}. It now generates its invoice and its contract.
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => void saveQuote()} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />} Save Quote
            </Button>
            <Button variant="outline" onClick={() => void downloadPdf()} disabled={downloadingPdf}>
              {downloadingPdf ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Download className="h-4 w-4 mr-2" />} Download PDF
            </Button>
            <Button variant="outline" disabled={!savedQuoteId} onClick={() => setInvoiceOpen(true)}>
              <Receipt className="h-4 w-4 mr-2" /> Generate Invoice
            </Button>
            <Button variant="outline" disabled={!savedQuoteId} onClick={() => void createContract()}>
              <FileSignature className="h-4 w-4 mr-2" /> Create Contract
            </Button>
            <span className="text-sm text-neutral-600 ml-auto">
              Base {money(finalBasePrice)} · Features {money(itemsTotal)} · <span className="font-semibold text-black">Total {money(finalTotal)}</span>
            </span>
          </div>
          {!savedQuoteId && <p className="text-xs text-neutral-500">Save the quote first — the invoice and the contract generate from the saved record, so the customer, lines and totals carry across.</p>}
        </CardContent>
      </Card>

      {/* The document itself — the form, the preview and the PDF source in one. */}
      <div className="rounded-lg border border-neutral-200 shadow-sm overflow-hidden">
        <QuoteDocument
          pool={null}
          customProduct={customProductForDocument}
          extras={extrasForDocument}
          surveyData={surveyData}
          setSurveyData={setSurveyData}
          surveyDocs={[]}
          backyardPhotoNames={[]}
          selectedOptions={[]}
          customItems={customItems}
          onAddCustomItem={handleAddCustomItem}
          onUpdateCustomItem={handleUpdateCustomItem}
          onRemoveCustomItem={handleRemoveCustomItem}
          editableTexts={editableTexts}
          setEditableTexts={setEditableTexts}
          editablePrices={editablePrices}
          setEditablePrices={setEditablePrices}
          hiddenSections={hiddenSections}
          setHiddenSections={setHiddenSections}
          hiddenLines={hiddenLines}
          onToggleLine={handleToggleLine}
          extraLinePrice={extraLinePrice}
          hiddenExtrasSum={hiddenExtrasSum}
          imageOverrides={imageOverrides}
          imageCropSettings={imageCropSettings}
          onImageOverride={handleImageOverride}
          onCropChange={handleCropChange}
          mainImage={mainImage}
          setMainImage={setMainImage}
          editableQuoteAmount={editableQuoteAmount}
          setEditableQuoteAmount={setEditableQuoteAmount}
          onTotalTouched={() => { totalTouchedRef.current = true; }}
          solarInputs={solarInputs}
          setSolarInputs={setSolarInputs}
          solarLines={solarLines}
          setSolarLines={setSolarLines}
          saunaSelected={saunaSelected}
          setSaunaSelected={setSaunaSelected}
          isEditMode={true}
          discipline={discipline}
          disciplineCfg={disciplineCfg}
          displayPool={null}
          subjectPoolInfo={null}
          isSolar={discipline === "solar"}
          calculateQuote={() => calculatedTotal}
        />
      </div>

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
