import * as React from "react";
import { saunas } from "@/data/saunaData";

// The Exclusive Sauna Offer is one named, real model: the Pinnacle 4 Person
// Barrel Sauna (4 persons, 6.0kW heater, 72"W barrel — the offer's own
// published specs). Its price is that model's real platform retail, never a
// flat figure (founder ruling 2026-11-19).
const EXCLUSIVE_SAUNA_MODEL = saunas.find((s) => s.name.startsWith("Pinnacle"));
const EXCLUSIVE_SAUNA_NAME = EXCLUSIVE_SAUNA_MODEL?.name ?? "Barrel Sauna";
// The offer price never drops below the $15,000 it carried before the offer was
// named to this model: the 2x basis is a floor, never a reason to lower a price
// (founder rule, 2026-11-19). Price = the greater of the model's retail and $15,000.
const EXCLUSIVE_SAUNA_PRICE = Math.max(EXCLUSIVE_SAUNA_MODEL?.price ?? 0, 15000);
const { useState, useEffect, useRef } = React;
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";  
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { removeBackground, loadImage } from "@/utils/backgroundRemoval";
import { useToast } from "@/hooks/use-toast";
import { Upload, MapPin, Home, Waves, DollarSign, FileImage, Loader2, Settings, Camera, FileText, LogIn, Phone, Mail, Download, Printer, Receipt, Clock, CreditCard, FolderOpen, Trash2 } from "lucide-react";
import PoolCustomizationOptions from "./PoolCustomizationOptions";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { calculatePaverPrice, calculatePaverArea } from "@/data/paverData";
import { cacheCustomerFromQuote } from "@/hooks/useCustomerCache";
import { listSavedQuotes, saveQuoteSnapshot, deleteSavedQuote, readQuoteWip, writeQuoteWip, clearQuoteWip, type SavedQuoteSnapshot } from "@/components/quote/quoteGallery";
import { useOptionalShoppingCart } from "@/components/ShoppingCartProvider";
import { mergeCartIntoExtras } from "@/lib/cartQuoteLines";
import { resolveDiscipline, getDisciplineConfig } from "@/lib/quoteDisciplines";
import { findProductInfo } from "@/data/poolProductLookup";
import { quoteLineImage, CUSTOM_POOL_IMAGE } from "@/lib/design/sceneQuoteCatalog";
import { getPaverDisplayInfoByName, paverDisplaySummary } from "@/lib/paverDisplay";

