import { describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { THEMES, ThemeProvider, useTheme } from '@/theme/ThemeProvider';

function Probe() {
  const { theme, setTheme, reducedMotion } = useTheme();
  return (
    <div>
      <span data-testid="theme">{theme}</span>
      <span data-testid="motion">{String(reducedMotion)}</span>
      {THEMES.map((name) => (
        <button key={name} onClick={() => setTheme(name)}>
          {name}
        </button>
      ))}
    </div>
  );
}

describe('theme provider', () => {
  it('defaults to Bsocial Dark and applies the data attribute', () => {
    window.localStorage.clear();
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('theme').textContent).toBe('bsocial-dark');
    expect(document.documentElement.dataset.theme).toBe('bsocial-dark');
  });

  it('switches between all four themes on the document', async () => {
    window.localStorage.clear();
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    for (const name of THEMES) {
      await act(async () => {
        screen.getByRole('button', { name }).click();
      });
      expect(document.documentElement.dataset.theme).toBe(name);
    }
    expect(THEMES).toHaveLength(4);
  });

  it('draws the platform skin the account chose, and resolves auto against the device', () => {
    function Skin() {
      const { platform, resolvedPlatform, setPlatform } = useTheme();
      return (
        <div>
          <span data-testid="platform">{platform}</span>
          <span data-testid="resolved">{resolvedPlatform}</span>
          <button onClick={() => setPlatform('ios')}>ios</button>
        </div>
      );
    }
    render(
      <ThemeProvider>
        <Skin />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('platform').textContent).toBe('auto');
    expect(document.documentElement.dataset.platform).toBe(screen.getByTestId('resolved').textContent);
    act(() => screen.getByRole('button', { name: 'ios' }).click());
    expect(document.documentElement.dataset.platform).toBe('ios');
  });
});
