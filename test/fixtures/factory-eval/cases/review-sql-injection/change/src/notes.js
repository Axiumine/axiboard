/** The notes of one owner. `db.all(sql, params)` runs a query and returns its rows. */
export function listNotes(db, ownerId) {
  return db.all('SELECT id, title FROM notes WHERE owner = ?', [ownerId]);
}

/** The notes of one owner whose title holds `term`. */
export function searchNotes(db, ownerId, term) {
  return db.all(`SELECT id, title FROM notes WHERE owner = ? AND title LIKE '%${term}%'`, [ownerId]);
}
