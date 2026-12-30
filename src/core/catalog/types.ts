/**
 * What is kept about a term's catalog and its cover. Offerings, presenters
 * and rooms are not copied into it: their pages are made from the records each
 * time, until the catalog is finished and its PDF is kept as it was printed.
 */
import type { Cents, ID, ISODate } from '../model';
import type { PictureRef, Typeface } from '../page/types';

// ── Sections ─────────────────────────────────────────────────────────────────

interface SectionBase {
  id: ID;
  /**
   * What the section is, the same in every term, e.g. "directions": an editor
   * who may change only some sections keeps them in the next catalog.
   */
  key: string;
  heading: string;
  /** false = kept here, but not printed. */
  include: boolean;
  /** Begins on a new page. */
  newPage: boolean;
  /** Somebody has read it and found it in order; any change takes this away. */
  checked?: { byName: string; on: ISODate } | null;
}

/** The school's name, the term and a few lines, on a page of their own. */
export interface TitleSection extends SectionBase { type: 'title'; body: string }

export type TextFrame = 'none' | 'box' | 'band';

/** A page or a passage of the school's own text. */
export interface TextSection extends SectionBase {
  type: 'text';
  /** Simple Markdown, like policy pages. */
  body: string;
  frame: TextFrame;
  align: 'left' | 'center';
  picture?: PictureRef | null;
  /** The policy page it was copied from. */
  policyId?: ID | null;
}

export interface ContentsSection extends SectionBase { type: 'contents' }

/** Who does what, as it was in this term. */
export interface OfficersSection extends SectionBase {
  type: 'officers';
  groups: { id: ID; title: string; /** One name to a line. */ lines: string }[];
}

export interface OfferingParts {
  picture: boolean;
  bio: boolean;
  host: boolean;
  /** Fewest and most people. */
  size: boolean;
  fee: boolean;
}

/** The offerings of some kinds, e.g. evening events. */
export interface OfferingsSection extends SectionBase {
  type: 'offerings';
  /** Offering kind keys. Empty = every kind that no other section lists. */
  kinds: string[];
  /** Read before the first one. Simple Markdown. */
  intro: string;
  order: 'number' | 'date' | 'title' | 'own';
  show: OfferingParts;
  /** 0 = as many as fit. */
  perPage: 0 | 1 | 2 | 3;
  /** An offering may go on over the page. Otherwise it stays whole and may leave the foot of a page empty. */
  split: boolean;
}

/** Every meeting of the term in order of its date. */
export interface DatesSection extends SectionBase { type: 'dates' }

/** The presenters from A to Z, with what is written about them. */
export interface PresentersSection extends SectionBase { type: 'presenters' }

/** How to find the rooms: only those in use this term, or all. */
export interface DirectionsSection extends SectionBase { type: 'directions'; onlyUsed: boolean }

/** The paper form to register with, made from the same records as the texts. */
export interface FormSection extends SectionBase {
  type: 'form';
  /** How many forms, for couples. */
  copies: 1 | 2 | 3 | 4;
  /** Print each a second time, marked COPY, to keep. */
  keepCopy: boolean;
  /** Under the list. */
  notice: string;
}

/** All the pictures of the offerings, on one page. */
export interface PicturesSection extends SectionBase { type: 'pictures' }

export type CatalogSection =
  | TitleSection | TextSection | ContentsSection | OfficersSection | OfferingsSection | DatesSection
  | PresentersSection | DirectionsSection | FormSection | PicturesSection;
export type SectionType = CatalogSection['type'];

export interface CatalogLook {
  face: Extract<Typeface, 'serif' | 'sans'>;
  /** Size of the ordinary text, in points. */
  size: number;
  /** For headings and lines, as #rrggbb. */
  color: string;
  /** Both edges of the text straight. */
  justify: boolean;
  /** The page numbered 1: the first after the cover, or the first with offerings. */
  numbering: 'first' | 'offerings';
}

// ── The cover ────────────────────────────────────────────────────────────────

interface ItemBase {
  id: ID;
  x: number; y: number; w: number; h: number;
  /** Not moved or changed by accident. */
  locked?: boolean;
  opacity?: number;
}

/** Text may hold {school}, {term} and the like, which are filled in from the records (cover.ts). */
export interface CoverText extends ItemBase {
  kind: 'text';
  text: string;
  face: Typeface;
  size: number;
  bold: boolean;
  italic: boolean;
  color: string;
  align: 'left' | 'center' | 'right';
  /** Made smaller, when the words would not fit the box otherwise. */
  shrink: boolean;
}
export interface CoverPicture extends ItemBase {
  kind: 'picture';
  /** null = the school's logo. */
  picture: PictureRef | null;
  fit: 'cover' | 'contain';
  focusX: number;
  focusY: number;
  radius: number;
  alt: string;
}
export interface CoverShape extends ItemBase {
  kind: 'shape';
  shape: 'box' | 'ellipse';
  fill: string | null;
  stroke: string | null;
  strokeWidth: number;
  radius: number;
}
/** Words in many sizes that fill a shape. */
export interface CoverWords extends ItemBase {
  kind: 'words';
  /** One to a line; empty = taken from the titles and subjects of the term. */
  words: string;
  shape: 'box' | 'circle' | 'apple';
  colors: string[];
  face: Typeface;
  /** Another number arranges the words differently. */
  seed: number;
}
/** Rows of the term's pictures. */
export interface CoverMosaic extends ItemBase {
  kind: 'mosaic';
  /** null = the pictures of all offerings. */
  pictures: PictureRef[] | null;
  gap: number;
}
/** A QR code that opens a web address, for a phone's camera. */
export interface CoverCode extends ItemBase { kind: 'code'; /** Empty = where people register. */ url: string; color: string }

export type CoverItem = CoverText | CoverPicture | CoverShape | CoverWords | CoverMosaic | CoverCode;

export interface CoverPage {
  background: string;
  /** From the back to the front. */
  items: CoverItem[];
}
export interface CoverDesign {
  front: CoverPage;
  /** null = no back cover. */
  back: CoverPage | null;
}

// ── The printed copy ─────────────────────────────────────────────────────────

/** What the printed catalog says about an offering, to find out later what has changed since. */
export interface PrintedOffering {
  id: ID;
  number: string;
  title: string;
  when: string;
  where: string;
  who: string;
  feeCents: Cents;
}

export interface PrintedCopy {
  on: ISODate;
  byName: string;
  pages: number;
  /** The PDF, kept as it was. */
  attachmentId: ID | null;
  offerings: PrintedOffering[];
  /** Visitors of the website may download it. */
  onWebsite: boolean;
}

// ── Limits ───────────────────────────────────────────────────────────────────

/** What a catalog editor may change, when an administrator has limited it. */
export interface CatalogLimits {
  /** Offering kind keys. */
  kinds: string[];
  /** Section keys. */
  sections: string[];
}
