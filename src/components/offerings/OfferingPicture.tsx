import { useState } from 'react';
import { ImageOff } from 'lucide-react';
import { isSafeImageUrl } from '../../store/courses';

/** Why a picture address is not used, in plain words. */
export const PICTURE_REFUSED =
  'This picture address cannot be used. It must be a web address that starts with https://';
export const PICTURE_BROKEN =
  'The picture could not be loaded. Check the address, or try again when this device is online.';

interface Props {
  /** Address of the picture. Nothing is rendered when it is empty. */
  url: string | undefined;
  /** The class title, used to describe the picture (or its absence) to screen-reader users. */
  title: string;
  /** Text alternative for the picture itself. Pass '' where the title is already written beside it. */
  alt?: string;
  /** Classes for the frame (size, rounding). The picture fills it. */
  className?: string;
  /** Extra classes for the placeholder block, e.g. `print:hidden` on a poster. */
  placeholderClassName?: string;
  /** Small frames (table thumbnails) show the placeholder mark only; the explanation is still read out. */
  compact?: boolean;
  /** Replaces the usual explanation when the picture cannot be loaded. */
  brokenText?: string;
}

/**
 * An offering's picture. Pictures live on other web sites, so they can be
 * missing when the device is offline or the address has gone stale, and an
 * address that is not an allowed kind is never requested at all. Either way a
 * neutral block with an explanation is shown, never a broken-image icon.
 */
export function OfferingPicture({ url, title, alt, className = '', placeholderClassName = '', compact = false, brokenText = PICTURE_BROKEN }: Props) {
  const src = (url ?? '').trim();
  // Remember which address failed, so a corrected address gets a fresh attempt.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!src) return null;

  const refused = !isSafeImageUrl(src);
  if (refused || failedSrc === src) {
    const reason = refused ? PICTURE_REFUSED : brokenText;
    return (
      <div
        role="img"
        aria-label={`No picture for ${title}. ${reason}`}
        title={compact ? reason : undefined}
        className={`${className} ${placeholderClassName} flex flex-col items-center justify-center gap-1 bg-gray-100 border border-gray-400 text-gray-800 text-center p-2`}
      >
        <ImageOff className="w-5 h-5 shrink-0" aria-hidden="true" />
        {!compact && <span className="text-sm leading-tight">{reason}</span>}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt ?? `Picture for ${title}`}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(src)}
      className={`${className} object-cover bg-gray-100`}
    />
  );
}
