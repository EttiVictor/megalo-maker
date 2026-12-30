import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GlingScriptEditor } from '@/components/editor/GlingScriptEditor';
import { FilmstripTimeline, formatTimecode } from '@/components/editor/FilmstripTimeline';
import { buildInitialEdlFromTranscript } from '@/lib/nle/edl';
import { expectNoA11yViolations } from '../setup';

const sampleEdl = buildInitialEdlFromTranscript({
  words: [
    { id: 'w1', word: 'Um', startMs: 0, endMs: 250, confidence: 0.85, cut: true, reason: 'filler' },
    { id: 'w2', word: 'Welcome', startMs: 1100, endMs: 1500, confidence: 0.99 },
    { id: 'w3', word: 'back.', startMs: 1510, endMs: 1900, confidence: 0.99 },
  ],
  silences: [{ startMs: 250, endMs: 1100 }],
  sourceDurationMs: 2500,
  aspectRatio: '9:16',
  lookId: 'look-staple',
});

describe('GlingScriptEditor & FilmstripTimeline (TDD + WCAG 2.2 AA)', () => {
  it('renders clean prose paragraphs, supports click-to-seek, double-click/X-to-cut, paragraph cut, search, and showCuts', async () => {
    const user = userEvent.setup();
    const onSeek = vi.fn();
    const onToggleWord = vi.fn();
    const onTogglePara = vi.fn();
    const onEnhance = vi.fn();

    const { container, rerender } = render(
      <GlingScriptEditor
        edl={sampleEdl}
        activeWordId="w2"
        showCuts={true}
        onSeekToMs={onSeek}
        onToggleWordCut={onToggleWord}
        onToggleParagraphCut={onTogglePara}
        onAutoCutFillers={onEnhance}
      />,
    );

    expect(screen.getByText('Um')).toBeInTheDocument();
    const welcomeBtn = screen.getByRole('button', { name: 'Welcome' });
    await user.click(welcomeBtn);
    expect(onSeek).toHaveBeenCalledWith(1100);

    await user.dblClick(welcomeBtn);
    expect(onToggleWord).toHaveBeenCalledWith('w2');

    fireEvent.keyDown(welcomeBtn, { key: 'x' });
    expect(onToggleWord).toHaveBeenCalledTimes(2);

    await user.click(screen.getByRole('button', { name: /Cut para-2/i }));
    expect(onTogglePara).toHaveBeenCalledWith(['w2', 'w3']);

    await user.click(screen.getByRole('button', { name: /Enhance/i }));
    expect(onEnhance).toHaveBeenCalledTimes(1);

    await user.type(screen.getByLabelText(/Search transcript text/i), 'Welcome');
    expect(screen.queryByText('Um')).not.toBeInTheDocument();

    await expectNoA11yViolations(container);

    // Hide cut words when showCuts=false and test empty EDL state
    rerender(
      <GlingScriptEditor
        edl={sampleEdl}
        activeWordId={null}
        showCuts={false}
        onSeekToMs={onSeek}
        onToggleWordCut={onToggleWord}
        onToggleParagraphCut={onTogglePara}
      />,
    );
    expect(screen.queryByText('Um')).not.toBeInTheDocument();

    rerender(
      <GlingScriptEditor
        edl={null}
        activeWordId={null}
        showCuts={true}
        onSeekToMs={onSeek}
        onToggleWordCut={onToggleWord}
        onToggleParagraphCut={onTogglePara}
      />,
    );
    expect(screen.getByText(/Upload or select a video/i)).toBeInTheDocument();
  });

  it('renders FilmstripTimeline with transport controls, switches, speed selector, and zero a11y violations', async () => {
    const user = userEvent.setup();
    const onTogglePlay = vi.fn();
    const onChangeRate = vi.fn();
    const onToggleShow = vi.fn();
    const onToggleSkip = vi.fn();
    const onSeek = vi.fn();
    const onUndo = vi.fn();
    const onRedo = vi.fn();

    expect(formatTimecode(65_430)).toBe('01:05.43');

    const { container } = render(
      <FilmstripTimeline
        edl={sampleEdl}
        filmstripUrl="/api/stream?path=strip.webp"
        playheadMs={1200}
        keptDurationMs={1600}
        isPlaying={false}
        playbackRate={1}
        showCuts={true}
        skipCuts={true}
        canUndo={true}
        canRedo={true}
        onTogglePlay={onTogglePlay}
        onChangeRate={onChangeRate}
        onToggleShowCuts={onToggleShow}
        onToggleSkipCuts={onToggleSkip}
        onSeekMs={onSeek}
        onUndo={onUndo}
        onRedo={onRedo}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Play video/i }));
    expect(onTogglePlay).toHaveBeenCalledTimes(1);

    await user.selectOptions(screen.getByLabelText(/Playback speed/i), '1.5');
    expect(onChangeRate).toHaveBeenCalledWith(1.5);

    await user.click(screen.getByRole('switch', { name: /Show cuts/i }));
    expect(onToggleShow).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('switch', { name: /Skip cuts/i }));
    expect(onToggleSkip).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText(/Timeline Playhead Scrubber/i), {
      target: { value: '1500' },
    });
    expect(onSeek).toHaveBeenCalledWith(1500);

    await user.click(screen.getByRole('button', { name: /Undo cut/i }));
    await user.click(screen.getByRole('button', { name: /Redo cut/i }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onRedo).toHaveBeenCalledTimes(1);

    await expectNoA11yViolations(container);
  });
});
