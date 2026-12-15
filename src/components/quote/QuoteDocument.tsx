import * as React from "react";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Phone, Mail } from "lucide-react";
import ImageCard from "../ImageCard";
import { OptimizedImage } from "../OptimizedImage";
import ImageUploadOverlay, { type ImageCropSettings } from "../ImageUploadOverlay";
import SolarQuoteSection from "./SolarQuoteSection";
import ExclusiveSaunaOffer from "../ExclusiveSaunaOffer";
import type { DisciplineConfig } from "@/lib/quoteDisciplines";
import { quoteLineImage, CUSTOM_POOL_IMAGE } from "@/lib/design/sceneQuoteCatalog";
import { getPaverDisplayInfoByName, paverDisplaySummary } from "@/lib/paverDisplay";
import type { SolarQuoteInputs, SolarQuoteLine } from "@/lib/solar/solarQuote";

const poolHeaterImg = "/media/34a72b4b-56fe-42f6-b7cc-5ace54914636.webp";
import fenceQuoteImage from "@/assets/fencing/fence-quote-image.webp";
import aluminumPanelImage from "@/assets/fencing/aluminum-panel-2.webp";
import grassLightGreen from "@/assets/turf/grass-light-green.avif";
import grassDarkGreen from "@/assets/turf/grass-dark-green.avif";
import grassNaturalGreen from "@/assets/turf/grass-natural-green.avif";
import grassEmerald from "@/assets/turf/grass-emerald.avif";
import grassOlive from "@/assets/turf/grass-olive.avif";

/**
 * QuoteDocument (Filing 41) — the app's instant-quote document, as a
 * component of its own.
 *
 * This is the exact `[data-quote-content]` render that used to live
 * inside SurveyQuoteTool: same markup, same classes, same in-place
 * edit fields, so the document a builder shows is byte-for-byte the
 * document the studio produced and the PDF is generated from (the
 * studio's own html2pdf call runs on this element, whoever renders
 * it). It was extracted verbatim — the JSX below is the studio's,
 * unchanged — so hosts can render the document directly:
 *
 * - SurveyQuoteTool renders it at its quote step, fed by its wizard
 *   state (its behaviour is unchanged).
 * - The Command Center Quote Builder renders it as the page itself:
 *   the builder opens on this document, empty, and every field is
 *   edited in place on it — no hand-off to a separate studio view.
 *
 * The host owns the state (the same state shape the studio always
 * kept) and passes it in; the pure document helpers that only read
 * that state (included items, installation time, enclosure area,
 * section toggling) live here with the document.
 */

/** Pool-type products (case-insensitive: studios send "pool"). */
export const isPoolType = (t?: string) =>
  ["pool", "spa", "tanning ledge"].includes(String(t || "").toLowerCase());

