import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  ProjectsHubView,
  VideoEditorView,
  ViralClipperView,
} from '@/components/views/CoreProductionViews';
import { useStudioData, type StudioSnapshot } from '@/lib/useStudioData';
import { expectNoA11yViolations } from '../setup';

const mockSnapshot: StudioSnapshot = {
  brandNodes: [],
  brandCompletionPct: 100,
  looks: [
    {
      id: 'look-staple',
      name: 'STAPLE',
      category: 'Talking head',
      description: 'Everyday signature look',
      fontFamily: 'Inter',
      fontSizePx: 62,
      primaryTextHex: '#FFFFFF',
      highlightTextHex: '#FACC15',
      strokeHex: '#0F172A',
      backgroundPillHex: '#0F172A99',
      captionPosition: 'lower-third',
      maxWordsPerLine: 4,
      pacingTightness: 'tight',
      sfxIntensity: 'subtle',
    },
    {
      id: 'look-bold',
      name: 'PUNCHY BOLD',
      category: 'High retention',
      description: 'Bold green active highlight',
      fontFamily: 'Montserrat',
      fontSizePx: 70,
      primaryTextHex: '#FFFFFF',
      highlightTextHex: '#4ADE80',
      strokeHex: '#000000',
      backgroundPillHex: '#000000B3',
      captionPosition: 'center',
      maxWordsPerLine: 3,
      pacingTightness: 'tight',
      sfxIntensity: 'dynamic',
    },
  ],
  assets: [
    {
      id: 'asset-1',
      title: 'sample-clip',
      originalFilename: 'sample-clip.mp4',
      storedPath: '/workspace/media/sample-clip.mp4',
      proxyPath: '/workspace/media/proxies/sample-clip-proxy.mp4',
      thumbnailWebpPath: '/workspace/media/proxies/sample-clip-thumb.webp',
      filmstripWebpPath: '/workspace/media/proxies/sample-clip-filmstrip.webp',
      category: 'talking-head',
      durationMs: 45000,
      width: 3840,
      height: 2160,
      fps: 30,
      isVfr: false,
      transcriptJson: [
        { id: 'w1', word: 'Um', startMs: 0, endMs: 300, confidence: 0.9, cut: true, reason: 'filler' },
        { id: 'w2', word: 'stop', startMs: 1200, endMs: 1600, confidence: 0.99 },
        { id: 'w3', word: 'scrolling.', startMs: 1650, endMs: 2200, confidence: 0.99 },
      ],
      waveformPeaks: [0.2, 0.8, 0.5, 0.9],
      createdAt: '2026-12-29T10:00:00.000Z',
    },
  ],
  clips: [
    {
      id: 'clip-1',
      assetId: 'asset-1',
      title: '3-Second Retention Secret',
      openingHook: 'stop scrolling.',
      rationale: 'Punchy hook + fast payoff',
      startMs: 0,
      endMs: 45000,
      viralityScore: 95,
      hookScore: 97,
      flowScore: 92,
      valueScore: 94,
      aspectRatio: '9:16',
      lookId: 'look-staple',
      edl: {
        version: 1,
        sourceDurationMs: 45000,
        aspectRatio: '9:16',
        lookId: 'look-staple',
        loudnessTargetLufs: -14,
        sfxEnabled: true,
        segments: [
          { id: 's1', startMs: 0, endMs: 300, keep: false, reason: 'filler' },
          { id: 's2', startMs: 300, endMs: 45000, keep: true, reason: 'keep' },
        ],
        words: [
          { id: 'w1', word: 'Um', startMs: 0, endMs: 300, confidence: 0.9, cut: true, reason: 'filler' },
          { id: 'w2', word: 'stop', startMs: 1200, endMs: 1600, confidence: 0.99 },
          { id: 'w3', word: 'scrolling.', startMs: 1650, endMs: 2200, confidence: 0.99 },
        ],
        overlays: [],
        sfxCues: [],
        reframeTrack: [{ atMs: 0, xCenterNorm: 0.5 }],
      },
      exportPath: null,
      status: 'ready',
      createdAt: '2026-12-29T10:05:00.000Z',
    },
  ],
  hookVariants: [
    {
      id: 'hv-1',
      clipId: 'clip-1',
      label: 'Variant A',
      hookAngle: 'bold-claim',
      hookText: '$5,000 SAVED IN 30 DAYS',
      subText: 'Zero SaaS bills',
      isWinner: true,
      exportPath: null,
      createdAt: '2026-12-29T10:10:00.000Z',
    },
  ],
  scripts: [],
  calendarItems: [],
  performanceEntries: [],
  settings: {
    aiProvider: 'agy',
    hasGeminiKey: false,
    exportDir: '/workspace/exports',
    whisperModel: 'large-v3-turbo',
    useNvenc: true,
    targetLufs: -14,
    sfxGainDb: -16,
  },
  maskedGeminiKey: '',
  workerHealth: {
    status: 'ok',
    cudaAvailable: true,
    gpuName: 'Local CUDA GPU',
    nvencAvailable: true,
  },
};

