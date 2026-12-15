import * as React from 'react';
const { useState, useEffect } = React;
import { getImageConfig, generateSrcSet } from '@/utils/imageOptimization';

interface OptimizedImageProps {
  src: string;
  alt: string;
  className?: string;
  webpSrc?: string;
  loading?: 'lazy' | 'eager';
  width?: number;
  height?: number;
  sizes?: string;
  priority?: boolean;
  fetchpriority?: 'high' | 'low' | 'auto';
  sizeConfig?: 'poolCard' | 'logoLarge' | 'logoSmall' | 'thumbnail' | 'quoteImage' | 'hero';
  /** Explicit srcSet override (e.g. pre-built density variants for the header logo). */
  srcSet?: string;
}

export const OptimizedImage = ({ 
  src, 
  alt, 
  className, 
  webpSrc,
  loading = 'lazy',
  width,
  height,
  sizes,
  priority = false,
  fetchpriority = 'auto',
  sizeConfig,
  srcSet
}: OptimizedImageProps) => {
  const [supportsWebP, setSupportsWebP] = useState<boolean | null>(null);
  const [imgError, setImgError] = useState(false);

  // Use size config if provided, otherwise use manual dimensions
  const config = sizeConfig ? getImageConfig(sizeConfig) : null;
  const actualWidth = width || config?.width;
  const actualHeight = height || config?.height;
  const actualSizes = sizes || config?.sizes || "(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw";

  // Use eager loading for priority images
  const actualLoading = priority ? 'eager' : loading;

  // Check WebP support
  useEffect(() => {
    const checkWebPSupport = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      const dataURL = canvas.toDataURL('image/webp');
      setSupportsWebP(dataURL.indexOf('data:image/webp') === 0);
    };

    checkWebPSupport();
  }, []);

  const handleError = () => {
    setImgError(true);
  };

  // Generate responsive srcset for better sizing (explicit srcSet prop wins)
  const generateSrcSetForImage = (baseSrc: string) => {
    return srcSet || generateSrcSet(baseSrc, actualWidth || 1200);
  };

  const getOptimizedSrc = () => {
    // If we have a webp source and browser supports WebP and no error occurred
    if (webpSrc && supportsWebP && !imgError) {
      return webpSrc;
    }
    return src;
  };

  // No automatic source substitution: the src a product carries IS its own
  // photo, at its original resolution. (The previous auto-map swapped five
  // pool mains and the hero for 800px "optimized" files that depicted
  // DIFFERENT pools — the quote then printed a low-res photo of the wrong
  // product. Removed 2026-12-15, Slice C.)
  const finalWebPSrc = webpSrc;

  if (supportsWebP === null) {
    // Loading state - show a placeholder with proper dimensions
    return (
      <img
        src={src}
        alt={alt}
        className={className}
        loading={actualLoading}
        fetchPriority={priority ? 'high' : fetchpriority}
        width={actualWidth}
        height={actualHeight}
        sizes={srcSet ? actualSizes : undefined}
        srcSet={srcSet}
        decoding={priority ? 'sync' : 'async'}
      />
    );
  }

  return (
    <picture>
      {finalWebPSrc && supportsWebP && !imgError && (
        <source 
          srcSet={finalWebPSrc} 
          type="image/webp"
          sizes={actualSizes}
        />
      )}
      <img 
        src={getOptimizedSrc()} 
        alt={alt} 
        className={className}
        loading={actualLoading}
        fetchPriority={priority ? 'high' : fetchpriority}
        onError={handleError}
        width={actualWidth}
        height={actualHeight}
        sizes={actualSizes}
        srcSet={generateSrcSetForImage(getOptimizedSrc())}
        decoding={priority ? 'sync' : 'async'}
      />
    </picture>
  );
};