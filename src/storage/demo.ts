/**
 * Fictional demonstration data (no real people).
 *
 * Every person, presenter, host, place, email address and phone number here
 * is invented: emails use example.org and phones the reserved 555-01xx
 * numbers. Two different people share the name "Patricia Morgan" (different
 * addresses, emails and phones) to show that Schola never treats people as
 * the same because their names match.
 *
 * The data set is deterministic: the same `today` always gives the same
 * records, and record ids do not depend on `today` at all (stableId), so
 * `isDemoRecordId()` can recognise demonstration records.
 */
import { councilDemo, DEMO_BUILDINGS } from './demoCouncil';
import { recordAudit } from '../core/audit';
import type { SignedInUser } from '../core/auth';
import type { BackupCollections } from '../core/backup';
import { catalogIdFor, DEFAULT_LOOK, standardSections } from '../core/catalog/sections';
import { DEFAULT_EXTRA, DEFAULT_TITLE, LETTERINGS, PALETTES, proposals } from '../core/catalog/templates';
import type { CoverPage } from '../core/catalog/types';
import { DEFAULT_OFFERING_KINDS } from '../core/defaults';
import { DomainError } from '../core/errors';
import { stableId } from '../core/ids';
import { sha256Hex } from '../core/sha256';
import { HOME_SLUG } from '../core/site';
import type {
  AuditEntry, Catalog, Cents, DepositBatch, Enrollment, Expense, Host, ID, ISODate, Message, NumberingSeries, Offering,
  OfferingKind, Payment, PaymentMethod, Person, Presenter, Registration, RegistrationSource, Schedule,
  SessionLog, Settings, Term, Venue, Attendance,
} from '../core/model';
import { SETTINGS_ID } from '../core/model';
import { formatNumber } from '../core/numbering';
import { EMPTY } from '../core/reports/types';
import { addDays, formatShortDate, nthWeekdayOfMonth, sessionDates, weekdayOf } from '../core/schedule';
import type { DataStore } from '../core/store';
import { localISODate } from '../core/text';

const NS = 'schola-demo';
const did = (key: string): ID => stableId(NS, key);

export const DEMO_ORG_NAME = 'Keese School (demonstration data)';

export const DEMO_CATEGORIES = ['Arts', 'History', 'Science', 'Technology', 'Health', 'Music', 'Travel'];

/** Midday UTC on a calendar day: a stable Timestamp for records "made" that day. */
const stamp = (d: ISODate, hour = 15): string => `${d}T${String(hour).padStart(2, '0')}:00:00.000Z`;
const base = (id: ID, day: ISODate) => ({ id, createdAt: stamp(day), updatedAt: stamp(day), version: 1 });
const dollars = (n: number): Cents => Math.round(n * 100);

/** Deterministic pseudo-random numbers (mulberry32). */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A fixed number in [0, 1) for a key, so the same meeting always gets the same walk-ins and marks. */
function unit(key: string): number {
  return parseInt(sha256Hex(`${NS}:${key}`).slice(0, 8), 16) / 4294967296;
}

/** A readable code like "K7Q-4MD" derived from an id (no 0/O, 1/I). */
function codeFrom(id: ID): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const hex = id.replace(/-/g, '');
  let s = '';
  for (let i = 0; i < 6; i++) s += alphabet[parseInt(hex.slice(i * 2, i * 2 + 2), 16) % alphabet.length];
  return `${s.slice(0, 3)}-${s.slice(3)}`;
}

/** The first day on or after `d` that falls on `weekday` (0 = Sunday). */
function onOrAfter(d: ISODate, weekday: number): ISODate {
  return addDays(d, (weekday - weekdayOf(d) + 7) % 7);
}

// ── Fixed fictional cast ────────────────────────────────────────────────────

const STREETS = ['Alder Way', 'Birch Lane', 'Cedar Circle', 'Elm Street', 'Fern Hollow Road', 'Grove Terrace',
  'Hawthorn Drive', 'Ivy Court', 'Juniper Avenue', 'Linden Boulevard', 'Magnolia Trail', 'Oakley Ridge Road',
  'Pinehurst Loop', 'Quince Row', 'Rowan Heights Lane'];
const CITIES: [string, string][] = [['Lakeside', '44101'], ['Fairview', '44107'], ['Milton', '44106'], ['Brookfield', '44103']];

/** [first, last, birth year, member status]. Two different people are both called Patricia Morgan. */
const PEOPLE: [string, string, number, Person['memberStatus']][] = [
  ['Margaret', 'Ashby', 1946, 'member'], ['Harold', 'Brantley', 1944, 'member'], ['Dorothy', 'Calloway', 1950, 'member'],
  ['Walter', 'Dunmore', 1948, 'member'], ['Evelyn', 'Ellery', 1952, 'member'], ['Richard', 'Fairbanks', 1947, 'non-member'],
  ['Joan', 'Galloway', 1955, 'member'], ['Gerald', 'Hartwell', 1943, 'honorary'], ['Barbara', 'Ingram', 1951, 'member'],
  ['Thomas', 'Jessup', 1949, 'member'], ['Carol', 'Kimbrough', 1956, 'non-member'], ['Donald', 'Lockhart', 1945, 'member'],
  ['Shirley', 'Merriweather', 1953, 'member'], ['Raymond', 'Northcott', 1942, 'member'], ['Judith', 'Oakes', 1957, 'member'],
  ['Eugene', 'Pembrook', 1946, 'non-member'], ['Marilyn', 'Quarles', 1950, 'member'], ['Frank', 'Radcliffe', 1948, 'member'],
  ['Nancy', 'Stanhope', 1954, 'member'], ['Arthur', 'Thistlewood', 1941, 'member'], ['Beverly', 'Underhill', 1958, 'non-member'],
  ['Leonard', 'Vance', 1947, 'member'], ['Phyllis', 'Whitcombe', 1949, 'member'], ['Howard', 'Yardley', 1944, 'member'],
  ['Lorraine', 'Abernathy', 1955, 'member'], ['Stanley', 'Birchfield', 1946, 'non-member'], ['Gloria', 'Coldwell', 1952, 'member'],
  ['Ronald', 'Dempsey', 1950, 'member'], ['Janet', 'Easterly', 1957, 'member'], ['Kenneth', 'Fenwick', 1943, 'member'],
  ['Patricia', 'Morgan', 1951, 'member'], ['Elaine', 'Garrity', 1953, 'member'], ['Bernard', 'Holloway', 1945, 'non-member'],
  ['Roger', 'Ivers', 1949, 'member'], ['Sandra', 'Jennings', 1959, 'member'], ['Clifford', 'Kettering', 1947, 'member'],
  ['Patricia', 'Morgan', 1948, 'non-member'], ['Irene', 'Lindqvist', 1950, 'member'], ['Vernon', 'Mayhew', 1944, 'member'],
  ['Alice', 'Norwood', 1956, 'member'],
];

