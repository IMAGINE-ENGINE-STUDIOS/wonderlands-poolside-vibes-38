// Paver and coping data with different types and color options
// Assets are imported (never referenced by raw /src/assets string paths) so the
// bundler resolves and fingerprints them for production.


export interface PaverType {
  id: string;
  name: string;
  description: string;
  basePrice: number;
  image: string;
  category: 'paver' | 'coping';
  colors?: PaverColor[]; // Only for coping types
}

export interface PaverColor {
  name: string;
  hex: string;
  image?: string;
  priceModifier: number; // multiplier for base price
}

export const paverTypes: PaverType[] = [
  // Appian Collection - $15/sqft
  {
    id: 'appian-adobe',
    name: 'Appian Adobe',
    description: 'Premium Appian Collection Adobe pavers with authentic earthen tones',
    basePrice: 15,
    category: 'paver',
    image: '/media/belgard-folder/appian-stone/adobe.jpg'
  },
  {
    id: 'appian-amaretto',
    name: 'Appian Amaretto',
    description: 'Rich Amaretto tones from the Appian Collection',
    basePrice: 15,
    category: 'paver',
    image: '/media/belgard-folder/appian-stone/amaretto.jpg'
  },
  {
    id: 'appian-harvest-blend',
    name: 'Appian Harvest Blend',
    description: 'Multi-toned Harvest Blend from the Appian Collection',
    basePrice: 15,
    category: 'paver',
    image: '/media/belgard-folder/appian-stone/harvest-blend.jpg'
  },
  {
    id: 'appian-knightsbridge',
    name: 'Appian Knightsbridge',
    description: 'Elegant Knightsbridge style from the Appian Collection',
    basePrice: 15,
    category: 'paver',
    image: '/media/belgard-folder/appian-stone/knightsbridge.jpg'
  },
  {
    id: 'appian-napoli',
    name: 'Appian Napoli',
    description: 'Mediterranean Napoli style from the Appian Collection',
    basePrice: 15,
    category: 'paver',
    image: '/media/belgard-folder/appian-stone/napoli.jpg'
  },
  {
    id: 'appian-rio',
    name: 'Appian Rio',
    description: 'Warm Rio tones from the Appian Collection',
    basePrice: 15,
    category: 'paver',
    image: '/media/belgard-folder/appian-stone/rio.jpg'
  },
  {
    id: 'appian-slate',
    name: 'Appian Slate',
    description: 'Modern Slate finish from the Appian Collection',
    basePrice: 15,
    category: 'paver',
    image: '/media/belgard-folder/appian-stone/slate.jpg'
  },
  {
    id: 'appian-titanium',
    name: 'Appian Titanium',
    description: 'Contemporary Titanium finish from the Appian Collection',
    basePrice: 15,
    category: 'paver',
    image: '/media/belgard-folder/appian-stone/titanium.jpg'
  },
  {
    id: 'appian-charcoal',
    name: 'Appian Charcoal',
    description: 'Deep Charcoal tones from the Appian Collection',
    basePrice: 15,
    category: 'paver',
    image: '/media/belgard-folder/appian-stone/charcoal.jpg'
  },
  
  // Catalina Grana Collection - $22/sqft
  {
    id: 'catalina-amaretto',
    name: 'Catalina Grana Amaretto',
    description: 'Warm Amaretto tones from the Catalina Grana Collection',
    basePrice: 22,
    category: 'paver',
    image: '/media/belgard-folder/catalina-grana/amaretto.jpg'
  },
  {
    id: 'catalina-napoli',
    name: 'Catalina Grana Napoli',
    description: 'Mediterranean Napoli style from the Catalina Grana Collection',
    basePrice: 22,
    category: 'paver',
    image: '/media/belgard-folder/catalina-grana/napoli.jpg'
  },
  {
    id: 'catalina-rio',
    name: 'Catalina Grana Rio',
    description: 'Warm Rio tones from the Catalina Grana Collection',
    basePrice: 22,
    category: 'paver',
    image: '/media/belgard-folder/catalina-grana/rio.jpg'
  },
  {
    id: 'catalina-scandina-gray',
    name: 'Catalina Grana Scandina Gray',
    description: 'Modern Scandina Gray from the Catalina Grana Collection',
    basePrice: 22,
    category: 'paver',
    image: '/media/belgard-folder/catalina-grana/scandina-gray.jpg'
  },
  {
    id: 'catalina-slate',
    name: 'Catalina Grana Slate',
    description: 'Contemporary Slate finish from the Catalina Grana Collection',
    basePrice: 22,
    category: 'paver',
    image: '/media/belgard-folder/catalina-grana/slate.jpg'
  },
  {
    id: 'catalina-titanium',
    name: 'Catalina Grana Titanium',
    description: 'Premium Titanium finish from the Catalina Grana Collection',
    basePrice: 22,
    category: 'paver',
    image: '/media/belgard-folder/catalina-grana/titanium.jpg'
  },
  
  // Catalina Collection - $20/sqft
  {
    id: 'catalina-napoli-standard',
    name: 'Catalina Napoli',
    description: 'Classic Napoli style from the Catalina Collection',
    basePrice: 20,
    category: 'paver',
    image: '/media/belgard-folder/catalina/napoli.jpg'
  },
  {
    id: 'catalina-slate-standard',
    name: 'Catalina Slate',
    description: 'Modern Slate finish from the Catalina Collection',
    basePrice: 20,
    category: 'paver',
    image: '/media/belgard-folder/catalina/slate.jpg'
  },
  {
    id: 'catalina-titanium-standard',
    name: 'Catalina Titanium',
    description: 'Contemporary Titanium finish from the Catalina Collection',
    basePrice: 20,
    category: 'paver',
    image: '/media/belgard-folder/catalina/titanium.jpg'
  },
  
  // Premium Porcelain
  {
    id: 'coralina-blanco',
    name: 'Coralina',
    description: 'Premium Coralina Blanco 24x24 matte porcelain pavers',
    basePrice: 25,
    category: 'paver',
    image: '/media/coralina-blanco.webp'
  },

  // Glocal Porcelain Deck Collection (Mirage) - $26/sqft
  {
    id: 'glocal-ideal-48x48',
    name: 'Glocal Ideal 48x48',
    description: 'Premium Glocal porcelain deck — Ideal color in 48x48 large format',
    basePrice: 26,
    category: 'paver',
    image: '/media/pavers/glocal-ideal.webp'
  },
  {
    id: 'glocal-ideal-24x48',
    name: 'Glocal Ideal 24x48',
    description: 'Premium Glocal porcelain deck — Ideal color in 24x48 plank format',
    basePrice: 26,
    category: 'paver',
    image: '/media/pavers/glocal-ideal.webp'
  },
  {
    id: 'glocal-absolute-48x48',
    name: 'Glocal Absolute 48x48',
    description: 'Premium Glocal porcelain deck — Absolute dark color in 48x48 large format',
    basePrice: 26,
    category: 'paver',
    image: '/media/pavers/glocal-absolute.webp'
  },
  {
    id: 'glocal-absolute-24x48',
    name: 'Glocal Absolute 24x48',
    description: 'Premium Glocal porcelain deck — Absolute dark color in 24x48 plank format',
    basePrice: 26,
    category: 'paver',
    image: '/media/pavers/glocal-absolute.webp'
  },
  
  // Travertini Porcelain Collection (Mirage) - $22/sqft
  // Travertini is a Mirage PORCELAIN paver with a travertine look — not natural stone.
  {
    id: 'travertini-light-vein',
    name: 'Travertini Light Vein',
    description: 'Travertini Light Vein — Mirage porcelain deck finish with a vein-cut travertine look',
    basePrice: 22,
    category: 'paver',
    image: '/media/deck-light.webp'
  },
  {
    id: 'travertini-dark-vein',
    name: 'Travertini Dark Vein',
    description: 'Travertini Dark Vein — Mirage porcelain deck finish with a vein-cut travertine look',
    basePrice: 22,
    category: 'paver',
    image: '/media/deck-dark.webp'
  },
  {
    id: 'travertini-misty-vein',
    name: 'Travertini Misty Vein',
    description: 'Travertini Misty Vein — Mirage porcelain deck finish with a vein-cut travertine look',
    basePrice: 22,
    category: 'paver',
    image: '/media/deck-misty.webp'
  },
  {
    id: 'travertini-light-cross',
    name: 'Travertini Light Cross',
    description: 'Travertini Light Cross — Mirage porcelain deck finish with a cross-cut travertine look',
    basePrice: 22,
    category: 'paver',
    image: '/media/deck-steel.webp'
  },
  {
    id: 'travertini-pearly-cross',
    name: 'Travertini Pearly Cross',
    description: 'Travertini Pearly Cross — Mirage porcelain deck finish with a cross-cut travertine look',
    basePrice: 22,
    category: 'paver',
    image: '/media/deck-pearly.webp'
  },
  {
    id: 'travertini-misty-cross',
    name: 'Travertini Misty Cross',
    description: 'Travertini Misty Cross — Mirage porcelain deck finish with a cross-cut travertine look',
    basePrice: 22,
    category: 'paver',
    image: '/media/deck-silver.webp'
  },
  {
    id: 'travertini-rustic-cross',
    name: 'Travertini Rustic Cross',
    description: 'Travertini Rustic Cross — Mirage porcelain deck finish with a cross-cut travertine look',
    basePrice: 22,
    category: 'paver',
    image: '/media/deck-rustic.webp'
  }
];

