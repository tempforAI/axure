import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@prototyle/editor/styles.css';
import './styles.css';
import { registerDesktopMessages } from './i18n';
import { App } from './App';
import { PreviewApp } from './Preview';

registerDesktopMessages();

const root = createRoot(document.getElementById('root')!);
const isPreview = window.location.hash.startsWith('#/preview');
document.body.classList.add(isPreview ? 'pd-route-preview' : 'pd-route-main');
root.render(<StrictMode>{isPreview ? <PreviewApp /> : <App />}</StrictMode>);