interface PresenterSpec { key: string; name: string; sortName: string; bio: string; fee: number; taxForm: boolean }
const PRESENTERS: PresenterSpec[] = [
  { key: 'marsh', name: 'Dr. Helena Marsh', sortName: 'Marsh, Helena', fee: 100, taxForm: true,
    bio: 'Retired geology professor who has led field walks along the valley\'s rivers for thirty years.' },
  { key: 'reyes', name: 'Prof. Gordon Reyes', sortName: 'Reyes, Gordon', fee: 75, taxForm: true,
    bio: 'Historian and former high-school teacher with a gift for bringing old letters and diaries to life.' },
  { key: 'ostrander', name: 'Lillian Ostrander', sortName: 'Ostrander, Lillian', fee: 75, taxForm: true,
    bio: 'Painter and illustrator whose watercolors have hung in regional shows; patient with first-time painters.' },
  { key: 'kwan', name: 'Theodore Kwan', sortName: 'Kwan, Theodore', fee: 50, taxForm: false,
    bio: 'Volunteer technology tutor and retired engineer who explains gadgets without the jargon.' },
  { key: 'abernathy', name: 'Dr. Ruth Abernathy-Cole', sortName: 'Abernathy-Cole, Ruth', fee: 0, taxForm: false,
    bio: 'Retired family physician who gives plain-spoken talks on staying healthy and navigating health insurance.' },
  { key: 'brandt', name: 'Celia Brandt', sortName: 'Brandt, Celia', fee: 40, taxForm: true,
    bio: 'Certified tai chi and chair-yoga instructor who adapts every movement for any ability.' },
  { key: 'farrow', name: 'Desmond Farrow', sortName: 'Farrow, Desmond', fee: 50, taxForm: false,
    bio: 'Amateur astronomer and telescope builder; president of a local stargazing club.' },
  { key: 'pierce', name: 'Dr. Naomi Pierce', sortName: 'Pierce, Naomi', fee: 60, taxForm: true,
    bio: 'Author and retired English professor who has helped hundreds of people put their memories on paper.' },
  { key: 'quartet', name: 'The Riverbend String Quartet', sortName: 'Riverbend String Quartet', fee: 500, taxForm: true,
    bio: 'Four community musicians who play classical favorites and explain the music between pieces.' },
  { key: 'halvorsen', name: 'Victor Halvorsen', sortName: 'Halvorsen, Victor', fee: 50, taxForm: false,
    bio: 'Travel writer and tour leader who has organized group trips for retirees for two decades.' },
  { key: 'okafor', name: 'Grace Okafor', sortName: 'Okafor, Grace', fee: 50, taxForm: true,
    bio: 'Naturalist and bird-watcher who leads seasonal bird counts at the county nature preserve.' },
];

const HOSTS: { key: string; name: string; kind: Host['kind']; contactName: string }[] = [
  { key: 'library', name: 'Lakeside Public Library', kind: 'organization', contactName: 'Adult Programs Desk' },
  { key: 'arts', name: 'Friends of the Lakeside Arts Center', kind: 'organization', contactName: 'Volunteer Coordinator' },
  { key: 'travel', name: 'Keese School Travel Committee', kind: 'organization', contactName: 'Trip Chair' },
];

const VENUES: { key: string; name: string; room?: string; street: string; capacity: number; access: string; directions?: string }[] = [
  { key: 'community', name: 'Lakeside Community Center', room: 'Room 104', street: '100 Example Avenue', capacity: 40,
    access: 'Ground floor; accessible entrance and restrooms; free parking next to the door.',
    directions: 'From the highway take Example Avenue east. The center is the brick building after the second light. Park behind it.' },
  { key: 'arts', name: 'Lakeside Arts Center', room: 'Studio B', street: '25 Birch Lane', capacity: 16,
    access: 'Elevator to the second floor; sinks at wheelchair height.' },
  { key: 'library', name: 'Lakeside Public Library', room: 'Auditorium', street: '410 Alder Way', capacity: 90,
    access: 'Step-free entrance; hearing loop in the auditorium.',
    directions: 'The number 4 bus stops at the door. Drivers: the parking lot is on Alder Way.' },
  { key: 'fellowship', name: 'Fellowship Hall', street: '7 Juniper Avenue', capacity: 140,
    access: 'Step-free; chairs with arms available on request.' },
];

// ── Offerings ───────────────────────────────────────────────────────────────

interface When {
  /** Week of the term (0 = the first week), and weekday (0 = Sunday … 6 = Saturday). */
  week: number;
  weekday: number;
  start: string;
  end: string;
  /** Repeating offerings: number of meetings, every N weeks, or the Nth weekday of each month. */
  count?: number;
  everyNWeeks?: number;
  monthly?: { monthOffset: number; ordinal: 1 | 2 | 3 | 4 | -1 };
}

interface OfferingSpec {
  key: string;
  title: string;
  kind: 'course' | 'lecture' | 'workshop' | 'performance' | 'trip';
  category: string;
  description: string;
  presenter: string | null;
  host?: string;
  venue: string | null;
  locationNote?: string;
  when: When;
  capacity: number | null;
  fee: number;
  member?: number;
  door?: number;
  presenterFee: number;
  otherCost?: number;
  featured?: boolean;
  status?: Offering['status'];
}

