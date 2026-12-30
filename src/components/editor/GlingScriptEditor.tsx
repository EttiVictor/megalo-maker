'use client';

import React, { useMemo, useState } from 'react';
import { Scissors, Search, Sparkles } from 'lucide-react';
import { groupWordsIntoParagraphs } from '@/lib/nle/paragraphs';
import type { EditDecisionList } from '@/types/studio';

export interface GlingScriptEditorProps {
  edl: EditDecisionList | null;
  activeWordId: string | null;
  showCuts: boolean;
  onSeekToMs: (ms: number) => void;
  onToggleWordCut: (wordId: string) => void;
  onToggleParagraphCut: (wordIds: string[]) => void;
  onAutoCutFillers?: () => void;
}

export function GlingScriptEditor({
  edl,
  activeWordId,
  showCuts,
  onSeekToMs,
  onToggleWordCut,
  onToggleParagraphCut,
  onAutoCutFillers,
}: GlingScriptEditorProps) {
  const [searchQuery, setSearchQuery] = useState('');

  const paragraphs = useMemo(
    () => (edl ? groupWordsIntoParagraphs(edl.words, 650) : []),
    [edl],
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleParagraphs = useMemo(() => {
    if (!normalizedQuery) return paragraphs;
    return paragraphs.filter((p) =>
      p.words.some((w) => w.word.toLowerCase().includes(normalizedQuery)),
    );
  }, [paragraphs, normalizedQuery]);

  const cutSegmentCount = edl ? edl.segments.filter((s) => !s.keep).length : 0;

  return (
    <section className="glass-card stack-md" aria-labelledby="gling-script-heading">
      <div className="row-between">
        <div>
          <h2 id="gling-script-heading" style={{ fontSize: '1.15rem' }}>
            Script
          </h2>
          <p className="text-muted">
            Click a word to jump video · Double-click (or press X) to cut · Click ✂ to cut a full
            paragraph
          </p>
        </div>

        <div className="row-wrap">
          {onAutoCutFillers ? (
            <button type="button" className="btn" onClick={onAutoCutFillers}>
              <Sparkles size={15} aria-hidden="true" />
              <span>Enhance</span>
            </button>
          ) : null}
          <span className="pill-badge">{cutSegmentCount} Cuts</span>
        </div>
      </div>

      <div className="row-wrap">
        <Search size={16} aria-hidden="true" />
        <label htmlFor="script-search-input" className="sr-only">
          Search transcript text
        </label>
        <input
          id="script-search-input"
          type="search"
          className="input-field"
          style={{ flex: 1 }}
          placeholder="Search words in your script..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

      {!edl || edl.words.length === 0 ? (
        <p className="text-secondary" style={{ paddingBlock: '2rem', textAlign: 'center' }}>
          Upload or select a video to edit its transcript like a document.
        </p>
      ) : (
        <div className="script-prose-scroll" role="region" aria-label="Transcript paragraphs">
          {visibleParagraphs.map((para) => {
            const wordsToRender = showCuts ? para.words : para.words.filter((w) => !w.cut);
            if (wordsToRender.length === 0) {
              return null;
            }
            const paraWordIds = para.words.map((w) => w.id);
            return (
              <div key={para.id} className="script-paragraph">
                <button
                  type="button"
                  className="para-cut-btn"
                  aria-label={para.allCut ? `Restore ${para.id}` : `Cut ${para.id}`}
                  aria-pressed={para.allCut}
                  title={para.allCut ? 'Restore entire paragraph' : 'Cut entire paragraph'}
                  onClick={() => onToggleParagraphCut(paraWordIds)}
                >
                  <Scissors size={14} aria-hidden="true" />
                </button>

                <p className="prose-paragraph-body">
                  {wordsToRender.map((w) => {
                    const isActive = w.id === activeWordId;
                    const isCut = Boolean(w.cut);
                    const cls = [
                      'prose-word',
                      isActive ? 'prose-word-active' : '',
                      isCut ? 'prose-word-cut' : '',
                    ]
                      .filter(Boolean)
                      .join(' ');

                    return (
                      <button
                        key={w.id}
                        type="button"
                        className={cls}
                        aria-pressed={isCut}
                        onClick={() => onSeekToMs(w.startMs)}
                        onDoubleClick={() => onToggleWordCut(w.id)}
                        onKeyDown={(ev) => {
                          if (ev.key.toLowerCase() === 'x' || ev.key === 'Backspace') {
                            ev.preventDefault();
                            onToggleWordCut(w.id);
                          }
                        }}
                      >
                        {w.word}
                      </button>
                    );
                  })}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
