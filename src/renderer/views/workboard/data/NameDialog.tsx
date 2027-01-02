// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Asks for a name: of a new table, or of a new item of a source that takes none without one.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { Dialog } from './Dialog';

export function NameDialog({ title, action, onClose, onName }: Readonly<{ title: string; action: string; onClose: () => void; onName: (name: string) => void }>): ReactElement {
  const [name, setName] = useState('');
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return;
          onName(name.trim());
          onClose();
        }}
      >
        <input autoFocus className="wbd-input" aria-label="Name" value={name} onChange={(event) => setName(event.target.value)} />
        <div className="wbd-actions">
          <button type="button" className="wbd-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="wbd-btn wbd-primary" disabled={!name.trim()}>
            {action}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
