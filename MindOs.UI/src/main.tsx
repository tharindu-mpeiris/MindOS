import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from '@/App';
import { AuthProvider } from '@/features/auth';
import { QueryProvider } from '@/providers/query-provider';
import '@/styles/globals.css';

const container = document.getElementById('root');

if (container === null) {
  throw new Error('No #root element — index.html and this entry point disagree.');
}

createRoot(container).render(
  <StrictMode>
    {/*
      Order matters. The router is outermost because the auth provider's guard
      redirects, and AuthProvider sits inside QueryProvider because it clears
      the query cache when a session ends.
    */}
    <BrowserRouter>
      <QueryProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </QueryProvider>
    </BrowserRouter>
  </StrictMode>,
);