const FALL: OfferingSpec[] = [
  { key: 'watercolor', title: 'Watercolor Landscapes', kind: 'course', category: 'Arts', presenter: 'ostrander', host: 'arts', venue: 'arts',
    description: 'Paint skies, trees and water with confidence. Each week covers one technique, from washes to dry brush, and you take home a finished painting. All materials supplied.',
    when: { week: 0, weekday: 1, start: '10:00', end: '12:00', count: 6 }, capacity: 12, fee: 85, member: 75, presenterFee: 450, otherCost: 60, featured: true },
  { key: 'civil-war', title: 'The Civil War Era: Causes and Consequences', kind: 'course', category: 'History', presenter: 'reyes', host: 'library', venue: 'library',
    description: 'Eight illustrated talks on the people and decisions that led to the war, life on the home front, and how the country rebuilt afterwards. Questions welcome.',
    when: { week: 0, weekday: 2, start: '13:30', end: '15:00', count: 8 }, capacity: 40, fee: 90, member: 80, presenterFee: 600 },
  { key: 'devices', title: 'Smartphones and Tablets Made Simple', kind: 'course', category: 'Technology', presenter: 'kwan', venue: 'community',
    description: 'Bring your own phone or tablet. Learn to make calls, send photos, read the news and stay safe online, at a comfortable pace with plenty of time for questions.',
    when: { week: 1, weekday: 3, start: '10:00', end: '11:30', count: 4 }, capacity: 16, fee: 50, member: 45, presenterFee: 200 },
  { key: 'tai-chi', title: 'Tai Chi for Balance', kind: 'course', category: 'Health', presenter: 'brandt', venue: 'community',
    description: 'Slow, flowing movements that build strength and steadiness. Every exercise has a seated version, so all mobility levels are welcome.',
    when: { week: 0, weekday: 4, start: '09:00', end: '10:00', count: 10 }, capacity: 24, fee: 60, member: 50, presenterFee: 400 },
  { key: 'stargazers', title: 'Astronomy for Stargazers', kind: 'course', category: 'Science', presenter: 'farrow', venue: 'library',
    description: 'Once a month: what to look for in this month\'s sky, how telescopes work, and the latest news from space missions. Weather permitting, we finish outside with telescopes.',
    when: { week: 0, weekday: 2, start: '19:00', end: '20:30', monthly: { monthOffset: 1, ordinal: 2 }, count: 3 }, capacity: 30, fee: 45, presenterFee: 150 },
  { key: 'memoir', title: 'Writing Your Life Story', kind: 'course', category: 'Arts', presenter: 'pierce', venue: 'community',
    description: 'Gentle weekly prompts and friendly feedback help you turn memories into stories your family will treasure. No writing experience needed.',
    when: { week: 2, weekday: 5, start: '10:00', end: '12:00', count: 6 }, capacity: 14, fee: 75, member: 65, presenterFee: 360 },
  { key: 'rivers', title: 'Rivers That Shaped Our Valley', kind: 'lecture', category: 'Science', presenter: 'marsh', host: 'library', venue: 'library',
    description: 'How ice, floods and patient water carved the valley we live in, with photographs from the presenter\'s field trips.',
    when: { week: 1, weekday: 4, start: '14:00', end: '15:30' }, capacity: 80, fee: 10, member: 8, door: 12, presenterFee: 100 },
  { key: 'rome', title: 'Daily Life in Ancient Rome', kind: 'lecture', category: 'History', presenter: 'reyes', venue: 'library',
    description: 'What Romans ate, where they shopped, and how they spent a day off, told through everyday objects.',
    when: { week: 2, weekday: 2, start: '10:00', end: '11:30' }, capacity: 80, fee: 10, door: 12, presenterFee: 75 },
  { key: 'video-calls', title: 'Getting Started with Video Calls', kind: 'workshop', category: 'Technology', presenter: 'kwan', venue: 'community',
    description: 'A hands-on afternoon: set up a video call with family, adjust the sound and picture, and share a photo on screen.',
    when: { week: 3, weekday: 1, start: '13:00', end: '15:00' }, capacity: 12, fee: 20, presenterFee: 50 },
  { key: 'chamber', title: 'Autumn Chamber Music Concert', kind: 'performance', category: 'Music', presenter: 'quartet', host: 'arts', venue: 'fellowship',
    description: 'An afternoon of favorite string quartets, with short introductions to each piece. Light refreshments afterwards.',
    when: { week: 4, weekday: 0, start: '15:00', end: '16:30' }, capacity: 120, fee: 15, door: 20, presenterFee: 500, featured: true },
  { key: 'canal', title: 'Day Trip: Historic Canal Village', kind: 'trip', category: 'Travel', presenter: 'halvorsen', host: 'travel', venue: null,
    locationNote: 'The coach leaves from the Lakeside Community Center parking lot at 8:00 AM and returns by 5:00 PM.',
    description: 'Ride a restored canal boat, tour the lock-keeper\'s house and enjoy lunch in the village. Some walking on level paths.',
    when: { week: 5, weekday: 3, start: '08:00', end: '17:00' }, capacity: 28, fee: 65, member: 60, presenterFee: 0, otherCost: 900 },
  { key: 'medicare', title: 'Medicare Choices Explained', kind: 'lecture', category: 'Health', presenter: 'abernathy', venue: 'library',
    description: 'A plain-language walk through the yearly choices, what to compare, and where to get free, unbiased help. Free of charge.',
    when: { week: 6, weekday: 4, start: '10:00', end: '11:30' }, capacity: 80, fee: 0, presenterFee: 0 },
  { key: 'sketching', title: 'Botanical Sketching', kind: 'workshop', category: 'Arts', presenter: 'ostrander', venue: 'arts',
    description: 'Draw leaves, seed pods and late-season flowers with pencil and a little color. Materials provided.',
    when: { week: 7, weekday: 6, start: '10:00', end: '12:00' }, capacity: 15, fee: 30, presenterFee: 75, otherCost: 40 },
  { key: 'migration', title: 'Birds of the Autumn Migration', kind: 'lecture', category: 'Science', presenter: 'okafor', venue: 'library',
    description: 'Which birds pass through in the fall, how they find their way, and where to see them nearby.',
    when: { week: 8, weekday: 2, start: '14:00', end: '15:30' }, capacity: 60, fee: 10, door: 12, presenterFee: 50 },
  { key: 'travel-smart', title: 'Traveling Smart After Sixty', kind: 'lecture', category: 'Travel', presenter: 'halvorsen', venue: 'community',
    description: 'Planning comfortable trips: choosing tours, travel insurance, packing light and staying well on the road.',
    when: { week: 9, weekday: 3, start: '13:00', end: '14:30' }, capacity: 40, fee: 10, presenterFee: 50 },
  { key: 'scams', title: 'Protecting Yourself from Online Scams', kind: 'lecture', category: 'Technology', presenter: 'kwan', venue: 'library',
    description: 'How to recognize fake emails, calls and pop-ups, and what to do if something seems wrong. Free of charge.',
    when: { week: 10, weekday: 1, start: '10:00', end: '11:30' }, capacity: 80, fee: 0, presenterFee: 0 },
  { key: 'readers', title: 'Readers\' Theater: Holiday Stories', kind: 'performance', category: 'Arts', presenter: 'pierce', venue: 'fellowship',
    description: 'Members of the memoir class read seasonal stories aloud, with music between the readings.',
    when: { week: 11, weekday: 5, start: '14:00', end: '15:30' }, capacity: 90, fee: 10, door: 12, presenterFee: 60 },
];

