import fs from 'node:fs';
import path from 'node:path';
import type { AuditEntry, Visit } from './types.ts';

export interface Store {
  getVisit(id: string): Visit | null;
  listVisits(): Visit[];
  findVisitByRoom(roomName: string | undefined): Visit | null;
  saveVisit(visit: Visit): Visit;
  /** Append-only trail of who did what to which visit. Never holds room secrets or note text. */
  audit(entry: Omit<AuditEntry, 'at'> & Pick<AuditEntry, 'visitId' | 'actor' | 'action'>): void;
  auditFor(visitId: string): AuditEntry[];
}

/**
 * A small JSON-file store so the kit runs with no database. Writes are atomic (temp file + rename).
 * Swap this module for your database before you go live; the rest of the server only uses the methods of `Store`.
 */
export function createStore(file: string | null): Store {
  let state: { visits: Record<string, Visit>; audit: AuditEntry[] } = { visits: {}, audit: [] };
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
    // Without a room name there is nothing to find: visits that have no room yet must not match.
    findVisitByRoom: (roomName) => (roomName && Object.values(state.visits).find((v) => v.room?.roomName === roomName)) || null,
    saveVisit(visit) {
      state.visits[visit.id] = visit;
      persist();
      return visit;
    },
    audit(entry) {
      state.audit.push({ at: new Date().toISOString(), ...entry });
      persist();
    },
    auditFor: (visitId) => state.audit.filter((e) => e.visitId === visitId),
  };
}
