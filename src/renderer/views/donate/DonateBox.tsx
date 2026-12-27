// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The donation box at the end of the global Settings' Application tab (buildDonateBox, island.tsx). donate.ts has the
// amounts and the PayPal pages. Its golden (testing/golden/r6/__goldens__/donate-box-settings.json) pins it.
import * as React from 'react';
import * as Donate from '../../../../shared/src/donate';

const HEART = (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 2.9 4.5 6.6 4.5c2.1 0 3.6 1.1 4.4 2.6.8-1.5 2.3-2.6 4.4-2.6 3.7 0 5.7 3.9 4.2 7.3C19.5 16.4 12 21 12 21z" />
  </svg>
);

/** What is inside the box. */
export function DonateBoxContent(): React.ReactElement {
  const [amount, setAmount] = React.useState<string>(Donate.DONATE_DEFAULT_AMOUNT);
  return (
    <>
      <div className="donate-copy">
        <span className="donate-title">Enjoying Axiboard?</span>
        <span className="donate-sub">Support the work done so far with a donation.</span>
      </div>
      <div className="donate-row">
        <select
          className="donate-amount session-filter-select"
          title="Donation amount"
          aria-label="Donation amount"
          value={amount}
          onChange={(event) => {
            setAmount(event.target.value);
          }}
        >
          {Donate.DONATE_AMOUNTS.map((a) => (
            <option key={a} value={a}>
              {Donate.donateLabel(a)}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="donate-btn"
          onClick={() => {
            void window.api.openExternal(Donate.donateUrl(amount));
          }}
        >
          {HEART}
          <span>Donate</span>
        </button>
      </div>
    </>
  );
}
