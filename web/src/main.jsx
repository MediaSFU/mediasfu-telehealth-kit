import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import App from './App.jsx';
import { installSyntheticMediaIfRequested } from './dev/syntheticMedia.js';

// Testing aid, localhost only: ?synthetic=patient or ?synthetic=doctor swaps in a synthetic camera and a spoken mic clip.
installSyntheticMediaIfRequested();

createRoot(document.getElementById('root')).render(<App />);
