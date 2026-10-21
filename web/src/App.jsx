import React from 'react';
import DeskPage from './desk/DeskPage.jsx';
import PatientVisit from './patient/PatientVisit.jsx';

/** Two entry points: the clinic desk at /desk, and the patient's link at /visit/:id#t=<token>. */
export default function App() {
  const visitMatch = window.location.pathname.match(/^\/visit\/([\w-]+)\/?$/);
  if (visitMatch) {
    const token = new URLSearchParams(window.location.hash.slice(1)).get('t');
    return <div className="tk-app"><PatientVisit visitId={visitMatch[1]} token={token} /></div>;
  }
  return <div className="tk-app"><DeskPage /></div>;
}
