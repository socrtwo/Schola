/**
 * The council's part of the demonstration data: website, bookings, records,
 * awards, recordings, room setups and funds. Everything in it is invented.
 */
import type {
  Award, Booking, BudgetLine, CouncilDocument, FinanceRules, ISODate, Offering, Presenter, Settings, Term, Video,
} from '../core/model';
import { HOME_SLUG, STARTER_POSITIONS } from '../core/site';
import { addDays, sessionDates } from '../core/schedule';

type Base = { id: string; createdAt: string; updatedAt: string; version: number };

/** Invented buildings of the community the demonstration school belongs to. */
export const DEMO_BUILDINGS = ['Birch Hall', 'Cedar Court', 'Maple House', 'Willow Cottages'];

export function councilDemo(x: {
  today: ISODate; setupDay: ISODate; fallYear: number; spring: Term; presenters: readonly Presenter[];
  did: (key: string) => string; base: (id: string, day: ISODate) => Base; offering: (term: string, key: string) => Offering;
}) {
  const { today, setupDay, fallYear, spring, did, base, offering } = x;
  const past = (day: ISODate) => day <= today;
  const springDay = (week: number, day: number) => addDays(spring.startDate!, week * 7 + day);

  // Bookings for the spring term: one of each kind the program chair meets.
  const booking = (key: string, over: Partial<Booking> & Pick<Booking, 'title' | 'presenterName' | 'status'>): Booking => ({
    ...base(did(`booking:${key}`), setupDay), termId: spring.id, kind: 'lecture', category: 'History', date: null, start: null, end: null, venueId: null, presenterId: null,
    abstract: '', bio: '', honorariumCents: 0, honorariumAuthorizedOn: null, hostId: null, bookedByUserId: null, bookedByName: 'Curriculum committee',
    decidedOn: null, offeringId: null, ...over,
  });
  const owls = offering('spring', 'owls');
  const okafor = x.presenters.find(p => p.id === owls.presenterIds[0])!;
  const bookings: Booking[] = [
    booking('owls', {
      title: owls.title, presenterName: okafor.name, presenterId: okafor.id, presenterEmail: okafor.email, category: owls.category, date: sessionDates(owls.schedule)[0],
      start: '10:00', end: '11:30', venueId: owls.venueId, abstract: owls.description, bio: okafor.bio, honorariumCents: owls.presenterFeeCents,
      honorariumAuthorizedOn: setupDay, honorariumAuthorizedBy: 'Program chair', status: 'accepted', decidedOn: setupDay, decidedBy: 'Program chair', offeringId: owls.id,
    }),
    booking('lighthouses', {
      title: 'Lighthouses of the Great Lakes', presenterName: 'Walter Finch', presenterPhone: '(555) 555-0171', date: springDay(6, 2), start: '14:00', end: '15:30', venueId: did('venue:library'),
      abstract: 'Who kept the lights burning, and why some of them still shine.', bio: 'Walter Finch has photographed more than sixty lighthouses.', honorariumCents: 5000,
      status: 'tentative', decidedOn: setupDay, decidedBy: 'Program chair', notes: 'Needs a projector. Dinner with the host at 5.',
    }),
    booking('bread', {
      title: 'Bread Around the World', kind: 'workshop', category: 'Travel', presenterName: 'Marta Lindqvist', presenterEmail: 'marta.presenter@example.org', date: springDay(8, 3), start: '10:00', end: '12:00',
      venueId: did('venue:fellowship'), honorariumCents: 7500, status: 'proposed',
    }),
    booking('jazz', { title: 'An Evening of Jazz (working title)', kind: 'performance', category: 'Music', presenterName: 'A trio, name to follow', status: 'proposed' }),
    booking('ski', { title: 'Ski Trip', kind: 'trip', category: 'Travel', presenterName: 'Victor Halvorsen', status: 'declined', decidedOn: setupDay, decidedBy: 'Program chair', decisionNote: 'Too far for a day trip.' }),
  ];

  const doc = (key: string, day: ISODate, title: string, kind: CouncilDocument['kind'], body: string, over: Partial<CouncilDocument> = {}): CouncilDocument => ({
    ...base(did(`document:${key}`), day), title, kind, date: day, body, status: 'final', ...over,
  });
  const documents: CouncilDocument[] = [
    doc('bylaws', setupDay, 'Bylaws', 'bylaws', '# Purpose\nThe school offers classes and events to adults of all ages.\n\n# Council\n- The council meets every other month.\n- Officers serve for two years.'),
    doc('catalog', setupDay, 'Catalogs of the years before', 'catalog', '', { date: null, keptAt: 'Gray filing cabinet in the school office, second drawer' }),
    doc('minutes-september', `${fallYear}-09-16`, 'Minutes of the September meeting', 'minutes', '# Present\nAll officers.\n\n# Decided\n- The minutes of July are approved.\n- The spring catalog goes to the printer in November.'),
    doc('agenda-november', `${fallYear}-11-10`, 'Agenda of the November meeting', 'agenda', '1. Minutes of September\n2. Treasurer’s report\n3. Spring program\n4. Awards campaign'),
  ].filter(d => past(d.createdAt.slice(0, 10)));

  const award = (key: string, year: number, over: Partial<Award> & Pick<Award, 'applicantName' | 'college' | 'status'>): Award => ({
    ...base(did(`award:${key}`), setupDay), year, affiliation: 'Dining services (demonstration)', amountCents: null, approvedOn: null, payouts: [], ...over,
  });
  const awards: Award[] = [
    award('nora', fallYear, {
      applicantName: 'Nora Ellery (demonstration)', college: 'Lakeside Community College', program: 'Nursing', status: 'approved', amountCents: 100000, approvedOn: `${fallYear}-05-12`,
      payouts: [{ id: did('payout:nora'), on: `${fallYear}-05-28`, amountCents: 100000, paidTo: 'Lakeside Community College', reference: 'Check 210' }],
    }),
    award('milo', fallYear + 1, { applicantName: 'Milo Hartwell (demonstration)', college: 'Lakeside Community College', program: 'Accounting', status: 'applied', statement: 'I work evenings and would like to finish my first year without a loan.' }),
    award('tessa', fallYear + 1, { applicantName: 'Tessa Quill (demonstration)', college: 'Not decided', status: 'applied' }),
  ];

  const video = (key: string, day: ISODate, title: string, presenterName: string, over: Partial<Video> = {}): Video => ({
    ...base(did(`video:${key}`), day), title, presenterName, url: `https://example.org/recordings/${key}`, recordedOn: day, offeringId: null, termId: null,
    description: 'Demonstration entry: the address does not lead to a real video.', permissionOnFile: true, published: true, ...over,
  });
  const videos: Video[] = [
    video('bridges', `${fallYear - 1}-10-14`, 'Covered Bridges of Our County', 'Dr. Helena Marsh'),
    video('letters', `${fallYear}-03-11`, 'Letters Home, 1861 to 1865', 'Prof. Gordon Reyes'),
    video('harp', `${fallYear}-04-22`, 'Harp by Candlelight', 'Riverbend Harp Duo', { permissionOnFile: false, published: false }),
  ];

  const holders: Record<string, string> = {
    President: 'June Whitlock', Dean: 'Arthur Penrose', Secretary: 'Ida Fairbanks', Treasurer: 'Leon Castle', Registrar: 'Olive Brandt', 'Information Manager': 'Hugh Merriweather',
  };
  const settings: Pick<Settings, 'home' | 'directory' | 'sitePages' | 'positions' | 'finance' | 'awardsProgram'> = {
    sitePages: [
      { id: did('page:home'), slug: HOME_SLUG, title: 'Welcome to Keese School', inMenu: false, published: true, order: 1,
        body: 'Classes, lectures, concerts and trips for adults who like to keep learning. No exams, no grades: come as you are.\n\nThis is a demonstration. The people and events are invented.' },
      { id: did('page:about'), slug: 'about', title: 'About us', inMenu: true, published: true, order: 2,
        body: '# Who we are\nA school run by volunteers. Anyone may attend.\n\n# How we are organized\nA council of officers and committees plans each term. It meets every other month.\n\n# Bylaws\nAsk the secretary for a copy.' },
    ],
    home: {
      showTerm: true,
      news: [
        { id: did('news:open'), text: `Registration for ${spring.name} is open.`, published: true, order: 1 },
        { id: did('news:demo'), text: 'This is a demonstration: search for Margaret Ashby, or for Birch Hall and unit 101.', published: true, order: 2 },
      ],
      links: [],
      footer: 'A demonstration school. Its people, places and events are invented.',
      donate: { published: true, label: 'Donate', body: 'Gifts pay for the education awards and keep the fees low.\n\nThis is a demonstration: please do not send money.' },
    },
    directory: {
      enabled: true, allowNew: true, personLabel: 'Resident', buildings: DEMO_BUILDINGS, phoneCheck: false, studentNumberPattern: 'S{n:0000}',
      instructions: '- Enter your first and last name, **or** choose your building and enter your unit\n- Press Search\n- Click the circle beside your name and press Confirm\n- Tick what you would like, then press “Show payable course details”\n\nEach person registers separately, also in a couple.',
      passes: [
        { id: did('pass:001'), number: '001', title: 'All lectures and performances', kinds: ['lecture', 'performance'] },
        { id: did('pass:002'), number: '002', title: 'All performances', kinds: ['performance'] },
        { id: did('pass:003'), number: '003', title: 'All lectures', kinds: ['lecture'] },
      ],
      classesHeading: 'Classes', classesNote: 'If a class is full you can join its waitlist. You pay only if you get a place.',
    },
    positions: STARTER_POSITIONS.map((p, i) => ({
      ...p, id: did(`position:${p.title}`), published: true, order: i + 1,
      ...(holders[p.title] ? { holder: `${holders[p.title]} (demonstration)`, email: `${p.title.toLowerCase().replace(/ /g, '.')}@example.org` } : {}),
    })),
    finance: finance(fallYear, did),
    awardsProgram: {
      name: 'Education Awards', campaignFrom: `${fallYear + 1}-02-01`, campaignTo: `${fallYear + 1}-03-31`, applicationsClose: `${fallYear + 1}-03-15`, selectionOn: `${fallYear + 1}-04-15`,
      ceremonyOn: `${fallYear + 1}-05-20`, amountCents: 100000, published: true,
      qualifications: '# Who may apply\n- People who work in our community and study, or want to\n\n# How to apply\nAsk the awards committee for a form: awards@example.org.',
    },
  };

  // What the rooms need, and whether the posters are approved.
  const setups: [string, string, NonNullable<Offering['setup']>][] = [
    ['spring', 'documents', { layout: 'rows', chairs: 60, tables: 1, equipment: ['Projector and screen', 'Microphone'], readyBy: '09:30', status: 'confirmed' }],
    ['spring', 'oils', { layout: 'classroom', chairs: 14, tables: 7, equipment: [], instructions: 'Cover the tables. Two sinks must be free.', readyBy: null, status: 'asked' }],
    ['spring', 'owls', { layout: 'rows', chairs: 50, tables: 0, equipment: ['Projector and screen', 'Sound system'], readyBy: null, status: 'planned' }],
  ];
  for (const [term, key, setup] of setups) offering(term, key).setup = setup;
  offering('spring', 'documents').poster = { status: 'approved', byName: 'Program chair', on: setupDay };
  offering('spring', 'heart').poster = { status: 'asked', byName: 'Publicity', on: setupDay };

  return { bookings, documents, awards, videos, settings };
}

