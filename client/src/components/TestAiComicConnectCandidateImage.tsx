import React, { useRef, useState } from 'react';
import { comicConnectThumbnailUrl } from '../../../shared/comicConnectThumbnail';

type ComicConnectImageProps = {
  imageUrls?: unknown;
  src?: unknown;
  thumbnailUrl?: unknown;
  alt?: string;
  className?: string;
  unavailableLabel?: string;
};

/** Display-only fallbacks: use at most three unique photos supplied by this lot. */
export function TestAiComicConnectCandidateImage({ imageUrls, src, thumbnailUrl, ...props }: ComicConnectImageProps) {
  const urls = [...new Set([
    ...(Array.isArray(imageUrls) ? imageUrls : []), src, thumbnailUrl,
  ].filter((url): url is string => typeof url === 'string' && Boolean(url.trim())))].slice(0, 3);
  // Gallery or delivery changes reset an exhausted request; equal rerenders do not.
  return <ComicConnectGalleryImage key={JSON.stringify(urls.map(comicConnectThumbnailUrl))} urls={urls} {...props} />;
}

function ComicConnectGalleryImage({ urls, alt = 'Candidate item', className = '', unavailableLabel = 'Candidate image unavailable' }: {
  urls: string[]; alt?: string; className?: string; unavailableLabel?: string;
}) {
  const [index, setIndex] = useState(0);
  const imageRef = useRef<HTMLImageElement>(null);
  const src = urls[index];
  if (!src) {
    return <span role="img" aria-label={alt ? `${alt} (${unavailableLabel.toLowerCase()})` : unavailableLabel} data-image-unavailable="true"
      className={`${className} flex items-center justify-center text-center leading-tight text-slate-400`}>{unavailableLabel}</span>;
  }
  return <img key={src} ref={imageRef} src={comicConnectThumbnailUrl(src)} alt={alt} loading="lazy" referrerPolicy="no-referrer" className={className}
    onError={(event) => {
      // A replaced DOM request must not consume the next URL. The functional
      // update also makes duplicate errors in one React batch advance only once.
      if (event.currentTarget !== imageRef.current) return;
      setIndex(current => current === index ? current + 1 : current);
    }} />;
}
