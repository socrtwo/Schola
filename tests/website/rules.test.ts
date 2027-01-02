import { describe, expect, it } from 'vitest';
import { isPictureFile, placeFor } from '../../src/core/manyPictures';
import { formatDateList, shortSchedule } from '../../src/core/schedule';
import { usedPictures } from '../../src/core/usedPictures';
import { sceneFor } from '../../src/pages/public/Illustration';

describe('dates in few words', () => {
  it('names a month and a year only where they change', () => {
    expect(formatDateList(['2027-02-04', '2027-02-11', '2027-03-04'])).toBe('Feb 4, 11; Mar 4, 2027');
    expect(formatDateList(['2026-12-28', '2027-01-04'])).toBe('Dec 28, 2026; Jan 4, 2027');
    expect(formatDateList(['2027-02-04'])).toBe('Feb 4, 2027');
  });
  it('gives the weekday once when all dates share it', () => {
    expect(shortSchedule({ kind: 'dates', dates: ['2027-02-04', '2027-02-11'], start: '13:00', end: '15:00' })).toBe('2 Thursdays, 1:00 PM–3:00 PM: Feb 4, 11, 2027');
  });
});

describe('which offering a picture file belongs to', () => {
  const list = [{ id: 'a', number: '201', title: 'Harps' }, { id: 'b', number: '2010', title: 'Maps' }, { id: 'c', number: 'ART-5', title: 'Drawing' }];
  it('goes by the number in the name, as a whole word', () => {
    expect(placeFor('201.jpg', list)).toEqual({ offeringId: 'a' });
    expect(placeFor('pictures/No. 201 a harp.PNG', list)).toEqual({ offeringId: 'a' });
    expect(placeFor('201-harps.jpeg', list)).toEqual({ offeringId: 'a' });
    expect(placeFor('2010.jpg', list)).toEqual({ offeringId: 'b' });
    expect(placeFor('art-5.jpg', list)).toEqual({ offeringId: 'c' });
    expect(placeFor('IMG_12010.jpg', list)).toBeNull();
  });
  it('by the whole title, or to the website for the cover; never by a guess', () => {
    expect(placeFor('Drawing.jpg', list)).toEqual({ offeringId: 'c' });
    expect(placeFor('cover.jpg', list)).toBe('website');
    expect(placeFor('201.jpg', [...list, { id: 'd', number: '201', title: 'Another' }])).toBeNull();
    expect(placeFor('201 and 2010.jpg', list)).toBeNull();
  });
  it('takes pictures out of a ZIP file and leaves out the rest', () => {
    expect(['201.jpg', 'a/202.PNG', '__MACOSX/._201.jpg', 'a/._202.png', '.DS_Store', 'notes.txt'].filter(isPictureFile)).toEqual(['201.jpg', 'a/202.PNG']);
  });
});

describe('the drawing for an offering without a picture', () => {
  const o = (title: string, category = '', kind = 'lecture') => sceneFor({ title, category, kind });
  it('follows the title, then the subject, then the kind', () => {
    expect(o('An Evening of Violin Duets')).toBe('violin');
    expect(o('Spring Warblers and Other Birds', 'Music')).toBe('bird');
    expect(o('Untitled', '', 'performance')).toBe('stage');
    expect(o('Untitled')).toBe('ideas');
  });
});

describe('pictures in use', () => {
  it('counts the large picture of the website', () => {
    const used = usedPictures({ offerings: [], presenters: [], catalogs: [], home: { pictureAttachmentId: 'f1' } });
    expect(JSON.stringify(used)).toContain('First page of the website');
  });
});