function finance(year: number, did: (key: string) => string): FinanceRules {
  const line = (y: number, fund: string, direction: BudgetLine['direction'], kind: string, dollars: number): BudgetLine => (
    { id: did(`budget:${y}:${fund}:${kind}`), year: y, fund, direction, kind, amountCents: dollars * 100 });
  return {
    fiscalYearStartMonth: 1,
    funds: [
      { key: 'program', label: 'Program', openingCents: 420000, openingOn: `${year}-01-01` },
      { key: 'awards', label: 'Education awards', openingCents: 260000, openingOn: `${year}-01-01` },
      { key: 'endowment', label: 'Endowment', account: 'Endowment account', openingCents: 1500000, openingOn: `${year}-01-01` },
    ],
    donationFund: 'awards',
    accountByMethod: { card: 'Operations account', check: 'School checking account', cash: 'School checking account' },
    budget: [year, year + 1].flatMap(y => [
      line(y, 'program', 'income', 'registration', 6000), line(y, 'program', 'income', 'door', 300), line(y, 'awards', 'income', 'donation', 2500),
      line(y, 'program', 'expense', 'presenter-fee', 2400), line(y, 'program', 'expense', 'printing', 900),
    ]),
    transfers: [{ id: did('transfer:surplus'), on: `${year}-06-15`, from: 'program', to: 'awards', amountCents: 50000, note: 'Part of the surplus, decided by the council in June' }],
    thankFromCents: 2500,
    requireVoucher: false,
  };
}
