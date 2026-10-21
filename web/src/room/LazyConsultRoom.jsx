import React, { Suspense, lazy } from 'react';

// The MediaSFU SDK is about 300 kB gzipped. Patients on slow data load it only when the doctor admits them,
// so the consent and waiting screens open fast.
const ConsultRoom = lazy(() => import('./ConsultRoom.jsx'));

export default function LazyConsultRoom(props) {
  return (
    <Suspense fallback={<div className="tk-room"><div className="tk-connecting"><div className="tk-spinner" /><span>Opening the consult room…</span></div></div>}>
      <ConsultRoom {...props} />
    </Suspense>
  );
}
