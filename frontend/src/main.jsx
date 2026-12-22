import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import '@fontsource-variable/inter';
import './index.css';
import { store } from '@/store/store';
import App from './App.jsx';

// Disable ArrowUp / ArrowDown and mouse-wheel increment/decrement on all numeric inputs globally
document.addEventListener(
  'keydown',
  (e) => {
    const el = e.target;
    if (el?.tagName === 'INPUT' && el.type === 'number' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
    }
  },
  { passive: false }
);

document.addEventListener(
  'wheel',
  (e) => {
    const el = document.activeElement;
    if (el?.tagName === 'INPUT' && el.type === 'number' && el === e.target) {
      el.blur();
    }
  },
  { passive: true }
);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Provider store={store}>
      <App />
    </Provider>
  </StrictMode>
);
