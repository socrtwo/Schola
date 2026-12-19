/**
 * Demonstration data set.
 *
 * Every person, phone number, email address, instructor and place below is
 * fictional: phones use the reserved 555 prefix and emails use the reserved
 * example.com domain. Do not add real personal information to this file.
 *
 * These are plain source rows (dollar amounts, names). store/demo.ts turns
 * them into records with stable ids and integer cents. Each payment row names
 * its payer by `studentId` and its offering by `courseId`; nothing is matched
 * by name or by words in the description at run time.
 */

import type { OfferingFormat } from '../domain/types';

export interface DemoStudent {
  id: number;
  name: string;
  email: string;
  phone: string;
  street?: string;
  city: string;
  state: string;
  zip?: string;
  dob: string;
  gender: 'F' | 'M';
  education: string;
  enrolledCourses: string[];
}

export interface DemoCourse {
  id: string;
  title: string;
  instructor: string;
  day: string;
  time: string;
  location: string;
  capacity: number;
  semester: string;
  category: string;
  fee: number;
  doorPrice: number;
  description: string;
  imageUrl?: string;
  format: OfferingFormat;
  weeks: number;
  startDate: string;
}

export interface DemoTransaction {
  date: string;
  description: string;
  category: 'Course Fee' | 'Membership' | 'Materials' | 'Donation' | 'Fee';
  amount: number;
  paymentMethod: 'Credit Card' | 'Cash' | 'Check';
  /** Demo student id of the payer. */
  studentId: number;
  payerName: string;
  courseId?: string;
}

