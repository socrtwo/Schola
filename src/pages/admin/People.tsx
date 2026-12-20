/**
 * People (#/admin/people, people.view). The list, one person's record
 * (?person=<id>) and the duplicate review (?view=duplicates) share this
 * address, so the browser's Back button moves between them.
 */
import { useSearchParams } from 'react-router-dom';
import { DuplicateReview } from './people/DuplicateReview';
import { PeopleList } from './people/PeopleList';
import { PersonDetail } from './people/PersonDetail';

export default function People() {
  const [params, setParams] = useSearchParams();
  const personId = params.get('person');
  const view = params.get('view');
  const openPerson = (id: string) => setParams({ person: id });
  const showList = () => setParams({});
  const showDuplicates = () => setParams({ view: 'duplicates' });

  if (personId) return <PersonDetail key={personId} personId={personId} onBack={showList} onOpenPerson={openPerson} />;
  if (view === 'duplicates') return <DuplicateReview onBack={showList} onOpenPerson={openPerson} />;
  return <PeopleList onOpenPerson={openPerson} onShowDuplicates={showDuplicates} />;
}
