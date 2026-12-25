import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { formatBytes, formatEta, formatSpeed } from '@/lib/utils';
import { EmptyState } from '@/components/ui/primitives';

describe('Frontend utilities & UI components', () => {
  it('formats byte sizes, speeds, and ETA accurately', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5 MB');
    expect(formatSpeed(2 * 1024 * 1024)).toBe('2 MB/s');
    expect(formatEta(75)).toBe('1m 15s');
  });

  it('renders EmptyState in Spanish with accessible heading', () => {
    render(
      <EmptyState
        icon={<span>☁️</span>}
        title="Sin archivos"
        description="Sube tus documentos para comenzar."
      />
    );
    expect(screen.getByText('Sin archivos')).toBeInTheDocument();
    expect(screen.getByText('Sube tus documentos para comenzar.')).toBeInTheDocument();
  });
});
