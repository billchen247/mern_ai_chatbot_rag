import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { AuthProvider } from '../src/context/AuthContext';
import { json, stubFetch } from './helpers';

const user = { id: 'u1', email: 'a@example.com', name: 'Ann' };

function renderApp(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('authentication flow', () => {
  it('redirects anonymous users to login, logs in and reaches the chat', async () => {
    let loggedIn = false;
    const fetchMock = stubFetch((url, init) => {
      if (url.endsWith('/auth/me')) return loggedIn ? json({ user }) : json({ error: { code: 'UNAUTHENTICATED', message: 'Authentication required' } }, 401);
      if (url.endsWith('/auth/login') && init.method === 'POST') {
        loggedIn = true;
        return json({ user });
      }
      if (url.includes('/conversations')) return json({ items: [], nextCursor: null });
      if (url.endsWith('/models')) return json({ providers: [] });
      if (url.endsWith('/knowledge-bases')) return json({ items: [] });
    });
    renderApp('/chat');
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Email'), 'a@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText('a@example.com')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument();
    const login = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/auth/login'))!;
    expect(JSON.parse(String((login[1] as RequestInit).body))).toEqual({ email: 'a@example.com', password: 'password123' });
  });

  it('shows the server error on failed login', async () => {
    stubFetch((url) => {
      if (url.endsWith('/auth/me')) return json({ error: { code: 'UNAUTHENTICATED', message: 'x' } }, 401);
      if (url.endsWith('/auth/login')) return json({ error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' } }, 401);
    });
    renderApp('/login');
    await userEvent.type(await screen.findByLabelText('Email'), 'a@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'wrongwrong');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
  });
});