const SPRING: OfferingSpec[] = [
  { key: 'oils', title: 'Oil Painting Fundamentals', kind: 'course', category: 'Arts', presenter: 'ostrander', host: 'arts', venue: 'arts',
    description: 'Mixing colors, building layers and painting a still life from start to finish. Easels and paints provided.',
    when: { week: 0, weekday: 1, start: '13:00', end: '15:30', count: 8 }, capacity: 12, fee: 110, member: 95, presenterFee: 640, otherCost: 120, featured: true },
  { key: 'home-front', title: 'The Second World War on the Home Front', kind: 'course', category: 'History', presenter: 'reyes', host: 'library', venue: 'library',
    description: 'Rationing, factory work, letters from overseas and the songs of the day: how ordinary families lived through the war years.',
    when: { week: 0, weekday: 2, start: '13:30', end: '15:00', count: 8 }, capacity: 40, fee: 90, member: 80, presenterFee: 600 },
  { key: 'photos', title: 'Organizing Your Digital Photos', kind: 'course', category: 'Technology', presenter: 'kwan', venue: 'community',
    description: 'Gather photos from your phone and computer into albums, back them up, and share them with family.',
    when: { week: 1, weekday: 3, start: '10:00', end: '11:30', count: 4 }, capacity: 16, fee: 50, member: 45, presenterFee: 200 },
  { key: 'chair-yoga', title: 'Chair Yoga and Gentle Stretching', kind: 'course', category: 'Health', presenter: 'brandt', venue: 'fellowship',
    description: 'Stretching, breathing and relaxation, all done seated or standing with a chair for support.',
    when: { week: 0, weekday: 4, start: '09:00', end: '10:00', count: 10 }, capacity: 24, fee: 60, member: 50, presenterFee: 400 },
  { key: 'rocks', title: 'Reading the Rocks: Geology Field Notes', kind: 'course', category: 'Science', presenter: 'marsh', venue: 'library',
    description: 'Once a month: how to read the story in a road cut or a creek bed, with rock samples to handle.',
    when: { week: 0, weekday: 3, start: '14:00', end: '15:30', monthly: { monthOffset: 1, ordinal: 3 }, count: 3 }, capacity: 30, fee: 45, presenterFee: 150 },
  { key: 'poetry', title: 'Poetry Circle', kind: 'course', category: 'Arts', presenter: 'pierce', venue: 'library',
    description: 'Every other week we read a few poems aloud and talk about them. Bring a favorite to share if you like.',
    when: { week: 0, weekday: 5, start: '10:00', end: '11:30', count: 6, everyNWeeks: 2 }, capacity: 18, fee: 40, presenterFee: 240 },
  { key: 'documents', title: 'Founding Documents Up Close', kind: 'lecture', category: 'History', presenter: 'reyes', venue: 'library',
    description: 'A close reading of the documents that shaped the nation, and the arguments behind each line.',
    when: { week: 1, weekday: 2, start: '10:00', end: '11:30' }, capacity: 80, fee: 10, door: 12, presenterFee: 75 },
  { key: 'heart', title: 'Heart Health After Sixty', kind: 'lecture', category: 'Health', presenter: 'abernathy', venue: 'library',
    description: 'What the numbers on a checkup mean, and small daily changes that make a real difference. Free of charge.',
    when: { week: 2, weekday: 4, start: '10:00', end: '11:30' }, capacity: 80, fee: 0, presenterFee: 0 },
  { key: 'ai', title: 'Artificial Intelligence in Plain English', kind: 'lecture', category: 'Technology', presenter: 'kwan', venue: 'library',
    description: 'What today\'s "AI" tools can and cannot do, how to try them safely, and how to spot made-up answers.',
    when: { week: 3, weekday: 1, start: '13:00', end: '14:30' }, capacity: 80, fee: 10, presenterFee: 50 },
  { key: 'spring-concert', title: 'Spring Strings Concert', kind: 'performance', category: 'Music', presenter: 'quartet', host: 'arts', venue: 'fellowship',
    description: 'Music of spring and renewal, with a chance to meet the musicians afterwards.',
    when: { week: 5, weekday: 0, start: '15:00', end: '16:30' }, capacity: 120, fee: 15, door: 20, presenterFee: 500 },
  { key: 'gardens', title: 'Day Trip: Botanical Garden in Bloom', kind: 'trip', category: 'Travel', presenter: 'halvorsen', host: 'travel', venue: null,
    locationNote: 'The coach leaves from the Lakeside Community Center parking lot at 9:00 AM and returns by 4:30 PM.',
    description: 'A guided tour of the spring gardens and glass houses, with lunch in the garden cafe. Wheelchairs available on site.',
    when: { week: 13, weekday: 3, start: '09:00', end: '16:30' }, capacity: 28, fee: 55, member: 50, presenterFee: 0, otherCost: 850 },
  { key: 'pottery', title: 'Hand-Built Pottery Afternoon', kind: 'workshop', category: 'Arts', presenter: 'ostrander', venue: 'arts',
    description: 'Make a small bowl or dish by hand; we fire it and you collect it two weeks later.',
    when: { week: 6, weekday: 6, start: '13:00', end: '15:30' }, capacity: 12, fee: 35, presenterFee: 75, otherCost: 60 },
  { key: 'owls', title: 'Owls of the Night Woods', kind: 'lecture', category: 'Science', presenter: 'okafor', venue: 'library',
    description: 'The owls that live near us, how to hear and identify them, and how to help them thrive.',
    when: { week: 7, weekday: 2, start: '14:00', end: '15:30' }, capacity: 60, fee: 10, door: 12, presenterFee: 50 },
  { key: 'railroad', title: 'When the Railroad Came to Town', kind: 'lecture', category: 'History', presenter: 'reyes', venue: 'community',
    description: 'How the arrival of the railroad changed local farms, shops and families, told through photographs and timetables.',
    when: { week: 8, weekday: 4, start: '13:00', end: '14:30' }, capacity: 40, fee: 10, presenterFee: 75 },
  { key: 'journaling', title: 'Travel Journaling', kind: 'workshop', category: 'Travel', presenter: 'pierce', venue: 'community',
    description: 'Keep a lively record of your trips with notes, sketches and tickets. Notebook provided.',
    when: { week: 9, weekday: 1, start: '10:00', end: '12:00' }, capacity: 16, fee: 20, presenterFee: 60 },
  { key: 'moon', title: 'The Moon Up Close', kind: 'lecture', category: 'Science', presenter: 'farrow', venue: 'library',
    description: 'Craters, seas and the footprints still up there, with telescope viewing afterwards if the sky is clear.',
    when: { week: 10, weekday: 2, start: '19:00', end: '20:30' }, capacity: 60, fee: 10, presenterFee: 50 },
  { key: 'passwords', title: 'Passwords and Online Safety', kind: 'workshop', category: 'Technology', presenter: 'kwan', venue: 'community',
    description: 'Make strong passwords you can remember, and set up a password manager on your own device.',
    when: { week: 11, weekday: 3, start: '10:00', end: '11:30' }, capacity: 14, fee: 20, presenterFee: 50, status: 'draft' },
];

// ── Building the data set ───────────────────────────────────────────────────

export interface DemoOptions {
  /** The day the demonstration is built for (default: today on this device). */
  today?: ISODate;
}

interface TermInfo {
  key: 'fall' | 'spring';
  term: Term;
  /** Monday of the first week. */
  weekStart: ISODate;
  specs: OfferingSpec[];
}

function buildSchedule(spec: OfferingSpec, weekStart: ISODate): Schedule {
  const w = spec.when;
  const dayOffset = w.weekday === 0 ? 6 : w.weekday - 1;
  const first = addDays(weekStart, w.week * 7 + dayOffset);
  if (w.monthly) {
    const [y, m] = weekStart.split('-').map(Number);
    let month = m + w.monthly.monthOffset;
    let year = y;
    if (month > 12) { month -= 12; year += 1; }
    const firstDate = nthWeekdayOfMonth(year, month, w.weekday, w.monthly.ordinal);
    return { kind: 'monthly', firstDate, ordinal: w.monthly.ordinal, count: w.count ?? 3, until: null, skipDates: [], start: w.start, end: w.end };
  }
  if (w.count) {
    return { kind: 'weekly', firstDate: first, everyNWeeks: w.everyNWeeks ?? 1, count: w.count, until: null, skipDates: [], start: w.start, end: w.end };
  }
  return { kind: 'single', date: first, start: w.start, end: w.end };
}

