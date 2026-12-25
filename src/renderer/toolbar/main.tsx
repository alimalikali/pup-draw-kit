import './toolbar.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Toolbar } from './Toolbar';

const root = document.getElementById('root');
if (!root) throw new Error('Missing root element');
createRoot(root).render(
  <StrictMode>
    <Toolbar />
  </StrictMode>,
);
