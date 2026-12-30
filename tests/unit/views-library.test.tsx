import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingsView } from '@/components/views/LibraryPlanningViews';
import type { StudioSnapshot } from '@/lib/useStudioData';
import { expectNoA11yViolations } from '../setup';

const mockSnapshot: StudioSnapshot = {
  brandNodes: [],
  brandCompletionPct: 100,
  looks: [],
  assets: [],
  clips: [],
  hookVariants: [],
  scripts: [],
  calendarItems: [],
  performanceEntries: [],
  settings: {
    aiProvider: 'agy',
    hasGeminiKey: true,
    exportDir: '/workspace/exports',
    whisperModel: 'large-v3-turbo',
    useNvenc: true,
    targetLufs: -14,
    sfxGainDb: -16,
  },
  maskedGeminiKey: 'AIza••••••••1234',
  workerHealth: {
    status: 'ok',
    cudaAvailable: true,
    gpuName: 'Local CUDA GPU',
    nvencAvailable: true,
  },
};

describe('SettingsView (WCAG 2.2 AA + TDD)', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(mockSnapshot), { status: 200 })),
    );
  });

  it('renders SettingsView with encrypted key mask, controls, and zero a11y violations', async () => {
    const user = userEvent.setup();
    const first = render(<SettingsView initialData={mockSnapshot} />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: /Studio Settings & Hardware Diagnostics/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/AIza••••••••1234/i)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/Primary AI Brain Provider/i), 'gemini');
    await user.type(screen.getByLabelText(/Optional Gemini API Key/i), 'AIzaSyLocalTestKey999999');
    await user.selectOptions(
      screen.getByLabelText(/Local faster-whisper Transcription Model/i),
      'medium',
    );
    fireEvent.change(screen.getByLabelText(/MP4 Export Folder/i), {
      target: { value: '/workspace/exports' },
    });
    await user.click(screen.getByLabelText(/Enable NVIDIA NVENC/i));
    await user.click(screen.getByRole('button', { name: /Save Studio Settings/i }));
    await user.click(screen.getByRole('button', { name: /Clear Stored Key/i }));
    await expectNoA11yViolations(first.container);
    first.unmount();

    const fallbackRender = render(
      <SettingsView
        initialData={{
          ...mockSnapshot,
          maskedGeminiKey: '',
          workerHealth: {
            status: 'offline',
            cudaAvailable: false,
            gpuName: 'CPU Fallback',
            nvencAvailable: false,
          },
        }}
      />,
    );
    expect(screen.getAllByText(/CPU Fallback/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/libx264/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Save Studio Settings/i }));
    fallbackRender.unmount();
  });
});
