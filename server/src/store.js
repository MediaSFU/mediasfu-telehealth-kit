import fs from 'node:fs';
import path from 'node:path';

/**
 * A small JSON-file store so the kit runs with no database. Writes are atomic (temp file + rename).
 * Swap this module for your database before you go live; the rest of the server only uses these methods.
 */
export function createStore(file) {
  let state = { visits: {}, audit: [] };
  if (file && fs.existsSync(file)) {
    state = JSON.parse(fs.readFileSync(file, 'utf8'));
  }

  const persist = () => {
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
    fs.renameSync(tmp, file);
  };

  return {
    getVisit: (id) => state.visits[id] || null,
    listVisits: () => Object.values(state.visits).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    findVisitByRoom: (roomName) => Object.values(state.visits).find((v) => v.room?.roomName === roomName) || null,
    saveVisit(visit) {
      state.visits[visit.id] = visit;
      persist();
      return visit;
    },
    /** Append-only trail of who did what to which visit. Never holds room secrets or note text. */
    audit(entry) {
      state.audit.push({ at: new Date().toISOString(), ...entry });
      persist();
    },
    auditFor: (visitId) => state.audit.filter((e) => e.visitId === visitId),
  };
}