/**
 * A complete, model-valid fictional school: settings, two terms (fall and
 * spring of the academic year around `today`), numbering series, offerings,
 * presenters, hosts, venues, about forty people, registrations and
 * enrollments (one full offering with a waiting list), payments, a deposit
 * batch, presenter fees and attendance for meetings already held.
 */
/** A term's catalog, begun but not finished, with a cover from the cover wizard. */
function demoCatalog(key: 'fall' | 'spring', term: Term, settings: Settings, offerings: readonly Offering[]): Catalog {
  const id = (what: string) => did(`catalog:${key}:${what}`);
  const sections = standardSections(settings, offerings).map(s => ({ ...s, id: id(`section:${s.key}`) }));
  for (const s of sections) if (s.type === 'officers') s.groups = s.groups.map((g, i) => ({ ...g, id: id(`officers:${i}`) }));
  sections.splice(1, 0, {
    id: id('section:welcome'), key: 'welcome', type: 'text', heading: 'Welcome', include: true, newPage: true, checked: null,
    body: 'Whether you want to paint, sing, argue about history or find out what your telephone can do: you are welcome here, **at any age and with any schooling**.\n\nMost classes meet once a week. Events are single evenings or afternoons. You can register on paper with the form at the end of this catalog, or on our website.\n\n*This school and everybody in this catalog are invented for a demonstration.*',
    frame: 'box', align: 'center', picture: null,
  });
  const spring = key === 'spring';
  const plan = {
    motif: 'words' as const, palette: PALETTES[spring ? 0 : 1], letters: LETTERINGS[0], picture: null, hasLogo: false, title: DEFAULT_TITLE, extra: DEFAULT_EXTRA,
    cloud: spring ? 'apple' as const : 'circle' as const, seed: 3,
  };
  const cover = proposals(plan, 'address', 0, 3)[spring ? 0 : 1].design;
  const named = (page: CoverPage, side: string): CoverPage => ({ ...page, items: page.items.map((x, i) => ({ ...x, id: id(`${side}:${i}`) })) });
  return {
    ...base(catalogIdFor(term.id), settings.createdAt.slice(0, 10)), termId: term.id, name: `${term.name} catalog`, status: 'draft', look: DEFAULT_LOOK, sections,
    cover: { front: named(cover.front, 'front'), back: cover.back && named(cover.back, 'back') }, printed: null,
  };
}

