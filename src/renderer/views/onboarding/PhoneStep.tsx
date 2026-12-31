// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fourth step: Axiboard Mobile. The access is off until the user turns it on; then a code to scan is there at once.
import * as React from 'react';
import { describeAccess } from '../remote-access/RemoteAccess';
import type { Status } from '../remote-access/RemoteAccess';
import { PairingCode } from '../remote-access/RemoteDialogBody';
import { Switch } from '../settings/SettingRow';
import { PhonePairing } from './phone-pairing';
import { MarkedRow, StepPage } from './StepPage';

const ACCESS = 'Mobile app access';

/** Followed for as long as the steps are open, whichever is shown. */
export function usePhone(): PhonePairing {
  const [phone] = React.useState(() => new PhonePairing());
  React.useSyncExternalStore(phone.subscribe, phone.getVersion);
  React.useEffect(() => phone.start(), [phone]);
  return phone;
}

function Access({ phone, status }: Readonly<{ phone: PhonePairing; status: Status }>): React.ReactElement {
  return (
    <div className="settings-field">
      <div className="settings-field-info">
        <span className="settings-label">{ACCESS}</span>
        <div className="settings-description">A paired phone or tablet on the same network can see and drive Axiboard. What it sends is encrypted end to end.</div>
        {status.enabled ? (
          <div className="settings-description" role="status">
            {describeAccess(status)}
          </div>
        ) : null}
      </div>
      <div className="settings-field-control">
        <Switch
          label={ACCESS}
          isOn={status.enabled}
          change={(isOn) => {
            void phone.setOn(isOn);
          }}
        />
      </div>
    </div>
  );
}

function Devices({ phone: { devices }, status: { clients } }: Readonly<{ phone: PhonePairing; status: Status }>): React.ReactElement {
  return (
    <>
      {devices.map(({ id, name }) => (
        <MarkedRow key={id} state="ok" label={name} small={clients.some((client) => client.id === id) ? 'connected' : ''} />
      ))}
    </>
  );
}

/** The code, or the button that asks for one. */
function Pair({ phone }: Readonly<{ phone: PhonePairing }>): React.ReactElement {
  const { pairing, devices } = phone;
  if (pairing) {
    return (
      <div className="first-pairing">
        <PairingCode copyLink={() => phone.copyLink()} pairing={pairing} />
      </div>
    );
  }
  return (
    <button
      type="button"
      className="settings-check-updates-btn"
      onClick={() => {
        void phone.pair();
      }}
    >
      {devices.length > 0 ? 'Add a device' : 'Show a code'}
    </button>
  );
}

export function PhoneStep({ phone }: Readonly<{ phone: PhonePairing }>): React.ReactElement {
  const { status, message } = phone;
  return (
    <StepPage title="Axiboard on your phone" text="Read the sessions, answer their questions and start new ones away from this computer.">
      {status ? (
        <>
          <Access phone={phone} status={status} />
          <Devices phone={phone} status={status} />
          {status.enabled && status.running ? <Pair phone={phone} /> : null}
        </>
      ) : null}
      {message ? (
        <div className="remote-message" role="status">
          {message}
        </div>
      ) : null}
    </StepPage>
  );
}