export const copingTypes: PaverType[] = [
  {
    id: 'bullnose-coping',
    name: 'Bullnose Coping',
    description: 'Bullnose coping — rounded, hand-finished edge; squared edge also available, both standard',
    basePrice: 20.7,
    category: 'coping',
    image: '/media/belgard-folder/bullnose-coping/01.jpg',
    colors: [
      { name: 'White', hex: '#FFFFFF', priceModifier: 1.0 },
      { name: 'Cream', hex: '#F5F5DC', priceModifier: 1.05 },
      { name: 'Gray', hex: '#808080', priceModifier: 1.1 },
      { name: 'Charcoal', hex: '#36454F', priceModifier: 1.2 }
    ]
  },
  {
    id: 'cantilever-coping',
    name: 'Cantilever Coping',
    description: 'Modern cantilever edge design for contemporary pools — squared edge standard',
    basePrice: 25.3,
    category: 'coping',
    image: '/media/d6ea993e-6b84-4fd9-b0f5-0ae906e45b0b.webp',
    colors: [
      { name: 'Concrete Gray', hex: '#A9A9A9', priceModifier: 1.0 },
      { name: 'Sandstone', hex: '#F4A460', priceModifier: 1.1 },
      { name: 'Charcoal', hex: '#36454F', priceModifier: 1.15 },
      { name: 'White', hex: '#FFFFFF', priceModifier: 1.2 }
    ]
  },
  {
    id: 'natural-stone-coping',
    name: 'Natural Stone Coping',
    description: 'Premium natural stone pool edge coping — squared edge standard',
    basePrice: 32.2,
    category: 'coping',
    image: '/media/d7541cc8-f254-4f85-b6ee-f636a8726dcc.webp',
    colors: [
      { name: 'Bluestone', hex: '#4682B4', priceModifier: 1.0 },
      { name: 'Limestone', hex: '#E5E4E2', priceModifier: 1.05 },
      { name: 'Travertine', hex: '#F5DEB3', priceModifier: 1.55 },
      { name: 'Granite', hex: '#2F4F4F', priceModifier: 1.3 }
    ]
  },
  {
    id: 'tile-coping',
    name: 'Tile Coping',
    description: 'Ceramic or porcelain tile coping for pool edges — squared edge standard',
    basePrice: 18.4,
    category: 'coping',
    image: '/media/d8c4a7c6-4bbe-481d-8a47-5d7feecb1861.webp',
    colors: [
      { name: 'Ocean Blue', hex: '#4169E1', priceModifier: 1.0 },
      { name: 'Pearl White', hex: '#F8F8FF', priceModifier: 1.05 },
      { name: 'Sandy Beige', hex: '#F5F5DC', priceModifier: 1.1 },
      { name: 'Slate Gray', hex: '#708090', priceModifier: 1.15 }
    ]
  }
];

