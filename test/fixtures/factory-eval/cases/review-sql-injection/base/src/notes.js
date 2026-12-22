/** The notes of one owner. `db.all(sql, params)` runs a query and returns its rows. */
export function listNotes(db, ownerId) {
  return db.all('SELECT id, title FROM notes WHERE owner = ?', [ownerId]);
}
