import type { ReactNode } from 'react';
import Icon from './Icon.tsx';

/** Clinic mark: swap for your logo (an <img>) when you brand the kit. */
export function Logo({ name }: { name: string }) {
  return (
    <span className="tk-logo">
      <span className="tk-logo-mark"><Icon name="stethoscope" size={18} strokeWidth={2} /></span>
      <span>{name}</span>
    </span>
  );
}

export default function Shell({ clinicName, context, end, children }: { clinicName?: string; context?: ReactNode; end?: ReactNode; children: ReactNode }) {
  return (
    <div className="tk-shell">
      <header className="tk-topbar">
        <Logo name={clinicName || 'Telehealth'} />
        {context && <span className="tk-topbar-context">{context}</span>}
        <div className="tk-topbar-end">{end}</div>
      </header>
      {children}
    </div>
  );
}