// Helper function to calculate paver area for a pool deck
export const calculatePaverArea = (poolLength: number, poolWidth: number, deckWidth: number): number => {
  const totalLength = poolLength + (2 * deckWidth);
  const totalWidth = poolWidth + (2 * deckWidth);
  const totalArea = totalLength * totalWidth;
  const poolArea = poolLength * poolWidth;
  const deckArea = totalArea - poolArea;
  
  return deckArea;
};

// Fallback rate when no paver is named (or the name matches no catalog
// entry): the Catalina standard rate — the flat rate this helper charged
// for every paver before it resolved each paver's own rate.
export const DEFAULT_PAVER_RATE_PER_SQFT = 20;

// Resolve a paver's own $/sq ft rate from the catalog above, by product
// name or id (or from a PaverType entry directly) — the same lookup
// getPaverPricePerSqFt performs for the Studio in src/utils/paverPricing.ts,
// mirrored here because paverPricing imports this module, so the data
// module cannot import it back.
export const getPaverRatePerSqFt = (paver?: string | PaverType | null): number => {
  if (!paver) return DEFAULT_PAVER_RATE_PER_SQFT;
  if (typeof paver !== 'string') return paver.basePrice;
  const entry = paverTypes.find(p => p.name === paver) ?? paverTypes.find(p => p.id === paver);
  return entry?.basePrice ?? DEFAULT_PAVER_RATE_PER_SQFT;
};

// Helper function to calculate price for pavers based on pool dimensions and deck width.
// Prices at the selected paver's own rate (see getPaverRatePerSqFt); with no
// paver named it keeps the previous flat Catalina rate.
export const calculatePaverPrice = (poolLength: number, poolWidth: number, deckWidth: number, paver?: string | PaverType | null): number => {
  const paverArea = calculatePaverArea(poolLength, poolWidth, deckWidth);
  return paverArea * getPaverRatePerSqFt(paver);
};

// Original helper function for paver types
export const calculatePaverTypePrice = (type: PaverType, surfaceArea: number): number => {
  return type.basePrice * surfaceArea;
};

// Helper function to calculate price for coping (with colors)
export const calculateCopingPrice = (type: PaverType, color: PaverColor, surfaceArea: number): number => {
  return type.basePrice * color.priceModifier * surfaceArea;
};