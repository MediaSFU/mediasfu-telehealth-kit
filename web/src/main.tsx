import { createRoot } from 'react-dom/client';
import './styles.css';
import App from './App.tsx';
import { installSyntheticMediaIfRequested } from './dev/syntheticMedia.ts';

// Testing aid, localhost only: ?synthetic=patient or ?synthetic=doctor swaps in a synthetic camera and a spoken mic clip.
installSyntheticMediaIfRequested();

createRoot(document.getElementById('root')!).render(<App />);
