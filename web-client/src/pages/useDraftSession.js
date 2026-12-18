import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { request } from '../api/http';
import { jsonBody } from '../forms-catalog';

const maxUndo = 60;
const autoKey = 'td-editor-autosave';
const autosaveDelay = 1500;
const editableDocument = (draft) => ({ title: draft.title, fields: draft.fields, metadata: draft.metadata });
const start = (draft) => {
  const document = editableDocument(draft);
  return { past: [], document, persisted: document, future: [], group: null };
};
const remember = (past, document) => [...past.slice(1 - maxUndo), document];

function journal(state, action) {
  switch (action.type) {
    case 'edit': {
      const document = action.update(state.document);
      if (state.document === document) return state;
      const grouped = action.group && action.group === state.group;
      return { ...state, past: grouped ? state.past : remember(state.past, state.document),
        document, future: [], group: action.group ?? null };
    }
    case 'undo':
      if (!state.past.length) return state;
      return { ...state, past: state.past.slice(0, -1), document: state.past.at(-1),
        future: [state.document, ...state.future], group: null };
    case 'redo':
      if (!state.future.length) return state;
      return { ...state, past: remember(state.past, state.document), document: state.future[0],
        future: state.future.slice(1), group: null };
    case 'saved':
      // Bandingkan edit berikutnya dengan payload yang berhasil dikirim. Nilai
      // kanonis server tetap di saved agar normalisasi tidak menggeser kursor.
      return { ...state, persisted: action.sent, group: state.document === action.sent ? null : state.group };
    case 'restore': {
      const document = editableDocument(action.draft);
      return { past: remember(state.past, state.document), document, persisted: document, future: [], group: null };
    }
    case 'load':
      return start(action.draft);
    default:
      return state;
  }
}

function initialAuto() {
  try { return sessionStorage.getItem(autoKey) !== 'off'; }
  catch { return true; }
}

export function useDraftSession({ draft, base, query, blocked }) {
  const [saved, setSaved] = useState(draft);
  const [state, dispatch] = useReducer(journal, draft, start);
  const [auto, setAuto] = useState(initialAuto);
  const [phase, setPhase] = useState('');
  const [problem, setProblem] = useState(null);
  const active = useRef(null);
  const { document, persisted } = state;
  const dirty = useMemo(() => document !== persisted && JSON.stringify(document) !== JSON.stringify(persisted), [document, persisted]);
  const conflict = problem?.conflict ?? false;
  const error = conflict || problem?.sent === document ? problem?.message : '';

  useEffect(() => () => active.current?.abort(), []);

  const run = useCallback(async (kind, sent, operation, accept, retry = false) => {
    if (active.current) return false;
    const controller = new AbortController();
    active.current = controller;
    setPhase(kind);
    setProblem(null);
    try {
      let result;
      try {
        result = await operation(controller.signal);
      } catch (failure) {
        if (!retry || controller.signal.aborted || (failure.status && failure.status < 500)) throw failure;
        // Coba ulang sekali dengan payload dan revisi yang sama. CAS
        // melindungi saat server sudah commit sebelum respons terputus.
        await new Promise((done) => setTimeout(done, 700));
        if (controller.signal.aborted) return false;
        result = await operation(controller.signal);
      }
      if (controller.signal.aborted) return false;
      setSaved(result);
      dispatch({ type: accept, draft: result, sent });
      return true;
    } catch (failure) {
      if (!controller.signal.aborted) setProblem({ conflict: failure.status === 409, message: failure.message, sent });
      return false;
    } finally {
      if (active.current === controller) active.current = null;
      if (!controller.signal.aborted) setPhase('');
    }
  }, []);

  const save = useCallback(() => {
    if (!dirty || blocked || conflict || !['OWNER', 'EDIT'].includes(saved.access_role)) return;
    const payload = jsonBody({ ...document, revision: saved.revision }, 'PUT');
    return run('save', document, (signal) => request(base, query, { ...payload, signal }), 'saved', true);
  }, [base, query, run, document, saved.revision, saved.access_role, dirty, blocked, conflict]);

  useEffect(() => {
    if (!auto || !dirty || blocked || conflict || phase || error) return;
    const timer = setTimeout(save, autosaveDelay);
    return () => clearTimeout(timer);
  }, [auto, blocked, conflict, dirty, error, phase, save]);

  const edit = useCallback((update, group) => dispatch({ type: 'edit', update, group }), []);
  return {
    document, saved, dirty, conflict, phase, error, auto, save, edit,
    canUndo: state.past.length > 0, canRedo: state.future.length > 0,
    undo: () => dispatch({ type: 'undo' }), redo: () => dispatch({ type: 'redo' }),
    setAuto(value) {
      setAuto(value);
      try { sessionStorage.setItem(autoKey, value ? 'on' : 'off'); } catch { /* Preferensi tetap berlaku di penyusun ini. */ }
    },
    loadLatest: () => run('load', document, (signal) => request(base, query, { signal }), 'load'),
    restore(source) {
      if (dirty || blocked || conflict) return false;
      return run('restore', document, (signal) => request(base, '/revisions/' + source + '/restore' + query,
        { ...jsonBody({ revision: saved.revision }), signal }), 'restore');
    },
    saveQuiz(settings) {
      if (dirty || active.current || saved.access_role !== 'OWNER') return false;
      return run('quiz', document, (signal) => request(base, '/quiz' + query,
        { ...jsonBody({ ...settings, revision: saved.revision }, 'PUT'), signal }), 'load');
    },
  };
}
