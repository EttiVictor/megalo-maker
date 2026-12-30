import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  formatMegabytes,
  UploadProgressBar,
  type UploadProgressState,
} from '@/components/UploadProgressBar';
import { expectNoA11yViolations } from '../setup';

describe('UploadProgressBar (Liquid Glass Progress UX + WCAG 2.2 AA)', () => {
  it('renders nothing when no upload is active and formats megabytes accurately', () => {
    const { container } = render(<UploadProgressBar progress={null} onDismiss={vi.fn()} />);
    expect(container.firstChild).toBeNull();
    expect(formatMegabytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });

  it('renders live byte upload progress, stage milestones, and passes axe-core WCAG 2.2 AA', async () => {
    const uploading: UploadProgressState = {
      filename: 'studio-raw.mp4',
      stage: 'uploading',
      percent: 24,
      label: 'Uploading video to local Megalo Maker studio...',
      bytesLoaded: 12 * 1024 * 1024,
      bytesTotal: 50 * 1024 * 1024,
    };

    const { container, rerender } = render(
      <UploadProgressBar progress={uploading} onDismiss={vi.fn()} />,
    );

    const bar = screen.getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '24');
    expect(screen.getByText('12.0 MB / 50.0 MB')).toBeInTheDocument();
    expect(screen.getByText('24%')).toBeInTheDocument();
    await expectNoA11yViolations(container);

    const onDismiss = vi.fn();
    rerender(
      <UploadProgressBar
        progress={{
          filename: 'studio-raw.mp4',
          stage: 'done',
          percent: 100,
          label: 'Ready! Processed locally.',
        }}
        onDismiss={onDismiss}
      />,
    );
    expect(screen.getByText(/Completed: studio-raw\.mp4/i)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Dismiss upload progress/i }));
    expect(onDismiss).toHaveBeenCalledTimes(1);

    rerender(
      <UploadProgressBar
        progress={{
          filename: 'broken.mp4',
          stage: 'error',
          percent: 100,
          label: 'Upload failed',
          error: 'Unsupported codec',
        }}
        onDismiss={onDismiss}
      />,
    );
    expect(screen.getByText(/Upload failed: broken\.mp4/i)).toBeInTheDocument();
    expect(screen.getByText('Unsupported codec')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
