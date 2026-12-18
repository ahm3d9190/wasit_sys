import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { registerPwaServiceWorker } from './lib/pwaInstall.ts';

registerPwaServiceWorker();

createRoot(document.getElementById('root')!).render(<App />);