function HookHarness() {
  const { data, statusMessage, uploadProgress, dismissUploadProgress, runAction, uploadVideo } =
    useStudioData();
  return (
    <div>
      <span>Loaded clips: {data.clips.length}</span>
      <span>Msg: {statusMessage}</span>
      <span>Stage: {uploadProgress?.stage ?? 'idle'}</span>
      <button type="button" onClick={dismissUploadProgress}>
        Dismiss Progress
      </button>
      <button
        type="button"
        onClick={() => void runAction({ action: 'fail' }).catch(() => undefined)}
      >
        Trigger Action
      </button>
      <button
        type="button"
        onClick={() =>
          void uploadVideo(new File(['x'], 'test.mp4'), 'talking-head').catch(() => undefined)
        }
      >
        Trigger Upload
      </button>
    </div>
  );
}

describe('Core MVP Views & Data Hook (WCAG 2.2 AA + TDD)', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const urlStr = String(input);
        if (urlStr.includes('/api/upload')) {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (init?.method === 'POST' && String(init.body).includes('"fail"')) {
          return new Response(JSON.stringify({ error: 'Simulated error' }), { status: 400 });
        }
        return new Response(JSON.stringify(mockSnapshot), { status: 200 });
      }),
    );
  });

  it('exercises useStudioData mount fetch, uploadVideo, dismiss, and error handling branches', async () => {
    const user = userEvent.setup();
    render(<HookHarness />);

    await waitFor(() => expect(screen.getByText('Loaded clips: 1')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Trigger Action/i }));
    expect(screen.getByText(/Simulated error/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Trigger Upload/i }));

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({}), { status: 400 })),
    );
    await user.click(screen.getByRole('button', { name: /Trigger Action/i }));
    expect(screen.getByText(/Action failed/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Trigger Upload/i }));
    expect(screen.getByText(/Upload failed/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Dismiss Progress/i }));
    expect(screen.getByText('Stage: idle')).toBeInTheDocument();
  });

  it('renders ProjectsHubView with real thumbnail, inline playable preview, upload dropzone, and Build Proxy fallback', async () => {
    const user = userEvent.setup();
    const firstRender = render(<ProjectsHubView initialData={mockSnapshot} />);

    expect(screen.getByRole('heading', { level: 1, name: /Projects/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Play$/i }));
    expect(screen.getByRole('button', { name: /Close Preview/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Close Preview/i }));

    await user.click(screen.getByRole('button', { name: /Drop or click to upload/i }));
    await user.upload(
      screen.getByLabelText(/Upload project video/i),
      new File(['mp4'], 'clip.mp4', { type: 'video/mp4' }),
    );
    await expectNoA11yViolations(firstRender.container);
    firstRender.unmount();

    // Asset missing proxy/thumbnail shows Build Proxy action
    const noProxySnap: StudioSnapshot = {
      ...mockSnapshot,
      assets: mockSnapshot.assets.map((a) => ({
        ...a,
        proxyPath: null,
        thumbnailWebpPath: null,
      })),
    };
    const secondRender = render(<ProjectsHubView initialData={noProxySnap} />);
    await user.click(screen.getByRole('button', { name: /Build Proxy/i }));
    secondRender.unmount();
  });

  it('renders Gling-style VideoEditorView with prose editing, paragraph cuts, Skip/Show cuts, Export drawer, and zero a11y violations', async () => {
    window.history.replaceState({}, '', '/editor?assetId=asset-1');
    const user = userEvent.setup();
    const { container } = render(<VideoEditorView initialData={mockSnapshot} />);

    expect(screen.getByRole('heading', { level: 1, name: /Script Editor/i })).toBeInTheDocument();

    // Select asset, double-click word to cut, Undo/Redo via keyboard & buttons, paragraph cut
    await user.selectOptions(screen.getByLabelText(/Select uploaded video/i), 'asset-1');
    const stopWord = screen.getByRole('button', { name: 'stop' });
    await user.click(stopWord);
    await user.dblClick(stopWord);
    expect(stopWord).toHaveAttribute('aria-pressed', 'true');

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(stopWord).toHaveAttribute('aria-pressed', 'false');

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true });
    expect(stopWord).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: /Cut para-2/i }));
    await user.click(screen.getByRole('button', { name: /Undo cut/i }));
    await user.click(screen.getByRole('button', { name: /Redo cut/i }));

    // Transport switches & keyboard play
    fireEvent.keyDown(window, { key: ' ' });
    const videoEl = container.querySelector('video');
    if (videoEl) {
      fireEvent.ended(videoEl);
    }
    fireEvent.keyDown(window, { key: ' ' });
    await user.click(screen.getByRole('button', { name: /Pause video/i }));
    await user.selectOptions(screen.getByLabelText(/Playback speed/i), '1.5');
    await user.click(screen.getByRole('switch', { name: /Show cuts/i }));
    await user.click(screen.getByRole('switch', { name: /Skip cuts/i }));

    // Captions preview, Safe Zones, Shortcuts, Export Drawer (captions OFF default -> toggle ON -> Export)
    await user.click(screen.getByRole('button', { name: /Captions:/i }));
    await user.click(screen.getByRole('button', { name: /Safe zones/i }));
    await user.selectOptions(screen.getByLabelText(/Safe zone platform/i), 'tiktok');
    await user.click(screen.getByRole('button', { name: /Shortcuts/i }));
    fireEvent.keyDown(window, { key: '?' });

    await user.click(screen.getByRole('button', { name: /^Export$/i }));
    const burnCheckbox = screen.getByLabelText(/Burn captions into MP4/i);
    expect(burnCheckbox).not.toBeChecked();
    await user.click(burnCheckbox);
    await user.selectOptions(screen.getByLabelText(/Aspect Ratio/i), '16:9');
    await user.selectOptions(screen.getByLabelText(/Caption Style/i), 'look-bold');
    await user.click(screen.getByRole('button', { name: /Export MP4 \(NVENC\)/i }));

    await user.click(screen.getByRole('button', { name: /Upload video/i }));
    await user.upload(
      screen.getByLabelText(/Upload raw video file/i),
      new File(['raw'], 'raw.mp4', { type: 'video/mp4' }),
    );

    await expectNoA11yViolations(container);
  });

  it('renders ViralClipperView with playable short clips, hook variants, YouTube import, and empty states', async () => {
    window.history.replaceState({}, '', '/clipper?assetId=asset-1');
    const user = userEvent.setup();
    const { container, unmount } = render(<ViralClipperView initialData={mockSnapshot} />);

    await user.click(screen.getByRole('button', { name: /Select local MP4/i }));
    await user.upload(
      screen.getByLabelText(/Upload long-form video/i),
      new File(['long'], 'long.mp4', { type: 'video/mp4' }),
    );
    await user.selectOptions(screen.getByLabelText(/Source video:/i), 'asset-1');
    await user.selectOptions(screen.getByLabelText(/Target clips:/i), '12');

    await user.type(
      screen.getByLabelText(/Paste YouTube URL/i),
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    );
    await user.click(screen.getByRole('button', { name: /Import YouTube Video/i }));
    await user.click(screen.getByRole('button', { name: /Find Viral Clips/i }));
    await user.click(screen.getByRole('button', { name: /Export Short MP4/i }));
    await user.click(screen.getByRole('button', { name: /3 Hook Variants/i }));
    await user.click(screen.getByRole('button', { name: /^Win$/i }));

    await expectNoA11yViolations(container);
    unmount();

    // Empty Day-1 state verification across all 3 core MVP views
    const emptySnap: StudioSnapshot = {
      ...mockSnapshot,
      looks: [],
      assets: [],
      clips: [],
      hookVariants: [],
      settings: { ...mockSnapshot.settings, aiProvider: 'gemini' },
      workerHealth: {
        status: 'offline',
        cudaAvailable: false,
        gpuName: 'CPU',
        nvencAvailable: false,
      },
    };
    const pEmpty = render(<ProjectsHubView initialData={emptySnap} />);
    expect(screen.getByText(/No videos uploaded yet/i)).toBeInTheDocument();
    pEmpty.unmount();

    const eEmpty = render(<VideoEditorView initialData={emptySnap} />);
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true });
    fireEvent.keyDown(screen.getByLabelText(/Upload raw video file/i), { key: ' ' });
    await user.click(screen.getByRole('button', { name: /Captions:/i }));
    await user.click(screen.getByRole('button', { name: /^Export$/i }));
    eEmpty.unmount();

    // Missing asset match + non-winner variant + no-look captions overlay + empty YouTube form submit
    const orphanSnap: StudioSnapshot = {
      ...mockSnapshot,
      looks: [],
      assets: [],
      hookVariants: mockSnapshot.hookVariants.map((v) => ({ ...v, isWinner: false })),
    };
    window.history.replaceState({}, '', '/clipper');
    const cOrphan = render(<ViralClipperView initialData={orphanSnap} />);
    await user.click(screen.getByRole('button', { name: /Import YouTube Video/i }));
    cOrphan.unmount();

    window.history.replaceState({}, '', '/editor?assetId=non-existent');
    const eNoLook = render(<VideoEditorView initialData={orphanSnap} />);
    await user.click(screen.getByRole('button', { name: /Captions:/i }));
    eNoLook.unmount();
  });
});
