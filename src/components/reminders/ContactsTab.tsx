import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { Download, Trash2, Upload, UserPlus, Users } from 'lucide-react';
import { DomainError } from '../../domain/errors';
import { formatPhone } from '../../domain/text';
import type { Contact } from '../../domain/types';
import { downloadCSV } from '../../io/csv';
import { contactsCsv } from '../../io/exports';
import { importContactsCsv } from '../../io/importers';
import { tryMutate, useDb } from '../../store/hooks';
import { addContact, clearContacts, deleteContact } from '../../store/misc';
import { ConfirmDialog, EmptyState, Modal, Notice, TextField, useSave, useToast } from '../../ui';

type Field = 'name' | 'email' | 'phone';
interface Preview { fileName: string; text: string; rows: number; added: number; skipped: number }

const contactLabel = (c: Contact): string => c.name || c.email || formatPhone(c.phone) || 'this contact';

async function readText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'));
    reader.readAsText(file);
  });
}

/** Walk-ins who are not in the directory but want reminders: add, import, export, delete. */
export function ContactsTab() {
  const db = useDb();
  const save = useSave();
  const toast = useToast();
  const fileId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const countRef = useRef<HTMLParagraphElement>(null);

  const [values, setValues] = useState({ name: '', email: '', phone: '', notes: '' });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [toDelete, setToDelete] = useState<Contact | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const [downloadProblem, setDownloadProblem] = useState(false);

  // After a refused "Add", put the cursor in the box with the problem (or the first box).
  useEffect(() => {
    if (attempt === 0) return;
    const target = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
      ?? formRef.current?.querySelector<HTMLElement>('input');
    target?.focus();
  }, [attempt]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = [...db.contacts].sort((a, b) =>
      (a.name || a.email).localeCompare(b.name || b.email, undefined, { sensitivity: 'base' }));
    if (!q) return list;
    const digits = q.replace(/\D/g, '');
    return list.filter(c =>
      [c.name, c.email, c.phone, c.notes ?? ''].some(v => v.toLowerCase().includes(q))
      || (digits.length >= 3 && c.phone.replace(/\D/g, '').includes(digits)));
  }, [db.contacts, query]);

  const set = (field: keyof typeof values) => (e: { target: { value: string } }) => {
    const value = e.target.value;
    setValues(v => ({ ...v, [field]: value }));
  };

  const add = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const out = tryMutate(draft => addContact(draft, values));
    if (out.ok) {
      setErrors({});
      setValues({ name: '', email: '', phone: '', notes: '' });
      toast.success(`Added ${contactLabel(out.value)} to the contact list.`);
      formRef.current?.querySelector<HTMLElement>('input')?.focus();
      return;
    }
    const code = out.cause instanceof DomainError ? out.cause.code : '';
    if (code === 'bad-email') setErrors({ email: out.error });
    else if (code === 'contact-empty') setErrors({ name: out.error });
    else {
      setErrors({});
      setFormError(out.error);
    }
    setAttempt(n => n + 1);
  };

  const chooseFile = async (file: File | undefined) => {
    setFileProblem(null);
    if (!file) return;
    try {
      const text = await readText(file);
      // Try the import on a copy of the data: nothing is changed until the person agrees.
      const result = importContactsCsv(structuredClone(db), text);
      setPreview({ fileName: file.name, text, ...result });
    } catch (err) {
      setFileProblem(`“${file.name}” could not be read${err instanceof Error && err.message ? `: ${err.message}` : '.'} Nothing was imported.`);
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const applyImport = () => {
    if (!preview) return;
    const out = save(
      draft => importContactsCsv(draft, preview.text),
      r => `Added ${r.added} ${r.added === 1 ? 'contact' : 'contacts'} from “${preview.fileName}”${r.skipped ? `; ${r.skipped} skipped` : ''}.`,
    );
    if (out.ok) setPreview(null);
  };

  const exportList = () => {
    const ok = downloadCSV('schola-reminder-contacts.csv', contactsCsv(db));
    setDownloadProblem(!ok);
    if (ok) toast.info('The contact list was downloaded as a spreadsheet file (CSV).');
  };

  const afterRemoval = () => setTimeout(() => {
    if (!document.activeElement || document.activeElement === document.body) countRef.current?.focus();
  }, 0);

  return (
    <div className="space-y-6">
      <section aria-labelledby="contacts-add" className="card space-y-4">
        <div>
          <h2 id="contacts-add" className="text-xl font-bold text-gray-900">Add a walk-in contact</h2>
          <p className="text-base text-gray-800 mt-1">
            For people who come to single sessions and pay at the door. They are not in the student directory;
            this list is only used for reminders. Fill in at least one of the first three boxes.
          </p>
        </div>
        <form ref={formRef} onSubmit={add} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <TextField label="Name" optional value={values.name} onChange={set('name')} error={errors.name} autoComplete="off" />
            <TextField
              label="Email address"
              optional
              type="email"
              inputMode="email"
              value={values.email}
              onChange={set('email')}
              error={errors.email}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
            />
            <TextField
              label="Mobile phone"
              optional
              type="tel"
              inputMode="tel"
              value={values.phone}
              onChange={set('phone')}
              error={errors.phone}
              autoComplete="off"
            />
            <TextField label="Notes" optional value={values.notes} onChange={set('notes')} autoComplete="off" />
          </div>
          {formError && <p role="alert" className="field-error items-start">{formError}</p>}
          <button type="submit" className="btn-primary">
            <UserPlus className="w-5 h-5" aria-hidden="true" />Add contact
          </button>
        </form>
      </section>

      <section aria-labelledby="contacts-file" className="card space-y-4">
        <div>
          <h2 id="contacts-file" className="text-xl font-bold text-gray-900">Bring in or save a list</h2>
          <p className="text-base text-gray-800 mt-1">
            You can bring in a spreadsheet saved as a CSV file. Its first row must name the columns:
            Name, Email and Phone (Mobile also works; Notes is optional). You will see what would be added before
            anything changes.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-0">
            <label htmlFor={fileId} className="field-label">
              <Upload className="inline w-5 h-5 mr-1.5 -mt-1" aria-hidden="true" />Import contacts from a CSV file
            </label>
            <input
              ref={fileRef}
              id={fileId}
              type="file"
              accept=".csv,text/csv"
              onChange={e => { void chooseFile(e.target.files?.[0]); }}
              className="block w-full text-base text-gray-900 rounded-lg
                         file:mr-3 file:min-h-[44px] file:px-4 file:py-2 file:rounded-lg file:border file:border-solid file:border-gray-500
                         file:bg-white file:text-gray-900 file:font-semibold file:cursor-pointer hover:file:bg-gray-100"
            />
          </div>
          {db.contacts.length > 0 && (
            <>
              <button type="button" className="btn-secondary" onClick={exportList}>
                <Download className="w-5 h-5" aria-hidden="true" />Export contacts (CSV)
              </button>
              <button type="button" className="btn-secondary text-red-800" onClick={() => setConfirmClear(true)}>
                <Trash2 className="w-5 h-5" aria-hidden="true" />Clear all contacts
              </button>
            </>
          )}
        </div>
        {fileProblem && <p role="alert" className="field-error items-start">{fileProblem}</p>}
        {downloadProblem && (
          <p role="alert" className="field-error items-start">The download could not be started on this device. Nothing was changed.</p>
        )}
      </section>

      <section aria-labelledby="contacts-list" className="space-y-4">
        <h2 id="contacts-list" className="text-xl font-bold text-gray-900">Contact list</h2>
        {db.contacts.length === 0 ? (
          <EmptyState icon={<Users className="w-10 h-10" />} title="No walk-in contacts yet">
            Add people one at a time above, or import a CSV file. They can then be included when you compose a reminder.
          </EmptyState>
        ) : (
          <>
            <div className="max-w-md">
              <TextField
                label="Search contacts"
                optional
                type="search"
                help="Name, email, phone or notes."
                value={query}
                onChange={e => setQuery(e.target.value)}
                autoComplete="off"
              />
            </div>
            <p ref={countRef} tabIndex={-1} role="status" aria-live="polite" className="text-base text-gray-800 outline-none">
              Showing {shown.length} of {db.contacts.length} {db.contacts.length === 1 ? 'contact' : 'contacts'}.
            </p>
            {shown.length === 0 ? (
              <EmptyState
                title="No contacts match"
                action={<button type="button" className="btn-secondary" onClick={() => setQuery('')}>Show all contacts</button>}
              >
                Nobody on the list matches “{query.trim()}”.
              </EmptyState>
            ) : (
              <div className="card p-0 overflow-hidden">
                <div className="overflow-x-auto" role="region" aria-label="Contact list table" tabIndex={0}>
                  <table className="w-full">
                    <caption className="sr-only">Walk-in contacts for reminders</caption>
                    <thead className="bg-gray-50 border-b border-gray-200">
                      <tr>
                        <th scope="col" className="table-header">Name</th>
                        <th scope="col" className="table-header">Email</th>
                        <th scope="col" className="table-header">Phone</th>
                        <th scope="col" className="table-header">Notes</th>
                        <th scope="col" className="table-header">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {shown.map(c => (
                        <tr key={c.id}>
                          <th scope="row" className="table-cell text-left font-semibold">
                            {c.name || <span className="font-normal text-gray-700">No name</span>}
                          </th>
                          <td className="table-cell break-all">{c.email || <span className="text-gray-700">None</span>}</td>
                          <td className="table-cell whitespace-nowrap">{c.phone ? formatPhone(c.phone) : <span className="text-gray-700">None</span>}</td>
                          <td className="table-cell">{c.notes}</td>
                          <td className="table-cell">
                            <button
                              type="button"
                              className="btn-ghost text-red-800"
                              aria-label={`Delete ${contactLabel(c)}`}
                              onClick={() => setToDelete(c)}
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />Delete
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {preview && (
        <Modal
          title="Import contacts?"
          onClose={() => setPreview(null)}
          footer={
            <>
              <button type="button" className="btn-secondary" onClick={() => setPreview(null)} data-autofocus>
                {preview.added > 0 ? 'Cancel' : 'Close'}
              </button>
              {preview.added > 0 && (
                <button type="button" className="btn-primary" onClick={applyImport}>
                  Add {preview.added} {preview.added === 1 ? 'contact' : 'contacts'}
                </button>
              )}
            </>
          }
        >
          <div className="text-base text-gray-800 space-y-3">
            <p>
              “{preview.fileName}” has {preview.rows} {preview.rows === 1 ? 'row' : 'rows'} under its heading row.
              Nothing has been changed yet.
            </p>
            <ul className="list-disc pl-6 space-y-1">
              <li><strong>{preview.added}</strong> would be added to the contact list.</li>
              <li>
                <strong>{preview.skipped}</strong> would be skipped
                {preview.skipped > 0 && ' — blank rows, rows with an email address that is not valid, and people already on the list'}.
              </li>
            </ul>
            {preview.rows === 0 && (
              <Notice tone="warning">
                No rows were found. The file needs a first row naming its columns (Name, Email, Phone) and at least one row under it.
              </Notice>
            )}
            {preview.rows > 0 && preview.added === 0 && (
              <Notice tone="warning">
                There is nothing new to add. If that is a surprise, check that the first row of the file names the
                columns Name, Email and Phone.
              </Notice>
            )}
          </div>
        </Modal>
      )}

      {toDelete && (
        <ConfirmDialog
          title="Delete this contact?"
          confirmLabel="Delete contact"
          destructive
          onConfirm={() => {
            const c = toDelete;
            const out = save(draft => deleteContact(draft, c.id), `Deleted ${contactLabel(c)} from the contact list.`);
            if (out.ok) { setToDelete(null); afterRemoval(); }
          }}
          onCancel={() => setToDelete(null)}
        >
          <p>
            {contactLabel(toDelete)} will be taken off the reminder contact list. This does not touch the student
            directory.
          </p>
        </ConfirmDialog>
      )}

      {confirmClear && (
        <ConfirmDialog
          title="Clear the whole contact list?"
          confirmLabel={`Delete all ${db.contacts.length} contacts`}
          destructive
          onConfirm={() => {
            const out = save(draft => clearContacts(draft), 'The contact list was cleared.');
            if (out.ok) setConfirmClear(false);
          }}
          onCancel={() => setConfirmClear(false)}
        >
          <p>
            All {db.contacts.length} walk-in {db.contacts.length === 1 ? 'contact' : 'contacts'} will be deleted. This cannot be undone.
            To keep a copy first, cancel and press “Export contacts (CSV)”.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