// Every photo the platform holds for a pool model, from the model's own
// asset set (its main shot plus gallery, specs, installed and alternate
// views of that same model), so the quote prints a gallery of the
// selected model and not only a single photo.
const poolAssetUrls = import.meta.glob("/src/assets/pools/**/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;
// "optimized" is deliberately NOT a gallery variant: every
// *-optimized.webp asset on file is a proven unrelated pool (the
// Enchantment 9.21 card showed three different pools this way).
const GALLERY_VARIANT_SUFFIXES = ["new", "main", "gallery", "specs", "installed", "perspective", "pool"];
const slugifyModelName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export function getPoolModelImages(model?: string | null, mainImage?: string): string[] {
  const out: string[] = [];
  const push = (u?: string) => {
    if (u && !out.includes(u)) out.push(u);
  };
  push(mainImage);
  if (model) {
    const modelSlug = slugifyModelName(model);
    const matches: { url: string; rank: number }[] = [];
    for (const [path, url] of Object.entries(poolAssetUrls)) {
      const stem = slugifyModelName((path.split("/").pop() || "").replace(/\.webp$/i, ""));
      if (stem === modelSlug) {
        matches.push({ url, rank: 0 });
        continue;
      }
      if (stem.startsWith(modelSlug)) {
        const rest = stem.slice(modelSlug.length);
        const variantIdx = GALLERY_VARIANT_SUFFIXES.findIndex((v) => rest.startsWith(v));
        if (variantIdx >= 0) matches.push({ url, rank: 1 + variantIdx });
      }
    }
    // Anchor rule: the bare exact-name asset is the identity check for
    // the model's whole asset set. If it exists but is NOT the main image
    // the product actually carries (Enchantment 9.21 / 9.24: their
    // src/assets files depict different pools from their /media mains),
    // none of the asset files can be trusted as views of this product —
    // the gallery is the main image only. When the exact asset IS the
    // main (Enchantment 9.17), its genuine variants still show.
    // Hardening (founder, 2026-12-15): if NO exact-name asset exists at
    // all, the variant files are unanchored — there is no identity check
    // tying them to the product the customer selected (Axiom 14 Deluxe,
    // Axiom 16 and Maxima carried variant files with no anchor file) —
    // so they are not shown either. Main only when in doubt: a variant
    // is admitted only when it is anchored by the model's own exact
    // asset being the main image.
    const exact = matches.find((m) => m.rank === 0);
    if (!exact) return out.slice(0, 4);
    if (mainImage && exact.url !== mainImage) return out.slice(0, 4);
    matches.sort((a, b) => a.rank - b.rank).forEach((m) => push(m.url));
  }
  return out.slice(0, 4);
}

// Price/number field that edits as plain text in a local buffer and commits the
// parsed number on blur/Enter. Controlled <input type="number"> fields fought the
// iOS keyboard on every keystroke (caret resets piled digits/zeros in front and
// re-rendered the whole quote page, which read as a freeze). Typing here touches
// only this field; totals update once, when the field loses focus.
export const PriceInput = ({
  value,
  onCommit,
  className,
}: {
  value: number;
  onCommit: (n: number) => void;
  className?: string;
}) => {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft !== null ? draft : Number.isFinite(value) ? String(value) : "";
  return (
    <input
      type="text"
      inputMode="decimal"
      value={shown}
      onFocus={(e) => {
        setDraft(Number.isFinite(value) ? String(value) : "");
        const el = e.target;
        requestAnimationFrame(() => el.select());
      }}
      onChange={(e) => setDraft(e.target.value.replace(/[^0-9.]/g, ""))}
      onBlur={() => {
        if (draft !== null) {
          onCommit(draft.trim() === "" ? 0 : Number(draft) || 0);
          setDraft(null);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
      className={className}
    />
  );
};

/** The customer block the document prints — the studio's SurveyData shape. */
export interface QuoteSurveyData {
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

export interface QuotePoolOption {
  id: string;
  name: string;
  description: string;
  price: number;
  category: "waterline" | "jets" | "heating" | "covers" | "decorative" | "screen-enclosure";
}

/** A line added on the document itself in Edit Mode. */
export interface QuoteCustomItem {
  id: string;
  name: string;
  price: number;
  image?: string;
}

export interface QuoteDocumentProps {
  pool: any;
  customProduct?: { name: string; price: number; type: string; image?: string } | null;
  extras?: any;
  surveyData: QuoteSurveyData;
  setSurveyData: React.Dispatch<React.SetStateAction<QuoteSurveyData>>;
  surveyDocs: ReadonlyArray<{ name: string }>;
  backyardPhotoNames: string[];
  selectedOptions: QuotePoolOption[];
  customItems: QuoteCustomItem[];
  onAddCustomItem: () => void;
  onUpdateCustomItem: (id: string, patch: Partial<QuoteCustomItem>) => void;
  onRemoveCustomItem: (id: string) => void;
  editableTexts: Record<string, string>;
  setEditableTexts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  editablePrices: Record<string, number>;
  setEditablePrices: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  hiddenSections: Set<string>;
  setHiddenSections: React.Dispatch<React.SetStateAction<Set<string>>>;
  /** Quote lines erased one at a time in Edit Mode (the studio's
   *  per-line erase, 2026-11-30), keyed `option-${i}` / `extra-${i}`. */
  hiddenLines: Set<string>;
  /** Erase or restore one line (the studio's handleToggleLine). */
  onToggleLine: (key: string, price: number) => void;
  /** Effective price of one added-feature line (the studio's
   *  extraLinePrice — edit-mode and section overrides applied). */
  extraLinePrice: (x: any, i: number) => number;
  /** Sum of the added-feature lines currently erased (the studio's
   *  hiddenExtrasSum). */
  hiddenExtrasSum: () => number;
  imageOverrides: Record<string, string>;
  imageCropSettings: Record<string, ImageCropSettings>;
  onImageOverride: (key: string, dataUrl: string) => void;
  onCropChange: (key: string, settings: ImageCropSettings) => void;
  mainImage: string;
  setMainImage: React.Dispatch<React.SetStateAction<string>>;
  editableQuoteAmount: number;
  setEditableQuoteAmount: React.Dispatch<React.SetStateAction<number>>;
  /** Called when the admin types the total by hand (the studio's
   *  quoteTotalTouchedRef, as a callback). */
  onTotalTouched: () => void;
  solarInputs: SolarQuoteInputs;
  setSolarInputs: React.Dispatch<React.SetStateAction<SolarQuoteInputs>>;
  solarLines: SolarQuoteLine[];
  setSolarLines: React.Dispatch<React.SetStateAction<SolarQuoteLine[]>>;
  saunaSelected: boolean;
  setSaunaSelected: React.Dispatch<React.SetStateAction<boolean>>;
  isEditMode: boolean;
  /** Edit Mode unlock shown at the TOP of the document (the bottom
   *  Controller Panel box is the standing one). Optional: consumers that
   *  do not pass these (AdminQuoteBuilder) render no top box. */
  passcodeInput?: string;
  onPasscodeInputChange?: (value: string) => void;
  onEnterEditMode?: (code?: string) => void;
  discipline: string;
  disciplineCfg: DisciplineConfig | null;
  displayPool: any;
  subjectPoolInfo: any;
  isSolar: boolean;
  calculateQuote: () => number;
}

const QuoteDocument = (props: QuoteDocumentProps) => {
  const {
    pool,
    customProduct,
    extras,
    surveyData,
    setSurveyData,
    surveyDocs,
    backyardPhotoNames,
    selectedOptions,
    customItems,
    onAddCustomItem: handleAddCustomItem,
    onUpdateCustomItem: handleUpdateCustomItem,
    onRemoveCustomItem: handleRemoveCustomItem,
    editableTexts,
    setEditableTexts,
    editablePrices,
    setEditablePrices,
    hiddenSections,
    setHiddenSections,
    hiddenLines,
    onToggleLine: handleToggleLine,
    extraLinePrice,
    hiddenExtrasSum,
    imageOverrides,
    imageCropSettings,
    onImageOverride: handleImageOverride,
    onCropChange: handleCropChange,
    mainImage,
    setMainImage,
    editableQuoteAmount,
    setEditableQuoteAmount,
    onTotalTouched,
    solarInputs,
    setSolarInputs,
    solarLines,
    setSolarLines,
    saunaSelected,
    setSaunaSelected,
    isEditMode,
    passcodeInput,
    onPasscodeInputChange,
    onEnterEditMode,
    discipline,
    disciplineCfg,
    displayPool,
    subjectPoolInfo,
    isSolar,
    calculateQuote,
  } = props;

  const handleToggleSection = (sectionId: string) => {
    setHiddenSections((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(sectionId)) {
        newSet.delete(sectionId);
      } else {
        newSet.add(sectionId);
      }
      return newSet;
    });
  };

  // Calculate enclosure footprint as the pool plus the selected deck width around it
  const getEnclosureArea = () => {
    if (!displayPool?.dimensions) return 1100; // sensible default
    const dims = displayPool.dimensions.split("x").map((d: string) => parseInt(d.trim().replace(/['"]/g, "")));
    const poolLength = dims[0] || 30;
    const poolWidth = dims[1] || 20;
    const deckWidth = parseInt(surveyData.deckWidth || "3");
    const totalArea = (poolLength + 2 * deckWidth) * (poolWidth + 2 * deckWidth);
    return totalArea; // enclosure covers entire footprint
  };

  const getIncludedItems = () => {
    if (disciplineCfg && discipline !== "sauna") return disciplineCfg.includes;
    // Saunas ship with their own inclusions — no pool equipment or salt system
    if (customProduct?.type === "Sauna" || extras?.productType === "sauna") {
      return [
        "Kiln-dried wood construction & stainless hardware",
        "Heater, sauna stones & control unit",
        "Interior LED lighting",
        "Ergonomic benches",
        "Ventilation system",
        "Delivery, permits & professional installation",
      ];
    }
    return ["LED lights", "Pentair pool equipment", "Salt system", "FREE Finish of choice (included in pool price - promotional offer)"];
  };

  const getInstallationTimeText = () => {
    const isPoolProduct = pool || (customProduct && isPoolType(customProduct.type)) || !!subjectPoolInfo;

    if (!isPoolProduct) {
      const deliveryDate = new Date(Date.now() + 6 * 24 * 60 * 60 * 1000).toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
      });
      return `Arrives ${deliveryDate} • Installation same day`;
    }

    if (
      extras?.concreteConstruction ||
      (!pool && isPoolType(customProduct?.type)) ||
      subjectPoolInfo?.brand === "Wonderlands" ||
      pool?.model === "Madre Perla" ||
      pool?.model === "Winderview" ||
      pool?.model === "Pacific Ridge" ||
      pool?.model === "Maxima" ||
      pool?.model === "Cape Coral" ||
      pool?.model === "Royal Lake" ||
      pool?.model === "Royal Lake 8.10" ||
      pool?.model === "Royal Lake 10.16"
    ) {
      return "18+ weeks";
    }

    return "16+ weeks";
  };

  return (
            <div className="space-y-6 bg-white text-gray-900 p-6 quote-force-light" data-quote-content>
            {/* Edit Mode unlock at the TOP of the document as well as in the
                Controller Panel at the bottom (gate construction of WW lane
                bf3ee1e onto the Filing-41 structure: the lane's block rode
                its monolith SurveyQuoteTool; here the document is
                QuoteDocument, so the same box renders here from the same
                passcode state and handler, passed as props by
                SurveyQuoteTool). The bottom box is unchanged; entering the
                passcode in either enables Edit Mode. Shown only when the
                consumer passes the handler and Edit Mode is off. */}
            {!isEditMode && onEnterEditMode && (
              <div className="flex flex-wrap items-center gap-2 no-print print:hidden">
                <Input
                  type="password"
                  placeholder="Passcode"
                  value={passcodeInput ?? ""}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => {
                    onPasscodeInputChange?.(e.target.value);
                    if (e.target.value.trim().toUpperCase() === "WONDERMAGIC") onEnterEditMode(e.target.value);
                  }}
                  className="h-9 text-base w-[220px] border-gray-300 focus:border-orange-400 focus:ring-orange-400"
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); onEnterEditMode(); } }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => onEnterEditMode()}
                  className="h-9 px-3 text-xs shrink-0 border border-orange-200 text-orange-600 hover:text-orange-700 hover:bg-orange-50"
                >
                  Edit
                </Button>
                <span className="text-xs text-muted-foreground">Enter the passcode to edit this quote</span>
              </div>
            )}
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
                                  const paverImage = paverInfo?.cardImage || paverInfo?.faceImage || paverItem.image || paverImages[selectedPaverName] || paverImages['Premier Pavers'];
                                  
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
                    // Paver line: the product's wide field photo first, then
                    // the line's own image; the unit face is a narrow portrait
                    // cut (Catalina Grana Amaretto's is 192x384) and comes
                    // last — rendered full-width it collapses into a sliver.
                    if (paverInfo?.cardImage || item.image || paverInfo?.faceImage) {
                      return <div className="mb-3">
                                 <ImageUploadOverlay imageKey={`extra-img-${index}`} isEditMode={isEditMode} imageOverrides={imageOverrides} onImageOverride={handleImageOverride} cropSettings={imageCropSettings} onCropChange={handleCropChange}>
                                   <ImageCard src={imageOverrides[`extra-img-${index}`] || paverInfo?.cardImage || item.image || paverInfo?.faceImage} alt={displayName} className="w-full h-auto max-h-60 rounded-md border border-coral-200" objectFit="contain" enableZoom={false} />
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
                       onCommit={(n) => { onTotalTouched(); setEditableQuoteAmount(n); }}
                       className="text-4xl font-bold bg-white text-gray-900 px-4 py-2 rounded w-full text-center"
                     />
                   ) : (
                     <div className="text-4xl font-bold">${(editableQuoteAmount || calculateQuote()).toLocaleString()}</div>
                   )}
                 </div>

              </div>
            </div>
  );
};

export default QuoteDocument;
