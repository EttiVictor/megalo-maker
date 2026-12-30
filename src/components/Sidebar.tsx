'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Flame,
  FolderOpen,
  Palette,
  Plus,
  Scissors,
  Settings,
} from 'lucide-react';
import { useStudioTheme } from './ThemeProvider';
import { ASSET_MANIFEST } from '@/lib/assets';

interface NavItem {
  href: string;
  label: string;
  icon: React.ReactNode;
}

const CORE_MVP_ITEMS: NavItem[] = [
  { href: '/', label: 'Projects', icon: <FolderOpen size={18} aria-hidden="true" /> },
  { href: '/editor', label: 'Editor', icon: <Scissors size={18} aria-hidden="true" /> },
  { href: '/clipper', label: 'Viral clips', icon: <Flame size={18} aria-hidden="true" /> },
  { href: '/settings', label: 'Settings', icon: <Settings size={18} aria-hidden="true" /> },
];

export function Sidebar() {
  const pathname = usePathname();
  const { theme, toggleTheme } = useStudioTheme();

  return (
    <aside className="studio-sidebar" aria-label="Studio sidebar">
      <div className="row-between">
        <Link href="/" className="row-wrap" aria-label="Megalo Maker home">
          <img
            src={ASSET_MANIFEST.logo.svg}
            width={32}
            height={32}
            alt={ASSET_MANIFEST.logo.alt}
          />
          <strong>Megalo Maker</strong>
        </Link>

        <button
          type="button"
          className="btn"
          onClick={toggleTheme}
          aria-label="Switch studio palette"
          title="Toggle Dreamy or Pro Dark palette"
        >
          <Palette size={16} aria-hidden="true" />
          <span>{theme === 'dreamy' ? 'Dreamy' : 'Pro Dark'}</span>
        </button>
      </div>

      <Link href="/editor" className="btn btn-primary">
        <Plus size={18} aria-hidden="true" />
        <span>New video</span>
      </Link>

      <nav aria-label="Primary studio navigation" className="stack-md">
        <div>
          <p className="nav-section-label">Core Studio</p>
          <ul className="nav-list">
            {CORE_MVP_ITEMS.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="nav-link"
                  aria-current={pathname === item.href ? 'page' : undefined}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </nav>

      <div role="status" aria-live="polite" className="pill-badge pill-hit">
        <span>Local Media Engine Ready</span>
      </div>
    </aside>
  );
}
