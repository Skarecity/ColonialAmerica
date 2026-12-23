import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// First, so that each part's own rules can go beyond these.
import './styles/tokens.css';
import './styles/table.css';
import { App } from './App.tsx';

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root element');
createRoot(root).render(<StrictMode><App /></StrictMode>);
