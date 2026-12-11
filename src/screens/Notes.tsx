import { format } from 'date-fns';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import {
  EditIcon,
  PlusCircleIcon,
  SearchIcon,
  TrashIcon,
  XIcon,
} from '../components/Icons';
import { SideMenuButton } from '../components/SideDrawer';
import {
  type NoteEntry,
  addNote,
  deleteNote,
  getNotes,
  updateNote,
} from '../db/queries';

interface NotesProps {
  onOpenNavigation: () => void;
}

const TITLE_LIMIT = 80;
const CONTENT_LIMIT = 12000;

function formatNoteDate(iso: string): string {
  return format(new Date(iso), 'd MMM yyyy');
}

export default function Notes({ onOpenNavigation }: NotesProps) {
  const [notes, setNotes] = useState<NoteEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [search, setSearch] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<NoteEntry | null>(null);
  const [viewingNote, setViewingNote] = useState<NoteEntry | null>(null);
  const [deletingNote, setDeletingNote] = useState<NoteEntry | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');

  async function loadNotes() {
    setLoading(true);
    setError('');
    try {
      setNotes(await getNotes());
    } catch (reason) {
      setError(
        'Could not load notes: ' +
          (reason instanceof Error ? reason.message : String(reason))
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    getNotes()
      .then((savedNotes) => {
        if (active) setNotes(savedNotes);
      })
      .catch((reason: unknown) => {
        if (active) {
          setError(
            'Could not load notes: ' +
              (reason instanceof Error ? reason.message : String(reason))
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const filteredNotes = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return notes;
    return notes.filter(
      (note) =>
        note.title.toLowerCase().includes(query) ||
        note.content.toLowerCase().includes(query)
    );
  }, [notes, search]);

  function startNewNote() {
    setEditingNote(null);
    setTitle('');
    setContent('');
    setError('');
    setFeedback('');
    setEditorOpen(true);
  }

  function startEditing(note: NoteEntry) {
    setViewingNote(null);
    setEditingNote(note);
    setTitle(note.title);
    setContent(note.content);
    setError('');
    setFeedback('');
    setEditorOpen(true);
  }

  function closeEditor() {
    if (busy) return;
    setEditorOpen(false);
    setEditingNote(null);
    setError('');
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Add a title for this note.');
      return;
    }

    setBusy(true);
    setError('');
    setFeedback('');
    try {
      if (editingNote) {
        await updateNote(editingNote.id, cleanTitle, content);
        setFeedback('Note updated.');
      } else {
        await addNote(cleanTitle, content);
        setFeedback('Note saved.');
      }
      setEditorOpen(false);
      setEditingNote(null);
      await loadNotes();
    } catch (reason) {
      setError(
        'Could not save note: ' +
          (reason instanceof Error ? reason.message : String(reason))
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!deletingNote) return;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      await deleteNote(deletingNote.id);
      setDeletingNote(null);
      setViewingNote(null);
      setFeedback('Note deleted.');
      await loadNotes();
    } catch (reason) {
      setError(
        'Could not delete note: ' +
          (reason instanceof Error ? reason.message : String(reason))
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="notes-screen">
      <header className="top-header">
        <div className="top-header-left">
          <SideMenuButton onClick={onOpenNavigation} />
          <div>
            <h1 className="screen-title">Notes</h1>
            <p className="screen-subtitle">
              {notes.length} {notes.length === 1 ? 'note' : 'notes'} saved on this device
            </p>
          </div>
        </div>
        <button type="button" className="pill-action notes-add-button" onClick={startNewNote}>
          <PlusCircleIcon size={17} />
          <span>New note</span>
        </button>
      </header>

      <label className="notes-search">
        <SearchIcon size={18} />
        <span className="visually-hidden">Search notes</span>
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search your notes"
        />
      </label>

      {feedback && <p className="success notes-feedback" role="status">{feedback}</p>}
      {error && <p className="error notes-feedback" role="alert">{error}</p>}

      {loading ? (
        <div className="notes-list" aria-label="Loading notes">
          {[0, 1, 2].map((item) => (
            <div className="notes-skeleton" key={item} />
          ))}
        </div>
      ) : filteredNotes.length > 0 ? (
        <div className="notes-list">
          {filteredNotes.map((note) => (
            <article className="note-card" key={note.id}>
              <button
                type="button"
                className="note-card-open"
                aria-label={`View note: ${note.title}`}
                onClick={() => setViewingNote(note)}
              >
                <span className="note-card-heading">
                  <strong>{note.title}</strong>
                  <time dateTime={note.updated_at}>{formatNoteDate(note.updated_at)}</time>
                </span>
                <span className="note-card-preview">
                  {note.content.trim() || 'No details added'}
                </span>
              </button>
              <div className="note-card-actions">
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Edit note: ${note.title}`}
                  onClick={() => startEditing(note)}
                >
                  <EditIcon size={17} />
                </button>
                <button
                  type="button"
                  className="icon-btn note-delete-button"
                  aria-label={`Delete note: ${note.title}`}
                  onClick={() => setDeletingNote(note)}
                >
                  <TrashIcon size={17} />
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <section className="notes-empty">
          <span className="notes-empty-mark" aria-hidden="true">
            <EditIcon size={22} />
          </span>
          <h2>{search.trim() ? 'No matching notes' : 'A clear place for your thoughts'}</h2>
          <p>
            {search.trim()
              ? 'Try another word or clear your search.'
              : 'Save reminders, plans, and useful details here.'}
          </p>
          {!search.trim() && (
            <button type="button" className="primary" onClick={startNewNote}>
              Write a note
            </button>
          )}
        </section>
      )}

      {editorOpen && (
        <div className="sheet-backdrop" onClick={closeEditor}>
          <section
            className="sheet notes-editor"
            role="dialog"
            aria-modal="true"
            aria-labelledby="notes-editor-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sheet-top">
              <div>
                <h2 id="notes-editor-title">{editingNote ? 'Edit note' : 'New note'}</h2>
                <p className="muted">Keep a thought or reminder close at hand.</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close note editor"
                disabled={busy}
                onClick={closeEditor}
              >
                <XIcon size={18} />
              </button>
            </div>

            <form className="notes-form" onSubmit={handleSave}>
              <label className="field">
                Title
                <input
                  autoFocus
                  type="text"
                  value={title}
                  maxLength={TITLE_LIMIT}
                  placeholder="Give this note a name"
                  onChange={(event) => setTitle(event.target.value)}
                />
              </label>
              <label className="field">
                Note
                <textarea
                  value={content}
                  maxLength={CONTENT_LIMIT}
                  rows={8}
                  placeholder="Write the details here..."
                  onChange={(event) => setContent(event.target.value)}
                />
              </label>
              <div className="notes-editor-meta">
                <span>{content.length.toLocaleString('en-IN')} / {CONTENT_LIMIT.toLocaleString('en-IN')}</span>
                <span>Saved only on this device</span>
              </div>
              {error && <p className="error" role="alert">{error}</p>}
              <div className="sheet-actions notes-editor-actions">
                <button type="submit" className="primary" disabled={busy}>
                  {busy ? 'Saving...' : editingNote ? 'Save changes' : 'Save note'}
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={closeEditor}
                >
                  Cancel
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {viewingNote && (
        <div className="sheet-backdrop" onClick={() => setViewingNote(null)}>
          <section
            className="sheet notes-viewer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="notes-view-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sheet-top">
              <div>
                <p className="notes-view-date">
                  Updated {formatNoteDate(viewingNote.updated_at)}
                </p>
                <h2 id="notes-view-title">{viewingNote.title}</h2>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close note"
                onClick={() => setViewingNote(null)}
              >
                <XIcon size={18} />
              </button>
            </div>
            <div className="notes-view-content">
              {viewingNote.content || 'No details added'}
            </div>
            <div className="sheet-actions notes-view-actions">
              <button
                type="button"
                className="primary"
                onClick={() => startEditing(viewingNote)}
              >
                <EditIcon size={16} />
                Edit note
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => setDeletingNote(viewingNote)}
              >
                <TrashIcon size={16} />
                Delete
              </button>
            </div>
          </section>
        </div>
      )}

      {deletingNote && (
        <div className="sheet-backdrop" onClick={() => !busy && setDeletingNote(null)}>
          <section
            className="sheet notes-delete-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="notes-delete-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sheet-top">
              <div>
                <h2 id="notes-delete-title">Delete this note?</h2>
                <p className="muted">
                  &quot;{deletingNote.title}&quot; will be removed from this device.
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Cancel delete"
                disabled={busy}
                onClick={() => setDeletingNote(null)}
              >
                <XIcon size={18} />
              </button>
            </div>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="sheet-actions">
              <button
                type="button"
                className="danger"
                disabled={busy}
                onClick={handleDelete}
              >
                {busy ? 'Deleting...' : 'Delete note'}
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => setDeletingNote(null)}
              >
                Keep note
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
