import * as React from "react";
import { Plus, Minus, Check, ImageOff } from "lucide-react";
import { getStudioFeatureGroups, type StudioOption } from "@/lib/flipStudioFeatures";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from "@/components/ui/carousel";
import {
  formatEntryPrice,
  loadEntryGallery,
  type ConsoleEntry,
} from "@/components/flip/flipConsoleData";

/**
 * Wonderlands Studio product configurator, composed in the FLIP V7 editorial
 * language (thin rules, serif display, glassmorphic controls).
 *
 * It reads the exact same feature catalogue the Wonderlands Studio uses
 * (`getStudioFeatureGroups`) so pricing never diverges between the two tools.
 */

export type ConfiguredExtra = {
  name: string;
  price: number;
  key?: string;
  quantity?: number;
  selectedOption?: string;
  options?: { name: string; price: number }[];
  image?: string;
};

export type ConfiguredProduct = {
  id: string;
  name: string;
  category: string;
  categoryId: string;
  image?: string;
  brand?: string;
  /** Base price of the vessel/product itself (already multiplied by quantity) */
  basePrice: number;
  extras: ConfiguredExtra[];
  total: number;
};

/**
 * Imperative handles so the shopping list can edit the configuration that is
 * currently open (remove a feature, change its quantity or swap the option) and
 * the price recalculates at the source instead of drifting out of sync.
 */
export type ConfiguratorControls = {
  removeExtra: (key?: string) => void;
  setExtraQuantity: (key: string | undefined, quantity: number) => void;
  setExtraOption: (key: string | undefined, optionName: string) => void;
};

interface Props {
  entry: ConsoleEntry;
  categoryId: string;
  categoryLabel: string;
  onChange: (product: ConfiguredProduct) => void;
  onAdd: (product: ConfiguredProduct) => void;
  onQuote: (product: ConfiguredProduct) => void;
  /** Filled with the live edit handles for the open configuration */
  controls?: React.MutableRefObject<ConfiguratorControls | null>;
}

const money = (n: number) => `$${Math.round(n).toLocaleString()}`;

/** One selected option inside a feature group */
type Sel = { label: string; price: number; unit?: StudioOption["unit"]; qty: number; image?: string };