// Every photo the platform holds for a pool model, from the model's own
// asset set (its main shot plus gallery, specs, installed and alternate
// views of that same model), so the quote prints a gallery of the
// selected model and not only a single photo.
const poolAssetUrls = import.meta.glob('/src/assets/pools/**/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const GALLERY_VARIANT_SUFFIXES = ['new', 'main', 'gallery', 'specs', 'installed', 'perspective', 'optimized', 'pool'];
const slugifyModelName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
export function getPoolModelImages(model?: string | null, mainImage?: string): string[] {
  const out: string[] = [];
  const push = (u?: string) => { if (u && !out.includes(u)) out.push(u); };
  push(mainImage);
  if (model) {
    const modelSlug = slugifyModelName(model);
    const matches: { url: string; rank: number }[] = [];
    for (const [path, url] of Object.entries(poolAssetUrls)) {
      const stem = slugifyModelName((path.split('/').pop() || '').replace(/\.webp$/i, ''));
      if (stem === modelSlug) { matches.push({ url, rank: 0 }); continue; }
      if (stem.startsWith(modelSlug)) {
        const rest = stem.slice(modelSlug.length);
        const variantIdx = GALLERY_VARIANT_SUFFIXES.findIndex(v => rest.startsWith(v));
        if (variantIdx >= 0) matches.push({ url, rank: 1 + variantIdx });
      }
    }
    matches.sort((a, b) => a.rank - b.rank).forEach(m => push(m.url));
  }
  return out.slice(0, 4);
}
import { unionContractLines, splitEquipFeat, openContractPage, stashQuoteLinesForInvoice, contractLineKey, contractDocForDiscipline, stashQuoteDocTypeForInvoice } from "@/lib/contractLink";
/** Pool-type products (case-insensitive: studios send "pool"). */
const isPoolType = (t?: string) => ["pool", "spa", "tanning ledge"].includes(String(t || "").toLowerCase());
import { DEFAULT_SOLAR_INPUTS, linesTotal, lineTotal, type SolarQuoteInputs, type SolarQuoteLine } from "@/lib/solar/solarQuote";
import SolarQuoteSection from "./quote/SolarQuoteSection";

import { OptimizedImage } from "./OptimizedImage";
import ImageCard from "./ImageCard";
import ExclusiveSaunaOffer from "./ExclusiveSaunaOffer";
import ImageUploadOverlay, { type ImageCropSettings } from "./ImageUploadOverlay";
const poolHeaterImg = "/media/34a72b4b-56fe-42f6-b7cc-5ace54914636.webp";
import fenceQuoteImage from "@/assets/fencing/fence-quote-image.webp";
import aluminumPanelImage from "@/assets/fencing/aluminum-panel-2.webp";
import grassLightGreen from '@/assets/turf/grass-light-green.avif';
import grassDarkGreen from '@/assets/turf/grass-dark-green.avif';
import grassNaturalGreen from '@/assets/turf/grass-natural-green.avif';
import grassEmerald from '@/assets/turf/grass-emerald.avif';
import grassOlive from '@/assets/turf/grass-olive.avif';
// Jets intentionally have no image in the quote
interface Pool {
  model: string;
  price: number;
  category: 'premium' | 'deluxe' | 'standard' | 'compact';
  dimensions?: string;
  depth?: string;
  image?: string;
  warrantyYears?: number | string;
}
interface PoolOption {
  id: string;
  name: string;
  description: string;
  price: number;
  category: 'waterline' | 'jets' | 'heating' | 'covers' | 'decorative' | 'screen-enclosure';
}
interface SurveyQuoteToolProps {
  pool: Pool | null;
  isOpen: boolean;
  onClose: () => void;
  extras?: any;
  customProduct?: {
    name: string;
    price: number;
    type: string;
    image?: string;
  };
  /** True when opened over the full-screen 3D designer; closing returns to the design. */
  aboveDesigner?: boolean;
}
interface SurveyData {
  name: string;
  email: string;
  phone: string;
  address: string;
  yardSize: string;
  soilType: string;
  accessWidth: string;
  utilityLines: string;
  specialRequests: string;
  timeline: string;
  budget: string;
  deckWidth: string;
}
// Price/number field that edits as plain text in a local buffer and commits the
// parsed number on blur/Enter. Controlled <input type="number"> fields fought the
// iOS keyboard on every keystroke (caret resets piled digits/zeros in front and
// re-rendered the whole quote page, which read as a freeze). Typing here touches
// only this field; totals update once, when the field loses focus.
const PriceInput = ({ value, onCommit, className }: { value: number; onCommit: (n: number) => void; className?: string }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft !== null ? draft : (Number.isFinite(value) ? String(value) : '');
  return (
    <input
      type="text"
      inputMode="decimal"
      value={shown}
      onFocus={(e) => { setDraft(Number.isFinite(value) ? String(value) : ''); const el = e.target; requestAnimationFrame(() => el.select()); }}
      onChange={(e) => setDraft(e.target.value.replace(/[^0-9.]/g, ''))}
      onBlur={() => { if (draft !== null) { onCommit(draft.trim() === '' ? 0 : (Number(draft) || 0)); setDraft(null); } }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      className={className}
    />
  );
};

const SurveyQuoteTool = ({
  pool: poolProp,
  isOpen,
  onClose,
  customProduct: customProductProp,
  extras: extrasProp,
  aboveDesigner = false
}: SurveyQuoteToolProps) => {
  const {
    user
  } = useAuth();
  const navigate = useNavigate();

  // Restored snapshot (from the quote gallery) overrides incoming props
  const [restored, setRestored] = useState<SavedQuoteSnapshot | null>(null);
  const pool = restored ? restored.pool : poolProp;
  const customProduct = restored ? restored.customProduct : customProductProp;
  const baseExtras = restored ? restored.extras : extrasProp;
  // Every product in the shopping list must appear in the quote, whatever its category
  const cart = useOptionalShoppingCart();
  const extras = React.useMemo(
    () =>
      restored
        ? baseExtras
        : mergeCartIntoExtras(baseExtras, cart?.cartItems, pool?.model || customProduct?.name || null),
    [restored, baseExtras, cart?.cartItems, pool?.model, customProduct?.name]
  );

  // Identity of the quote context this tool was opened with. The
  // work-in-progress draft (see quoteGallery) is stored under this
  // signature, so reopening the same product restores the in-progress
  // edits while a different product still starts fresh. The signature
  // also fingerprints the source line items themselves (the merged
  // extras breakdown, which already includes the shopping-list lines):
  // taking a feature OUT of the configurator or the order desk changes
  // the fingerprint, so a draft saved against the old order can never
  // be restored over the new one — the quote always rebuilds from the
  // current configuration. (Founder defect, 2026-11-30: removing a
  // sink in the Order Desk and regenerating restored the old quote,
  // sink included, because the signature named only the anchor
  // product.)
  const wipSignature = [
    poolProp?.model || customProductProp?.name || '',
    poolProp?.category || customProductProp?.type || '',
    (extrasProp as any)?.productType || '',
    String((extras as any)?.extrasTotal ?? ''),
    ...((extras?.extrasBreakdown || []) as any[]).map(
      (x: any) => `${x?.name ?? ''}:${Number(x?.price) || 0}`
    ),
  ].join('|');

  // Category registry: title, inclusions and warranties for this product only
  const baseDiscipline = resolveDiscipline({ pool, customProduct, extras });
  const [solarInputs, setSolarInputs] = useState<SolarQuoteInputs>(DEFAULT_SOLAR_INPUTS);
  const [solarLines, setSolarLines] = useState<SolarQuoteLine[]>([]);

  // Quote gallery state
  const [showGallery, setShowGallery] = useState(false);
  // Dedicated portal host so React never fights other libraries over document.body children
  const [galleryHost, setGalleryHost] = useState<HTMLElement | null>(null);
  React.useEffect(() => {
    const el = document.createElement('div');
    el.setAttribute('data-quote-gallery-host', '');
    document.body.appendChild(el);
    setGalleryHost(el);
    return () => {
      setGalleryHost(null);
      el.remove();
    };
  }, []);
  const [savedQuotes, setSavedQuotes] = useState<SavedQuoteSnapshot[]>([]);
  const [currentQuoteId, setCurrentQuoteId] = useState<string | null>(null);

  
  // Debug: Log all received props when component opens
  useEffect(() => {
    if (isOpen) {
      console.log('🔍 SurveyQuoteTool OPENED WITH:', {
        pool: pool,
        poolPrice: pool?.price,
        customProduct: customProduct,
        extrasTotal: extras?.extrasTotal,
        extrasBreakdown: extras?.extrasBreakdown,
        extras: extras
      });
    }
  }, [isOpen, pool, customProduct, extras]);
  
  // Load cached form data on mount
  const loadCachedData = (): Partial<SurveyData> => {
    try {
      const cacheKey = user?.id ? `quote_form_${user.id}` : 'quote_form_guest';
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        return JSON.parse(cached);
      }
    } catch (error) {
      console.error('Error loading cached form data:', error);
    }
    return {};
  };

  const [surveyData, setSurveyData] = useState<SurveyData>(() => {
    const cached = loadCachedData();
    return {
      name: cached.name || "",
      email: cached.email || user?.email || "",
      phone: cached.phone || "",
      address: cached.address || "",
      yardSize: cached.yardSize || "",
      soilType: cached.soilType || "",
      accessWidth: cached.accessWidth || "",
      utilityLines: cached.utilityLines || "",
      specialRequests: cached.specialRequests || "",
      timeline: cached.timeline || "",
      budget: cached.budget || "",
      deckWidth: cached.deckWidth || "3"
    };
  });
  const [uploadedImage, setUploadedImage] = useState<File | null>(null);
  const [surveyDocs, setSurveyDocs] = useState<File[]>([]);
  const [backyardPhotoNames, setBackyardPhotoNames] = useState<string[]>([]);
  const [processedImage, setProcessedImage] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [showQuote, setShowQuote] = useState(false);
  const [selectedOptions, setSelectedOptions] = useState<PoolOption[]>([]);
  const [currentStep, setCurrentStep] = useState<'survey' | 'options' | 'quote'>('survey');
  const [isSaving, setIsSaving] = useState(false);
  const [showAuthPrompt, setShowAuthPrompt] = useState(false);
  const [saunaSelected, setSaunaSelected] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState("");
  const [editableQuoteAmount, setEditableQuoteAmount] = useState<number>(0);
  // True only when the admin types the total by hand in Edit Mode; while false,
  // the seeded total tracks calculateQuote() as items are added or prices edited.
  const quoteTotalTouchedRef = useRef(false);
  // When Edit Mode is entered on a quote restored from a saved snapshot, the
  // snapshot's stored total is authoritative. The live calculation at entry
  // (which re-derives the base from the anchor product's catalogue price)
  // and the stored total are captured here, and while editing, the total may
  // only move by the DELTA of the live calculation from that baseline — the
  // anchor's catalogue base is never added on top of the saved total.
  const restoredBaselineRef = useRef<{ calc: number; total: number } | null>(null);
  const [hiddenSections, setHiddenSections] = useState<Set<string>>(new Set());
  // Individual quote lines erased in Edit Mode, one at a time (founder,
  // 2026-11-30: "quotes aren't allowing to erase one element at a time").
  // Keyed exactly like editablePrices: `option-${i}` for selected options,
  // `extra-${i}` for added-feature lines. An erased line leaves the
  // document, the totals and every built line-item list; it stays visible
  // (dimmed, with a restore control) only inside Edit Mode.
  const [hiddenLines, setHiddenLines] = useState<Set<string>>(new Set());
  const [editableTexts, setEditableTexts] = useState<Record<string, string>>({});
  const [editablePrices, setEditablePrices] = useState<Record<string, number>>({});
  const [isGeneratingInvoice, setIsGeneratingInvoice] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [imageOverrides, setImageOverrides] = useState<Record<string, string>>({});
  const [imageCropSettings, setImageCropSettings] = useState<Record<string, ImageCropSettings>>({});
  // The quote's main/cover image: a quote-level image (data URL or URL) set
  // from the main image control at the top of the quote document. It is NOT
  // tied to the product section, so removing that section can no longer
  // erase the quote's main image. Saved with the quote snapshot.
  const [mainImage, setMainImage] = useState<string>("");

  // Custom extra items added by admin in Edit Mode
  type CustomQuoteItem = { id: string; name: string; price: number; image?: string };
  const [customItems, setCustomItems] = useState<CustomQuoteItem[]>([]);

  // A quote composed from another product's card (for example a finish) can
  // still carry a pool among its added items. When it does, the pool is the
  // product of the quote: the document takes the pool format, the pool
  // specifications and the pool build time, however the quote was started.
  const baseIsCatalogPool = !!pool && !!pool.model && findProductInfo(pool.model)?.category === "Pool";
  const subjectPoolInfo = (!baseIsCatalogPool && !(customProduct && isPoolType(customProduct.type)))
    ? ([...customItems.map((ci) => ci?.name), ...((extras?.extrasBreakdown || []) as any[]).map((l: any) => l?.name)]
        .map((n) => (n ? findProductInfo(String(n)) : undefined))
        .find((info) => info && info.category === "Pool") || null)
    : null;
  const displayPool = subjectPoolInfo
    ? { model: subjectPoolInfo.name, dimensions: subjectPoolInfo.dimensions, depth: subjectPoolInfo.depth, price: subjectPoolInfo.price, image: subjectPoolInfo.image }
    : pool;
  const discipline = (subjectPoolInfo ? "pool" : baseDiscipline) as typeof baseDiscipline;
  const disciplineCfg = getDisciplineConfig(discipline);
  const isSolar = discipline === 'solar';

  const handleAddCustomItem = () => {
    const id = (typeof crypto !== 'undefined' && 'randomUUID' in crypto)
      ? crypto.randomUUID()
      : `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setCustomItems(prev => [...prev, { id, name: 'Custom Item', price: 0 }]);
  };
  const handleUpdateCustomItem = (id: string, patch: Partial<CustomQuoteItem>) => {
    setCustomItems(prev => prev.map(i => (i.id === id ? { ...i, ...patch } : i)));
  };
  const handleRemoveCustomItem = (id: string) => {
    setCustomItems(prev => prev.filter(i => i.id !== id));
  };

  const handleImageOverride = (key: string, dataUrl: string) => {
    setImageOverrides(prev => ({ ...prev, [key]: dataUrl }));
    // If this image override is for a custom item, persist it onto the item
    if (key.startsWith('custom-')) {
      const id = key.slice('custom-'.length);
      setCustomItems(prev => prev.map(i => (i.id === id ? { ...i, image: dataUrl } : i)));
    }
  };
  const handleCropChange = (key: string, settings: ImageCropSettings) => {
    setImageCropSettings(prev => ({ ...prev, [key]: settings }));
  };
  
  // Autofill state
  const [autofillPasscode, setAutofillPasscode] = useState("");
  const [isAutofillUnlocked, setIsAutofillUnlocked] = useState(false);
  const [previousCustomers, setPreviousCustomers] = useState<any[]>([]);
  const [showAutofillPanel, setShowAutofillPanel] = useState(false);
  
  const {
    toast
  } = useToast();

  // Autofill: unlock customer database with passcode
  const handleUnlockAutofill = async () => {
    if (autofillPasscode === "MAGICWONDER") {
      const { data, error } = await supabase
        .from('customer_cache' as any)
        .select('*')
        .order('name');
      if (!error && data) {
        setPreviousCustomers(data as any[]);
        setIsAutofillUnlocked(true);
        toast({ title: "Database Unlocked", description: "Select a customer to autofill the form." });
      } else {
        toast({ title: "Error", description: "Could not fetch customer data.", variant: "destructive" });
      }
    } else {
      toast({ title: "Invalid Passcode", description: "Please enter the correct passcode.", variant: "destructive" });
    }
    setAutofillPasscode("");
  };

  const handleAutofillCustomer = (customerId: string) => {
    const customer = previousCustomers.find((c: any) => c.id === customerId);
    if (customer) {
      setSurveyData(prev => ({
        ...prev,
        name: customer.name || prev.name,
        email: customer.email || prev.email,
        phone: customer.phone || prev.phone,
        address: customer.address || prev.address,
      }));
      toast({ title: "Form Autofilled", description: `Data for ${customer.name} applied.` });
    }
  };


  // Cache form data whenever it changes
  useEffect(() => {
    if (isOpen && (surveyData.name || surveyData.email || surveyData.address)) {
      try {
        const cacheKey = user?.id ? `quote_form_${user.id}` : 'quote_form_guest';
        localStorage.setItem(cacheKey, JSON.stringify(surveyData));
      } catch (error) {
        console.error('Error caching form data:', error);
      }
    }
  }, [surveyData, user, isOpen]);

  // Toggle a global flag so other components (e.g., RightNavigation) can react when the quote dialog is open.
  // The (re)initialisation below runs ONLY on the closed→open transition.
  // This effect used to re-run its full state reset whenever user?.id
  // changed mid-session, and after any page reload it started from a blank
  // quote even though the auto-save had persisted the edits — the two
  // halves of the lost-edits defect (founder, 2026-11-24). Now a saved
  // work-in-progress draft for this quote context is restored instead;
  // the fresh start runs only when no draft exists.
  const openInitRef = useRef(false);
  useEffect(() => {
    if (isOpen) {
      document.body.dataset.quoteOpen = 'true';
      if (!openInitRef.current) {
        openInitRef.current = true;
        const wip = readQuoteWip(user?.id, wipSignature);
        if (wip) {
          applySnapshotState(wip);
          setCurrentStep('quote');
          setSavedQuotes(listSavedQuotes(user?.id));
          toast({ title: "Edits restored", description: "Your in-progress quote edits were restored." });
        } else {
          // Reset editable quote amount when dialog opens to ensure fresh calculation
          setEditableQuoteAmount(0);
          // Reset custom items when dialog opens
          setCustomItems([]);
          setHiddenLines(new Set());
          setMainImage("");
          setSolarLines([]);
          // Fresh session: drop any previously restored snapshot
          setRestored(null);
          restoredBaselineRef.current = null;
          setCurrentQuoteId(null);
          setSavedQuotes(listSavedQuotes(user?.id));
        }
      }
    } else {
      openInitRef.current = false;
      delete document.body.dataset.quoteOpen;
    }
    return () => {
      delete document.body.dataset.quoteOpen;
    };
  }, [isOpen, user?.id]);
  const handleImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadedImage(file);
    setIsProcessing(true);
    try {
      const imageElement = await loadImage(file);
      const processedBlob = await removeBackground(imageElement);
      const processedUrl = URL.createObjectURL(processedBlob);
      setProcessedImage(processedUrl);
      toast({
        title: "Success!",
        description: "Background removed successfully from your yard photo."
      });
    } catch (error) {
      console.error("Background removal failed:", error);
      toast({
        title: "Processing Note",
        description: "Background removal had issues, but we'll use your original image for the survey.",
        variant: "destructive"
      });
    } finally {
      setIsProcessing(false);
    }
  };
  // "Print" now produces the same PDF as Download (exact colours, no browser print dialog).
  const handlePrintQuote = () => { void handleDownloadPDF(); };

  /** One line-item list for invoice + email, built from the quote AS EDITED
   *  (passcode price/name overrides, custom items, hidden sections respected). */
  const buildQuoteLineItems = () => {
    const ep = editablePrices as Record<string, number>;
    const et = editableTexts as Record<string, string>;
    const items: { description: string; quantity: number; unit_price: number; total: number; image?: string | null }[] = [];
    const add = (description: string, price: number, image?: string | null) => {
      const p = Number(price) || 0;
      items.push({ description, quantity: 1, unit_price: p, total: p, ...(image ? { image } : {}) });
    };
    if (isSolar && solarLines.length > 0 && !hiddenSections.has('product-details')) {
      solarLines.forEach(l => items.push({ description: l.qty === 1 ? l.item : `${l.item} (${l.qty} × $${Number(l.unitPrice).toLocaleString()})`, quantity: 1, unit_price: lineTotal(l), total: lineTotal(l) }));
    } else if (!hiddenSections.has('product-details')) {
      const base = ep['base-price'] ?? ep['lanai-total'] ?? pool?.price ?? customProduct?.price ?? 0;
      add(pool ? `${pool.model} Pool — installation by the installer network` : (customProduct?.name || 'Product'), base);
    }
    if (!hiddenSections.has('selected-features')) {
      selectedOptions.forEach((o: any, i: number) => {
        if (hiddenLines.has(`option-${i}`)) return;
        add(o.name, ep[`option-${i}`] ?? o.price ?? 0);
      });
    }
    if (!hiddenSections.has('added-features')) {
      (extras?.extrasBreakdown || []).forEach((x: any, i: number) => {
        if (hiddenLines.has(`extra-${i}`)) return;
        add(et[`extra-name-${i}`] ?? x.name, extraLinePrice(x, i));
      });
      customItems.forEach((ci: any) => add(ci.name || 'Custom Item', Number(ci.price) || 0, ci.image || null));
    }
    // Never list the same finish/product twice: when an item appears both as
    // a $0 standard/included line and as a priced selected extra (e.g. the
    // standard finish pre-selected at $0 while the same finish is bought as a
    // priced extra), keep only the priced line. Dropped lines are $0, so the
    // quote total does not change.
    const pricedKeys = new Set(items.filter((it) => (Number(it.total) || 0) > 0).map((it) => contractLineKey(it.description)));
    return items.filter((it) => (Number(it.total) || 0) > 0 || !pricedKeys.has(contractLineKey(it.description)));
  };

  const handleDownloadPDF = async () => {
    // Real one-click PDF download: the composed quote is rendered to a PDF
    // file in the browser from the on-screen document itself and downloaded
    // directly. No print sheet is involved (the print sheet's save channel
    // is unreliable), and the PDF carries the document exactly as shown:
    // same layout, same images, blocks kept whole by the page-break rules.
    const quoteElement = document.querySelector('[data-quote-content]') as HTMLElement | null;
    if (!quoteElement || isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    try {
      const html2pdf = (await import("html2pdf.js")).default;
      const rawName = (displayPool?.model || pool?.model || customProduct?.name || "Quote")
        .replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-");
      const opt = {
        margin: 0,
        filename: `Wonderlands-Quote-${rawName}.pdf`,
        image: { type: "jpeg" as const, quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true, backgroundColor: "#ffffff" },
        jsPDF: { unit: "mm", format: "a4", orientation: "portrait" as const },
        pagebreak: { mode: ["css", "legacy"] },
      };
      await html2pdf().set(opt).from(quoteElement).save();
      toast({
        title: "PDF downloaded",
        description: "The quote was saved as a PDF file, exactly as shown."
      });
    } catch (error) {
      console.error("PDF download failed:", error);
      toast({
        title: "PDF failed",
        description: "The PDF could not be generated. Please try again.",
        variant: "destructive"
      });
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const [emailAddress, setEmailAddress] = useState("");
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);

  const handleStripeCheckout = async () => {
    try {
      setIsCheckingOut(true);
      const totalAmount = isEditMode && editableQuoteAmount > 0 ? editableQuoteAmount : calculateQuote();
      const productName = pool?.model || customProduct?.name || 'Custom Quote';
      
      const { data, error } = await supabase.functions.invoke('stripe-checkout', {
        body: {
          productId: `quote-${Date.now()}`,
          productName: `${productName} - Quote`,
          price: totalAmount,
          quantity: 1,
        }
      });
      
      if (error) throw error;
      if (data?.url) {
        window.open(data.url, '_blank');
      }
    } catch (error) {
      console.error('Checkout error:', error);
    } finally {
      setIsCheckingOut(false);
    }
  };

  const handleEmailQuote = async () => {
    const to = (emailAddress || surveyData.email || '').trim();
    if (!to) {
      toast({
        title: "Email required",
        description: "Please enter an email address."
      });
      return;
    }

    setIsSendingEmail(true);
    try {
      // Send exactly what the quote shows, including any passcode edits.
      const lines = buildQuoteLineItems();
      const quoteData = {
        customerEmail: to,
        customerName: surveyData.name,
        poolModel: pool?.model || customProduct?.name || "Custom Product",
        totalAmount: editableQuoteAmount || calculateQuote(),
        selectedOptions: lines.slice(1).map(l => ({ name: l.description, price: l.total })),
        extras: null,
      };

      const { data, error } = await supabase.functions.invoke('send-quote-email', {
        body: quoteData
      });

      if (error) throw error;

      toast({
        title: "Email sent!",
        description: `Quote has been sent to ${emailAddress}`
      });
      setEmailAddress("");
    } catch (error) {
      console.error("Email sending failed:", error);
      toast({
        title: "Error",
        description: "Failed to send email. Please try again.",
        variant: "destructive"
      });
    } finally {
      setIsSendingEmail(false);
    }
  };
  const getInstallationTimeText = () => {
    const isPoolProduct = pool || (customProduct && isPoolType(customProduct.type)) || !!subjectPoolInfo;
    
    if (!isPoolProduct) {
      const deliveryDate = new Date(Date.now() + 6 * 24 * 60 * 60 * 1000).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
      return `Arrives ${deliveryDate} • Installation by the installer network, same day`;
    }
    
    if ((extras?.concreteConstruction || (!pool && isPoolType(customProduct?.type))) || subjectPoolInfo?.brand === "Wonderlands" || pool?.model === "Madre Perla" || pool?.model === "Winderview" || pool?.model === "Pacific Ridge" || pool?.model === "Maxima" || pool?.model === "Cape Coral" || pool?.model === "Royal Lake" || pool?.model === "Royal Lake 8.10" || pool?.model === "Royal Lake 10.16") {
      return "18+ weeks";
    }
    
    return "16+ weeks";
  };

  const handleEnterEditMode = (code?: string) => {
    const entered = (typeof code === "string" ? code : passcodeInput).trim().toUpperCase();
    if (entered === "WONDERMAGIC") {
      setIsEditMode(true);
      quoteTotalTouchedRef.current = false;
      // A quote restored from a saved snapshot reopens at its SAVED total.
      // Entering Edit Mode must never re-derive the total from the anchor
      // product's catalogue base plus the lines: doing so silently rewrote
      // a saved quote whose lines alone were the price (a kitchen quote
      // anchored on a pool product) from $38,373.66 to $31,150 + lines.
      // Capture the baseline instead, so the sync effect below moves the
      // total only by line-edit deltas. Fresh quotes keep the live seed.
      const snapshotTotal = restored ? (restored.editableQuoteAmount || restored.total || 0) : 0;
      if (restored && snapshotTotal > 0) {
        restoredBaselineRef.current = { calc: calculateQuote(), total: snapshotTotal };
        setEditableQuoteAmount(snapshotTotal);
      } else {
        restoredBaselineRef.current = null;
        // Initialize editableQuoteAmount with current calculated value
        setEditableQuoteAmount(calculateQuote());
      }
      
      // Initialize all editable texts with current values if not already set
      setEditableTexts(prev => ({
        'customer-info-title': prev['customer-info-title'] || 'Customer Information',
        'contact-info-title': prev['contact-info-title'] || 'Contact Information',
        'contact-phone': prev['contact-phone'] || '+1 (239) 257-0637',
        'contact-email': prev['contact-email'] || 'sales@wonderlandsworld.com',
        'business-hours': prev['business-hours'] || 'Business Hours: Mon-Fri 8AM-6PM, Sat 9AM-4PM',
        'product-title': prev['product-title'] || (extras?.productType === 'lanai' ? 'Lanai Specifications' : (pool || subjectPoolInfo) ? 'Pool Specifications' : 'Product Details'),
        'includes-title': prev['includes-title'] || (extras?.productType === 'lanai' ? 'LANAI INCLUDES' : customProduct?.type === 'Sauna' ? 'EVERY SAUNA INCLUDES' : 'ALL POOLS INCLUDE'),
        'includes-content': prev['includes-content'] || getIncludedItems().filter(item => !item.startsWith("FREE")).join(", "),
        'disclaimer': prev['disclaimer'] || 'Architectural design and permitting are included in all products, unless the project scope is modified. Installation is carried out through the Wonderlands installer network.',
        'total-title': prev['total-title'] || 'Approximate Investment',
        'paver-deck-title': prev['paver-deck-title'] || 'Paver Deck',
        'paver-deck-description': prev['paver-deck-description'] || "Custom paver selection with full area pricing",
        'installation-time-title': prev['installation-time-title'] || (pool || subjectPoolInfo || (customProduct && isPoolType(customProduct?.type)) ? 'Estimated Timeline' : 'Installation Timeline'),
        'installation-time-text': prev['installation-time-text'] || getInstallationTimeText(),
        ...prev
      }));
      
      setPasscodeInput("");
      toast({
        title: "Edit Mode Enabled",
        description: "You can now edit the quote details."
      });
    } else {
      toast({
        title: "Invalid Passcode",
        description: "Please enter the correct passcode.",
        variant: "destructive"
      });
    }
  };

  // Persist the current quote (exactly as edited) into the local quote gallery
  const persistCurrentQuote = (overwrite = true) => {
    const total = editableQuoteAmount || calculateQuote();
    const productName = pool?.model || customProduct?.name || 'Custom Quote';
    const saved = saveQuoteSnapshot(user?.id, {
      id: overwrite && currentQuoteId ? currentQuoteId : undefined,
      label: `${productName}${surveyData.name ? ` — ${surveyData.name}` : ''}`,
      total,
      productName,
      surveyData,
      selectedOptions,
      editableTexts,
      editablePrices,
      editableQuoteAmount: total,
      hiddenSections: Array.from(hiddenSections),
      hiddenLines: Array.from(hiddenLines),
      customItems,
      imageOverrides,
      imageCropSettings,
      mainImage: mainImage || undefined,
      pool: pool || null,
      customProduct: customProduct || null,
      extras: extras || null,
    });
    if (saved) {
      setCurrentQuoteId(saved.id);
      setSavedQuotes(listSavedQuotes(user?.id));
      // Keep the restored snapshot in step with what was just saved, so a
      // later Edit Mode entry in this same session baselines against the
      // latest save rather than the originally opened snapshot.
      if (restored) setRestored(saved);
    }
    return saved;
  };

  const handleSaveEditedQuote = async () => {
    // Save only — never open a print dialog automatically. The editor's
    // full current snapshot (lines, prices, total, main image, line images)
    // is written back to the SAME gallery entry the quote was opened from:
    // persistCurrentQuote overwrites currentQuoteId.
    const saved = persistCurrentQuote(true);
    if (!saved) {
      // Never claim a save that did not land. Stay in Edit Mode so the
      // edits are not lost behind a success message. (This path used to
      // toast "Your changes are applied" on a failed save.)
      toast({
        title: "Save failed",
        description: "Local storage is full, so the changes could not be saved to your quote gallery. Your edits are still open in the editor.",
        variant: "destructive"
      });
      return;
    }
    setIsEditMode(false);
    // The quote is saved: the work-in-progress draft has done its job.
    clearQuoteWip(user?.id, wipSignature);
    toast({
      title: "Quote Saved",
      description: "Saved to your quote gallery. Your changes will also appear on the invoice."
    });
  };

  const handleOpenGallery = () => {
    setSavedQuotes(listSavedQuotes(user?.id));
    setShowGallery(true);
  };

  // Applies a saved snapshot to every editable field. Shared by the
  // gallery reopen and by the work-in-progress draft restore on open, so
  // both paths bring back exactly the same state.
  const applySnapshotState = (snap: SavedQuoteSnapshot) => {
    setRestored(snap);
    restoredBaselineRef.current = null;
    setCurrentQuoteId(snap.id);
    setSurveyData(snap.surveyData || surveyData);
    setSelectedOptions(snap.selectedOptions || []);
    setEditableTexts(snap.editableTexts || {});
    setEditablePrices(snap.editablePrices || {});
    setEditableQuoteAmount(snap.editableQuoteAmount || snap.total || 0);
    setHiddenSections(new Set(snap.hiddenSections || []));
    setHiddenLines(new Set(snap.hiddenLines || []));
    setCustomItems(snap.customItems || []);
    setImageOverrides(snap.imageOverrides || {});
    setImageCropSettings(snap.imageCropSettings || {});
    setMainImage(snap.mainImage || "");
  };

  const handleRestoreQuote = (snap: SavedQuoteSnapshot) => {
    applySnapshotState(snap);
    setShowGallery(false);
    setCurrentStep('quote');
    toast({ title: "Quote Reopened", description: "You can continue modifying this quote." });
  };

  const handleDeleteSavedQuote = (id: string) => {
    setSavedQuotes(deleteSavedQuote(user?.id, id));
    if (currentQuoteId === id) setCurrentQuoteId(null);
  };

  // Auto-save EVERY generated quote (not just edited ones) to the gallery.
  // The same snapshot is also written as the work-in-progress draft for
  // this quote context: if the page reloads or the dialog is closed
  // mid-edit, reopening restores these exact edits (see the open effect).
  useEffect(() => {
    if (!isOpen || currentStep !== 'quote') return;
    const t = setTimeout(() => {
      const saved = persistCurrentQuote(true);
      if (saved) writeQuoteWip(user?.id, wipSignature, saved);
    }, 2000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, currentStep, editableQuoteAmount, selectedOptions, customItems, editablePrices, editableTexts, hiddenSections, hiddenLines, imageOverrides, imageCropSettings, mainImage, surveyData]);




  const handleToggleSection = (sectionId: string) => {
    setHiddenSections(prev => {
      const newSet = new Set(prev);
      if (newSet.has(sectionId)) {
        newSet.delete(sectionId);
      } else {
        newSet.add(sectionId);
      }
      return newSet;
    });
  };

  // Effective price of one added-feature line, with the same overrides
  // the line-item builders apply (edit-mode price, enclosure/paver
  // section overrides). One definition so the document, the totals and
  // the built line items can never disagree about a line's price.
  const extraLinePrice = (x: any, i: number): number => {
    const ep = editablePrices as Record<string, number>;
    let price = ep[`extra-${i}`] ?? x?.price;
    if (String(x?.name).includes('Screen Enclosure') && ep['enclosure-price'] != null) price = ep['enclosure-price'];
    else if (String(x?.name).includes('sq ft') && ep['paver-price'] != null) price = ep['paver-price'];
    return Number(price) || 0;
  };

  // Sum of the added-feature lines currently erased in Edit Mode.
  const hiddenExtrasSum = (): number =>
    ((extras?.extrasBreakdown || []) as any[]).reduce(
      (s, x, i) => (hiddenLines.has(`extra-${i}`) ? s + extraLinePrice(x, i) : s),
      0
    );

  // Erase or restore ONE quote line (founder, 2026-11-30). The displayed
  // total moves by the line's price at once; the total is then treated
  // as editor-set (like a hand-typed total) so the live-calculation sync
  // cannot silently add the line back. calculateQuote() also excludes
  // erased lines, so re-entering Edit Mode seeds the same total.
  const handleToggleLine = (key: string, price: number) => {
    const erasing = !hiddenLines.has(key);
    setHiddenLines(prev => {
      const next = new Set(prev);
      if (erasing) next.add(key);
      else next.delete(key);
      return next;
    });
    if (isEditMode) {
      quoteTotalTouchedRef.current = true;
      setEditableQuoteAmount(a => Math.max(0, (a || calculateQuote()) + (erasing ? -price : price)));
    }
  };

  const calculateQuote = () => {
    if (!pool && !customProduct) return 0;
    
    // Check if this is a lanai product
    const isLanaiProduct = extras?.productType === 'lanai';
    const isSaunaProduct = customProduct?.type === 'Sauna' || extras?.productType === 'sauna';
    
    // For lanai products, use the pre-calculated total price from LanaiSection
    if (isLanaiProduct && extras?.totalPrice) {
      return Math.round(extras.totalPrice);
    }
    
    // Get the base price from pool or customProduct
    let basePrice = pool?.price || customProduct?.price || 0;
    if (isSolar && solarLines.length > 0) basePrice = linesTotal(solarLines);
    
    console.log('💰 calculateQuote START:', { 
      poolPrice: pool?.price, 
      customProductPrice: customProduct?.price,
      basePrice,
      extrasFromProps: extras?.extrasTotal,
      totalPriceFromExtras: extras?.totalPrice
    });

    // If extras.totalPrice is provided (from SimplifiedGilmerPoolCard), use it directly
    // This avoids double-counting extras
    if (extras?.totalPrice && !isLanaiProduct) {
      console.log('💰 Using pre-calculated totalPrice:', extras.totalPrice);
      return Math.round(extras.totalPrice - hiddenExtrasSum());
    }

    // Apply Concrete Patio discount if applicable (matching product cards) - NOT for lanai
    const hasConcretePatioPricing = extras && (extras as any).paverOption === 'Concrete Patio';
    if (hasConcretePatioPricing) {
      basePrice -= 2000;
    }

    // Add selected options (including screen enclosures with area-based pricing)
    const optionsPrice = selectedOptions.reduce((total, option, i) => {
      if (hiddenLines.has(`option-${i}`)) return total;
      if (option.category === 'screen-enclosure') {
        const enclosureArea = getEnclosureArea();
        // Determine rate based on option type
        const rate = option.id?.includes('2-story') || option.id?.includes('premium') ? 26 
          : option.id?.includes('deluxe') ? 24 : 22;
        return total + enclosureArea * rate;
      }
      return total + option.price;
    }, 0);
    basePrice += optionsPrice;

    // Add extras from WonderlandsStudio breakdown (now passed synchronously via ref),
    // minus any added-feature lines erased in Edit Mode
    const extrasTotal = (extras?.extrasTotal ? Number(extras.extrasTotal) : 0) - hiddenExtrasSum();
    basePrice += extrasTotal;

    // Add custom items added by admin in Edit Mode
    const customItemsTotal = customItems.reduce((s, i) => s + (Number(i.price) || 0), 0);
    basePrice += customItemsTotal;

    console.log('💰 calculateQuote FINAL:', { originalBasePrice: pool?.price || customProduct?.price, extrasTotal, optionsPrice, customItemsTotal, total: basePrice });

    // Add sauna if selected (exclusive offer for eligible pools)
    if (saunaSelected) {
      const eligibleModels = ["Astoria", "Genesis", "Claremont", "Extreme 38"];
      const poolModel = pool?.model || "";
      const poolPrice = pool?.price || 0;
      const isEligible = eligibleModels.includes(poolModel) && poolPrice >= 70000;
      
      // For Extreme 38 and Astoria, sauna is included in base price
      const saunaIncludedModels = ["Extreme 38", "Astoria"];
      const isSaunaIncluded = saunaIncludedModels.includes(poolModel);
      
      if (isEligible && !isSaunaIncluded) {
        basePrice += EXCLUSIVE_SAUNA_PRICE; // The named model's real retail price
      }
    }

    return Math.round(basePrice);
  };

  // While the admin is in Edit Mode and has not typed the total by hand, keep
  // the seeded editable total in step with the live calculation, so items
  // added in Edit Mode (e.g. a pool added to a finish quote) are included in
  // the Total Investment instead of the total staying frozen at entry time.
  // For a quote restored from a saved snapshot, the total instead tracks the
  // DELTA of the live calculation from the entry baseline, so the saved
  // total is preserved exactly and line edits move it by their difference
  // only — the anchor product's catalogue base is never re-added.
  useEffect(() => {
    if (isEditMode && !quoteTotalTouchedRef.current) {
      const t = calculateQuote();
      const baseline = restoredBaselineRef.current;
      if (baseline) {
        const next = baseline.total + (t - baseline.calc);
        setEditableQuoteAmount(prev => (prev !== next ? next : prev));
      } else {
        setEditableQuoteAmount(prev => (prev !== t ? t : prev));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditMode, customItems, selectedOptions, editablePrices]);

  const getPoolArea = () => {
    if (!displayPool?.dimensions) return 600; // Default pool area

    const dims = displayPool.dimensions.split('x').map(d => parseInt(d.trim().replace(/['"]/g, '')));
    const poolLength = dims[0] || 30;
    const poolWidth = dims[1] || 20;
    return poolLength * poolWidth;
  };

  // Calculate enclosure footprint as the pool plus the selected deck width around it
  const getEnclosureArea = () => {
    if (!displayPool?.dimensions) return 1100; // sensible default
    const dims = displayPool.dimensions.split('x').map(d => parseInt(d.trim().replace(/['"]/g, '')));
    const poolLength = dims[0] || 30;
    const poolWidth = dims[1] || 20;
    const deckWidth = parseInt(surveyData.deckWidth || '3');
    const totalArea = (poolLength + 2 * deckWidth) * (poolWidth + 2 * deckWidth);
    return totalArea; // enclosure covers entire footprint
  };
  const getIncludedItems = () => {
    if (disciplineCfg && discipline !== 'sauna') return disciplineCfg.includes;
    // Saunas ship with their own inclusions — no pool equipment or salt system
    if (customProduct?.type === 'Sauna' || extras?.productType === 'sauna') {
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
  const saveQuotationToDatabase = async () => {
    if (!surveyData.name || !surveyData.email) {
      return null;
    }

    setIsSaving(true);
    try {
      // Save the quote EXACTLY as produced. The record used to store the
      // raw selection state ({ options, customItems }) and a separately
      // recomputed total, so the admin dashboard never matched the quote:
      // its Selected Features section expects an array (and stayed empty),
      // the studio's added features (extras breakdown) were not saved at
      // all, and edited prices/names were lost. The lines below mirror
      // the quote view's own rendering field for field: every selected
      // option as displayed (screen-enclosure options at their displayed
      // area pricing, edited prices applied, $0 lines kept), then the
      // Added Features lines (extras breakdown with edited names/prices,
      // then custom items), then the sauna line. The base product is NOT
      // a feature line — the record carries it in pool_price, exactly as
      // the quote shows it in Product Details. The total is the one the
      // quote shows: the edited amount in edit mode, otherwise the live
      // calculation (the continue/generate handlers snapshot
      // editableQuoteAmount FROM calculateQuote() right after saving, so
      // the pre-save value can be a stale earlier snapshot — never use
      // it outside edit mode). Any residue between the displayed lines
      // and the total (e.g. a pre-calculated studio total) is kept as
      // one reconciliation line, the same device the invoice save uses.
      const ep = editablePrices as Record<string, number>;
      const et = editableTexts as Record<string, string>;
      const featureLines: { name: string; description: string; price: number; quantity: number; unit_price: number }[] = [];
      const pushLine = (name: string, description: string, price: number) => {
        const p = Number(price) || 0;
        featureLines.push({ name, description, price: p, quantity: 1, unit_price: p });
      };
      if (!hiddenSections.has('selected-features')) {
        selectedOptions.forEach((option: any, i: number) => {
          if (hiddenLines.has(`option-${i}`)) return;
          let displayPrice = option.price;
          if (option.category === 'screen-enclosure') {
            const enclosureArea = getEnclosureArea();
            if (option.id?.includes('standard-1-story')) displayPrice = enclosureArea * 22;
            else if (option.id?.includes('standard-2-story')) displayPrice = enclosureArea * 24;
            else if (option.id?.includes('premium-1-story')) displayPrice = enclosureArea * 24;
            else if (option.id?.includes('premium-2-story')) displayPrice = enclosureArea * 26;
          }
          pushLine(option.name, option.description || '', ep[`option-${i}`] ?? displayPrice);
        });
      }
      if (!hiddenSections.has('added-features')) {
        (extras?.extrasBreakdown || []).forEach((x: any, i: number) => {
          if (hiddenLines.has(`extra-${i}`)) return;
          let price = extraLinePrice(x, i);
          let displayName = et[`extra-name-${i}`] ?? x.name;
          if (!et[`extra-name-${i}`] && String(displayName).toLowerCase().includes('premium screen enclosure') && !String(displayName).includes('2 Story')) {
            displayName = String(displayName).replace(/premium screen enclosure/i, 'Premium Screen Enclosure - 2 Story');
          }
          pushLine(displayName, '', price);
        });
        customItems.forEach((ci: any) => pushLine(ci.name || 'Custom Item', '', Number(ci.price) || 0));
      }
      if (saunaSelected) {
        const eligibleModels = ["Astoria", "Genesis", "Claremont", "Extreme 38"];
        const saunaModel = pool?.model || "";
        const saunaPoolPrice = pool?.price || 0;
        if (eligibleModels.includes(saunaModel) && saunaPoolPrice >= 70000) {
          const saunaIncluded = saunaModel === "Extreme 38" || saunaModel === "Astoria";
          pushLine(saunaIncluded ? `${EXCLUSIVE_SAUNA_NAME} (INCLUDED)` : `${EXCLUSIVE_SAUNA_NAME} (Exclusive Add-On)`, '', saunaIncluded ? 0 : EXCLUSIVE_SAUNA_PRICE);
        }
      }
      const quoteAmount = isEditMode && editableQuoteAmount > 0 ? editableQuoteAmount : calculateQuote();
      const producedBase = (isSolar && solarLines.length > 0)
        ? linesTotal(solarLines)
        : (ep['base-price'] ?? ep['lanai-total'] ?? pool?.price ?? customProduct?.price ?? 0);
      const producedSum = producedBase + featureLines.reduce((s, l) => s + l.price, 0);
      const producedDiff = Math.round((quoteAmount - producedSum) * 100) / 100;
      if (Math.abs(producedDiff) >= 0.01) {
        pushLine(producedDiff < 0 ? 'Special pricing adjustment' : 'Additional scope adjustment', '', producedDiff);
      }
      const recommendations = getIncludedItems();
      const quotationData = {
        user_id: user?.id || null,
        name: surveyData.name,
        email: surveyData.email,
        phone: surveyData.phone || null,
        address: surveyData.address || null,
        yard_size: surveyData.yardSize || null,
        soil_type: surveyData.soilType || null,
        access_width: surveyData.accessWidth || null,
        utility_lines: surveyData.utilityLines || null,
        special_requests: surveyData.specialRequests || null,
        timeline: surveyData.timeline || null,
        budget: surveyData.budget || null,
        pool_model: pool?.model || customProduct?.name || null,
        pool_price: producedBase,
        pool_category: pool?.category || customProduct?.type || null,
        selected_options: featureLines,
        total_quote_amount: quoteAmount,
        recommendations: recommendations,
        // Never store URL.createObjectURL() output: a blob: URL dies with
        // the visitor's tab, so the saved record pointed at nothing.
        uploaded_image_url: null,
        processed_image_url: processedImage || null,
        gala_user_id: null,
        status: 'pending'
      };
      // Client-generated id: visitors may insert but not read back (RLS), so no .select().
      const id = crypto.randomUUID();
      const { error } = await supabase.from('user_quotations').insert({ ...quotationData, id });
      const data = error ? null : { ...quotationData, id };
      // File the visitor into Clients + CRM pipeline (works signed-out) and alert the owner.
      const leadMsg = `Quote: ${quotationData.pool_model || 'custom'} · $${Math.round(quoteAmount).toLocaleString()}${surveyData.address ? ` · ${surveyData.address}` : ''}${surveyData.specialRequests ? `\n${surveyData.specialRequests}` : ''}`;
      const { data: filed } = await supabase.rpc('submit_wonderlands_lead' as any, {
        _name: surveyData.name, _email: surveyData.email, _phone: surveyData.phone || '', _message: leadMsg, _source: 'quote_atelier',
      });
      if (filed) supabase.functions.invoke('platform-lead-notify', { body: { name: surveyData.name, email: surveyData.email, phone: surveyData.phone, message: leadMsg, source: 'Quote Atelier' } }).catch(() => {});
      if (error && !filed) {
        console.error('Error saving quotation:', error);
        return null;
      }
      // Cache customer for admin search (deduplicates by email)
      cacheCustomerFromQuote({
        name: surveyData.name,
        email: surveyData.email,
        phone: surveyData.phone,
        address: surveyData.address,
        quoteAmount: quoteAmount,
        poolModel: pool?.model || customProduct?.name || undefined,
      });

      toast({
        title: "Quote Saved!",
        description: user 
          ? "Your quote has been saved to your account."
          : "Your quote request has been submitted. We'll contact you at " + surveyData.email
      });
      return data;
    } catch (error) {
      console.error('Error saving quotation:', error);
      toast({
        title: "Save Failed",
        description: "We couldn't save your quotation, but you can still continue with the process.",
        variant: "destructive"
      });
      return null;
    } finally {
      setIsSaving(false);
    }
  };
  const handleSubmitSurvey = () => {
    if (!surveyData.name || !surveyData.email) {
      toast({
        title: "Missing Information",
        description: "Please fill in your name and email address.",
        variant: "destructive"
      });
      return;
    }

    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(surveyData.email)) {
      toast({
        title: "Invalid Email",
        description: "Please enter a valid email address.",
        variant: "destructive"
      });
      return;
    }
    setCurrentStep('options');
  };
  const handleContinueToQuote = async () => {
    // Save the quotation to database before showing the quote
    await saveQuotationToDatabase();
    const quoteAmount = calculateQuote();
    setEditableQuoteAmount(quoteAmount);
    setCurrentStep('quote');
  };
  const handleGetQuote = async () => {
    if (!surveyData.name || !surveyData.email) {
      toast({
        title: "Missing Information",
        description: "Please fill in your name and email address.",
        variant: "destructive"
      });
      return;
    }

    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(surveyData.email)) {
      toast({
        title: "Invalid Email",
        description: "Please enter a valid email address.",
        variant: "destructive"
      });
      return;
    }

    // Save the quotation to database and proceed to quote
    await saveQuotationToDatabase();
    const quoteAmount = calculateQuote();
    setEditableQuoteAmount(quoteAmount);
    setCurrentStep('quote');
  };
  const handleScheduleInstallation = async () => {
    // Ensure the quotation is saved and user is authenticated
    const saved = await saveQuotationToDatabase();
    if (!user) {
      // saveQuotationToDatabase will trigger auth prompt
      return;
    }
    
    // Open external quotation tool in new tab
    const quotationToolUrl = "https://app.ultimo.com/pool-configurator";
    window.open(quotationToolUrl, '_blank');
    
    // Also open Calendly scheduling link in new tab
    const calendlyUrl = "https://calendly.com/wonderlandsworlds/30min";
    setTimeout(() => {
      window.open(calendlyUrl, '_blank');
    }, 1000);
  };
  
  // Additive only: opens the standalone contract page (public/contract.html)
  // pre-filled from the CURRENT quote. The item set is the quote's full line
  // list — the same list an invoice is generated from — deduplicated.
  const handleCreateContract = () => {
    const total = isEditMode && editableQuoteAmount > 0 ? editableQuoteAmount : calculateQuote();
    const quoteLines: { description: string; quantity: number }[] = [...buildQuoteLineItems()];
    // Mirror of the invoice builder's add-on (see handleGenerateInvoice): the
    // exclusive sauna belongs to this quote's configuration and is appended
    // to the line list when the invoice is generated — include it here too,
    // so the contract carries the full item set from either view.
    if (saunaSelected) {
      const eligibleModels = ["Astoria", "Genesis", "Claremont", "Extreme 38"];
      const poolModel = pool?.model || "";
      const isEligible = eligibleModels.includes(poolModel) && (pool?.price || 0) >= 70000;
      if (isEligible) {
        const isIncluded = poolModel === "Extreme 38" || poolModel === "Astoria";
        quoteLines.push({ description: isIncluded ? "Barrel Sauna (INCLUDED)" : "Barrel Sauna (Exclusive Add-On)", quantity: 1 });
      }
    }
    const { lines } = unionContractLines(quoteLines, []);
    const { equip, feat } = splitEquipFeat(lines);
    openContractPage({
      clientName: surveyData.name,
      clientEmail: surveyData.email,
      projectAddress: surveyData.address,
      clientAddress: surveyData.address,
      proposalDate: new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
      contractPrice: `$${Math.round(Number(total) || 0).toLocaleString()}`,
      equip,
      feat,
      // Sauna quotes open the sauna version of the contract page; every
      // other discipline passes no doc param and gets the standard version.
      doc: contractDocForDiscipline(discipline),
    });
  };

  const handleGenerateInvoice = async () => {
    // Validate required fields - no login required
    if (!surveyData.name || !surveyData.email) {
      toast({
        title: "Missing Information",
        description: "Please fill in your name and email before generating an invoice.",
      });
      return;
    }
    
    setIsGeneratingInvoice(true);
    console.log('📄 Generating invoice...', { surveyData });
    
    try {
      // Calculate quote amount and prepare line items
      const lineItems: any[] = buildQuoteLineItems();
      // The invoice total is exactly what the (possibly edited) quote shows.
      const totalAmount = editableQuoteAmount || calculateQuote();
      
      // Add sauna if selected
      if (saunaSelected) {
        const eligibleModels = ["Astoria", "Genesis", "Claremont", "Extreme 38"];
        const poolModel = pool?.model || "";
        const poolPrice = pool?.price || 0;
        const isEligible = eligibleModels.includes(poolModel) && poolPrice >= 70000;
        
        if (isEligible) {
          const isIncluded = poolModel === "Extreme 38" || poolModel === "Astoria";
          if (!isIncluded) {
            lineItems.push({
              description: `${EXCLUSIVE_SAUNA_NAME} (Exclusive Add-On)`,
              quantity: 1,
              unit_price: EXCLUSIVE_SAUNA_PRICE,
              total: EXCLUSIVE_SAUNA_PRICE
            });
          } else {
            lineItems.push({
              description: `${EXCLUSIVE_SAUNA_NAME} (INCLUDED)`,
              quantity: 1,
              unit_price: 0,
              total: 0
            });
          }
        }
      }
      
      // If an admin overrode the grand total, keep the invoice lines summing to it.
      const linesSum = lineItems.reduce((s, l) => s + (Number(l.total) || 0), 0);
      const diff = Math.round((totalAmount - linesSum) * 100) / 100;
      if (Math.abs(diff) >= 0.01) lineItems.push({ description: diff < 0 ? 'Special pricing adjustment' : 'Additional scope adjustment', quantity: 1, unit_price: diff, total: diff });

      // Generate invoice data
      const invoiceDate = new Date().toISOString().split('T')[0];
      const dueDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      
      // Get next invoice number
      const { data: invoiceNumberData, error: rpcError } = await supabase.rpc('generate_invoice_number');
      if (rpcError) throw rpcError;
      const invoiceNumber = invoiceNumberData || `INV-${Date.now()}`;
      
      // Create invoice in database
      // Pre-generated id: visitors can insert but not read back, so we never
      // rely on .select() after insert. paid_amount 0 is required by RLS.
      const invoiceId = crypto.randomUUID();
      const { error } = await supabase
        .from('invoices')
        .insert([{
          id: invoiceId,
          paid_amount: 0,
          invoice_number: invoiceNumber,
          customer_name: surveyData.name,
          customer_email: surveyData.email,
          customer_phone: surveyData.phone || '',
          customer_address: surveyData.address,
          invoice_date: invoiceDate,
          due_date: dueDate,
          line_items: lineItems,
          subtotal: totalAmount,
          tax_rate: 0,
          tax_amount: 0,
          discount_amount: 0,
          total_amount: totalAmount,
          payment_status: 'unpaid',
          payment_terms: 'Net 30',
          status: 'draft',
          notes: surveyData.specialRequests || 'Thank you for choosing Wonderlands World Experience LLC!',
          terms_conditions: 'Payment is due within 30 days of invoice date. A 50% deposit is required to begin work. Final payment is due upon completion and inspection.',
          created_by: user?.id || null,
          user_id: user?.id || null
        }] as any);
      
      if (error) throw error;
      const invoice = { id: invoiceId, invoice_number: invoiceNumber };
      // Additive bookkeeping for Create Contract: remember this quote's final
      // line list under the new invoice's id, so the invoice view can fill
      // the contract from the union of quote + invoice items. Changes nothing
      // about the invoice itself.
      stashQuoteLinesForInvoice(invoiceId, lineItems);
      // Same bookkeeping for the contract version: the invoice record has
      // no product type, so the invoice view reads the doc type from here.
      stashQuoteDocTypeForInvoice(invoiceId, contractDocForDiscipline(discipline));
      try {
        localStorage.setItem(`ww_invoice_${invoiceId}`, JSON.stringify({
          id: invoiceId,
          invoice_number: invoiceNumber,
          customer_name: surveyData.name,
          customer_email: surveyData.email,
          customer_phone: surveyData.phone || '',
          customer_address: surveyData.address,
          invoice_date: invoiceDate,
          due_date: dueDate,
          line_items: lineItems,
          subtotal: totalAmount,
          tax_rate: 0,
          tax_amount: 0,
          discount_amount: 0,
          total_amount: totalAmount,
          payment_status: 'unpaid',
          payment_terms: 'Net 30',
          status: 'draft',
          notes: surveyData.specialRequests || 'Thank you for choosing Wonderlands World Experience LLC!',
          terms_conditions: 'Payment is due within 30 days of invoice date. A 50% deposit is required to begin work. Final payment is due upon completion and inspection.',
          sent_at: null,
        }));
      } catch { /* storage full/blocked — server copy still exists */ }

      toast({
        title: "Invoice Generated!",
        description: `Invoice ${invoice.invoice_number} has been created. Redirecting...`,
      });
      
      // Close the dialog and navigate to the invoice page
      onClose();
      navigate(`/invoice/${invoice.id}`);
      
    } catch (error: any) {
      console.error('Error generating invoice:', error);
      toast({
        title: "Invoice not created",
        description: "We couldn't create the invoice just now. Please try again in a moment.",
      });
    } finally {
      setIsGeneratingInvoice(false);
    }
  };
  
  if (!pool && !customProduct) return null;
  return <Dialog open={isOpen} onOpenChange={onClose}>
      {/* Opened from the full-screen 3D designer (z-[9999]): lift the dialog,
          its backdrop and every popover/select above the scene. */}
      {aboveDesigner && isOpen && (
        <style>{`[role="dialog"].quote-above-designer,[data-radix-popper-content-wrapper],.quote-above-designer .fixed{z-index:10200 !important}`}</style>
      )}
      <DialogContent className={`max-w-4xl max-h-[90vh] overflow-y-auto pb-8 ${aboveDesigner ? 'quote-above-designer' : ''}`}>
        {aboveDesigner && (
          <button
            type="button"
            onClick={onClose}
            className="mb-2 inline-flex w-fit items-center gap-2 rounded-full border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
          >
            ← Back to design
          </button>
        )}
        <DialogHeader>
          <DialogTitle className="text-2xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-primary via-coral to-teal">
            Get Your Personalized {extras?.enclosure ? 'Screen Enclosure' : customProduct && !pool ? (customProduct.type || 'Project') : 'Pool'} Quote
          </DialogTitle>
          <DialogDescription className="text-lg">
            Join 500+ Florida families who've created their dream oasis with Wonderlands
          </DialogDescription>
        </DialogHeader>

        {currentStep === 'survey' ? (
          <div className="space-y-6">
            {/* Admin Autofill Access */}
            <div className="space-y-3 p-4 border border-muted rounded-lg bg-muted/30">
              <div className="flex gap-2 items-end">
                <div className="flex-1">
                  <Label htmlFor="autofill-passcode" className="text-xs font-mono text-muted-foreground">Admin Autofill</Label>
                  <Input
                    id="autofill-passcode"
                    type="password"
                    placeholder="Enter passcode to unlock..."
                    value={autofillPasscode}
                    onChange={e => setAutofillPasscode(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleUnlockAutofill()}
                    className="h-9"
                  />
                </div>
                <Button onClick={handleUnlockAutofill} variant="outline" size="sm" className="h-9">
                  Unlock
                </Button>
              </div>
              {isAutofillUnlocked && previousCustomers.length > 0 && (
                <div className="animate-in fade-in slide-in-from-top-2 duration-300">
                  <Label className="text-sm text-muted-foreground">Select Previous Customer</Label>
                  <Select onValueChange={handleAutofillCustomer}>
                    <SelectTrigger className="w-full bg-background">
                      <SelectValue placeholder="Search or select a customer..." />
                    </SelectTrigger>
                    <SelectContent className="bg-background z-[200] max-h-60">
                      {previousCustomers.map((c: any) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name} — {c.email}{c.phone ? ` — ${c.phone}` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            {/* Contact Information */}
            <Card className="border-primary/20 bg-gradient-to-br from-primary/5 to-teal/5">
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Settings className="h-5 w-5 text-primary" />
                  Contact Information
                </CardTitle>
                <CardDescription>
                  Let's start with your details so we can send you a personalized quote
                </CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="name">Full Name *</Label>
                  <Input id="name" placeholder="John Smith" value={surveyData.name} onChange={e => setSurveyData({
                ...surveyData,
                name: e.target.value
              })} className="focus:border-primary" autoComplete="name" />
                </div>
                <div>
                  <Label htmlFor="email">Email Address *</Label>
                  <Input id="email" type="email" placeholder="john@example.com" value={surveyData.email} onChange={e => setSurveyData({
                ...surveyData,
                email: e.target.value
              })} className="focus:border-primary" autoComplete="email" />
                </div>
                <div>
                  <Label htmlFor="phone">Phone Number</Label>
                  <Input id="phone" placeholder="(555) 123-4567" value={surveyData.phone} onChange={e => setSurveyData({
                ...surveyData,
                phone: e.target.value
              })} className="focus:border-primary" autoComplete="tel" />
                </div>
              </CardContent>
            </Card>

            {/* Property Survey Form */}
            <Card className="border-coral/20 bg-gradient-to-br from-coral/5 to-orange/5">
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Home className="h-5 w-5 text-coral" />
                  Property Information
                </CardTitle>
                <CardDescription>
                  Optional — anything you fill in here is added automatically to your quote document
                </CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <div>
                    <Label htmlFor="address" className="flex items-center gap-2">
                      <MapPin size={16} className="text-coral" />
                      Property Address <span className="text-xs text-muted-foreground font-normal">(optional)</span>
                    </Label>
                    <Input id="address" placeholder="123 Main St, Miami, FL 33101" value={surveyData.address} onChange={e => setSurveyData({
                  ...surveyData,
                  address: e.target.value
                })} className="focus:border-coral" autoComplete="street-address" />
                  </div>

                  <div>
                    <Label htmlFor="yardSize">Backyard Size <span className="text-xs text-muted-foreground font-normal">(optional)</span></Label>
                    <Select onValueChange={value => setSurveyData({
                  ...surveyData,
                  yardSize: value
                })}>
                      <SelectTrigger className="focus:border-coral">
                        <SelectValue placeholder="Select yard size" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="small">Small (&lt; 1000 sq ft)</SelectItem>
                        <SelectItem value="medium">Medium (1000-2500 sq ft)</SelectItem>
                        <SelectItem value="large">Large (&gt; 2500 sq ft)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <Label htmlFor="timeline">Project Timeline</Label>
                    <Select onValueChange={value => setSurveyData({
                  ...surveyData,
                  timeline: value
                })}>
                      <SelectTrigger className="focus:border-coral">
                        <SelectValue placeholder="When do you want to start?" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="asap">As soon as possible</SelectItem>
                        <SelectItem value="3months">Within 3 months</SelectItem>
                        <SelectItem value="6months">Within 6 months</SelectItem>
                        <SelectItem value="planning">Just planning/researching</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <Label htmlFor="soilType">Soil Type (Florida specific)</Label>
                    <Select onValueChange={value => setSurveyData({
                  ...surveyData,
                  soilType: value
                })}>
                      <SelectTrigger className="focus:border-coral">
                        <SelectValue placeholder="Select soil type" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="sand">Sandy soil (common in coastal FL)</SelectItem>
                        <SelectItem value="clay">Clay soil</SelectItem>
                        <SelectItem value="mixed">Mixed soil</SelectItem>
                        <SelectItem value="unknown">Not sure</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <Label htmlFor="budget">Budget Range</Label>
                    <Select onValueChange={value => setSurveyData({
                  ...surveyData,
                  budget: value
                })}>
                      <SelectTrigger className="focus:border-coral">
                        <SelectValue placeholder="Select budget range" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="50k-75k">$50,000 - $75,000</SelectItem>
                        <SelectItem value="75k-100k">$75,000 - $100,000</SelectItem>
                        <SelectItem value="100k-150k">$100,000 - $150,000</SelectItem>
                        <SelectItem value="150k+">$150,000+</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  

                  

                  

                  <div>
                    <Label htmlFor="specialRequests">Special Requests</Label>
                    <Textarea id="specialRequests" placeholder="Spa, lighting, decking, landscaping..." value={surveyData.specialRequests} onChange={e => setSurveyData({
                  ...surveyData,
                  specialRequests: e.target.value
                })} className="focus:border-coral" />
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* House Survey Upload */}
            <Card className="border-teal/20 bg-gradient-to-br from-teal/5 to-primary/5">
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Camera className="h-5 w-5 text-teal" />
                  House Survey & Site Photos
                </CardTitle>
                <CardDescription>
                  Upload photos of your property, existing surveys, or site plans for accurate planning
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="flex items-center gap-2">
                      <FileImage size={16} className="text-teal" />
                      Property Survey Documents
                    </Label>
                    <div className="border-2 border-dashed border-teal/30 rounded-lg p-4 text-center">
                      <input
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
                        multiple
                        className="hidden"
                        id="survey-upload"
                        onChange={e => setSurveyDocs(Array.from(e.target.files || []))}
                      />
                      <label htmlFor="survey-upload" className="cursor-pointer">
                        <FileText className="h-6 w-6 mx-auto text-teal mb-2" />
                        {surveyDocs.length > 0 ? (
                          <>
                            <p className="text-sm text-green-600">✓ {surveyDocs.length} document{surveyDocs.length > 1 ? 's' : ''} attached</p>
                            <p className="text-xs text-muted-foreground truncate">{surveyDocs.map(f => f.name).join(', ')}</p>
                          </>
                        ) : (
                          <>
                            <p className="text-sm">Upload survey documents</p>
                            <p className="text-xs text-muted-foreground">PDF, images, or documents</p>
                          </>
                        )}
                      </label>
                    </div>
                  </div>
                  
                  <div className="space-y-2">
                    <Label className="flex items-center gap-2">
                      <Camera size={16} className="text-teal" />
                      Backyard Photos
                    </Label>
                    <div className="border-2 border-dashed border-teal/30 rounded-lg p-4 text-center">
                      <input type="file" accept="image/*" multiple onChange={e => { setBackyardPhotoNames(Array.from(e.target.files || []).map(f => f.name)); handleImageUpload(e); }} className="hidden" id="photo-upload" />
                      <label htmlFor="photo-upload" className="cursor-pointer">
                        {isProcessing ? <div className="flex items-center justify-center gap-2">
                            <Loader2 className="h-6 w-6 animate-spin text-teal" />
                            <span className="text-sm">Processing...</span>
                          </div> : uploadedImage ? <div className="space-y-2">
                            <p className="text-sm text-green-600">✓ Photos uploaded</p>
                            {processedImage && <img loading="lazy" decoding="async" src={processedImage} alt="Processed" className="max-w-20 max-h-20 rounded border mx-auto" />}
                          </div> : <div className="space-y-1">
                            <Upload className="h-6 w-6 mx-auto text-teal" />
                            <p className="text-sm">Upload backyard photos</p>
                            <p className="text-xs text-muted-foreground">Multiple images supported</p>
                          </div>}
                      </label>
                    </div>
                  </div>
                </div>
                
                <div className="text-xs text-muted-foreground bg-teal/5 p-3 rounded-lg">
                  <strong>Helpful tip:</strong> Include photos showing your backyard from different angles, 
                  any existing structures, utilities, or landscaping features that might affect installation.
                </div>
              </CardContent>
            </Card>

            <div className="text-center space-y-4">
              <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                <div className="w-2 h-2 bg-primary rounded-full"></div>
                <span>Free consultation • No obligation • Expert guidance</span>
              </div>
              <Button onClick={handleGetQuote} variant="gradient" size="lg" className="w-full h-14 text-lg hover:scale-[1.02] transition-all duration-300">
                Get My Personalized Quote
              </Button>
              <Button
                onClick={() => {
                  if (!surveyData.name) setSurveyData(prev => ({ ...prev, name: 'Guest' }));
                  setCurrentStep('quote');
                }}
                variant="outline"
                size="lg"
                className="w-full h-16 text-xl font-semibold border-2 border-primary text-primary hover:bg-primary/5"
              >
                Skip — Take Me Straight to the Quote →
              </Button>
              <p className="text-xs text-muted-foreground">
                Only name and email are required. Everything else is optional and will be added to your quote if filled.
              </p>
            </div>
          </div>
        ) : currentStep === 'options' ? (
          <div className="space-y-6">
            <PoolCustomizationOptions onSelectionChange={options => setSelectedOptions(options)} />
            
            {/* Exclusive Sauna Offer for eligible pools */}
            {pool && (
              <ExclusiveSaunaOffer 
                poolModel={pool.model} 
                poolPrice={pool.price} 
                onAddToQuote={() => setSaunaSelected(!saunaSelected)}
                isSelected={saunaSelected}
              />
            )}
            
            <div className="flex gap-3">
              <Button onClick={() => setCurrentStep('survey')} variant="outline" size="lg" className="flex-1">
                Back to Survey
              </Button>
              <Button onClick={handleContinueToQuote} variant="gradient" size="lg" className="flex-1" disabled={isSaving}>
                {isSaving ? <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Saving Quote...
                  </> : 'Generate Quote'}
              </Button>
            </div>
          </div>
        ) : (
          <div>
            <div className="space-y-6 bg-white text-gray-900 p-6 quote-force-light" data-quote-content>
            <div className="bg-white border-2 border-orange-400 rounded-lg overflow-hidden">
              
              {/* Header with Logo */}
              <div className="bg-gradient-to-r from-orange-400 via-pink-400 to-teal-400 p-6 text-white">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <ImageCard src="/wonderlands-branding/1c6556f8-0571-434d-a877-e5152aee1726.webp" alt="Wonderlands Logo" className="h-16 w-16" enableZoom={false} />
                    <div>
                      <h1 className="text-2xl font-bold">
                        {extras?.productType === 'lanai' ? 'LANAI QUOTATION' : disciplineCfg ? disciplineCfg.title : extras?.enclosure ? 'SCREEN ENCLOSURE QUOTATION' : 'POOL QUOTATION'}
                      </h1>
                      <p className="text-orange-100">
                        {extras?.productType === 'lanai' ? 'Your Dream Outdoor Living Space Awaits' : disciplineCfg ? disciplineCfg.subtitle : extras?.enclosure ? 'Engineered, Permitted & Installed in Florida by the installer network' : 'Your Dream Pool Awaits'}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-sm">Quote Date: {new Date().toLocaleDateString()}</p>
                    <p className="text-sm">Valid for 30 days</p>
                  </div>
                </div>
              </div>

              {/* Quote main image: a quote-level cover image, set from this
                  control in Edit Mode and saved with the quote. It sits at
                  the top of the document and of its PDF, independent of the
                  product section. When no main image is set, nothing renders
                  here and the document keeps its previous layout exactly. */}
              {(mainImage || isEditMode) && (
                <div className="p-6 pb-0">
                  <div className="avoid-break">
                    <ImageUploadOverlay
                      imageKey="main-cover"
                      isEditMode={isEditMode}
                      imageOverrides={{ ...imageOverrides, 'main-cover': mainImage }}
                      onImageOverride={(_key, url) => setMainImage(url)}
                      cropSettings={imageCropSettings}
                      onCropChange={handleCropChange}
                    >
                      {mainImage ? (
                        <ImageCard
                          src={mainImage}
                          alt={pool?.model || customProduct?.name || 'Quote main image'}
                          className="w-full h-auto max-h-[420px] rounded-lg border border-orange-200"
                          objectFit="contain"
                          enableZoom={!isEditMode}
                        />
                      ) : (
                        <div className="w-full rounded-lg border-2 border-dashed border-orange-300 bg-orange-50 text-orange-700 text-sm text-center py-10 no-print print:hidden">
                          No main image set for this quote. Use the camera button to set one.
                        </div>
                      )}
                    </ImageUploadOverlay>
                    {isEditMode && (
                      <p className="text-xs text-center mt-1 text-muted-foreground no-print print:hidden">
                        Main image for this quote. It appears at the top of the quote and its PDF.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Customer Information */}
              {!hiddenSections.has('customer-info') && (
                <div className="p-6 bg-gradient-to-r from-orange-50 to-teal-50 dark:from-gray-800 dark:to-gray-700 relative">
                  {isEditMode && (
                    <button
                      onClick={() => handleToggleSection('customer-info')}
                      className="absolute top-2 right-2 p-1 bg-red-500 text-white rounded-full hover:bg-red-600 transition-colors no-print print:hidden"
                      title="Remove section"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                      <h3 className="font-bold text-lg mb-3 text-orange-600">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={editableTexts['customer-info-title'] || 'Customer Information'}
                            onChange={(e) => setEditableTexts({...editableTexts, 'customer-info-title': e.target.value})}
                            className="bg-white border rounded px-2 py-1 w-full"
                          />
                        ) : (editableTexts['customer-info-title'] || 'Customer Information')}
                      </h3>
                      <div className="space-y-2 text-sm">
                        <p><span className="font-medium">Name:</span> {isEditMode ? (
                          <input
                            type="text"
                            value={surveyData.name}
                            onChange={(e) => setSurveyData({...surveyData, name: e.target.value})}
                            className="ml-2 px-2 py-1 border rounded"
                          />
                        ) : surveyData.name}</p>
                        <p><span className="font-medium">Email:</span> {isEditMode ? (
                          <input
                            type="email"
                            value={surveyData.email}
                            onChange={(e) => setSurveyData({...surveyData, email: e.target.value})}
                            className="ml-2 px-2 py-1 border rounded"
                          />
                        ) : surveyData.email}</p>
                        {(isEditMode || surveyData.phone) && (
                          <p><span className="font-medium">Phone:</span> {isEditMode ? (
                            <input
                              type="text"
                              value={surveyData.phone}
                              onChange={(e) => setSurveyData({...surveyData, phone: e.target.value})}
                              className="ml-2 px-2 py-1 border rounded"
                            />
                          ) : surveyData.phone}</p>
                        )}
                        {(isEditMode || surveyData.address) && (
                          <p><span className="font-medium">Property Address:</span> {isEditMode ? (
                            <input
                              type="text"
                              value={surveyData.address}
                              onChange={(e) => setSurveyData({...surveyData, address: e.target.value})}
                              className="ml-2 px-2 py-1 border rounded w-full"
                            />
                          ) : surveyData.address}</p>
                        )}
                        {[
                          { label: 'Backyard Size', value: surveyData.yardSize },
                          { label: 'Project Timeline', value: surveyData.timeline },
                          { label: 'Soil Type', value: surveyData.soilType },
                          { label: 'Budget Range', value: surveyData.budget },
                          { label: 'Access Width', value: surveyData.accessWidth },
                          { label: 'Utility Lines', value: surveyData.utilityLines },
                        ].filter(r => r.value).map(r => (
                          <p key={r.label}><span className="font-medium">{r.label}:</span> {r.value}</p>
                        ))}
                        {surveyData.specialRequests && (
                          <p><span className="font-medium">Special Requests:</span> {surveyData.specialRequests}</p>
                        )}
                        {(surveyDocs.length > 0 || backyardPhotoNames.length > 0) && (
                          <p><span className="font-medium">Attachments:</span> {[...surveyDocs.map(f => f.name), ...backyardPhotoNames].join(', ')}</p>
                        )}
                      </div>
                    </div>
                    <div>
                      <h3 className="font-bold text-lg mb-3 text-teal-600">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={editableTexts['contact-info-title'] || 'Contact Information'}
                            onChange={(e) => setEditableTexts({...editableTexts, 'contact-info-title': e.target.value})}
                            className="bg-white border rounded px-2 py-1 w-full"
                          />
                        ) : (editableTexts['contact-info-title'] || 'Contact Information')}
                      </h3>
                      <div className="space-y-2 text-sm">
                        <div className="flex items-center gap-2">
                          <Phone className="h-4 w-4 text-orange-500" />
                          {isEditMode ? (
                            <input
                              type="text"
                              value={editableTexts['contact-phone'] || '+1 (239) 257-0637'}
                              onChange={(e) => setEditableTexts({...editableTexts, 'contact-phone': e.target.value})}
                              className="px-2 py-1 border rounded flex-1"
                            />
                          ) : (
                            <span>{editableTexts['contact-phone'] || '+1 (239) 257-0637'}</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <Mail className="h-4 w-4 text-teal-500" />
                          {isEditMode ? (
                            <input
                              type="text"
                              value={editableTexts['contact-email'] || 'sales@wonderlandsworld.com'}
                              onChange={(e) => setEditableTexts({...editableTexts, 'contact-email': e.target.value})}
                              className="px-2 py-1 border rounded flex-1"
                            />
                          ) : (
                            <span>{editableTexts['contact-email'] || 'sales@wonderlandsworld.com'}</span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-2">
                          {isEditMode ? (
                            <input
                              type="text"
                              value={editableTexts['business-hours'] || 'Business Hours: Mon-Fri 8AM-6PM, Sat 9AM-4PM'}
                              onChange={(e) => setEditableTexts({...editableTexts, 'business-hours': e.target.value})}
                              className="px-2 py-1 border rounded w-full text-xs"
                            />
                          ) : (editableTexts['business-hours'] || 'Business Hours: Mon-Fri 8AM-6PM, Sat 9AM-4PM')}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Product Details with Images */}
              {!hiddenSections.has('product-details') && (
              <div className="p-6 relative">
                {isEditMode && (
                  <button
                    onClick={() => handleToggleSection('product-details')}
                    className="absolute top-2 right-2 p-1 bg-red-500 text-white rounded-full hover:bg-red-600 transition-colors no-print print:hidden z-10"
                    title="Remove section"
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                )}
                {(() => {
                  const isPoolProduct = pool || (customProduct && isPoolType(customProduct.type)) || !!subjectPoolInfo;
                  const isLanaiProduct = extras?.productType === 'lanai';
                  const isSaunaProduct = customProduct?.type === 'Sauna' || extras?.productType === 'sauna';
                  const isPoolItself = !!pool || !!subjectPoolInfo || String(customProduct?.type || '').toLowerCase() === 'pool';
                  const isConcreteConstruction = !!(extras?.concreteConstruction || (!pool && isPoolType(customProduct?.type)) || (pool?.model && ['Madre Perla', 'Winderview', 'Pacific Ridge', 'Maxima', 'Cape Coral', 'Royal Lake', 'Royal Lake 8.10', 'Royal Lake 10.16'].includes(pool.model)) || subjectPoolInfo?.brand === "Wonderlands");
                  // Edit Mode seeds this heading before any custom item exists; if a
                  // pool was added afterwards, the seeded non-pool default must not
                  // override the pool heading.
                  const productTitleText = (subjectPoolInfo && editableTexts['product-title'] === 'Product Details')
                    ? 'Pool Specifications'
                    : (editableTexts['product-title'] || (isLanaiProduct ? 'Lanai Specifications' : isPoolProduct ? 'Pool Specifications' : 'Product Details'));

                  return (
                    <>
                      <h3 className="font-bold text-xl mb-4 text-orange-600">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={productTitleText}
                            onChange={(e) => setEditableTexts({...editableTexts, 'product-title': e.target.value})}
                            className="bg-white border rounded px-2 py-1 w-full"
                          />
                        ) : productTitleText}
                      </h3>
                      
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                        <div className="space-y-4">
                          {/* Lanai-specific details */}
                          {isLanaiProduct ? (
                            <div className="bg-gradient-to-br from-orange-100 to-teal-100 dark:from-gray-800 dark:to-gray-700 p-4 rounded-lg space-y-3">
                              <h4 className="font-semibold mb-2">
                                Lanai Type: {customProduct?.name || 'Custom Lanai'}
                              </h4>
                              
                              {extras?.squareFootage && (
                                <div className="flex justify-between py-1 border-b border-orange-200">
                                  <span className="text-sm">Coverage Area:</span>
                                  <span className="text-sm font-semibold">{extras.squareFootage} sq ft</span>
                                </div>
                              )}
                              
                              {extras?.pricePerSqFt && (
                                <div className="flex justify-between py-1 border-b border-orange-200">
                                  <span className="text-sm">Price Per Sq Ft:</span>
                                  {isEditMode ? (
                                    <span className="text-sm font-semibold">$<PriceInput value={editablePrices['lanai-sqft'] ?? extras.pricePerSqFt} onCommit={(n) => setEditablePrices(prev => ({...prev, 'lanai-sqft': n}))} className="w-20 px-1 py-0.5 border rounded text-right inline-block" /></span>
                                  ) : (
                                    <span className="text-sm font-semibold">${editablePrices['lanai-sqft'] ?? extras.pricePerSqFt}</span>
                                  )}
                                </div>
                              )}
                              
                              {extras?.frameColor && (
                                <div className="flex justify-between py-1 border-b border-orange-200">
                                  <span className="text-sm">Frame Color:</span>
                                  <div className="flex items-center gap-2">
                                    <div 
                                      className="w-4 h-4 rounded border border-gray-300"
                                      style={{ backgroundColor: extras.frameColor.toLowerCase() }}
                                    />
                                    <span className="text-sm font-semibold capitalize">{extras.frameColor}</span>
                                  </div>
                                </div>
                              )}
                              
                              {extras?.foundationType && (
                                <div className="flex justify-between py-1 border-b border-orange-200">
                                  <span className="text-sm">Foundation Type:</span>
                                  <span className="text-sm font-semibold capitalize">{extras.foundationType}</span>
                                </div>
                              )}
                              
                              {extras?.paverOption && extras.foundationType === 'pavers' && (
                                <div className="py-1">
                                  <p className="text-sm font-medium mb-1">Paver Selection:</p>
                                  <div className="flex items-center gap-2">
                                    {extras.paverImage && (
                                      <div className="w-12 h-12 rounded border overflow-hidden">
                                        <ImageUploadOverlay imageKey="paver-thumb" isEditMode={isEditMode} imageOverrides={imageOverrides} onImageOverride={handleImageOverride} cropSettings={imageCropSettings} onCropChange={handleCropChange}>
                                          <OptimizedImage 
                                            src={imageOverrides['paver-thumb'] || extras.paverImage} 
                                            alt={extras.paverOption}
                                            className="w-full h-full object-cover"
                                            sizeConfig="thumbnail"
                                          />
                                        </ImageUploadOverlay>
                                      </div>
                                    )}
                                    <span className="text-sm font-semibold">{extras.paverOption}</span>
                                  </div>
                                </div>
                              )}
                              
                              <div className="flex justify-between mt-2 pt-2 border-t border-orange-200 dark:border-gray-600">
                                <span className="font-medium">Approximate Investment:</span>
                                {isEditMode ? (
                                  <span className="font-semibold text-lg">$<PriceInput value={editablePrices['lanai-total'] ?? (extras?.totalPrice || customProduct?.price || 0)} onCommit={(n) => setEditablePrices(prev => ({...prev, 'lanai-total': n}))} className="w-28 px-1 py-0.5 border rounded text-right inline-block" /></span>
                                ) : (
                                  <span className="font-semibold text-lg">${(editablePrices['lanai-total'] ?? extras?.totalPrice ?? customProduct?.price ?? 0).toLocaleString()}</span>
                                )}
                              </div>
                            </div>
                          ) : customProduct?.type !== 'paver' ? (
                            <div className="bg-gradient-to-br from-orange-100 to-teal-100 dark:from-gray-800 dark:to-gray-700 p-4 rounded-lg">
                              <h4 className="font-semibold mb-2">
                                {isPoolProduct ? 'Pool Model' : 'Product'}: {isEditMode ? (
                                  <input type="text" value={editableTexts['product-name'] ?? (displayPool?.model || customProduct?.name)} onChange={(e) => setEditableTexts(prev => ({...prev, 'product-name': e.target.value}))} className="px-1 py-0.5 border rounded inline-block" />
                                ) : (editableTexts['product-name'] ?? displayPool?.model ?? customProduct?.name)}
                              </h4>
                              {isPoolItself && (
                                <p className="text-base font-bold mb-1">Construction: {isConcreteConstruction ? 'Concrete pool' : 'Fiberglass pool'}</p>
                              )}
                              {displayPool?.dimensions && <p className="text-sm">Dimensions: {isEditMode ? (
                                <input type="text" value={editableTexts['product-dims'] ?? displayPool.dimensions} onChange={(e) => setEditableTexts(prev => ({...prev, 'product-dims': e.target.value}))} className="px-1 py-0.5 border rounded inline-block" />
                              ) : (editableTexts['product-dims'] ?? displayPool.dimensions)}</p>}
                              {displayPool?.depth && <p className="text-sm">Depth: {isEditMode ? (
                                <input type="text" value={editableTexts['product-depth'] ?? displayPool.depth} onChange={(e) => setEditableTexts(prev => ({...prev, 'product-depth': e.target.value}))} className="px-1 py-0.5 border rounded inline-block" />
                              ) : (editableTexts['product-depth'] ?? displayPool.depth)}</p>}
                              {customProduct && !isPoolProduct && customProduct.type && (
                                <p className="text-sm">Type: {customProduct.type}</p>
                              )}
                              <div className="flex justify-between mt-2 pt-2 border-t border-orange-200 dark:border-gray-600">
                                <span>Base Price:</span>
                                {isEditMode ? (
                                  <PriceInput
                                    value={editablePrices['base-price'] ?? (displayPool?.price || customProduct?.price || 0)}
                                    onCommit={(n) => setEditablePrices(prev => ({...prev, 'base-price': n}))}
                                    className="w-32 px-2 py-1 border rounded text-right font-semibold"
                                  />
                                ) : (
                                  <span className="font-semibold">${(editablePrices['base-price'] ?? displayPool?.price ?? customProduct?.price ?? 0).toLocaleString()}</span>
                                )}
                              </div>
                            </div>
                          ) : null}
                          
                          {/* Delivery & Installation - Only for non-pool, non-lanai, non-paver products */}
                          {isSolar && !hiddenSections.has('solar-system') && (
                            <SolarQuoteSection editable={isEditMode} inputs={solarInputs} onInputs={setSolarInputs} lines={solarLines} onLines={setSolarLines} />
                          )}
                          {!isSolar && !isPoolProduct && !isLanaiProduct && customProduct?.type !== 'paver' && !extras?.enclosure && (
                            <div className="bg-gradient-to-br from-teal-100 to-orange-100 dark:from-gray-700 dark:to-gray-800 p-4 rounded-lg">
                              <h4 className="font-semibold mb-2 text-teal-600">Delivery & Installation by the installer network</h4>
                              <div className="space-y-2 text-sm">
                                <p className="flex items-center gap-2">
                                  <span className="font-medium">Arrives:</span>
                                  <span className="text-teal-600">
                                    {new Date(Date.now() + 6 * 24 * 60 * 60 * 1000).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
                                  </span>
                                </p>
                                <p className="flex items-center gap-2">
                                  <span className="font-medium">Installation:</span>
                                  <span className="text-teal-600">Same day</span>
                                </p>
                                <p className="text-xs text-muted-foreground mt-2">
                                  Includes delivery and installation by the Wonderlands installer network
                                </p>
                              </div>
                            </div>
                          )}

                          {/* Screen Enclosure — structural specs and drawn footprint */}
                          {extras?.enclosure && !hiddenSections.has('enclosure-specs') && (
                            <div className="bg-gradient-to-br from-teal-100 to-orange-100 dark:from-gray-700 dark:to-gray-800 p-4 rounded-lg relative space-y-3">
                              {isEditMode && (
                                <button
                                  onClick={() => handleToggleSection('enclosure-specs')}
                                  className="absolute top-2 right-2 p-1 bg-red-500 text-white rounded-full hover:bg-red-600 transition-colors no-print print:hidden z-10"
                                  title="Remove section"
                                >
                                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                  </svg>
                                </button>
                              )}
                              <h4 className="font-semibold text-teal-600">Enclosure Specifications</h4>
                              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                                <p><span className="font-medium">Structure:</span> {extras.enclosure.typeLabel}</p>
                                <p><span className="font-medium">Roof:</span> {extras.enclosure.roofLabel}</p>
                                <p><span className="font-medium">Extrusion:</span> {extras.enclosure.extrusionLabel}</p>
                                <p><span className="font-medium">Screen:</span> {extras.enclosure.screenLabel}</p>
                                <p><span className="font-medium">Framed Area:</span> {extras.enclosure.header.framedAreaSqFt.toLocaleString()} sq ft</p>
                                <p><span className="font-medium">Screen Area:</span> {extras.enclosure.header.screenedAreaSqFt.toLocaleString()} sq ft</p>
                                <p><span className="font-medium">Wall Height:</span> {extras.enclosure.header.wallHeightFt} ft</p>
                                <p><span className="font-medium">Longest Span:</span> {extras.enclosure.header.longestSpanFt} ft</p>
                                <p><span className="font-medium">Design Wind:</span> {extras.enclosure.header.windSpeedMph} mph (Exp. {extras.enclosure.header.exposure})</p>
                                <p><span className="font-medium">Design Pressure:</span> {extras.enclosure.header.designPressurePsf} psf</p>
                                <p><span className="font-medium">HVHZ:</span> {extras.enclosure.header.hvhz ? 'Yes' : 'No'}</p>
                                <p><span className="font-medium">Doors:</span> {extras.enclosure.header.doorCount}</p>
                                {extras.enclosure.header.isPoolBarrier && (
                                  <p className="col-span-2"><span className="font-medium">Pool Barrier:</span> Self-closing, self-latching doors per Florida code</p>
                                )}
                              </div>
                              {extras.enclosure.snapshot && (
                                <div>
                                  <p className="text-sm font-medium mb-1">Footprint Plan</p>
                                  <img loading="lazy" decoding="async"
                                    src={extras.enclosure.snapshot}
                                    alt="Screen enclosure footprint plan"
                                    className="w-full rounded-md border border-teal-200 dark:border-gray-600 bg-white"
                                  />
                                </div>
                              )}
                              <p className="text-xs text-muted-foreground">
                                Includes engineering, sealed drawings, permit processing, materials, delivery and installation by the Wonderlands installer network.
                              </p>
                            </div>
                          )}
                          
                          {/* Pavers and Screen Enclosure Details - Show for pool products OR standalone paver products, hide when empty */}
                          {!hiddenSections.has('paver-deck') && (isPoolProduct || customProduct?.type === 'paver') && !isLanaiProduct && extras?.extrasBreakdown && (extras.extrasBreakdown.some((item: any) => item.name.includes('sq ft') && !item.name.includes('Screen Enclosure')) || extras.extrasBreakdown.some((item: any) => item.name.includes('Screen Enclosure'))) && (
                            <div className="bg-gradient-to-br from-teal-100 to-orange-100 dark:from-gray-700 dark:to-gray-800 p-4 rounded-lg relative space-y-4">
                              {isEditMode && (
                                <button
                                  onClick={() => handleToggleSection('paver-deck')}
                                  className="absolute top-2 right-2 p-1 bg-red-500 text-white rounded-full hover:bg-red-600 transition-colors no-print print:hidden z-10"
                                  title="Remove section"
                                >
                                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                  </svg>
                                </button>
                              )}
                              
                              {/* Paver Deck Section */}
                              {extras?.extrasBreakdown && (() => {
                                console.log('🔍 ALL EXTRAS BREAKDOWN:', extras.extrasBreakdown);
                                const paverItemIdx = extras.extrasBreakdown.findIndex((item: any, i: number) => !hiddenLines.has(`extra-${i}`) && item.name.includes('sq ft') && !item.name.includes('Screen Enclosure'));
                                const paverItem = paverItemIdx >= 0 ? extras.extrasBreakdown[paverItemIdx] : undefined;
                                console.log('🟢 PAVER ITEM:', paverItem);
                                if (paverItem) {
                                  const selectedPaverName = (paverItem.name.split(' (')[0] || '').trim() || 'Concrete Deck';
                                  const areaMatch = paverItem.name.match(/(\d+(?:\.\d+)?)\s*sq\s*ft/i);
                                  const paverArea = areaMatch ? Math.round(parseFloat(areaMatch[1])) : 0;
                                  
                                  const paverImages = {
                                    'Appian Adobe': '/media/08c51883-4e87-4344-b773-ec0a6d575b54.webp',
                                    'Appian Amaretto': '/media/5e630c2e-3a3f-49bf-b5d5-425a69959416.webp',
                                    'Appian Harvest Blend': '/media/a5fa0931-4c93-4c42-81b9-e8ad3f61e659.webp',
                                    'Appian Knightsbridge': '/media/c20921ab-8964-417b-9ca5-069eea4976b7.webp',
                                    'Appian Napoli': '/media/1a896779-5d8f-4f85-b26b-ab797c2afac4.webp',
                                    'Appian Rio': '/media/b7d9216e-3489-4a50-827d-974a5b6481be.webp',
                                    'Appian Slate': '/media/fcc4d668-4682-47d8-89c4-5cba819f80ed.webp',
                                    'Appian Titanium': '/media/c86467c2-f57b-407c-a9f8-9ad2143552c2.webp',
                                    'Appian Charcoal': '/media/6d98de42-0baa-42af-a04c-3b16e3dcb6a6.webp',
                                    'Catalina Grana Amaretto': '/media/58a4af60-11d8-4589-b955-f689476fc1b3.webp',
                                    'Catalina Grana Napoli': '/media/c16269fd-9db6-4791-8cef-9aaf0f5e972a.webp',
                                    'Catalina Grana Rio': '/media/d8bded3c-41a9-4591-b0bc-3e20a9977602.webp',
                                    'Catalina Grana Scandina Gray': '/media/638972ac-6a43-41e7-ae3c-bce58ab9417b.webp',
                                    'Catalina Grana Slate': '/media/d85c2bf0-0a66-4aa0-9f64-5e76b511b428.webp',
                                    'Catalina Grana Titanium': '/media/6aefa246-2c01-43a1-4a58-e195ec3355dc.png',
                                    'Catalina Napoli': '/media/d07719a5-6046-4bbc-94f7-d0390932f6c7.webp',
                                    'Catalina Slate': '/media/3f98fbbb-b09a-4dbc-82f5-5d811564b9f4.webp',
                                    'Catalina Titanium': '/media/0491db41-90e0-48c5-ba33-3772268815aa.webp',
                                    'Premier Pavers': '/media/4511f6d7-594e-4c22-bd69-221e519f2f34.webp',
                                    'Belgard Pavers': '/media/46d142d3-b106-406d-9867-9bf7b63fd469.webp',
                                    'Tremron Pavers': '/media/87fbe0eb-0a2f-4101-b01c-d0a02fe350f7.webp',
                                    'Cambridge Pavers': '/media/8033278d-a737-4b1d-84bf-fd0ac9126406.webp'
                                  };
                                  const paverInfo = getPaverDisplayInfoByName(selectedPaverName);
                                  const paverImage = paverInfo?.faceImage || paverItem.image || paverImages[selectedPaverName] || paverImages['Premier Pavers'];
                                  
                                  return (
                                    <div className="border-b border-teal-300 dark:border-gray-600 pb-4">
                                      <h4 className="font-semibold mb-3 text-lg">Paver Deck</h4>
                                      <div className="flex items-start gap-3 p-3 bg-white/50 dark:bg-gray-800/50 rounded-lg border border-teal-200 dark:border-gray-700">
                                        <div className="w-24 h-24 rounded-md overflow-hidden border-2 border-teal-300 flex-shrink-0">
                                          <ImageUploadOverlay imageKey="paver-deck" isEditMode={isEditMode} imageOverrides={imageOverrides} onImageOverride={handleImageOverride} cropSettings={imageCropSettings} onCropChange={handleCropChange}>
                                            <OptimizedImage 
                                              src={imageOverrides['paver-deck'] || paverImage} 
                                              alt={selectedPaverName} 
                                              className="w-full h-full object-cover"
                                              sizeConfig="thumbnail"
                                            />
                                          </ImageUploadOverlay>
                                        </div>
                                        <div className="flex-1 space-y-1">
                                          <p className="font-semibold text-sm text-foreground">{selectedPaverName}</p>
                                          {paverInfo && paverInfo.sizes.length > 0 && (
                                            <p className="text-sm text-muted-foreground">Printed sizes (in): {paverInfo.sizes.join(", ")}</p>
                                          )}
                                          {paverInfo && paverInfo.patternNames.length > 0 && (
                                            <p className="text-sm text-muted-foreground">Laying patterns: {paverInfo.patternNames.join(", ")}</p>
                                          )}
                                          <p className="text-sm text-muted-foreground">
                                            <span className="font-medium">Area:</span> {isEditMode ? (
                                              <PriceInput value={editablePrices['paver-area'] ?? paverArea} onCommit={(n) => setEditablePrices(prev => ({...prev, 'paver-area': n}))} className="w-20 px-1 py-0.5 border rounded text-right inline-block ml-1" />
                                            ) : (editablePrices['paver-area'] ?? paverArea).toLocaleString()} sq ft
                                          </p>
                                          <p className="text-base font-bold text-teal-700 dark:text-teal-400">
                                            Total Cost: {isEditMode ? (
                                              <span>$<PriceInput value={editablePrices['paver-price'] ?? paverItem.price} onCommit={(n) => setEditablePrices(prev => ({...prev, 'paver-price': n}))} className="w-28 px-1 py-0.5 border rounded text-right inline-block" /></span>
                                            ) : `$${(editablePrices['paver-price'] ?? paverItem.price).toLocaleString()}`}
                                          </p>
                                        </div>
                                      </div>
                                    </div>
                                  );
                                }
                                return null;
                              })()}
                              
                              {/* Screen Enclosure Section */}
                              {extras?.extrasBreakdown && (() => {
                                const enclosureItemIdx = extras.extrasBreakdown.findIndex((item: any, i: number) => !hiddenLines.has(`extra-${i}`) && item.name.includes('Screen Enclosure'));
                                const enclosureItem = enclosureItemIdx >= 0 ? extras.extrasBreakdown[enclosureItemIdx] : undefined;
                                console.log('🔵 SCREEN ENCLOSURE ITEM:', enclosureItem);
                                if (enclosureItem) {
                                  const areaMatch = enclosureItem.name.match(/(\d+(?:\.\d+)?)\s*sq\s*ft/i);
                                  const enclosureArea = areaMatch ? Math.round(parseFloat(areaMatch[1])) : 0;
                                  const enclosureType = enclosureItem.name.includes('Wonder Cage') ? 'Wonder Cage (Standard)' 
                                    : enclosureItem.name.includes('Deluxe') ? 'Deluxe' 
                                    : 'Premium';
                                  const enclosureImage = enclosureItem.image || '/media/8bf11ea9-c402-4834-a163-0876545498bd.webp';
                                  
                                  return (
                                    <div>
                                      <h4 className="font-semibold mb-3 text-lg">Screen Enclosure</h4>
                                      <div className="flex items-start gap-3 p-3 bg-white/50 dark:bg-gray-800/50 rounded-lg border border-orange-200 dark:border-gray-700">
                                        <div className="w-24 h-24 rounded-md overflow-hidden border-2 border-orange-300 flex-shrink-0">
                                          <ImageUploadOverlay imageKey="screen-enclosure" isEditMode={isEditMode} imageOverrides={imageOverrides} onImageOverride={handleImageOverride} cropSettings={imageCropSettings} onCropChange={handleCropChange}>
                                            <OptimizedImage 
                                              src={imageOverrides['screen-enclosure'] || enclosureImage} 
                                              alt={enclosureType} 
                                              className="w-full h-full object-cover"
                                              sizeConfig="thumbnail"
                                            />
                                          </ImageUploadOverlay>
                                        </div>
                                        <div className="flex-1 space-y-1">
                                          <p className="font-semibold text-sm text-foreground">{enclosureType}</p>
                                          <p className="text-sm text-muted-foreground">
                                            <span className="font-medium">Area:</span> {isEditMode ? (
                                              <PriceInput value={editablePrices['enclosure-area'] ?? enclosureArea} onCommit={(n) => setEditablePrices(prev => ({...prev, 'enclosure-area': n}))} className="w-20 px-1 py-0.5 border rounded text-right inline-block ml-1" />
                                            ) : (editablePrices['enclosure-area'] ?? enclosureArea).toLocaleString()} sq ft
                                          </p>
                                          <p className="text-base font-bold text-orange-700 dark:text-orange-400">
                                            Total Cost: {isEditMode ? (
                                              <span>$<PriceInput value={editablePrices['enclosure-price'] ?? enclosureItem.price} onCommit={(n) => setEditablePrices(prev => ({...prev, 'enclosure-price': n}))} className="w-28 px-1 py-0.5 border rounded text-right inline-block" /></span>
                                            ) : `$${(editablePrices['enclosure-price'] ?? enclosureItem.price).toLocaleString()}`}
                                          </p>
                                        </div>
                                      </div>
                                    </div>
                                  );
                                }
                                return null;
                              })()}
                            </div>
                          )}
                        </div>
                        
                        {/* Product Image - ALWAYS DISPLAY */}
                        <div>
                          <div className="mb-4 avoid-break">
                            <ImageUploadOverlay imageKey="main-product" isEditMode={isEditMode} imageOverrides={imageOverrides} onImageOverride={handleImageOverride} cropSettings={imageCropSettings} onCropChange={handleCropChange}>
                              <ImageCard 
                                src={imageOverrides['main-product'] || displayPool?.image || customProduct?.image || (isPoolType(customProduct?.type) || displayPool ? CUSTOM_POOL_IMAGE : discipline === 'fencing' ? fenceQuoteImage : (quoteLineImage(customProduct?.name || '') || fenceQuoteImage))} 
                                alt={pool?.model || customProduct?.name || 'Product'}
                                className="w-full h-auto max-h-[420px] rounded-lg border border-orange-200" 
                                objectFit="contain" 
                                enableZoom={!isEditMode} 
                              />
                            </ImageUploadOverlay>
                            <p className="text-xs text-center mt-1 text-muted-foreground">
                              {pool?.model || customProduct?.name}
                            </p>
                            {(() => {
                              const galleryImages = getPoolModelImages(displayPool?.model || customProduct?.name, imageOverrides['main-product'] || displayPool?.image || customProduct?.image);
                              if (galleryImages.length < 2) return null;
                              return (
                                <div className="grid grid-cols-3 gap-2 mt-2 avoid-break">
                                  {galleryImages.slice(1).map((src, i) => (
                                    <ImageCard key={i} src={src} alt={`${pool?.model || customProduct?.name} photo ${i + 2}`} className="w-full h-24 rounded-md border border-orange-200" objectFit="cover" enableZoom={false} />
                                  ))}
                                </div>
                              );
                            })()}
                          </div>
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>
              )}

                {/* Exclusive Sauna Offer for Eligible Pools */}
                {!hiddenSections.has('sauna-offer') && (() => {
                  const eligibleModels = ["Astoria", "Genesis", "Claremont"];
                  const poolModel = pool?.model || "";
                  const poolPrice = pool?.price || 0;
                  const isEligible = eligibleModels.includes(poolModel) && poolPrice >= 70000;
                  
                  if (!isEligible) return null;
                  
                  return (
                    <div className="mb-6 relative">
                      {isEditMode && (
                        <button
                          onClick={() => handleToggleSection('sauna-offer')}
                          className="absolute top-2 right-2 p-1 bg-red-500 text-white rounded-full hover:bg-red-600 transition-colors no-print print:hidden z-10"
                          title="Remove section"
                        >
                          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      )}
                      <ExclusiveSaunaOffer 
                        poolModel={poolModel} 
                        poolPrice={poolPrice} 
                        onAddToQuote={() => setSaunaSelected(!saunaSelected)}
                        isSelected={saunaSelected}
                      />
                    </div>
                  );
                })()}

                {/* Selected Options with Images */}
                {!hiddenSections.has('selected-features') && selectedOptions.some((_: any, i: number) => isEditMode || !hiddenLines.has(`option-${i}`)) && (
                <div className="mb-6 relative">
                    {isEditMode && (
                      <button
                        onClick={() => handleToggleSection('selected-features')}
                        className="absolute top-0 right-0 p-1 bg-red-500 text-white rounded-full hover:bg-red-600 transition-colors no-print print:hidden z-10"
                        title="Remove section"
                      >
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    )}
                    <h4 className="font-bold text-lg mb-3 text-teal-600">
                      {isEditMode ? (
                        <input
                          type="text"
                          value={editableTexts['selected-features-title'] || 'Selected Features'}
                          onChange={(e) => setEditableTexts({...editableTexts, 'selected-features-title': e.target.value})}
                          className="bg-white border rounded px-2 py-1"
                        />
                      ) : (editableTexts['selected-features-title'] || 'Selected Features')}
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {selectedOptions.map((option, index) => {
                  let displayPrice = option.price;

                  // Calculate area-based pricing for screen enclosures
                  if (option.category === 'screen-enclosure') {
                    const enclosureArea = getEnclosureArea();
                    if (option.id.includes('standard-1-story')) {
                      displayPrice = enclosureArea * 22;
                    } else if (option.id.includes('standard-2-story')) {
                      displayPrice = enclosureArea * 24;
                    } else if (option.id.includes('premium-1-story')) {
                      displayPrice = enclosureArea * 24;
                    } else if (option.id.includes('premium-2-story')) {
                      displayPrice = enclosureArea * 26;
                    }
                  }
                  if (hiddenLines.has(`option-${index}`) && !isEditMode) return null;
                  return <div key={index} className={`relative border border-orange-200 dark:border-gray-600 rounded-lg p-3 bg-gradient-to-br from-orange-50 to-teal-50 dark:from-gray-800 dark:to-gray-700 ${hiddenLines.has(`option-${index}`) ? 'opacity-50' : ''}`}>
                            {isEditMode && (
                              <button
                                onClick={() => handleToggleLine(`option-${index}`, editablePrices[`option-${index}`] ?? displayPrice)}
                                className={`absolute top-1 right-1 p-1 ${hiddenLines.has(`option-${index}`) ? 'bg-green-500 hover:bg-green-600' : 'bg-red-500 hover:bg-red-600'} text-white rounded-full transition-colors no-print print:hidden z-10`}
                                title={hiddenLines.has(`option-${index}`) ? "Restore line" : "Erase line"}
                                type="button"
                              >
                                {hiddenLines.has(`option-${index}`) ? (
                                  <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                                  </svg>
                                ) : (
                                  <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                  </svg>
                                )}
                              </button>
                            )}
                            {/* Add image for screen enclosures */}
                            {option.category === 'screen-enclosure' && <div className="mb-3">
                                <ImageUploadOverlay imageKey={`option-img-${index}`} isEditMode={isEditMode} imageOverrides={imageOverrides} onImageOverride={handleImageOverride} cropSettings={imageCropSettings} onCropChange={handleCropChange}>
                                  <OptimizedImage 
                                    src={imageOverrides[`option-img-${index}`] || "/media/8bf11ea9-c402-4834-a163-0876545498bd.webp"} 
                                    alt={option.name} 
                                    className="w-full h-auto max-h-60 object-contain rounded-md border border-orange-200"
                                    sizeConfig="quoteImage"
                                  />
                                </ImageUploadOverlay>
                              </div>}
                            <h5 className="font-semibold text-sm">
                              {option.name}
                              {option.category === 'screen-enclosure' && (
                                <span className="ml-2 text-xs font-normal text-blue-600">
                                  ({option.id.includes('1-story') ? '1-Story' : '2-Story'})
                                </span>
                              )}
                            </h5>
                            <p className="text-xs text-muted-foreground mb-2">{option.description}</p>
                            {option.category === 'screen-enclosure' && <p className="text-xs text-blue-600 mb-2">
                                Calculated area: {getEnclosureArea()} sq ft
                              </p>}
                            <div className="flex justify-between text-sm">
                              <span>Price:</span>
                              {isEditMode ? (
                                <span className="font-semibold text-teal-600">+$<PriceInput value={editablePrices[`option-${index}`] ?? displayPrice} onCommit={(n) => setEditablePrices(prev => ({...prev, [`option-${index}`]: n}))} className="w-24 px-1 py-0.5 border rounded text-right inline-block" /></span>
                              ) : (
                                <span className="font-semibold text-teal-600">+${(editablePrices[`option-${index}`] ?? displayPrice).toLocaleString()}</span>
                              )}
                            </div>
                          </div>;
                })}
                    </div>
                  </div>
                )}

                {/* Product Card Selected Items */}
                {!hiddenSections.has('added-features') && (((extras?.extrasBreakdown || []).some((_: any, i: number) => isEditMode || !hiddenLines.has(`extra-${i}`))) || customItems.length > 0 || isEditMode) && (
                <div className="mb-6 relative">
                    {isEditMode && (
                      <button
                        onClick={() => handleToggleSection('added-features')}
                        className="absolute top-0 right-0 p-1 bg-red-500 text-white rounded-full hover:bg-red-600 transition-colors no-print print:hidden z-10"
                        title="Remove section"
                      >
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    )}
                    <h4 className="font-bold text-lg mb-3 text-coral-600">
                      {isEditMode ? (
                        <input
                          type="text"
                          value={editableTexts['added-features-title'] || 'Added Features from Product Card'}
                          onChange={(e) => setEditableTexts({...editableTexts, 'added-features-title': e.target.value})}
                          className="bg-white border rounded px-2 py-1"
                        />
                      ) : (editableTexts['added-features-title'] || 'Added Features from Product Card')}
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {(extras?.extrasBreakdown || []).map((item: any, index: number) => {
                        // Update item name to specify 2 Story for Premium Screen Enclosure
                        let displayName = item.name;
                        if (displayName.toLowerCase().includes('premium screen enclosure') && !displayName.includes('2 Story')) {
                          displayName = displayName.replace(/premium screen enclosure/i, 'Premium Screen Enclosure - 2 Story');
                        }
                        // Paver line enrichment (display only): the chosen paver's
                        // printed sizes, laying patterns and own unit face,
                        // resolved from the ported Belgard data.
                        const isPaverLine = item.name.includes('sq ft') && !item.name.includes('Screen Enclosure');
                        const paverInfo = isPaverLine ? getPaverDisplayInfoByName((item.name.split(' (')[0] || '').trim()) : null;
                        const paverSummary = paverDisplaySummary(paverInfo);
                        
                        if (hiddenLines.has(`extra-${index}`) && !isEditMode) return null;
                        return <div key={index} className={`relative border border-coral-200 dark:border-gray-600 rounded-lg p-3 bg-gradient-to-br from-coral-50 to-orange-50 dark:from-gray-800 dark:to-gray-700 avoid-break ${hiddenLines.has(`extra-${index}`) ? 'opacity-50' : ''}`}>
                          {isEditMode && (
                            <button
                              onClick={() => handleToggleLine(`extra-${index}`, extraLinePrice(item, index))}
                              className={`absolute top-1 right-1 p-1 ${hiddenLines.has(`extra-${index}`) ? 'bg-green-500 hover:bg-green-600' : 'bg-red-500 hover:bg-red-600'} text-white rounded-full transition-colors no-print print:hidden z-10`}
                              title={hiddenLines.has(`extra-${index}`) ? "Restore line" : "Erase line"}
                              type="button"
                            >
                              {hiddenLines.has(`extra-${index}`) ? (
                                <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                                </svg>
                              ) : (
                                <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                </svg>
                              )}
                            </button>
                          )}
                          {/* Display item image - use actual image if available or fallback based on type */}
                          {(() => {
                    // Enclosure line items are technical scope rows — no product photo
                    if (extras?.enclosure) return null;
                    // Paver line: show the chosen paver's own unit face first
                    if (paverInfo?.faceImage) {
                      return <div className="mb-3">
                                 <ImageUploadOverlay imageKey={`extra-img-${index}`} isEditMode={isEditMode} imageOverrides={imageOverrides} onImageOverride={handleImageOverride} cropSettings={imageCropSettings} onCropChange={handleCropChange}>
                                   <ImageCard src={imageOverrides[`extra-img-${index}`] || paverInfo.faceImage} alt={displayName} className="w-full h-auto max-h-60 rounded-md border border-coral-200" objectFit="contain" enableZoom={false} />
                                 </ImageUploadOverlay>
                               </div>;
                    }
                    // First check if item has its own image property
                    if (item.image) {
                      return <div className="mb-3">
                                 <ImageUploadOverlay imageKey={`extra-img-${index}`} isEditMode={isEditMode} imageOverrides={imageOverrides} onImageOverride={handleImageOverride} cropSettings={imageCropSettings} onCropChange={handleCropChange}>
                                   <ImageCard src={imageOverrides[`extra-img-${index}`] || item.image} alt={displayName} className="w-full h-auto max-h-60 rounded-md border border-coral-200" objectFit="contain" enableZoom={false} />
                                 </ImageUploadOverlay>
                               </div>;
                    }

                    // Catalog product photo first (same as main-page cards), then type mapping
                    let itemImage: string | null = quoteLineImage(item.name) || null;
                    if (itemImage) {
                      // exact catalog / same-kind photo
                    } else if (item.name.includes('Heater') || item.name.includes('Heat Pump') || item.name.includes('Gas Heater') || item.name.includes('Solar Heater')) {
                      itemImage = poolHeaterImg;
                    } else if (item.name.includes('Cover')) {
                      const coverImages = {
                        'Eclipse Automatic Cover': '/media/1fd97401-223a-4a79-bf65-e7734138513e.webp',
                        'CS3000 Safety Cover': '/media/5d870105-61a5-4d79-a200-33c70c5ac38f.webp',
                        'Infinity 4000 Smart Cover': '/media/695627f9-9391-4b1c-babd-a352309fd232.webp',
                        'Atom Loop-Loc Cover': '/media/91acd1a8-9997-4d59-8c6d-a8635810989b.webp'
                      };
                      itemImage = coverImages[item.name] || '/media/1fd97401-223a-4a79-bf65-e7734138513e.webp';
                    } else if (item.name.includes('Spa')) {
                      itemImage = '/media/46c5f140-bd7e-4a4d-9a19-1f15b078b899.webp';
                    } else if (item.name.includes('Tanning Ledge')) {
                      itemImage = '/media/2af253b1-b9be-487f-a998-476d396772c4.webp';
                    } else if (item.name.includes('Barrel Sauna') || item.name.includes('Sauna')) {
                      itemImage = '/media/barrel-sauna.webp';
                    } else if (item.name.includes('Liner')) {
                      itemImage = '/media/631882e5-0b2d-43a0-9ee8-27e7e984fb3d.webp';
                    } else if (item.name.includes('Jets')) {
                      itemImage = null;
                    } else if (item.name.includes('Finish')) {
                      itemImage = '/media/390cf824-aed3-4f60-9fc3-f3910c0ffe44.webp';
                    } else if (item.name.includes('Tiles') || item.name.includes('Tile')) {
                      itemImage = '/media/631882e5-0b2d-43a0-9ee8-27e7e984fb3d.webp';
                    } else if (item.name.includes('Screen Enclosure')) {
                      itemImage = '/media/8bf11ea9-c402-4834-a163-0876545498bd.webp';
                    } else if (item.name.includes('Aluminum Fence') || item.name.includes('Patio Fencing') || item.name.includes('patio-fencing')) {
                      itemImage = aluminumPanelImage;
                    } else if (item.name.includes('Concrete Construction')) {
                      itemImage = '/media/579d34e1-ef64-4134-bf8b-dff4980bb17a.webp';
                    } else if (item.name.includes('sq ft') && !item.name.includes('Screen Enclosure')) {
                      // Map paver names to their actual images - comprehensive mapping
                      const paverName = item.name.split(' (')[0];
                      const paverImages = {
                        // Appian Collection
                        'Appian Adobe': '/media/08c51883-4e87-4344-b773-ec0a6d575b54.webp',
                        'Appian Amaretto': '/media/5e630c2e-3a3f-49bf-b5d5-425a69959416.webp',
                        'Appian Harvest Blend': '/media/a5fa0931-4c93-4c42-81b9-e8ad3f61e659.webp',
                        'Appian Knightsbridge': '/media/c20921ab-8964-417b-9ca5-069eea4976b7.webp',
                        'Appian Napoli': '/media/1a896779-5d8f-4f85-b26b-ab797c2afac4.webp',
                        'Appian Rio': '/media/b7d9216e-3489-4a50-827d-974a5b6481be.webp',
                        'Appian Slate': '/media/fcc4d668-4682-47d8-89c4-5cba819f80ed.webp',
                        'Appian Titanium': '/media/c86467c2-f57b-407c-a9f8-9ad2143552c2.webp',
                        'Appian Charcoal': '/media/6d98de42-0baa-42af-a04c-3b16e3dcb6a6.webp',
                        // Catalina Grana Collection
                        'Catalina Grana Amaretto': '/media/58a4af60-11d8-4589-b955-f689476fc1b3.webp',
                        'Catalina Grana Napoli': '/media/c16269fd-9db6-4791-8cef-9aaf0f5e972a.webp',
                        'Catalina Grana Rio': '/media/d8bded3c-41a9-4591-b0bc-3e20a9977602.webp',
                        'Catalina Grana Scandina Gray': '/media/638972ac-6a43-41e7-ae3c-bce58ab9417b.webp',
                        'Catalina Grana Slate': '/media/d85c2bf0-0a66-4aa0-9f64-5e76b511b428.webp',
                        'Catalina Grana Titanium': '/media/6aefa246-2c01-43a1-8a58-e195ec3355dc.webp',
                        // Catalina Collection
                        'Catalina Napoli': '/media/d07719a5-6046-4bbc-94f7-d0390932f6c7.webp',
                        'Catalina Slate': '/media/3f98fbbb-b09a-4dbc-82f5-5d811564b9f4.webp',
                        'Catalina Titanium': '/media/0491db41-90e0-48c5-ba33-3772268815aa.webp',
                        // Priceline Deck Collection
                        'Priceline Light': '/media/deck-light.webp',
                        'Priceline Dark': '/media/deck-dark.webp',
                        'Priceline Misty': '/media/deck-misty.webp',
                        'Priceline Steel': '/media/deck-steel.webp',
                        'Priceline Pearly': '/media/deck-pearly.webp',
                        'Priceline Silver': '/media/deck-silver.webp',
                        'Priceline Rustic': '/media/deck-rustic.webp',
                        // Premium Porcelain
                        'Coralina': '/media/coralina-blanco.webp',
                        // Fallback brands
                        'Premier Pavers': '/media/4511f6d7-594e-4c22-bd69-221e519f2f34.webp',
                        'Belgard Pavers': '/media/46d142d3-b106-406d-9867-9bf7b63fd469.webp',
                        'Tremron Pavers': '/media/87fbe0eb-0a2f-4101-b01c-d0a02fe350f7.webp',
                        'Cambridge Pavers': '/media/8033278d-a737-4b1d-84bf-fd0ac9126406.webp'
                      };
                      itemImage = paverImages[paverName] || paverImages['Premier Pavers'];
                    } else if (item.name.includes('Artificial Grass')) {
                      // Artificial Grass mapping - supports 5 colors
                      const grassImages: Record<string, string> = {
                        'Light Green': grassLightGreen,
                        'Dark Green': grassDarkGreen,
                        'Natural Green': grassNaturalGreen,
                        'Emerald': grassEmerald,
                        'Olive': grassOlive
                      };
                      // Extract color from item name - check for each color
                      let color = 'Light Green'; // default
                      if (item.name.includes('Dark Green')) color = 'Dark Green';
                      else if (item.name.includes('Natural Green')) color = 'Natural Green';
                      else if (item.name.includes('Emerald')) color = 'Emerald';
                      else if (item.name.includes('Olive')) color = 'Olive';
                      else if (item.name.includes('Light Green')) color = 'Light Green';
                      
                      itemImage = grassImages[color] || grassLightGreen;
                    } else {
                      itemImage = null; // no unrelated photo
                    }
                    return itemImage ? <div className="mb-3">
                                 <ImageUploadOverlay imageKey={`extra-img-${index}`} isEditMode={isEditMode} imageOverrides={imageOverrides} onImageOverride={handleImageOverride} cropSettings={imageCropSettings} onCropChange={handleCropChange}>
                                   <ImageCard src={imageOverrides[`extra-img-${index}`] || itemImage} alt={displayName} className="w-full h-auto max-h-60 rounded-md border border-coral-200" objectFit="contain" enableZoom={false} />
                                 </ImageUploadOverlay>
                               </div> : null;
                  })()}
                          <h5 className="font-semibold text-sm">{isEditMode ? (
                            <input type="text" value={editableTexts[`extra-name-${index}`] ?? displayName} onChange={(e) => setEditableTexts(prev => ({...prev, [`extra-name-${index}`]: e.target.value}))} className="w-full px-1 py-0.5 border rounded text-sm font-semibold" />
                          ) : (editableTexts[`extra-name-${index}`] ?? displayName)}</h5>
                          {item.description && <p className="text-xs text-muted-foreground mt-1">{item.description}</p>}
                          {paverSummary && <p className="text-xs text-muted-foreground mt-1">{paverSummary}</p>}
                          <div className="flex justify-between text-sm mt-2">
                            <span>Price:</span>
                            {isEditMode ? (
                              <span className="font-semibold text-coral-600">+$<PriceInput value={editablePrices[`extra-${index}`] ?? item.price} onCommit={(n) => setEditablePrices(prev => ({...prev, [`extra-${index}`]: n}))} className="w-24 px-1 py-0.5 border rounded text-right inline-block" /></span>
                            ) : (
                              <span className="font-semibold text-coral-600">+${(editablePrices[`extra-${index}`] ?? item.price).toLocaleString()}</span>
                            )}
                          </div>
                        </div>;
                      })}

                      {/* Custom items added by admin in Edit Mode */}
                      {customItems.map((ci) => (
                        <div key={ci.id} className="border border-coral-200 dark:border-gray-600 rounded-lg p-3 bg-gradient-to-br from-coral-50 to-orange-50 dark:from-gray-800 dark:to-gray-700 relative avoid-break">
                          {isEditMode && (
                            <button
                              onClick={() => handleRemoveCustomItem(ci.id)}
                              className="absolute top-1 right-1 p-1 bg-red-500 text-white rounded-full hover:bg-red-600 transition-colors no-print print:hidden z-10"
                              title="Remove custom item"
                              type="button"
                            >
                              <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                              </svg>
                            </button>
                          )}

                          {/* Image: upload area in edit mode; render only if present out of edit mode */}
                          {isEditMode ? (
                            <div className="mb-3">
                              <ImageUploadOverlay
                                imageKey={`custom-${ci.id}`}
                                isEditMode={isEditMode}
                                imageOverrides={{ ...imageOverrides, [`custom-${ci.id}`]: ci.image || imageOverrides[`custom-${ci.id}`] || '' }}
                                onImageOverride={handleImageOverride}
                                cropSettings={imageCropSettings}
                                onCropChange={handleCropChange}
                              >
                                {ci.image ? (
                                  <ImageCard src={ci.image} alt={ci.name} className="w-full h-auto max-h-60 rounded-md border border-coral-200" objectFit="contain" enableZoom={false} />
                                ) : (
                                  <div className="w-full h-20 rounded-md border border-dashed border-coral-300 flex items-center justify-center text-xs text-coral-600 bg-white/60 no-print print:hidden">
                                    Click to upload image (optional)
                                  </div>
                                )}
                              </ImageUploadOverlay>
                            </div>
                          ) : (
                            ci.image && (
                              <div className="mb-3">
                                <ImageCard src={ci.image} alt={ci.name} className="w-full h-auto max-h-60 rounded-md border border-coral-200" objectFit="contain" enableZoom={false} />
                              </div>
                            )
                          )}

                          {/* Name */}
                          <h5 className="font-semibold text-sm">
                            {isEditMode ? (
                              <input
                                type="text"
                                value={ci.name}
                                onChange={(e) => handleUpdateCustomItem(ci.id, { name: e.target.value })}
                                className="w-full px-1 py-0.5 border rounded text-sm font-semibold"
                                placeholder="Item name"
                              />
                            ) : (ci.name || 'Custom Item')}
                          </h5>

                          {/* Price (always shown in edit mode; only when > 0 in read mode) */}
                          {isEditMode ? (
                            <div className="flex justify-between text-sm mt-2">
                              <span>Price:</span>
                              <span className="font-semibold text-coral-600">+$
                                <PriceInput
                                  value={Number(ci.price) || 0}
                                  onCommit={(n) => handleUpdateCustomItem(ci.id, { price: n })}
                                  className="w-24 px-1 py-0.5 border rounded text-right inline-block"
                                />
                              </span>
                            </div>
                          ) : (
                            (Number(ci.price) || 0) > 0 && (
                              <div className="flex justify-between text-sm mt-2">
                                <span>Price:</span>
                                <span className="font-semibold text-coral-600">+${Number(ci.price).toLocaleString()}</span>
                              </div>
                            )
                          )}
                        </div>
                      ))}

                      {/* Add Custom Item button — Edit Mode only */}
                      {isEditMode && (
                        <button
                          type="button"
                          onClick={handleAddCustomItem}
                          className="border-2 border-dashed border-coral-300 hover:border-coral-500 hover:bg-coral-50 rounded-lg p-3 flex flex-col items-center justify-center text-coral-600 font-semibold text-sm transition-colors min-h-[120px] no-print print:hidden"
                        >
                          <span className="text-2xl leading-none">+</span>
                          <span className="mt-1">Add Custom Item</span>
                        </button>
                      )}
                    </div>
                    {((extras?.extrasBreakdown && extras.extrasBreakdown.length > 0) || customItems.some(i => (Number(i.price) || 0) > 0)) && (
                      <div className="mt-4 p-3 bg-gradient-to-r from-coral-100 to-orange-100 dark:from-gray-700 dark:to-gray-800 rounded-lg">
                        <div className="flex justify-between items-center">
                          <span className="font-semibold">Total Added Features:</span>
                          {isEditMode ? (
                            <span className="font-bold text-coral-600 text-lg">+$<PriceInput value={editablePrices['extras-total'] ?? ((Number(extras?.extrasTotal) || 0) - hiddenExtrasSum() + customItems.reduce((s, i) => s + (Number(i.price) || 0), 0))} onCommit={(n) => setEditablePrices(prev => ({...prev, 'extras-total': n}))} className="w-28 px-1 py-0.5 border rounded text-right inline-block" /></span>
                          ) : (
                            <span className="font-bold text-coral-600 text-lg">+${(editablePrices['extras-total'] ?? ((Number(extras?.extrasTotal) || 0) - hiddenExtrasSum() + customItems.reduce((s, i) => s + (Number(i.price) || 0), 0))).toLocaleString()}</span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Sauna Selection */}
                {!hiddenSections.has('sauna-addon') && saunaSelected && (() => {
                  const eligibleModels = ["Astoria", "Genesis", "Claremont", "Extreme 38"];
                  const poolModel = pool?.model || "";
                  const poolPrice = pool?.price || 0;
                  const isEligible = eligibleModels.includes(poolModel) && poolPrice >= 70000;
                  
                  if (!isEligible) return null;
                  
                  return (
                    <div className="mb-6 relative">
                      {isEditMode && (
                        <button
                          onClick={() => handleToggleSection('sauna-addon')}
                          className="absolute top-0 right-0 p-1 bg-red-500 text-white rounded-full hover:bg-red-600 transition-colors no-print print:hidden z-10"
                          title="Remove section"
                        >
                          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      )}
                      <h4 className="font-bold text-lg mb-3 text-amber-600">
                        {isEditMode ? (
                          <input
                            type="text"
                            value={editableTexts['sauna-title'] || '🔥 Exclusive Sauna Add-On'}
                            onChange={(e) => setEditableTexts({...editableTexts, 'sauna-title': e.target.value})}
                            className="bg-white border rounded px-2 py-1 w-full"
                          />
                        ) : (editableTexts['sauna-title'] || '🔥 Exclusive Sauna Add-On')}
                      </h4>
                      <div className="border border-amber-200 dark:border-gray-600 rounded-lg p-4 bg-gradient-to-br from-amber-50 to-orange-50 dark:from-gray-800 dark:to-gray-700">
                        <div className="flex items-center gap-4">
                          <div className="w-20 h-20 rounded-md overflow-hidden border">
                            <ImageUploadOverlay imageKey="sauna-addon" isEditMode={isEditMode} imageOverrides={imageOverrides} onImageOverride={handleImageOverride} cropSettings={imageCropSettings} onCropChange={handleCropChange}>
                              <ImageCard 
                                src={imageOverrides['sauna-addon'] || "/media/barrel-sauna.webp"} 
                                alt="Barrel Sauna" 
                                className="w-full h-full object-cover"
                                enableZoom={false}
                              />
                            </ImageUploadOverlay>
                          </div>
                          <div className="flex-1">
                            <h5 className="font-semibold text-lg">Barrel Sauna</h5>
                            <p className="text-sm text-muted-foreground mb-2">
                              Premium 4-person barrel sauna with 6kW heater, LED lighting, and all accessories included
                            </p>
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <span>• Ball-and-socket lumber</span>
                              <span>• Tempered glass features</span>
                              <span>• Stainless steel hardware</span>
                              <span>• Interior LED lighting</span>
                            </div>
                          </div>
                          <div className="text-right">
                            {poolModel === "Extreme 38" || poolModel === "Astoria" ? (
                              <>
                                <div className="text-lg font-bold text-green-600">INCLUDED</div>
                                <div className="text-xs text-muted-foreground">No Additional Cost</div>
                              </>
                            ) : (
                              <>
                                <div className="text-lg font-bold text-amber-600">+$15,000</div>
                                <div className="text-xs text-muted-foreground">Exclusive Offer</div>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Items Included - For pool products OR lanai with included features */}
                {!hiddenSections.has('included-items') && (() => {
                  const isPoolProduct = pool || (customProduct && isPoolType(customProduct.type)) || !!subjectPoolInfo;
                  const isLanaiProduct = extras?.productType === 'lanai';
                  const isSaunaProduct = customProduct?.type === 'Sauna' || extras?.productType === 'sauna';
                  const lanaiIncludedFeatures = extras?.includedFeatures || [];
                  
                  if (!isPoolProduct && !isLanaiProduct && !disciplineCfg) return null;
                  
                  return (
                     <div className="mb-6 relative">
                      {isEditMode && (
                        <button
                          onClick={() => handleToggleSection('included-items')}
                          className="absolute top-2 right-2 p-1 bg-red-500 text-white rounded-full hover:bg-red-600 transition-colors no-print print:hidden z-10"
                          title="Remove section"
                        >
                          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      )}
                      <div className="bg-gradient-to-br from-teal-100 to-orange-100 dark:from-gray-700 dark:to-gray-800 p-6 rounded-lg avoid-break">
                        <h4 className="font-bold text-lg mb-3 text-orange-600">
                          {isEditMode ? (
                            <input
                              type="text"
                              value={editableTexts['includes-title'] || (isLanaiProduct ? 'LANAI INCLUDES' : disciplineCfg ? disciplineCfg.includesTitle : 'ALL POOLS INCLUDE')}
                              onChange={(e) => setEditableTexts({...editableTexts, 'includes-title': e.target.value})}
                              className="bg-white border rounded px-2 py-1 w-full"
                            />
                          ) : (editableTexts['includes-title'] || (isLanaiProduct ? 'LANAI INCLUDES' : disciplineCfg ? disciplineCfg.includesTitle : 'ALL POOLS INCLUDE'))}
                        </h4>
                        {isLanaiProduct && lanaiIncludedFeatures.length > 0 ? (
                          <ul className="text-sm space-y-1">
                            {lanaiIncludedFeatures.map((feature: string, idx: number) => (
                              <li key={idx}>• {feature}</li>
                            ))}
                          </ul>
                        ) : isEditMode ? (
                          <textarea
                            value={editableTexts['includes-content'] || getIncludedItems().filter(item => !item.startsWith("FREE")).join(", ")}
                            onChange={(e) => setEditableTexts({...editableTexts, 'includes-content': e.target.value})}
                            className="w-full px-2 py-1 border rounded text-sm"
                            rows={2}
                          />
                        ) : (
                          <ul className="text-sm space-y-1">
                            {(() => {
                              const items = editableTexts['includes-content']
                                ? editableTexts['includes-content'].split(',').map((s: string) => s.trim()).filter(Boolean)
                                : [...getIncludedItems().filter(item => !item.startsWith("FREE"))];
                              if (isPoolProduct && !disciplineCfg) {
                                const has = (word: string) => items.some((i: string) => i.toLowerCase().includes(word));
                                if (!has('design')) items.push('Architectural design');
                                if (!has('construction')) items.push('Construction');
                                if (!has('permit')) items.push('Permitting');
                              }
                              return items.map((item: string, idx: number) => <li key={idx}>• {item}</li>);
                            })()}
                          </ul>
                        )}
                        <p className="text-xs mt-2 opacity-80">
                          {isEditMode ? (
                            <input
                              type="text"
                              value={editableTexts['disclaimer'] || (disciplineCfg ? disciplineCfg.disclaimer : 'Architectural design and permitting are included in all products, unless the project scope is modified. Installation is carried out through the Wonderlands installer network.')}
                              onChange={(e) => setEditableTexts({...editableTexts, 'disclaimer': e.target.value})}
                              className="w-full px-2 py-1 border rounded text-xs"
                            />
                          ) : (editableTexts['disclaimer'] || (disciplineCfg ? disciplineCfg.disclaimer : 'Architectural design and permitting are included in all products, unless the project scope is modified. Installation is carried out through the Wonderlands installer network.'))}
                        </p>
                      </div>
                    </div>
                  );
                })()}

                {/* Pool Construction Details - Only for pool products, NOT lanai */}
                {!hiddenSections.has('construction-details') && (() => {
                  const isPoolProduct = pool || (customProduct && isPoolType(customProduct.type)) || !!subjectPoolInfo;
                  const isLanaiProduct = extras?.productType === 'lanai';
                  const isSaunaProduct = customProduct?.type === 'Sauna' || extras?.productType === 'sauna';
                  
                  if (!isPoolProduct || isLanaiProduct || !extras?.concreteConstruction) return null;
                  
                  return (
                     <div className="mb-6 relative">
                      {isEditMode && (
                        <button
                          onClick={() => handleToggleSection('construction-details')}
                          className="absolute top-2 right-2 p-1 bg-red-500 text-white rounded-full hover:bg-red-600 transition-colors no-print print:hidden z-10"
                          title="Remove section"
                        >
                          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      )}
                      <div className="bg-gradient-to-br from-blue-100 to-purple-100 dark:from-gray-700 dark:to-gray-800 p-4 rounded-lg border border-blue-200 avoid-break">
                        <h4 className="font-bold text-lg mb-2 text-blue-600">
                          {isEditMode ? (
                            <input
                              type="text"
                              value={editableTexts['construction-title'] || 'Pool Structure'}
                              onChange={(e) => setEditableTexts({...editableTexts, 'construction-title': e.target.value})}
                              className="bg-white border rounded px-2 py-1 w-full"
                            />
                          ) : (editableTexts['construction-title'] || 'Pool Structure')}
                        </h4>
                        <p className="text-sm mb-2">
                          Selected concrete structure: reinforced concrete with steel rebar and a high-quality interior finish. It offers full design flexibility for shapes, steps, benches, and features. Like all pools, it performs best with proper maintenance and balanced water chemistry.
                        </p>
                        <ul className="text-xs text-muted-foreground space-y-1">
                          <li>• Reinforced concrete shell with rebar</li>
                          <li>• Customizable design, steps, benches, and features</li>
                          <li>• Built to meet local codes and engineering specifications</li>
                          <li>• <span className="font-semibold text-amber-600">15 Years Structural Integrity, 5 Years Finishing Warranty</span> for the concrete structure</li>
                        </ul>
                      </div>
                    </div>
                  );
                })()}

                {/* Warranty Information - Only for pool products, NOT lanai */}
                {!hiddenSections.has('warranty') && (() => {
                  const isPoolProduct = pool || (customProduct && isPoolType(customProduct.type)) || !!subjectPoolInfo;
                  const isLanaiProduct = extras?.productType === 'lanai';
                  const isSaunaProduct = customProduct?.type === 'Sauna' || extras?.productType === 'sauna';
                  
                  if (isLanaiProduct) return null;
                  if (!isPoolProduct && disciplineCfg) {
                    return (
                      <div className="mb-6 relative">
                        {isEditMode && (
                          <button onClick={() => handleToggleSection('warranty')} className="absolute top-2 right-2 p-1 bg-red-500 text-white rounded-full hover:bg-red-600 transition-colors no-print print:hidden z-10" title="Remove section">
                            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                          </button>
                        )}
                        <div className="bg-gradient-to-br from-green-100 to-blue-100 dark:from-gray-700 dark:to-gray-800 p-4 rounded-lg border border-green-200 avoid-break">
                          <p className="font-semibold mb-2">Warranty</p>
                          <div className="text-sm space-y-2">
                            {disciplineCfg.warranties.map((w, i) => (
                              <div key={i}>
                                {isEditMode ? (
                                  <input value={editableTexts[`warranty-${i}`] ?? `${w.label}: ${w.term}`} onChange={(e) => setEditableTexts(prev => ({ ...prev, [`warranty-${i}`]: e.target.value }))} className="w-full px-2 py-1 border rounded text-sm" />
                                ) : (
                                  <p>{editableTexts[`warranty-${i}`] ?? <><span className="font-medium">{w.label}:</span> <span className="text-green-600 font-semibold">{w.term}</span></>}</p>
                                )}
                                {w.note && <p className="text-xs text-muted-foreground">{w.note}</p>}
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  }
                  if (!isPoolProduct) return null;
                  
                  return (
                     <div className="mb-6 relative">
                      {isEditMode && (
                        <button
                          onClick={() => handleToggleSection('warranty')}
                          className="absolute top-2 right-2 p-1 bg-red-500 text-white rounded-full hover:bg-red-600 transition-colors no-print print:hidden z-10"
                          title="Remove section"
                        >
                          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      )}
                      <div className="bg-gradient-to-br from-green-100 to-blue-100 dark:from-gray-700 dark:to-gray-800 p-4 rounded-lg border border-green-200 avoid-break">
                        <div className="text-sm space-y-2">
                          {(extras?.concreteConstruction || (!pool && isPoolType(customProduct?.type))) ? <div>
                              <p className="font-semibold">Concrete Pool Structure:</p>
                              <p className="text-sm"><span className="text-amber-600 font-semibold">15 Years Structural Integrity</span></p>
                              <p className="text-sm"><span className="text-amber-600 font-semibold">5 Years Finishing</span></p>
                              <p className="text-xs text-muted-foreground">
                                Comprehensive warranty covering structural integrity and finishing for the concrete structure
                              </p>
                            </div> : <div>
                              <p className="font-semibold">Pool Structure: <span className="text-green-600">{pool?.warrantyYears || "Lifetime"}</span></p>
                              <p className="text-xs text-muted-foreground">
                                {pool?.model === "Astoria" ? "Life Warranty - Special Offer" : "Standard structural warranty coverage"}
                              </p>
                            </div>}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Estimated Build/Installation Time */}
                {!hiddenSections.has('build-time') && (
                <div className="mb-6 relative">
                  {isEditMode && (
                    <button
                      onClick={() => handleToggleSection('build-time')}
                      className="absolute top-2 right-2 p-1 bg-red-500 text-white rounded-full hover:bg-red-600 transition-colors no-print print:hidden z-10"
                      title="Remove section"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  )}
                  <div className="bg-gradient-to-br from-blue-100 to-green-100 dark:from-gray-700 dark:to-gray-800 p-4 rounded-lg avoid-break">
                    {isEditMode ? (
                      <Input
                        value={(subjectPoolInfo && editableTexts['installation-time-title'] === 'Installation Timeline') ? 'Estimated Timeline' : (editableTexts['installation-time-title'] || 'Installation Timeline')}
                        onChange={(e) => setEditableTexts(prev => ({ ...prev, 'installation-time-title': e.target.value }))}
                        className="font-bold text-lg mb-2 text-blue-600 bg-white/50"
                      />
                    ) : (
                      <h4 className="font-bold text-lg mb-2 text-blue-600">
                        {(subjectPoolInfo && editableTexts['installation-time-title'] === 'Installation Timeline') ? 'Estimated Timeline' : (editableTexts['installation-time-title'] || (() => {
                          const isPoolProduct = pool || (customProduct && isPoolType(customProduct.type)) || !!subjectPoolInfo;
                          return isPoolProduct ? 'Estimated Timeline' : 'Installation Timeline';
                        })())}
                      </h4>
                    )}
                    {isEditMode ? (
                      <Input
                        value={(subjectPoolInfo && editableTexts['installation-time-text'] && (editableTexts['installation-time-text'].includes('Installation same day') || editableTexts['installation-time-text'].startsWith('Arrives'))) ? getInstallationTimeText() : (editableTexts['installation-time-text'] || getInstallationTimeText())}
                        onChange={(e) => setEditableTexts(prev => ({ ...prev, 'installation-time-text': e.target.value }))}
                        className="text-sm bg-white/50"
                      />
                    ) : (
                      <p className="text-sm">
                        {(subjectPoolInfo && editableTexts['installation-time-text'] && (editableTexts['installation-time-text'].includes('Installation same day') || editableTexts['installation-time-text'].startsWith('Arrives'))) ? getInstallationTimeText() : (editableTexts['installation-time-text'] || getInstallationTimeText())}
                      </p>
                    )}
                    {(() => {
                      const isPoolProduct = pool || (customProduct && isPoolType(customProduct.type)) || !!subjectPoolInfo;
                      
                      if (!isPoolProduct) return null;
                      
                      if ((extras?.concreteConstruction || (!pool && isPoolType(customProduct?.type))) || pool?.model === "Madre Perla" || pool?.model === "Winderview" || pool?.model === "Pacific Ridge" || pool?.model === "Maxima" || pool?.model === "Cape Coral" || pool?.model === "Royal Lake" || pool?.model === "Royal Lake 8.10" || pool?.model === "Royal Lake 10.16") {
                        return (
                          <p className="text-xs mt-1 text-muted-foreground">
                            Extended timeline due to custom concrete construction and engineering requirements
                          </p>
                        );
                      }
                      
                      if (pool?.model === "Extreme 27" || (pool as any)?.brand === "Gilmer Glass") {
                        if (!extras?.concreteConstruction) {
                          return (
                            <p className="text-xs mt-1 text-muted-foreground">
                              Fiber pool construction timeline includes delivery and installation
                            </p>
                          );
                        }
                      }
                      
                      return null;
                    })()}
                  </div>
                </div>
                )}

                 <div className="bg-gradient-to-r from-orange-500 via-pink-500 to-teal-500 p-6 rounded-lg text-white text-center avoid-break">
                   <h3 className="text-2xl font-bold mb-2">
                     {isEditMode ? (
                       <input
                         type="text"
                         value={editableTexts['total-title'] || 'Approximate Investment'}
                         onChange={(e) => setEditableTexts({...editableTexts, 'total-title': e.target.value})}
                         className="bg-white text-gray-900 border rounded px-2 py-1 w-full text-center"
                       />
                     ) : (editableTexts['total-title'] || 'Approximate Investment')}
                   </h3>
                   {isEditMode ? (
                     <PriceInput
                       value={editableQuoteAmount}
                       onCommit={(n) => { quoteTotalTouchedRef.current = true; setEditableQuoteAmount(n); }}
                       className="text-4xl font-bold bg-white text-gray-900 px-4 py-2 rounded w-full text-center"
                     />
                   ) : (
                     <div className="text-4xl font-bold">${(editableQuoteAmount || calculateQuote()).toLocaleString()}</div>
                   )}
                 </div>

              </div>
            </div>
            
            {/* Controller Panel - Bottom of quote content */}
            <div className="mt-8 border-t border-gray-200 dark:border-gray-700 pt-6 no-print print:hidden">
              <div className="space-y-4">
                
                {/* Edit Mode Toggle */}
                <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-gray-800">
                  {!isEditMode ? (
                    <div className="flex flex-wrap items-center gap-2 w-full">
                      <div className="flex items-center gap-2 flex-1 min-w-[200px] max-w-[320px]">
                        <Input
                          type="password"
                          placeholder="Passcode"
                          value={passcodeInput}
                          autoCapitalize="characters"
                          autoCorrect="off"
                          autoComplete="off"
                          spellCheck={false}
                          onChange={(e) => {
                            setPasscodeInput(e.target.value);
                            if (e.target.value.trim().toUpperCase() === "WONDERMAGIC") handleEnterEditMode(e.target.value);
                          }}
                          className="h-9 text-base flex-1 border-gray-300 focus:border-orange-400 focus:ring-orange-400"
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); handleEnterEditMode(); } }}
                        />
                        <Button 
                          type="button"
                          size="sm"
                          variant="ghost" 
                          onClick={() => handleEnterEditMode()}
                          className="h-9 px-3 text-xs shrink-0 border border-orange-200 text-orange-600 hover:text-orange-700 hover:bg-orange-50"
                        >
                          Edit
                        </Button>
                      </div>
                      <Button 
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setCurrentStep('options')}
                        className="text-gray-500 hover:text-gray-700 text-sm"
                      >
                        <Settings className="h-4 w-4 mr-1" />
                        Options
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleOpenGallery}
                        className="text-sm ml-auto"
                      >
                        <FolderOpen className="h-4 w-4 mr-1" />
                        Quote Gallery{savedQuotes.length ? ` (${savedQuotes.length})` : ''}
                      </Button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 w-full">
                      <Button 
                        size="sm"
                        onClick={handleSaveEditedQuote}
                        className="bg-green-500 hover:bg-green-600 text-white shadow-md"
                      >
                        <Printer className="h-4 w-4 mr-1" />
                        Save Changes & Print
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          const saved = persistCurrentQuote(false);
                          toast({
                            title: saved ? 'Saved to Gallery' : 'Save failed',
                            description: saved ? 'This quote can be reopened and modified later.' : 'Local storage is full.',
                            variant: saved ? undefined : 'destructive'
                          });
                        }}
                      >
                        <FileText className="h-4 w-4 mr-1" />
                        Save as New
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setIsEditMode(false)}
                        className="text-gray-500"
                      >
                        Back to Quote
                      </Button>
                    </div>
                  )}

                </div>
                
                {/* Main Actions Grid */}
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  <Button 
                    onClick={() => setCurrentStep('survey')}
                    className="h-11 flex flex-col items-center justify-center gap-0.5 bg-indigo-500 hover:bg-indigo-600 text-white border-0 shadow-sm"
                  >
                    <LogIn className="h-4 w-4" />
                    <span className="text-[10px] font-medium">Fill Info</span>
                  </Button>
                  
                  <Button 
                    onClick={handlePrintQuote}
                    className="h-11 flex flex-col items-center justify-center gap-0.5 bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 border-0 shadow-sm"
                  >
                    <Printer className="h-4 w-4" />
                    <span className="text-[10px] font-medium">Print</span>
                  </Button>
                  
                  <Button 
                    onClick={handleDownloadPDF}
                    disabled={isDownloadingPdf}
                    className="h-11 flex flex-col items-center justify-center gap-0.5 bg-blue-500 hover:bg-blue-600 text-white border-0 shadow-sm disabled:opacity-50"
                  >
                    <Download className="h-4 w-4" />
                    <span className="text-[10px] font-medium">{isDownloadingPdf ? "Saving…" : "PDF"}</span>
                  </Button>
                  
                  <Button 
                    onClick={handleGenerateInvoice}
                    disabled={isGeneratingInvoice}
                    className="h-11 flex flex-col items-center justify-center gap-0.5 bg-emerald-500 hover:bg-emerald-600 text-white border-0 shadow-sm disabled:opacity-50"
                  >
                    {isGeneratingInvoice ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Receipt className="h-4 w-4" />
                    )}
                    <span className="text-[10px] font-medium">Invoice</span>
                  </Button>
                  
                  <Button 
                    onClick={handleStripeCheckout}
                    disabled={isCheckingOut}
                    className="h-11 flex flex-col items-center justify-center gap-0.5 bg-violet-600 hover:bg-violet-700 text-white border-0 shadow-sm disabled:opacity-50"
                  >
                    {isCheckingOut ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CreditCard className="h-4 w-4" />
                    )}
                    <span className="text-[10px] font-medium">Pay</span>
                  </Button>
                  
                  <Button 
                    onClick={handleScheduleInstallation}
                    className="h-11 flex flex-col items-center justify-center gap-0.5 bg-gradient-to-br from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white border-0 shadow-sm"
                  >
                    <Clock className="h-4 w-4" />
                    <span className="text-[10px] font-medium">Schedule</span>
                  </Button>

                  <Button
                    onClick={handleCreateContract}
                    className="col-span-3 sm:col-span-6 h-11 flex items-center justify-center gap-2 bg-teal-600 hover:bg-teal-700 text-white border-0 shadow-sm"
                  >
                    <FileText className="h-4 w-4" />
                    <span className="text-sm font-medium">Create Contract</span>
                  </Button>
                </div>
                
                {/* Email Section */}
                <div className="flex items-center gap-2 bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2">
                  <Mail className="h-4 w-4 text-gray-400 ml-2 flex-shrink-0" />
                  <Input
                    type="email"
                    placeholder="Send quote to email..."
                    value={emailAddress || surveyData.email}
                    onChange={(e) => setEmailAddress(e.target.value)}
                    className="flex-1 h-8 border-0 bg-transparent focus:ring-0 text-sm placeholder:text-gray-400"
                  />
                  <Button 
                    size="sm"
                    onClick={handleEmailQuote}
                    disabled={isSendingEmail || !(emailAddress || surveyData.email)}
                    className="bg-blue-500 hover:bg-blue-600 text-white h-7 px-3 text-xs disabled:opacity-50"
                  >
                    {isSendingEmail ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      'Send'
                    )}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Quote File Gallery — portaled to body so it always centers in the viewport */}
        {showGallery && galleryHost && createPortal(
          <div
            className="fixed inset-0 bg-black/60 z-[200] flex items-center justify-center p-4 no-print print:hidden"
            style={{ pointerEvents: 'auto' }}
            onPointerDownCapture={(e) => e.stopPropagation()}
            onMouseDownCapture={(e) => e.stopPropagation()}
            onFocusCapture={(e) => e.stopPropagation()}
            onClick={(e) => { if (e.target === e.currentTarget) setShowGallery(false); }}
          >

            <Card
              className="w-full max-w-2xl max-h-[80vh] overflow-hidden flex flex-col"
              style={{ pointerEvents: 'auto' }}
              onClick={(e) => e.stopPropagation()}
            >

              <CardHeader className="flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <FolderOpen className="h-5 w-5 text-primary" />
                    Quote Gallery
                  </CardTitle>
                  <CardDescription>Reopen a saved quote to keep modifying it</CardDescription>
                </div>
                <Button variant="outline" size="sm" onClick={() => setShowGallery(false)}>Close</Button>
              </CardHeader>
              <CardContent className="overflow-y-auto space-y-2">
                {savedQuotes.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-6 text-center">
                    No saved quotes yet. Use “Save Changes &amp; Print” or “Save as New” to store one here.
                  </p>
                ) : (
                  savedQuotes.map((q) => (
                    <div
                      key={q.id}
                      className={`flex items-center gap-3 rounded-lg border p-3 ${currentQuoteId === q.id ? 'border-primary' : 'border-border'}`}
                    >
                      <FileText className="h-5 w-5 text-muted-foreground shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{q.label || q.productName}</p>
                        <p className="text-xs text-muted-foreground">
                          {new Date(q.savedAt).toLocaleString()} • ${Number(q.total || 0).toLocaleString()}
                        </p>
                      </div>
                      <Button size="sm" onClick={() => handleRestoreQuote(q)}>Open</Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => handleDeleteSavedQuote(q.id)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>,
          galleryHost
        )}

        {/* Authentication Prompt */}
        {showAuthPrompt && <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
            <Card className="w-full max-w-md">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <LogIn className="h-5 w-5 text-primary" />
                  Sign In Required
                </CardTitle>
                <CardDescription>
                  Please sign in to save your quotation securely
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Create an account or sign in to:
                </p>
                <ul className="text-sm space-y-1 text-muted-foreground">
                  <li>• Save your quote for later reference</li>
                  <li>• Track your project progress</li>
                  <li>• Receive personalized recommendations</li>
                </ul>
                <div className="flex gap-2">
                  <Button variant="gradient" className="flex-1" onClick={() => {
                setShowAuthPrompt(false);
                window.location.href = '/auth';
              }}>
                    Sign In / Register
                  </Button>
                  <Button variant="outline" onClick={() => setShowAuthPrompt(false)}>
                    Cancel
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>}
      </DialogContent>
    </Dialog>;
};
export default SurveyQuoteTool;