export const demoStudents: DemoStudent[] = [
  { id: 1, name: 'Margaret Yates', email: 'myates@example.com', phone: '(555) 555-0101', city: 'Lakeside', state: 'OH', dob: '1947-03-24', gender: 'F', education: 'High School', enrolledCourses: ['WM-02', 'AR-04', 'MU-05'] },
  { id: 2, name: 'Margaret Carver', email: 'mcarver@example.com', phone: '(555) 555-0102', city: 'Lakeside', state: 'OH', dob: '1956-10-01', gender: 'F', education: "Bachelor's", enrolledCourses: ['WM-02', 'FN-07'] },
  { id: 3, name: 'Eugene Irving', email: 'eirving@example.com', phone: '(555) 555-0103', city: 'Greenville', state: 'OH', dob: '1945-12-14', gender: 'M', education: "Associate's", enrolledCourses: ['TK-06'] },
  { id: 4, name: 'Linda Mercer', email: 'lmercer@example.com', phone: '(555) 555-0104', city: 'Brookfield', state: 'OH', dob: '1951-10-09', gender: 'F', education: "Master's", enrolledCourses: ['GD-01', 'WM-02', 'AR-04'] },
  { id: 5, name: 'Ralph Lockwood', email: 'rlockwood@example.com', phone: '(555) 555-0105', city: 'Ashland', state: 'OH', dob: '1942-01-22', gender: 'M', education: 'Some College', enrolledCourses: ['WM-02', 'FN-07'] },
  { id: 6, name: 'Barbara Mercer', email: 'barbaramercer@example.com', phone: '(555) 555-0106', city: 'Cedar Falls', state: 'OH', dob: '1960-06-06', gender: 'F', education: "Associate's", enrolledCourses: ['MU-05'] },
  { id: 7, name: 'Elaine Underwood', email: 'eunderwood@example.com', phone: '(555) 555-0107', city: 'Milton', state: 'OH', dob: '1947-03-15', gender: 'F', education: "Associate's", enrolledCourses: ['HS-03', 'AR-04', 'TK-06'] },
  { id: 8, name: 'Karen Bellamy', email: 'kbellamy@example.com', phone: '(555) 555-0108', city: 'Cedar Falls', state: 'OH', dob: '1948-02-07', gender: 'F', education: 'Doctorate', enrolledCourses: ['WM-02', 'TK-06'] },
  { id: 9, name: 'Frank Underwood', email: 'funderwood@example.com', phone: '(555) 555-0109', city: 'Lakeside', state: 'OH', dob: '1948-03-08', gender: 'M', education: "Master's", enrolledCourses: ['MU-05', 'FN-07'] },
  { id: 10, name: 'Paul Hollis', email: 'phollis@example.com', phone: '(555) 555-0110', city: 'Milton', state: 'OH', dob: '1955-02-25', gender: 'M', education: 'High School', enrolledCourses: ['HS-03'] },
  { id: 11, name: 'Ralph Carver', email: 'rcarver@example.com', phone: '(555) 555-0111', city: 'Cedar Falls', state: 'OH', dob: '1959-08-17', gender: 'M', education: 'Some College', enrolledCourses: ['GD-01', 'TK-06'] },
  { id: 12, name: 'Gloria Irving', email: 'girving@example.com', phone: '(555) 555-0112', city: 'Fairview', state: 'OH', dob: '1949-07-06', gender: 'F', education: "Bachelor's", enrolledCourses: ['WM-02', 'MU-05', 'HT-08'] },
  { id: 13, name: 'Betty Underwood', email: 'bunderwood@example.com', phone: '(555) 555-0113', city: 'Milton', state: 'OH', dob: '1946-03-12', gender: 'F', education: "Master's", enrolledCourses: ['GD-01', 'MU-05'] },
  { id: 14, name: 'Walter Ashford', email: 'washford@example.com', phone: '(555) 555-0114', city: 'Brookfield', state: 'OH', dob: '1949-04-02', gender: 'M', education: 'Some College', enrolledCourses: ['GD-01', 'WM-02'] },
  { id: 15, name: 'James Rutledge', email: 'jrutledge@example.com', phone: '(555) 555-0115', city: 'Lakeside', state: 'OH', dob: '1961-08-18', gender: 'M', education: 'Some College', enrolledCourses: ['WM-02', 'FN-07'] },
  { id: 16, name: 'Betty Mercer', email: 'bettymercer@example.com', phone: '(555) 555-0116', city: 'Cedar Falls', state: 'OH', dob: '1956-08-04', gender: 'F', education: 'Some College', enrolledCourses: ['GD-01'] },
  { id: 17, name: 'Janet Hollis', email: 'jhollis@example.com', phone: '(555) 555-0117', city: 'Fairview', state: 'OH', dob: '1962-11-02', gender: 'F', education: 'Some College', enrolledCourses: ['GD-01', 'MU-05', 'TK-06'] },
  { id: 18, name: 'Helen Vernon', email: 'hvernon@example.com', phone: '(555) 555-0118', city: 'Lakeside', state: 'OH', dob: '1957-03-24', gender: 'F', education: 'Doctorate', enrolledCourses: ['WM-02', 'HT-08'] },
  { id: 19, name: 'Raymond Granger', email: 'rgranger@example.com', phone: '(555) 555-0119', city: 'Fairview', state: 'OH', dob: '1961-07-12', gender: 'M', education: "Bachelor's", enrolledCourses: ['GD-01', 'TK-06'] },
  { id: 20, name: 'Patricia Mercer', email: 'pmercer@example.com', phone: '(555) 555-0120', city: 'Greenville', state: 'OH', dob: '1943-04-07', gender: 'F', education: 'Some College', enrolledCourses: ['WM-02', 'FN-07'] },
  { id: 21, name: 'Harold Hollis', email: 'hhollis@example.com', phone: '(555) 555-0121', city: 'Cedar Falls', state: 'OH', dob: '1957-02-02', gender: 'M', education: "Bachelor's", enrolledCourses: ['GD-01', 'HT-08'] },
  { id: 22, name: 'Susan Newland', email: 'snewland@example.com', phone: '(555) 555-0122', city: 'Cedar Falls', state: 'OH', dob: '1946-07-02', gender: 'F', education: 'Some College', enrolledCourses: ['FN-07'] },
  { id: 23, name: 'Harold Jamison', email: 'hjamison@example.com', phone: '(555) 555-0123', city: 'Ashland', state: 'OH', dob: '1957-11-23', gender: 'M', education: "Bachelor's", enrolledCourses: ['AR-04'] },
  { id: 24, name: 'Janet Yates', email: 'jyates@example.com', phone: '(555) 555-0124', city: 'Fairview', state: 'OH', dob: '1950-01-02', gender: 'F', education: "Bachelor's", enrolledCourses: ['GD-01', 'HS-03'] },
  { id: 25, name: 'Susan Carver', email: 'scarver@example.com', phone: '(555) 555-0125', city: 'Ashland', state: 'OH', dob: '1947-07-04', gender: 'F', education: 'Doctorate', enrolledCourses: ['GD-01', 'MU-05'] },
  { id: 26, name: 'Joan Vernon', email: 'jvernon@example.com', phone: '(555) 555-0126', city: 'Brookfield', state: 'OH', dob: '1948-04-22', gender: 'F', education: "Master's", enrolledCourses: ['FN-07'] },
  { id: 27, name: 'Betty Ogden', email: 'bogden@example.com', phone: '(555) 555-0127', city: 'Greenville', state: 'OH', dob: '1942-01-15', gender: 'F', education: "Bachelor's", enrolledCourses: ['GD-01', 'WM-02'] },
  { id: 28, name: 'Marilyn Irving', email: 'mirving@example.com', phone: '(555) 555-0128', city: 'Brookfield', state: 'OH', dob: '1942-04-12', gender: 'F', education: "Associate's", enrolledCourses: ['MU-05', 'HT-08'] },
  { id: 29, name: 'Gloria Jamison', email: 'gjamison@example.com', phone: '(555) 555-0129', city: 'Lakeside', state: 'OH', dob: '1948-02-04', gender: 'F', education: "Master's", enrolledCourses: ['MU-05'] },
  { id: 30, name: 'Ruth Granger', email: 'ruthgranger@example.com', phone: '(555) 555-0130', city: 'Milton', state: 'OH', dob: '1955-05-28', gender: 'F', education: 'High School', enrolledCourses: ['GD-01', 'MU-05'] },
  { id: 31, name: 'Ruth Eastman', email: 'reastman@example.com', phone: '(555) 555-0131', city: 'Lakeside', state: 'OH', dob: '1954-09-23', gender: 'F', education: "Bachelor's", enrolledCourses: ['WM-02'] },
  { id: 32, name: 'Gloria Bellamy', email: 'gbellamy@example.com', phone: '(555) 555-0132', city: 'Milton', state: 'OH', dob: '1957-03-14', gender: 'F', education: 'Some College', enrolledCourses: ['GD-01', 'HS-03'] },
];