const QuoteStudioConfigurator: React.FC<Props> = ({
  entry,
  categoryId,
  categoryLabel,
  onChange,
  onQuote,
  controls,
}) => {
  const groups = React.useMemo(
    () => getStudioFeatureGroups(categoryId, { modelName: entry.name, brand: entry.brand }),
    [categoryId, entry.name, entry.brand],
  );

  const firstChoiceGroup = React.useMemo(
    () => groups.find((g) => g.choice !== false)?.title ?? groups[0]?.title,
    [groups],
  );



  const isUnitPriced = entry.unit === "sqft" || entry.unit === "linear-ft";
  const [quantity, setQuantity] = React.useState(isUnitPriced ? 400 : 1);
  const [selected, setSelected] = React.useState<Record<string, Sel>>({});
  const [preview, setPreview] = React.useState<{ image?: string; color?: string; label: string } | null>(
    null,
  );

  /* The plates of this product's own FLIP book — same resolver the dossier uses */
  const [gallery, setGallery] = React.useState<string[]>([]);
  const [plate, setPlate] = React.useState(0);
  React.useEffect(() => {
    let cancelled = false;
    setGallery([]);
    setPlate(0);
    loadEntryGallery(categoryId, entry)
      .then((list) => {
        if (!cancelled) setGallery(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [categoryId, entry]);

  const hero = gallery[plate] ?? entry.image;

  // A new product resets the configuration
  React.useEffect(() => {
    setSelected({});
    setPreview(null);
    setQuantity(entry.unit === "sqft" || entry.unit === "linear-ft" ? 400 : 1);
  }, [entry.id, entry.unit]);

  const basePrice = (entry.price ?? 0) * (isUnitPriced ? quantity : 1);

  const extras = React.useMemo<ConfiguredExtra[]>(
    () =>
      Object.entries(selected)
        /* Measurement-only unit lines (the paver "Installation Area" feature
           is priced $0/sq ft by design — the money lives on the material
           line, whose quantity IS this measurement) must not be emitted as
           extras: as a $0 line whose name contains "sq ft" it is the line
           the quote's Paver Deck card picks up, so the card read
           "Total Cost: $0" next to a correctly priced paver. */
        .filter(([, sel]) => !(sel.unit && sel.price === 0))
        .map(([groupTitle, sel]) => {
          const group = groups.find((g) => g.title === groupTitle);
          const lineTotal = sel.price * (sel.unit ? sel.qty : 1);
          return {
            /* `price` is the LINE TOTAL (rate × measurement). It must not
               also carry the measurement as `quantity`: the shared cart
               math (ShoppingCartProvider.getCartTotal, FlipCart) multiplies
               price × quantity whenever quantity is present, which billed
               the square footage twice — 216 sq ft of pavers came out at
               $4,752 × 216 = $1,026,432. The measurement therefore rides
               in the line name instead, exactly as the Studio prints it. */
            name: sel.unit
              ? `${groupTitle}: ${sel.label} (${sel.qty} ${sel.unit === "sqft" ? "sq ft" : "units"} @ $${sel.price}/${sel.unit === "sqft" ? "sq ft" : "each"})`
              : `${groupTitle}: ${sel.label}`,
            price: lineTotal,
            key: groupTitle,
            selectedOption: sel.label,
            image: sel.image,
            options: group?.items
              .filter((i) => i.price > 0)
              .map((i) => ({
                name: `${groupTitle}: ${i.label}`,
                /* Swap options carry the same line total at the current
                   measurement, never the bare $/sq ft rate. */
                price: i.price * (i.unit ? sel.qty : 1),
              })),
          };
        }),
    [selected, groups],
  );

  const total = basePrice + extras.reduce((sum, e) => sum + e.price, 0);

  const product = React.useMemo<ConfiguredProduct>(
    () => ({
      id: `quote-${entry.id}`,
      name: entry.name,
      category: categoryLabel,
      categoryId,
      image: entry.image,
      brand: entry.brand,
      basePrice,
      extras,
      total,
    }),
    [entry, categoryLabel, categoryId, basePrice, extras, total],
  );

  React.useEffect(() => {
    onChange(product);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product]);

  const toggle = (groupTitle: string, item: StudioOption) => {
    setSelected((prev) => {
      const next = { ...prev };
      if (next[groupTitle]?.label === item.label) {
        delete next[groupTitle];
      } else {
        next[groupTitle] = {
          label: item.label,
          price: item.price,
          unit: item.unit,
          qty: item.unit === "sqft" ? 400 : 1,
          image: item.image,
        };
      }
      return next;
    });
  };

  const setQty = (groupTitle: string, qty: number) =>
    setSelected((prev) =>
      prev[groupTitle] ? { ...prev, [groupTitle]: { ...prev[groupTitle], qty: Math.max(1, qty) } } : prev,
    );

  /* Live edit handles used by the shopping list. Feature keys are the group
     titles and option names are stored as "Group: Option". */
  React.useEffect(() => {
    if (!controls) return;
    controls.current = {
      removeExtra: (key) => {
        if (!key) return;
        setSelected((prev) => {
          if (!prev[key]) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        });
      },
      setExtraQuantity: (key, quantity) => {
        if (!key) return;
        if (quantity <= 0) {
          setSelected((prev) => {
            if (!prev[key]) return prev;
            const next = { ...prev };
            delete next[key];
            return next;
          });
          return;
        }
        setQty(key, quantity);
      },
      setExtraOption: (key, optionName) => {
        if (!key) return;
        const group = groups.find((g) => g.title === key);
        const label = optionName.startsWith(`${key}: `) ? optionName.slice(key.length + 2) : optionName;
        const item = group?.items.find((i) => i.label === label);
        if (!item) return;
        setSelected((prev) => ({
          ...prev,
          [key]: {
            label: item.label,
            price: item.price,
            unit: item.unit,
            qty: prev[key]?.qty ?? (item.unit === "sqft" ? 400 : 1),
            image: item.image,
          },
        }));
      },
    };
    return () => {
      controls.current = null;
    };
  }, [controls, groups]);


  return (
    <section className="flex flex-col border border-foreground/15 bg-background/70 backdrop-blur-xl">
      {/* Masthead */}
      <header className="flex items-start justify-between gap-4 border-b border-border/60 px-5 py-4">
        <div className="min-w-0">
          <p className="text-[9px] uppercase tracking-[0.4em] text-muted-foreground">
            {entry.brand ? `${entry.brand} — ` : ""}
            {categoryLabel}
          </p>
          <h3 className="truncate font-serif text-2xl font-light text-foreground md:text-3xl">
            {entry.name}
          </h3>
          {entry.meta && (
            <p className="mt-1 text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
              {entry.meta}
            </p>
          )}
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[9px] uppercase tracking-[0.32em] text-muted-foreground">Configured</p>
          <p className="font-serif text-2xl font-light text-foreground">{money(total)}</p>
        </div>
      </header>

      <div className="grid gap-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {/* Plate — product or hovered option */}
        <div className="relative aspect-[4/3] w-full overflow-hidden border-b border-border/60 bg-muted md:aspect-auto md:min-h-[420px] md:border-b-0 md:border-r">
          {preview?.color ? (
            <div className="absolute inset-0" style={{ background: preview.color }} />
          ) : preview?.image || hero ? (
            <img
              src={preview?.image || hero}
              alt={preview?.label || entry.name}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center text-muted-foreground">
              <ImageOff className="h-6 w-6" />
            </div>
          )}
          {gallery.length > 1 && !preview && (
            <div className="absolute left-0 right-0 top-0 flex gap-1 overflow-x-auto bg-background/50 p-1.5 backdrop-blur-md">
              {gallery.map((src, i) => (
                <button
                  key={src}
                  onClick={() => setPlate(i)}
                  aria-label={`Plate ${i + 1}`}
                  className={`h-10 w-14 shrink-0 overflow-hidden border transition-colors ${
                    i === plate ? "border-foreground" : "border-border/50 hover:border-foreground"
                  }`}
                >
                  <img
                    src={src}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
          <div className="absolute bottom-0 left-0 right-0 border-t border-background/30 bg-background/70 px-4 py-2 backdrop-blur-md">
            <p className="truncate text-[9px] uppercase tracking-[0.32em] text-foreground">
              {preview?.label || entry.name}
            </p>
            <p className="text-[9px] uppercase tracking-[0.28em] text-muted-foreground">
              {formatEntryPrice(entry) || "Approximate investment, as drawn"}
            </p>
          </div>
        </div>

        {/* Options */}
        <div className="flex max-h-[520px] flex-col overflow-y-auto">
          {isUnitPriced && (
            <div className="flex items-center justify-between gap-3 border-b border-border/60 px-5 py-3">
              <p className="text-[9px] uppercase tracking-[0.32em] text-muted-foreground">
                {entry.unit === "sqft" ? "Square feet" : "Linear feet"}
              </p>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setQuantity((q) => Math.max(1, q - 50))}
                  className="flex h-7 w-7 items-center justify-center border border-border/60 backdrop-blur-md transition-colors hover:bg-foreground hover:text-background"
                  aria-label="Decrease"
                >
                  <Minus className="h-3 w-3" />
                </button>
                <input
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                  inputMode="numeric"
                  className="w-16 border border-border/60 bg-transparent py-1 text-center text-[11px] tracking-[0.18em] outline-none"
                />
                <button
                  onClick={() => setQuantity((q) => q + 50)}
                  className="flex h-7 w-7 items-center justify-center border border-border/60 backdrop-blur-md transition-colors hover:bg-foreground hover:text-background"
                  aria-label="Increase"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
            </div>
          )}

          {groups.length === 0 ? (
            <p className="px-5 py-6 text-[11px] leading-relaxed text-muted-foreground">
              This product is composed to order. Generate the quote and a designer will price the
              drawing with you.
            </p>
          ) : (
            <Accordion
              type="single"
              collapsible
              defaultValue={firstChoiceGroup}
              className="divide-y divide-border/60"
            >
              {groups.map((group) => {
                const selectable = group.choice !== false;
                const chosen = selected[group.title];
                return (
                  <AccordionItem
                    key={group.title}
                    value={group.title}
                    className="border-b-0 px-5"
                  >
                    <AccordionTrigger className="gap-3 py-3.5 hover:no-underline">
                      <span className="flex min-w-0 flex-col items-start text-left">
                        <span className="text-[9px] uppercase tracking-[0.34em] text-muted-foreground">
                          {group.title}
                        </span>
                        <span className="truncate font-serif text-[13px] font-light text-foreground">
                          {chosen
                            ? chosen.label
                            : selectable
                              ? `${group.items.length} options`
                              : "Included as standard"}
                        </span>
                      </span>
                    </AccordionTrigger>
                    <AccordionContent className="pb-4">
                      {group.note && (
                        <p className="mb-3 text-[10px] leading-relaxed text-muted-foreground/80">
                          {group.note}
                        </p>
                      )}

                      {!selectable ? (
                        <ul className="divide-y divide-border/50 border-y border-border/50">
                          {group.items.map((item) => (
                            <li
                              key={`${group.title}-${item.label}`}
                              className="flex items-baseline justify-between gap-3 py-2"
                            >
                              <span className="min-w-0 truncate text-[12px] text-foreground/85">
                                {item.label}
                              </span>
                              <span className="shrink-0 text-[8px] uppercase tracking-[0.28em] text-muted-foreground">
                                Included
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <Carousel className="w-full" opts={{ align: "start", loop: false, duration: 25 }}>
                          <CarouselContent className="-ml-2">
                            {group.items.map((item) => {
                              const isOn = chosen?.label === item.label;
                              return (
                                <CarouselItem
                                  key={`${group.title}-${item.label}`}
                                  className="basis-1/2 pl-2 sm:basis-1/3"
                                >
                                  <div
                                    onClick={() => toggle(group.title, item)}
                                    onMouseEnter={() => {
                                      /* only swap the plate when the option has
                                         its own photograph — never a flat colour */
                                      if (item.image)
                                        setPreview({ image: item.image, label: item.label });
                                    }}
                                    onMouseLeave={() => setPreview(null)}
                                    role="button"
                                    tabIndex={0}
                                    onKeyDown={(ev) => {
                                      if (ev.key === "Enter" || ev.key === " ") {
                                        ev.preventDefault();
                                        toggle(group.title, item);
                                      }
                                    }}
                                    aria-pressed={isOn}
                                    className={`flex h-full cursor-pointer flex-col border p-2 transition-colors ${
                                      isOn
                                        ? "border-foreground bg-foreground/[0.05]"
                                        : "border-border/50 hover:border-foreground"
                                    }`}
                                  >
                                    {(item.image || item.color) && (
                                      <div className="mb-2 h-16 w-full shrink-0 overflow-hidden border border-border/50 bg-muted">
                                        {item.image ? (
                                          <img
                                            src={item.image}
                                            alt={item.label}
                                            loading="lazy"
                                            decoding="async"
                                            className="h-full w-full object-cover"
                                          />
                                        ) : (
                                          <span
                                            aria-hidden
                                            className="block h-full w-full"
                                            style={{ background: item.color }}
                                          />
                                        )}
                                      </div>
                                    )}
                                    <p className="line-clamp-2 font-serif text-[12px] font-light leading-tight text-foreground">
                                      {item.label}
                                    </p>
                                    {item.note && (
                                      <p className="mt-0.5 line-clamp-1 text-[9px] uppercase tracking-[0.2em] text-muted-foreground">
                                        {item.note}
                                      </p>
                                    )}
                                    <div className="mt-auto flex items-center justify-between gap-2 pt-2">
                                      <span className="text-[9px] uppercase tracking-[0.22em] text-foreground">
                                        {item.priceLabel}
                                      </span>
                                      <span
                                        aria-hidden
                                        className={`flex h-6 w-6 shrink-0 items-center justify-center border transition-colors ${
                                          isOn
                                            ? "border-foreground bg-foreground text-background"
                                            : "border-primary/60 text-primary"
                                        }`}
                                      >
                                        {isOn ? (
                                          <Check className="h-3 w-3" />
                                        ) : (
                                          <Plus className="h-3 w-3" />
                                        )}
                                      </span>
                                    </div>
                                    {isOn && item.unit && (
                                      <input
                                        value={chosen!.qty}
                                        onClick={(e) => e.stopPropagation()}
                                        onChange={(e) => setQty(group.title, Number(e.target.value) || 1)}
                                        inputMode="numeric"
                                        aria-label={`${item.label} ${item.unit === "sqft" ? "square feet" : "quantity"}`}
                                        className="mt-2 w-full border border-border/60 bg-transparent py-0.5 text-center text-[10px] outline-none"
                                      />
                                    )}
                                  </div>
                                </CarouselItem>
                              );
                            })}
                          </CarouselContent>
                          <CarouselPrevious className="left-0 h-7 w-7 border-border/60" />
                          <CarouselNext className="right-0 h-7 w-7 border-border/60" />
                        </Carousel>
                      )}
                    </AccordionContent>
                  </AccordionItem>
                );
              })}
            </Accordion>
          )}

        </div>
      </div>

      {/* Actions */}
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 px-5 py-4">
        <p className="text-[9px] uppercase tracking-[0.3em] text-muted-foreground">
          Every figure shown is an approximate investment for your address, confirmed through the Wonderlands installer network
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => onQuote(product)}
            className="border border-foreground bg-foreground px-4 py-2.5 text-[10px] uppercase tracking-[0.3em] text-background transition-colors hover:bg-background hover:text-foreground"
          >
            Generate quote
          </button>
        </div>
      </footer>
    </section>
  );
};

export default QuoteStudioConfigurator;