export function buildDemoData(options: DemoOptions = {}): BackupCollections {
  const today = options.today ?? localISODate();
  const [ty, tm] = today.split('-').map(Number);
  const fallYear = tm >= 7 ? ty : ty - 1;
  const springYear = fallYear + 1;
  const setupDay = `${fallYear}-06-01`;

  // Terms
  const fallStart = onOrAfter(`${fallYear}-09-08`, 1); // the Monday after Labor Day week
  const springStart = onOrAfter(`${springYear}-01-22`, 1); // after the January holiday weekend
  const termStatus = (opens: ISODate, end: ISODate): Term['status'] => (today > end ? 'closed' : today >= opens ? 'open' : 'planning');
  const mkTerm = (key: 'fall' | 'spring', name: string, code: string, sequence: number, start: ISODate, weeks: number, opens: ISODate): Term => {
    const end = addDays(start, weeks * 7 - 3);
    return {
      ...base(did(`term:${key}`), setupDay), name, code, sequence, startDate: start, endDate: end,
      registrationOpens: opens, registrationCloses: addDays(start, -4), status: termStatus(opens, end),
    };
  };
  const fall = mkTerm('fall', `Fall ${fallYear}`, `F${String(fallYear).slice(2)}`, 1, fallStart, 14, `${fallYear}-07-01`);
  const spring = mkTerm('spring', `Spring ${springYear}`, `S${String(springYear).slice(2)}`, 2, springStart, 16, `${fallYear}-12-01`);
  const terms: TermInfo[] = [
    { key: 'fall', term: fall, weekStart: fallStart, specs: FALL },
    { key: 'spring', term: spring, weekStart: springStart, specs: SPRING },
  ];

  // Numbering: one-off events 100–135 and repeating courses 150–160 in term 1; 200–235 and 250–260 in term 2.
  const eventSeries: NumberingSeries = {
    ...base(did('series:events'), setupDay), name: 'One-time events', pattern: '{term.seq}{n:00}', start: 0, end: 35,
    kinds: ['lecture', 'workshop', 'performance', 'trip'], perTerm: true, active: true,
  };
  const courseSeries: NumberingSeries = {
    ...base(did('series:courses'), setupDay), name: 'Repeating courses', pattern: '{term.seq}{n:00}', start: 50, end: 60,
    kinds: ['course'], perTerm: true, active: true,
  };

  const presenters: Presenter[] = PRESENTERS.map((p, i) => ({
    ...base(did(`presenter:${p.key}`), setupDay), name: p.name, sortName: p.sortName, bio: p.bio,
    email: `${p.key}.presenter@example.org`, phone: `(555) 555-01${String(60 + i).padStart(2, '0')}`,
    city: 'Lakeside', state: 'OH', defaultFeeCents: dollars(p.fee), taxFormOnFile: p.taxForm, active: true, custom: {},
  }));
  const hosts: Host[] = HOSTS.map((h, i) => ({
    ...base(did(`host:${h.key}`), setupDay), name: h.name, kind: h.kind, contactName: h.contactName,
    email: `${h.key}.host@example.org`, phone: `(555) 555-01${String(80 + i).padStart(2, '0')}`, active: true,
  }));
  const venues: Venue[] = VENUES.map(v => ({
    ...base(did(`venue:${v.key}`), setupDay), name: v.name, ...(v.room ? { room: v.room } : {}), street: v.street,
    city: 'Lakeside', state: 'OH', zip: '44101', capacity: v.capacity, accessibilityNotes: v.access, ...(v.directions ? { directions: v.directions } : {}), active: true,
  }));

  // Offerings, numbered in date order within each series.
  const offerings: Offering[] = [];
  const offeringTerm = new Map<ID, TermInfo>();
  for (const t of terms) {
    const built = t.specs.map(spec => ({ spec, schedule: buildSchedule(spec, t.weekStart) }));
    const firstDate = (s: Schedule) => sessionDates(s)[0] ?? '';
    const ordered = [...built].sort((a, b) => (firstDate(a.schedule) < firstDate(b.schedule) ? -1 : firstDate(a.schedule) > firstDate(b.schedule) ? 1 : a.spec.key < b.spec.key ? -1 : 1));
    let nextEvent = eventSeries.start;
    let nextCourse = courseSeries.start;
    for (const { spec, schedule } of ordered) {
      const isCourse = spec.kind === 'course';
      const n = isCourse ? nextCourse++ : nextEvent++;
      const number = formatNumber(isCourse ? courseSeries : eventSeries, t.term, n);
      const o: Offering = {
        ...base(did(`offering:${t.key}:${spec.key}`), setupDay),
        termId: t.term.id, number, title: spec.title, description: spec.description, kind: spec.kind, category: spec.category,
        status: spec.status ?? 'published', presenterIds: spec.presenter ? [did(`presenter:${spec.presenter}`)] : [],
        hostId: spec.host ? did(`host:${spec.host}`) : null, venueId: spec.venue ? did(`venue:${spec.venue}`) : null,
        ...(spec.locationNote ? { locationNote: spec.locationNote } : {}),
        schedule, capacity: spec.capacity, feeCents: dollars(spec.fee),
        memberFeeCents: spec.member === undefined ? null : dollars(spec.member),
        doorPriceCents: spec.door === undefined ? null : dollars(spec.door),
        presenterFeeCents: dollars(spec.presenterFee), otherCostCents: dollars(spec.otherCost ?? 0),
        catalogOrder: offerings.length + 1, ...(spec.featured ? { featured: true } : {}), custom: {},
      };
      offerings.push(o);
      offeringTerm.set(o.id, t);
    }
  }
  const offeringByKey = (termKey: string, key: string) => offerings.find(o => o.id === did(`offering:${termKey}:${key}`))!;

  // People
  const people: Person[] = PEOPLE.map(([first, last, year, status], i) => {
    const [city, zip] = CITIES[i % CITIES.length];
    const id = did(`person:${i}`);
    const emailUser = i === 36 ? 'patmorgan.reads' : `${first}.${last}`.toLowerCase();
    const p: Person = {
      ...base(id, setupDay), firstName: first, lastName: last, studentNumber: `S${String(i + 1).padStart(4, '0')}`,
      email: `${emailUser}@example.org`, phone: `(555) 555-01${String(i + 10).padStart(2, '0')}`,
      ...(i % 3 === 1 ? { cellPhone: `(555) 555-01${String(i + 55).padStart(2, '0')}` } : {}),
      building: DEMO_BUILDINGS[i % DEMO_BUILDINGS.length], unit: String(100 * (1 + Math.floor(i / 16)) + 1 + Math.floor((i % 16) / 4)),
      street: `${100 + i * 7} ${STREETS[i % STREETS.length]}`, city, state: 'OH', zip,
      birthDate: `${year}-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`,
      memberStatus: status, memberSince: status === 'member' || status === 'honorary' ? `${2015 + (i % 9)}-09-01` : null,
      contactPrefs: { email: i % 5 !== 0, sms: i % 3 === 0, mail: i % 4 === 0 },
      howHeard: ['A friend', 'Library flyer', 'Newspaper', 'Website'][i % 4],
      mergedIntoId: null, custom: {},
    };
    if (i % 9 === 4) p.emergencyContactName = `${['Sam', 'Lee', 'Chris', 'Jordan', 'Robin'][i % 5]} ${last}`;
    if (i % 9 === 4) p.emergencyContactPhone = `(555) 555-01${String(50 + Math.floor(i / 9)).padStart(2, '0')}`;
    if (i === 30 || i === 36) {
      p.notes = 'Not the same person as the other Patricia Morgan: different address, email and phone. Schola keeps them apart.';
    }
    if (i === 11) p.accessibilityNeeds = 'Uses a walker; prefers a seat near the door.';
    return p;
  });
  const isMember = (p: Person) => p.memberStatus === 'member' || p.memberStatus === 'honorary';

  // Registrations, enrollments and payments
  const registrations: Registration[] = [];
  const enrollments: Enrollment[] = [];
  const payments: Payment[] = [];
  const enrolledCount = new Map<ID, number>();
  const waitCount = new Map<ID, number>();
  const rand = prng(20261220);
  const sources: RegistrationSource[] = ['online', 'paper', 'phone', 'staff'];
  let checkNo = 2101;

  for (const t of terms) {
    // In the fixed order of the lists above (not by date), so the choices are the same every year.
    const termOfferings = t.specs.map(spec => offeringByKey(t.key, spec.key)).filter(o => o.status === 'published');
    const opens = t.term.registrationOpens!;
    const full = t.key === 'fall' ? offeringByKey('fall', 'watercolor') : null;
    people.forEach((person, i) => {
      // Who signs up for what is fixed, whatever `today` is.
      const picks = new Set<ID>();
      if (full && i < 15) picks.add(full.id);
      const howMany = t.key === 'fall' ? 2 + Math.floor(rand() * 3) : Math.floor(rand() * 3);
      for (let k = 0; k < howMany; k++) {
        const o = termOfferings[Math.floor(rand() * termOfferings.length)];
        if (o.id !== full?.id) picks.add(o.id);
      }
      if (!picks.size) return;
      const offset = full && i < 15 ? i : (i * 7) % 60;
      const submittedOn = addDays(opens, offset);
      if (submittedOn > today) return; // not registered yet on the demonstration day

      const regId = did(`registration:${t.key}:${i}`);
      const source = sources[i % sources.length];
      const waits = submittedOn > addDays(today, -12);
      let total = 0;
      for (const oid of picks) {
        const o = offerings.find(x => x.id === oid)!;
        const price = isMember(person) && o.memberFeeCents !== null ? o.memberFeeCents : o.feeCents;
        const taken = enrolledCount.get(oid) ?? 0;
        const isFull = o.capacity !== null && taken >= o.capacity;
        const position = isFull ? (waitCount.get(oid) ?? 0) + 1 : null;
        if (isFull) waitCount.set(oid, position!);
        else { enrolledCount.set(oid, taken + 1); total += price; }
        enrollments.push({
          ...base(did(`enrollment:${t.key}:${i}:${oid}`), submittedOn), registrationId: regId, personId: person.id, offeringId: oid,
          priceCents: price, status: isFull ? 'waitlisted' : 'enrolled', waitlistPosition: position, custom: {},
        });
      }
      const at = stamp(submittedOn, 14 + (i % 5));
      registrations.push({
        ...base(regId, submittedOn), createdAt: at, updatedAt: at, personId: person.id, termId: t.term.id, source, status: 'confirmed',
        confirmationCode: codeFrom(regId), submittedAt: at, enteredByUserId: null, totalCents: total,
        // The latest ones still wait on the Confirmations screen.
        confirmation: {
          emailedAt: !waits && person.email && person.contactPrefs.email ? at : null, textedAt: null,
          mailedAt: !waits && (source !== 'online' || !person.email || !person.contactPrefs.email) ? at : null, printedAt: null,
        },
        custom: {},
      });
      // Most people paid when they registered; a few still owe (to show balances).
      if (total > 0 && i % 13 !== 5) {
        const method: PaymentMethod = source === 'paper' ? 'check' : source === 'staff' ? 'cash' : 'card';
        const receivedOn = source === 'paper' ? (addDays(submittedOn, 2) <= today ? addDays(submittedOn, 2) : submittedOn) : submittedOn;
        payments.push({
          ...base(did(`payment:${t.key}:${i}`), receivedOn), personId: person.id, registrationId: regId,
          offeringId: picks.size === 1 ? [...picks][0] : null, termId: t.term.id, kind: 'registration', method,
          amountCents: total, receivedOn, batchId: null, recordedByUserId: null,
          ...(method === 'check' ? { checkNumber: String(checkNo++) } : {}),
          ...(method === 'card' ? { reference: `DEMO-${codeFrom(regId).replace('-', '')}` } : {}),
        });
      }
    });
  }

  // Meetings already held: attendance and walk-ins (one-off events, and the first four meetings of each course).
  const sessions: SessionLog[] = [];
  const attendance: Attendance[] = [];
  for (const o of offerings) {
    if (o.status !== 'published') continue;
    const t = offeringTerm.get(o.id)!;
    const dates = sessionDates(o.schedule).filter(d => d < today).slice(0, 4);
    dates.forEach((date, meeting) => {
      const walkIns = Math.floor(unit(`walk-ins:${o.id}:${meeting}`) * (o.doorPriceCents ? 6 : 3));
      sessions.push({
        ...base(did(`session:${t.key}:${o.id}:${meeting}`), date), offeringId: o.id, date, held: true, walkInCount: walkIns,
        ...(meeting === 0 && o.kind === 'course' ? { notes: 'First meeting: name tags handed out.' } : {}),
        recordedByUserId: null,
      });
      for (const e of enrollments) {
        if (e.offeringId !== o.id || e.status !== 'enrolled') continue;
        const reg = registrations.find(r => r.id === e.registrationId)!;
        if (reg.submittedAt.slice(0, 10) > date) continue;
        attendance.push({
          ...base(did(`attendance:${o.id}:${meeting}:${e.personId}`), date), offeringId: o.id, date, personId: e.personId,
          present: unit(`present:${o.id}:${meeting}:${e.personId}`) > 0.12,
        });
      }
      if (walkIns > 0 && o.doorPriceCents) {
        payments.push({
          ...base(did(`payment:door:${o.id}:${meeting}`), date), personId: null, registrationId: null, offeringId: o.id,
          termId: o.termId, kind: 'door', method: 'cash', amountCents: walkIns * o.doorPriceCents, receivedOn: date,
          batchId: null, recordedByUserId: null, notes: `${walkIns} walk-in${walkIns === 1 ? '' : 's'} paid at the door.`,
        });
      }
    });
  }

  // One deposit batch: the fall checks and cash received up to the registration deadline.
  const batches: DepositBatch[] = [];
  const batchDay = fall.registrationCloses! < today ? fall.registrationCloses! : today;
  const inBatch = payments.filter(p => p.termId === fall.id && (p.method === 'check' || p.method === 'cash') && p.receivedOn <= batchDay);
  if (inBatch.length) {
    const batchId = did('batch:fall:1');
    const depositedOn = addDays(batchDay, 1) <= today ? addDays(batchDay, 1) : null;
    batches.push({
      ...base(batchId, batchDay), label: `Deposit ${formatShortDate(batchDay)}`, preparedByName: 'Treasurer (demonstration)',
      preparedAt: stamp(batchDay, 18), depositedOn, notes: 'Checks and cash from mailed-in and office registrations.',
    });
    for (const p of inBatch) p.batchId = batchId;
  }

  // Expenses: presenter fees once an offering has finished, trip coaches, and catalog printing.
  const expenses: Expense[] = [{
    ...base(did('expense:printing:fall'), `${fallYear}-06-20`), offeringId: null, termId: fall.id, presenterId: null,
    kind: 'printing', payee: 'Print shop (demonstration)', amountCents: dollars(412.5), paidOn: `${fallYear}-06-20`,
    checkNumber: '5001', notes: 'Fall catalog, 600 copies.',
  }];
  let expenseCheck = 5002;
  for (const o of offerings) {
    const dates = sessionDates(o.schedule);
    const last = dates[dates.length - 1];
    if (o.status !== 'published' || !last || last >= today) continue;
    const paidOn = addDays(last, 3) <= today ? addDays(last, 3) : today;
    const presenter = presenters.find(p => p.id === o.presenterIds[0]);
    if (o.presenterFeeCents > 0 && presenter) {
      expenses.push({
        ...base(did(`expense:fee:${o.id}`), paidOn), offeringId: o.id, termId: o.termId, presenterId: presenter.id,
        kind: 'presenter-fee', payee: presenter.name, amountCents: o.presenterFeeCents, paidOn, checkNumber: String(expenseCheck++),
      });
    }
    if (o.kind === 'trip' && o.otherCostCents > 0) {
      expenses.push({
        ...base(did(`expense:coach:${o.id}`), paidOn), offeringId: o.id, termId: o.termId, presenterId: null,
        kind: 'other', payee: 'Motor coach company (demonstration)', amountCents: o.otherCostCents, paidOn, checkNumber: String(expenseCheck++),
        notes: 'Coach rental for the day trip.',
      });
    }
  }

  // One weekly email already handed off.
  const messages: Message[] = [];
  const emailDay = addDays(fallStart, 13);
  if (emailDay <= today) {
    const weekEnd = addDays(emailDay, 7);
    messages.push({
      ...base(did('message:weekly:fall:2'), emailDay), channel: 'email', purpose: 'weekly', subject: 'This week at Keese School',
      recipientCount: people.filter(p => p.email && p.contactPrefs.email).length, termId: fall.id,
      offeringIds: offerings.filter(o => o.termId === fall.id && sessionDates(o.schedule, { from: emailDay, to: weekEnd }).length).map(o => o.id),
      status: 'handed-off', sentAt: stamp(emailDay, 22), sentByUserId: null,
    });
  }

  const council = councilDemo({ today, setupDay, fallYear, spring, presenters, did, base, offering: offeringByKey });

  const current = today <= fall.endDate! ? fall : spring;
  const settings: Settings = {
    ...base(SETTINGS_ID, setupDay),
    schemaVersion: 2,
    org: {
      name: DEMO_ORG_NAME, shortName: 'Keese School', tagline: 'Lifelong learning for curious adults',
      street: '100 Example Avenue', city: 'Lakeside', state: 'OH', zip: '44101', phone: '(555) 555-0100',
      email: 'office@example.org', website: 'https://example.org', checksPayableTo: 'Keese School',
      mailRegistrationsTo: 'Keese School Registrar, 100 Example Avenue, Lakeside, OH 44101',
    },
    termSystem: 'semesters-2',
    currentTermId: current.id,
    offeringKinds: DEFAULT_OFFERING_KINDS.map(k => ({ ...k })),
    categories: [...DEMO_CATEGORIES],
    customFields: [],
    policies: [
      { id: did('policy:refunds'), title: 'Refunds', order: 1, includeInCatalog: true,
        body: 'If you cancel at least one week before the first meeting, we refund your fee in full. After that, we refund it if your place can be filled from the waiting list.' },
      { id: did('policy:weather'), title: 'Bad weather', order: 2, includeInCatalog: true,
        body: 'When the local schools close for snow, our morning meetings are cancelled too. We call or email everyone registered.' },
    ],
    registration: {
      deadlineMode: 'term', daysBeforeFirstSession: 3, allowLateRegistration: true, lateFeeCents: dollars(10),
      waitlistEnabled: true, walkInsAllowed: true, publicFormEnabled: true, requireBirthDate: false, requireAddress: false,
    },
    membership: { enabled: true, feeCents: dollars(40), label: 'Annual membership' },
    communications: { weeklyEmailDay: 0, weeklyEmailTime: '17:00', weeklyEmailEnabled: true, fromName: 'Keese School', replyTo: 'office@example.org' },
    timezone: 'America/New_York',
    currency: 'USD',
    weekStartsOn: 0,
    setupMode: 'wizard',
    setupCompletedAt: stamp(setupDay),
    ...council.settings,
  };

  return {
    settings: [settings],
    users: [],
    terms: [fall, spring],
    series: [eventSeries, courseSeries],
    presenters,
    hosts,
    venues,
    attachments: [],
    offerings,
    people,
    registrations,
    enrollments,
    batches,
    payments,
    expenses,
    sessions,
    attendance,
    bookings: council.bookings,
    documents: council.documents,
    awards: council.awards,
    videos: council.videos,
    catalogs: ([['fall', fall], ['spring', spring]] as const).map(([key, term]) => demoCatalog(key, term, settings, offerings.filter(o => o.termId === term.id))),
    savedReports: [{
      ...base(did('report:council'), setupDay),
      name: 'Council meeting: places and money',
      description: 'An example of a report that was put together with “Build a report” and shared with everybody who sees reports.',
      parts: [
        { ...EMPTY, title: 'Places taken in each category', subject: 'places', layout: 'totals', groups: [{ field: 'offering.category' }], measures: [{ op: 'count' }],
          terms: { mode: 'current' }, filters: [{ field: 'place.status', op: 'is', values: ['enrolled'] }], sort: { by: 'm0', dir: 'desc' }, chart: 'bar' },
        { ...EMPTY, title: 'Money received', subject: 'payments', layout: 'totals', groups: [{ field: 'payment.kind' }], measures: [{ op: 'sum', field: 'payment.amountCents', label: 'Received' }],
          terms: { mode: 'current' } },
      ],
      ownerUserId: null, ownerName: 'Information manager', shared: true,
    }],
    messages,
    audit: [] as AuditEntry[],
  };
}