// Fictional street addresses and ZIP codes, generated deterministically from the
// student id so the printed roster and CSV export have something to show.
const STREETS = ['Alder Way', 'Birch Lane', 'Cedar Circle', 'Elm Street', 'Fern Hollow Rd',
  'Grove Terrace', 'Hawthorn Dr', 'Ivy Court', 'Juniper Ave', 'Linden Blvd', 'Magnolia Trail',
  'Oakley Ridge Rd', 'Pinehurst Loop', 'Quince Row', 'Rowan Heights Ln'];
const CITY_ZIP: Record<string, string> = {
  Lakeside: '44101', Greenville: '44102', Brookfield: '44103',
  Ashland: '44104', 'Cedar Falls': '44105', Milton: '44106', Fairview: '44107',
};

/** Street and ZIP for a demo student (deterministic, fictional). */
export function demoAddress(s: DemoStudent): { street: string; zip: string } {
  return {
    street: s.street ?? `${100 + s.id * 7} ${STREETS[s.id % STREETS.length]}`,
    zip: s.zip ?? CITY_ZIP[s.city] ?? '44100',
  };
}

export const demoCourses: DemoCourse[] = [
  {
    id: 'GD-01', title: 'Great Decisions 2025', instructor: 'Dr. A. Rowan',
    day: 'Tuesday', time: '6:00 PM – 8:00 PM', location: 'Main Campus, Arts Hall Rm 201',
    capacity: 16, semester: 'Fall 2025', category: 'Current Events', fee: 75, doorPrice: 15,
    format: 'course', weeks: 8, startDate: '2025-09-02',
    description:
      'A guided weekly discussion of eight urgent issues in U.S. foreign policy. ' +
      'Each session opens with a short briefing, then an open seminar. ' +
      'Bring your curiosity — no prior background required.',
    imageUrl: 'https://images.unsplash.com/photo-1529107386315-e1a2ed48a620?w=1200&q=70',
  },
  {
    id: 'WM-02', title: 'Writing Memoirs & Life Stories', instructor: 'Prof. B. Holly',
    day: 'Wednesday', time: '10:00 AM – 12:00 PM', location: 'Main Campus, Arts Hall Rm 105',
    capacity: 15, semester: 'Fall 2025', category: 'Writing', fee: 85, doorPrice: 15,
    format: 'workshop', weeks: 10, startDate: '2025-09-03',
    description:
      'Turn the stories you carry into pages you can share. Weekly prompts, gentle ' +
      'in-class reading, and one-on-one feedback from our instructor help you shape ' +
      'a polished memoir chapter by the end of term.',
    imageUrl: 'https://images.unsplash.com/photo-1455390582262-044cdead277a?w=1200&q=70',
  },
  {
    id: 'HS-03', title: 'Regional History & Culture', instructor: 'Dr. C. Sycamore',
    day: 'Thursday', time: '1:00 PM – 3:00 PM', location: 'Library Conference Room',
    capacity: 12, semester: 'Fall 2025', category: 'History', fee: 65, doorPrice: 12,
    format: 'lecture', weeks: 8, startDate: '2025-09-04',
    description:
      'An illustrated lecture series on the people, places, and turning points that ' +
      'shaped our region — from early settlement to the twentieth century. Short ' +
      'film clips and archival photographs accompany each talk.',
    imageUrl: 'https://images.unsplash.com/photo-1461360370896-922624d12aa1?w=1200&q=70',
  },
  {
    id: 'AR-04', title: 'Watercolor Painting for Beginners', instructor: 'Ms. D. Willow',
    day: 'Monday', time: '9:00 AM – 11:30 AM', location: 'Arts Studio A',
    capacity: 10, semester: 'Fall 2025', category: 'Arts', fee: 120, doorPrice: 25,
    format: 'workshop', weeks: 8, startDate: '2025-09-01',
    description:
      'A hands-on studio course for first-time painters. Learn brush control, simple ' +
      'color theory, and wet-on-wet techniques. All materials supplied on the first ' +
      'day; take home a finished piece each week.',
    imageUrl: 'https://images.unsplash.com/photo-1502691876148-a84978e59af8?w=1200&q=70',
  },
  {
    id: 'MU-05', title: 'Music Appreciation & History', instructor: 'Prof. E. Maple',
    day: 'Friday', time: '2:00 PM – 4:00 PM', location: 'Music Hall, Rm 3',
    capacity: 14, semester: 'Fall 2025', category: 'Music', fee: 70, doorPrice: 12,
    format: 'performance', weeks: 10, startDate: '2025-09-05',
    description:
      'A friendly tour through four centuries of Western classical music, with live ' +
      'student performances and recorded excerpts at each session. Guest ensembles ' +
      'join us twice during the term.',
    imageUrl: 'https://images.unsplash.com/photo-1465847899084-d164df4dedc6?w=1200&q=70',
  },
  {
    id: 'TK-06', title: 'Technology for Everyday Life', instructor: 'Mr. F. Pine',
    day: 'Tuesday', time: '10:00 AM – 12:00 PM', location: 'Computer Lab',
    capacity: 8, semester: 'Fall 2025', category: 'Technology', fee: 90, doorPrice: 15,
    format: 'course', weeks: 6, startDate: '2025-09-02',
    description:
      'Confidence with the devices you already own. Smartphones, tablets, email, ' +
      'video calls, and safe shopping online — at a comfortable pace, with patient ' +
      'guidance and plenty of time for questions.',
    imageUrl: 'https://images.unsplash.com/photo-1522199755839-a2bacb67c546?w=1200&q=70',
  },
  {
    id: 'FN-07', title: 'Personal Finance & Retirement', instructor: 'Ms. G. Aspen',
    day: 'Wednesday', time: '2:00 PM – 4:00 PM', location: 'Room 210',
    capacity: 12, semester: 'Fall 2025', category: 'Finance', fee: 60, doorPrice: 10,
    format: 'lecture', weeks: 6, startDate: '2025-09-03',
    description:
      'Plain-language lectures on the questions that matter most in retirement: ' +
      'Social Security timing, drawdown strategies, estate basics, and avoiding ' +
      'common scams. No product pitches — education only.',
    imageUrl: 'https://images.unsplash.com/photo-1554224155-6726b3ff858f?w=1200&q=70',
  },
  {
    id: 'HT-08', title: 'Health & Wellness: Body & Mind', instructor: 'Dr. H. Birchwood',
    day: 'Thursday', time: '9:00 AM – 10:30 AM', location: 'Wellness Center',
    capacity: 12, semester: 'Fall 2025', category: 'Health', fee: 55, doorPrice: 10,
    format: 'workshop', weeks: 8, startDate: '2025-09-04',
    description:
      'Gentle movement, balance work, and weekly conversations on sleep, nutrition, ' +
      'and stress. Suitable for all mobility levels — chairs provided and every ' +
      'exercise has a seated option.',
    imageUrl: 'https://images.unsplash.com/photo-1544367567-0f2fcb009e0b?w=1200&q=70',
  },
];

