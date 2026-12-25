import './settings.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { SettingsForm } from './SettingsForm';

const root = document.getElementById('root');
if (!root) throw new Error('Missing root element');
createRoot(root).render(
  <StrictMode>
    <SettingsForm />
  </StrictMode>,
);