let demoIdCache: Set<ID> | null = null;

/** True when the id belongs to a record of the built-in demonstration data (for the "Demo" badge). */
export function isDemoRecordId(id: ID): boolean {
  if (!demoIdCache) {
    // Ids do not depend on the date; a far-future day includes every record the data set can hold.
    const all = buildDemoData({ today: '2999-06-30' });
    demoIdCache = new Set(Object.values(all).flatMap(rows => (rows as { id: ID }[]).filter(r => r.id !== SETTINGS_ID).map(r => r.id)));
  }
  return demoIdCache.has(id);
}

function mergeKinds(existing: readonly OfferingKind[], wanted: readonly OfferingKind[]): OfferingKind[] {
  const out = existing.map(k => ({ ...k }));
  for (const k of wanted) if (!out.some(x => x.key === k.key)) out.push({ ...k });
  return out;
}

function mergeCategories(existing: readonly string[], wanted: readonly string[]): string[] {
  const out = [...existing];
  const lower = new Set(existing.map(c => c.trim().toLowerCase()));
  for (const c of wanted) if (!lower.has(c.toLowerCase())) { out.push(c); lower.add(c.toLowerCase()); }
  return out;
}

function renamed<T>(data: T, school: { name: string; shortName: string }): T {
  const inJson = (text: string) => JSON.stringify(text).slice(1, -1);
  return JSON.parse(JSON.stringify(data).split(inJson(DEMO_ORG_NAME)).join(inJson(school.name)).split('Keese School').join(inJson(school.shortName))) as T;
}

