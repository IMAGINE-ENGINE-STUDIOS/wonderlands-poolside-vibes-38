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

import { unionContractLines, splitEquipFeat, openContractPage, stashQuoteLinesForInvoice, contractLineKey, contractDocForDiscipline, stashQuoteDocTypeForInvoice } from "@/lib/contractLink";
import { DEFAULT_SOLAR_INPUTS, linesTotal, lineTotal, type SolarQuoteInputs, type SolarQuoteLine } from "@/lib/solar/solarQuote";
import SolarQuoteSection from "./quote/SolarQuoteSection";
import QuoteDocument, { isPoolType } from "./quote/QuoteDocument";

import { OptimizedImage } from "./OptimizedImage";
import ImageCard from "./ImageCard";
import ExclusiveSaunaOffer from "./ExclusiveSaunaOffer";
import ImageUploadOverlay, { type ImageCropSettings } from "./ImageUploadOverlay";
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
  const handlePrintQuote = () => { window.print(); };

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
    if (!quoteElement) {
      // Never fail silently: a click with no visible result reads as a
      // dead button. (The element renders with the quote step, so this
      // only fires if the document is not on screen yet.)
      toast({
        title: "PDF failed",
        description: "The quote document is not on screen yet. Open the quote and try again.",
        variant: "destructive"
      });
      return;
    }
    if (isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    try {
      const html2pdf = (await import("html2pdf.js")).default;
      const rawName = (displayPool?.model || pool?.model || customProduct?.name || "Quote")
        .replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-");
      // Bound the raster: a flat scale of 2 over the whole quote document
      // overflows the canvas limits of mobile Safari (8192px per side,
      // ~16.7M px total area) on any tall quote, and generation dies
      // there with nothing to show for the click. Shrink the scale just
      // enough for the canvas to fit; ordinary quotes keep scale 2.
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
      // latched this button on "Saving…" for the rest of the session.
      // Race it: on a genuine stall the button frees up with the failure
      // toast below instead of dying in place.
      await Promise.race([
        html2pdf().set(opt).from(quoteElement).save(),
        new Promise<never>((_, reject) => {
          window.setTimeout(() => reject(new Error("PDF generation timed out")), 90000);
        }),
      ]);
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
            <QuoteDocument
              pool={pool}
              customProduct={customProduct}
              extras={extras}
              surveyData={surveyData}
              setSurveyData={setSurveyData}
              surveyDocs={surveyDocs}
              backyardPhotoNames={backyardPhotoNames}
              selectedOptions={selectedOptions}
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
              onTotalTouched={() => { quoteTotalTouchedRef.current = true; }}
              solarInputs={solarInputs}
              setSolarInputs={setSolarInputs}
              solarLines={solarLines}
              setSolarLines={setSolarLines}
              saunaSelected={saunaSelected}
              setSaunaSelected={setSaunaSelected}
              isEditMode={isEditMode}
              passcodeInput={passcodeInput}
              onPasscodeInputChange={setPasscodeInput}
              onEnterEditMode={handleEnterEditMode}
              discipline={discipline}
              disciplineCfg={disciplineCfg}
              displayPool={displayPool}
              subjectPoolInfo={subjectPoolInfo}
              isSolar={isSolar}
              calculateQuote={calculateQuote}
            />
            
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