/**
 * The demonstration ledger: 30 payments totalling $2,280.00, of which
 * $1,895.00 is course fees. tests/unit/reports.test.ts pins these figures.
 */
export const demoTransactions: DemoTransaction[] = [
  { date: '2025-07-02', description: 'Course registration – Great Decisions', category: 'Course Fee', amount: 75.00, paymentMethod: 'Credit Card', studentId: 4, payerName: 'Linda Mercer', courseId: 'GD-01' },
  { date: '2025-07-03', description: 'Course registration – Writing Memoirs', category: 'Course Fee', amount: 85.00, paymentMethod: 'Cash', studentId: 2, payerName: 'Margaret Carver', courseId: 'WM-02' },
  { date: '2025-07-04', description: 'Course registration – Writing Memoirs', category: 'Course Fee', amount: 85.00, paymentMethod: 'Credit Card', studentId: 12, payerName: 'Gloria Irving', courseId: 'WM-02' },
  { date: '2025-07-05', description: 'Course registration – Watercolor Painting', category: 'Course Fee', amount: 120.00, paymentMethod: 'Cash', studentId: 23, payerName: 'Harold Jamison', courseId: 'AR-04' },
  { date: '2025-07-05', description: 'Course registration – Writing Memoirs', category: 'Course Fee', amount: 85.00, paymentMethod: 'Credit Card', studentId: 1, payerName: 'Margaret Yates', courseId: 'WM-02' },
  { date: '2025-07-08', description: 'Course registration – Music Appreciation', category: 'Course Fee', amount: 70.00, paymentMethod: 'Credit Card', studentId: 9, payerName: 'Frank Underwood', courseId: 'MU-05' },
  { date: '2025-07-08', description: 'Course registration – Regional History', category: 'Course Fee', amount: 65.00, paymentMethod: 'Check', studentId: 7, payerName: 'Elaine Underwood', courseId: 'HS-03' },
  { date: '2025-07-10', description: 'Course registration – Regional History', category: 'Course Fee', amount: 65.00, paymentMethod: 'Credit Card', studentId: 10, payerName: 'Paul Hollis', courseId: 'HS-03' },
  { date: '2025-07-10', description: 'Membership renewal – Annual', category: 'Membership', amount: 50.00, paymentMethod: 'Credit Card', studentId: 14, payerName: 'Walter Ashford' },
  { date: '2025-07-12', description: 'Course registration – Great Decisions', category: 'Course Fee', amount: 75.00, paymentMethod: 'Credit Card', studentId: 13, payerName: 'Betty Underwood', courseId: 'GD-01' },
  { date: '2025-07-12', description: 'Course registration – Tech for Life', category: 'Course Fee', amount: 90.00, paymentMethod: 'Credit Card', studentId: 3, payerName: 'Eugene Irving', courseId: 'TK-06' },
  { date: '2025-07-16', description: 'Course registration – Writing Memoirs', category: 'Course Fee', amount: 85.00, paymentMethod: 'Check', studentId: 15, payerName: 'James Rutledge', courseId: 'WM-02' },
  { date: '2025-07-17', description: 'Course registration – Personal Finance', category: 'Course Fee', amount: 60.00, paymentMethod: 'Credit Card', studentId: 22, payerName: 'Susan Newland', courseId: 'FN-07' },
  { date: '2025-07-19', description: 'Course registration – Great Decisions', category: 'Course Fee', amount: 75.00, paymentMethod: 'Credit Card', studentId: 11, payerName: 'Ralph Carver', courseId: 'GD-01' },
  { date: '2025-07-19', description: 'Course registration – Great Decisions', category: 'Course Fee', amount: 75.00, paymentMethod: 'Credit Card', studentId: 19, payerName: 'Raymond Granger', courseId: 'GD-01' },
  { date: '2025-07-19', description: 'Course registration – Great Decisions', category: 'Course Fee', amount: 75.00, paymentMethod: 'Credit Card', studentId: 14, payerName: 'Walter Ashford', courseId: 'GD-01' },
  { date: '2025-07-19', description: 'Course registration – Writing Memoirs', category: 'Course Fee', amount: 85.00, paymentMethod: 'Credit Card', studentId: 8, payerName: 'Karen Bellamy', courseId: 'WM-02' },
  { date: '2025-07-20', description: 'Course registration – Great Decisions', category: 'Course Fee', amount: 75.00, paymentMethod: 'Cash', studentId: 21, payerName: 'Harold Hollis', courseId: 'GD-01' },
  { date: '2025-07-22', description: 'Membership renewal – Annual', category: 'Membership', amount: 50.00, paymentMethod: 'Check', studentId: 29, payerName: 'Gloria Jamison' },
  { date: '2025-07-23', description: 'Course registration – Writing Memoirs', category: 'Course Fee', amount: 85.00, paymentMethod: 'Check', studentId: 18, payerName: 'Helen Vernon', courseId: 'WM-02' },
  { date: '2025-08-02', description: 'Course registration – Great Decisions', category: 'Course Fee', amount: 75.00, paymentMethod: 'Cash', studentId: 24, payerName: 'Janet Yates', courseId: 'GD-01' },
  { date: '2025-08-02', description: 'Course registration – Music Appreciation', category: 'Course Fee', amount: 70.00, paymentMethod: 'Cash', studentId: 6, payerName: 'Barbara Mercer', courseId: 'MU-05' },
  { date: '2025-08-03', description: 'Course registration – Writing Memoirs', category: 'Course Fee', amount: 85.00, paymentMethod: 'Credit Card', studentId: 5, payerName: 'Ralph Lockwood', courseId: 'WM-02' },
  { date: '2025-08-05', description: 'Donation – General Fund', category: 'Donation', amount: 200.00, paymentMethod: 'Check', studentId: 18, payerName: 'Helen Vernon' },
  { date: '2025-08-11', description: 'Course registration – Writing Memoirs', category: 'Course Fee', amount: 85.00, paymentMethod: 'Check', studentId: 20, payerName: 'Patricia Mercer', courseId: 'WM-02' },
  { date: '2025-08-12', description: 'Course registration – Great Decisions', category: 'Course Fee', amount: 75.00, paymentMethod: 'Credit Card', studentId: 17, payerName: 'Janet Hollis', courseId: 'GD-01' },
  { date: '2025-08-12', description: 'Materials fee – Watercolor', category: 'Materials', amount: 35.00, paymentMethod: 'Cash', studentId: 23, payerName: 'Harold Jamison', courseId: 'AR-04' },
  { date: '2025-08-14', description: 'Materials fee – Watercolor', category: 'Materials', amount: 35.00, paymentMethod: 'Cash', studentId: 7, payerName: 'Elaine Underwood', courseId: 'AR-04' },
  { date: '2025-08-20', description: 'Late registration fee', category: 'Fee', amount: 15.00, paymentMethod: 'Credit Card', studentId: 30, payerName: 'Ruth Granger' },
  { date: '2025-08-25', description: 'Course registration – Great Decisions', category: 'Course Fee', amount: 75.00, paymentMethod: 'Credit Card', studentId: 16, payerName: 'Betty Mercer', courseId: 'GD-01' },
];