/** Loads the demonstration data into a store that has no offerings or people yet. */
export async function loadDemoData(
  store: DataStore,
  opts: { today?: ISODate; user?: SignedInUser | null; /** Another name for the made-up school. */ school?: { name: string; shortName: string } } = {},
): Promise<void> {
  const [offeringCount, peopleCount] = await Promise.all([
    store.collection('offerings').count(), store.collection('people').count(),
  ]);
  if (offeringCount > 0 || peopleCount > 0) {
    throw new DomainError('demo-needs-empty',
      'The demonstration data can only be added to a school with no offerings and no people yet, so that it never mixes with real records. Nothing was changed.');
  }
  const data = opts.school ? renamed(buildDemoData({ today: opts.today }), opts.school) : buildDemoData({ today: opts.today });
  const demoSettings = data.settings![0];
  const work = async (tx: DataStore) => {
    const existing = await tx.collection('settings').get(SETTINGS_ID);
    if (existing) {
      await tx.collection('settings').update(SETTINGS_ID, {
        currentTermId: demoSettings.currentTermId,
        offeringKinds: mergeKinds(existing.offeringKinds, demoSettings.offeringKinds),
        categories: mergeCategories(existing.categories, demoSettings.categories),
        // The school's own website, officers, funds and awards program stay as they are.
        ...(existing.home ? {} : { home: demoSettings.home }),
        ...(existing.directory ? {} : { directory: demoSettings.directory }),
        ...(existing.sitePages?.length ? {} : { sitePages: demoSettings.sitePages?.map(p => (p.slug === HOME_SLUG && existing.org.name.trim() ? { ...p, title: `Welcome to ${existing.org.shortName?.trim() || existing.org.name.trim()}` } : p)) }),
        ...(existing.positions?.length ? {} : { positions: demoSettings.positions }),
        ...(existing.finance ? {} : { finance: demoSettings.finance }),
        ...(existing.awardsProgram ? {} : { awardsProgram: demoSettings.awardsProgram }),
      }, { expectedVersion: existing.version });
    } else {
      await tx.collection('settings').putMany([demoSettings]);
    }
    for (const [name, rows] of Object.entries(data) as [keyof BackupCollections, { id: ID }[]][]) {
      if (name === 'settings' || !rows.length) continue;
      await tx.collection(name).putMany(rows as never);
    }
  };
  if (store.transaction) await store.transaction(work);
  else await work(store);
  const count = (name: keyof BackupCollections) => data[name]?.length ?? 0;
  await recordAudit(store, opts.user ?? null, {
    action: 'import',
    summary: `Loaded the demonstration data (fictional): ${count('offerings')} offerings, ${count('people')} people, ` +
      `${count('registrations')} registrations, ${count('payments')} payments.`,
  });
}
