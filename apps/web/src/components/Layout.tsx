import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  Headphones,
  Library,
  BarChart3,
  Award,
  Settings,
  Sun,
  Moon,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  CloudOff,
  RefreshCw,
  ChevronRight,
  Search,
  Palette,
} from 'lucide-react';
import { BrandMark } from './BrandMark';
import { BackdropLayer } from './BackdropLayer';
import { QuickLookupModal } from './QuickLookupModal';
import { api, reviewQueue, usePendingSyncStatus } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';
import { useTheme } from '../lib/theme';
import { toast } from '../store/useToastStore';

interface NavItem {
  to: string;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: '今日学习', shortLabel: '学习', icon: BookOpen },
  { to: '/practice', label: '拼写听音', shortLabel: '练习', icon: Headphones },
  { to: '/decks', label: '词书词库', shortLabel: '词书', icon: Library },
  { to: '/stats', label: '学习统计', shortLabel: '统计', icon: BarChart3 },
  { to: '/leaderboard', label: '好友排行', shortLabel: '排行', icon: Award },
];

const ROUTE_TITLES: Record<string, string> = {
  '/': '今日学习',
  '/practice': '拼写与听音',
  '/decks': '词书与词库',
  '/stats': '学习统计',
  '/leaderboard': '好友排行',
  '/settings': '偏好设置',
};

const DECK_FALLBACK_TITLES: Record<string, string> = {
  'deck-cet4': 'CET-4 四级核心',
  'deck-cet6': 'CET-6 六级高频',
  'deck-kaoyan': '考研核心词汇',
  'deck-ielts': '雅思核心高分',
  'deck-toefl': '托福与高阶精选',
  'deck-custom': '我的私人词库',
};

export const Layout: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const patchSettings = useAuthStore((s) => s.patchSettings);
  const logout = useAuthStore((s) => s.logout);
  const { isDark, toggleLightDark } = useTheme();
  const syncStatus = usePendingSyncStatus();

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('yesword-rail-collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [lookupOpen, setLookupOpen] = useState(false);

  // Global Cmd/Ctrl + K Quick Dictionary Palette shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setLookupOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const { data: decksData } = useQuery({
    queryKey: ['decks'],
    queryFn: api.getDecks,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });

  const activeDeck = decksData?.decks.find((d) => d.isActive || d.id === user?.activeDeckId);
  const activeDeckFallbackTitle =
    activeDeck?.title ||
    (user?.activeDeckId ? DECK_FALLBACK_TITLES[user.activeDeckId] : undefined) ||
    '精选词书';

  const handleToggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('yesword-rail-collapsed', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleQuickThemeToggle = () => {
    const nextTheme = toggleLightDark();
    patchSettings({ theme: nextTheme });
    api.updateMe({ settings: { theme: nextTheme } }).catch(() => undefined);
  };

  const handleLogout = () => {
    reviewQueue.clear();
    queryClient.clear();
    logout();
    toast.info('已退出当前账号');
    navigate('/auth', { replace: true });
  };

  const pageTitle = ROUTE_TITLES[location.pathname] ?? 'YESword';
  const avatarInitial = (user?.displayName || user?.username || 'Y').slice(0, 1).toUpperCase();

  return (
    <div className="relative min-h-dvh">
      <BackdropLayer />
      <div className="relative z-10 min-h-dvh flex bg-[var(--bg-canvas)] app-shell-bg text-[var(--ink-primary)]">
        {/* Tablet Compact Rail (md) & Desktop Collapsible Editorial Rail (lg+) */}
        <aside
          className={`editorial-rail hidden md:flex flex-col shrink-0 bg-[var(--bg-sidebar)] border-r border-[var(--border-hairline)] sticky top-0 h-dvh transition-[width] duration-200 ease-out z-30 w-[74px] ${
            collapsed ? 'lg:w-[74px]' : 'lg:w-[244px]'
          }`}
        >
        {/* Brand Header */}
        <div className="h-16 px-4 flex items-center justify-center lg:justify-between gap-2">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="flex items-center gap-2.5 min-w-0 group text-left"
            title="YESword 今日学习"
          >
            <BrandMark size={30} className="shrink-0 transition-transform duration-200 group-hover:scale-[1.03]" />
            {!collapsed && (
              <div className="hidden lg:block min-w-0">
                <div className="font-serif-editorial text-[19px] font-medium tracking-[-0.02em] leading-none text-[var(--ink-primary)]">
                  YESword
                </div>
                <div className="text-[11px] text-[var(--ink-muted)] mt-0.5 tracking-wide">
                  FSRS 深度记忆
                </div>
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={handleToggleCollapse}
            title={collapsed ? '展开侧栏' : '收起侧栏'}
            aria-label={collapsed ? '展开侧栏' : '收起侧栏'}
            className="hidden lg:inline-flex p-1.5 rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-surface)]/70 transition-colors"
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* Quick Dictionary Lookup Trigger (Desktop expanded & Tablet/Collapsed icon) */}
        <div className="px-2.5 lg:px-3 mb-2.5">
          <button
            type="button"
            onClick={() => setLookupOpen(true)}
            title="快速查词 (⌘K)"
            aria-label="快速查词"
            className={`w-full flex items-center gap-2.5 py-2 rounded-xl bg-[var(--bg-surface)]/80 hover:bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors justify-center px-0 ${
              collapsed ? 'lg:justify-center lg:px-0' : 'lg:justify-between lg:px-3'
            }`}
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <Search className="w-4 h-4 text-[var(--ink-muted)] shrink-0" />
              {!collapsed && <span className="hidden lg:inline text-[13px] truncate">快速查词</span>}
            </span>
            {!collapsed && (
              <kbd className="hidden lg:inline-flex items-center px-1.5 py-0.5 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-hairline)] font-mono-num text-[10.5px] text-[var(--ink-muted)] shrink-0">
                ⌘K
              </kbd>
            )}
          </button>
        </div>

        {/* Active Deck Pill (expanded desktop rail only) */}
        {!collapsed && (
          <div className="hidden lg:block px-3 mb-3">
            <button
              type="button"
              onClick={() => navigate('/decks')}
              className="w-full text-left px-3 py-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] transition-colors group"
            >
              <div className="flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
                <span>当前在学词书</span>
                <ChevronRight className="w-3.5 h-3.5 opacity-60 group-hover:translate-x-0.5 transition-transform" />
              </div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-[var(--ink-primary)] truncate">
                  {activeDeckFallbackTitle}
                </span>
                {activeDeck && (
                  <span className="font-mono-num text-[11px] text-[var(--accent)] shrink-0">
                    {activeDeck.learnedWords}/{activeDeck.totalWords}
                  </span>
                )}
              </div>
            </button>
          </div>
        )}

        {/* Primary Navigation */}
        <nav className="flex-1 px-2.5 py-1 space-y-1 overflow-y-auto" aria-label="主导航">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                title={item.label}
                className={({ isActive }) =>
                  `relative flex items-center gap-3 rounded-xl py-2.5 text-[14px] transition-colors justify-center px-0 ${
                    collapsed ? 'lg:justify-center lg:px-0' : 'lg:justify-start lg:px-3'
                  } ${
                    isActive
                      ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] font-medium shadow-[0_1px_2px_rgba(31,30,29,0.05)] border border-[var(--border-hairline)]'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-surface)]/55 border border-transparent'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      className={`w-[18px] h-[18px] shrink-0 transition-colors ${
                        isActive ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]'
                      }`}
                    />
                    {!collapsed && <span className="hidden lg:inline truncate">{item.label}</span>}
                    {!collapsed && isActive && (
                      <span className="hidden lg:inline-block ml-auto w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
                    )}
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* Bottom Utility Area */}
        <div className="p-2.5 border-t border-[var(--border-hairline)] space-y-1">
          {syncStatus.pendingCount > 0 && (
            <button
              type="button"
              onClick={() => void reviewQueue.flush()}
              title="点击重试同步学习记录"
              className={`w-full flex items-center gap-2.5 py-2 rounded-xl text-xs bg-[var(--ochre-soft)] text-[var(--ochre)] transition-colors justify-center px-0 ${
                collapsed ? 'lg:justify-center lg:px-0' : 'lg:justify-start lg:px-3'
              }`}
            >
              {syncStatus.isSyncing ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <CloudOff className="w-3.5 h-3.5 shrink-0" />
              )}
              {!collapsed && (
                <span className="hidden lg:inline truncate font-mono-num">
                  {syncStatus.isSyncing
                    ? `正在同步 ${syncStatus.pendingCount} 条`
                    : `待同步 ${syncStatus.pendingCount} 条`}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={handleQuickThemeToggle}
            title={isDark ? '切换至日间羊皮纸' : '切换至深焙暖炭'}
            className={`w-full flex items-center gap-3 py-2 rounded-xl text-[13.5px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-surface)]/60 transition-colors justify-center px-0 ${
              collapsed ? 'lg:justify-center lg:px-0' : 'lg:justify-start lg:px-3'
            }`}
          >
            {isDark ? (
              <Sun className="w-[17px] h-[17px] shrink-0 text-[var(--accent)]" />
            ) : (
              <Moon className="w-[17px] h-[17px] shrink-0 text-[var(--ink-muted)]" />
            )}
            {!collapsed && <span className="hidden lg:inline">{isDark ? '日间羊皮纸' : '深焙暖炭'}</span>}
          </button>

          <button
            type="button"
            onClick={() => navigate('/settings#appearance')}
            title="外观与画布工坊"
            className={`w-full flex items-center gap-3 py-2 rounded-xl text-[13.5px] transition-colors justify-center px-0 ${
              collapsed ? 'lg:justify-center lg:px-0' : 'lg:justify-start lg:px-3'
            } ${
              location.pathname === '/settings' && location.hash === '#appearance'
                ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] font-medium border border-[var(--border-hairline)]'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-surface)]/60 border border-transparent'
            }`}
          >
            <Palette className="w-[17px] h-[17px] shrink-0 text-[var(--accent)]" />
            {!collapsed && <span className="hidden lg:inline">外观工坊</span>}
          </button>

          <NavLink
            to="/settings"
            title="偏好设置"
            className={({ isActive }) =>
              `flex items-center gap-3 py-2 rounded-xl text-[13.5px] transition-colors justify-center px-0 ${
                collapsed ? 'lg:justify-center lg:px-0' : 'lg:justify-start lg:px-3'
              } ${
                isActive
                  ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] font-medium border border-[var(--border-hairline)]'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-surface)]/60 border border-transparent'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <Settings
                  className={`w-[17px] h-[17px] shrink-0 ${
                    isActive ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]'
                  }`}
                />
                {!collapsed && <span className="hidden lg:inline">偏好设置</span>}
              </>
            )}
          </NavLink>

          {/* User Profile Pill */}
          <div
            className={`mt-1.5 pt-2 border-t border-[var(--border-hairline)] flex items-center gap-2.5 justify-center ${
              collapsed ? 'lg:justify-center' : 'lg:justify-between lg:px-2'
            }`}
          >
            <button
              type="button"
              onClick={() => navigate('/settings')}
              className="flex items-center gap-2.5 min-w-0 lg:flex-1 text-left group"
              title={user ? `${user.displayName} (@${user.username})` : undefined}
            >
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-medium shrink-0 shadow-xs"
                style={{ backgroundColor: user?.avatarColor || '#D97757' }}
              >
                {avatarInitial}
              </div>
              {!collapsed && (
                <div className="hidden lg:block min-w-0">
                  <div className="text-[13px] font-medium text-[var(--ink-primary)] truncate group-hover:text-[var(--accent)] transition-colors">
                    {user?.displayName || user?.username}
                  </div>
                  <div className="text-[11px] text-[var(--ink-muted)] truncate font-mono-num">
                    @{user?.username}
                  </div>
                </div>
              )}
            </button>

            {!collapsed && (
              <button
                type="button"
                onClick={handleLogout}
                title="退出登录"
                aria-label="退出登录"
                className="hidden lg:inline-flex p-1.5 rounded-lg text-[var(--ink-muted)] hover:text-[var(--clay)] hover:bg-[var(--clay-soft)] transition-colors shrink-0"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile Minimal Top Bar (phones < 768px) */}
        <header className="editorial-mobile-bar md:hidden sticky top-0 z-30 h-14 px-4 flex items-center justify-between bg-[var(--bg-canvas)]/88 backdrop-blur-md border-b border-[var(--border-hairline)]">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="flex items-center gap-2"
          >
            <BrandMark size={26} />
            <span className="font-serif-editorial text-[17px] font-medium tracking-[-0.015em]">
              YESword
            </span>
            <span className="text-[var(--ink-muted)] text-xs mx-0.5">·</span>
            <span className="text-xs text-[var(--ink-secondary)] font-medium">{pageTitle}</span>
          </button>

          <div className="flex items-center gap-1">
            {syncStatus.pendingCount > 0 && (
              <button
                type="button"
                onClick={() => void reviewQueue.flush()}
                className="p-2 rounded-lg text-[var(--ochre)]"
                aria-label="同步待提交记录"
              >
                <RefreshCw className={`w-4 h-4 ${syncStatus.isSyncing ? 'animate-spin' : ''}`} />
              </button>
            )}
            <button
              type="button"
              onClick={() => setLookupOpen(true)}
              aria-label="快速查词"
              title="快速查词 (⌘K)"
              className="p-2 rounded-lg text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors"
            >
              <Search className="w-[18px] h-[18px]" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/settings#appearance')}
              aria-label="外观与画布定制"
              title="外观与画布工坊"
              className="p-2 rounded-lg text-[var(--ink-secondary)] hover:text-[var(--accent)] transition-colors"
            >
              <Palette className="w-[18px] h-[18px]" />
            </button>
            <button
              type="button"
              onClick={handleQuickThemeToggle}
              aria-label="切换明暗主题"
              className="p-2 rounded-lg text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors"
            >
              {isDark ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
            </button>
            <NavLink
              to="/settings"
              aria-label="设置"
              className={({ isActive }) =>
                `p-2 rounded-lg transition-colors ${
                  isActive ? 'text-[var(--accent)]' : 'text-[var(--ink-secondary)]'
                }`
              }
            >
              <Settings className="w-[18px] h-[18px]" />
            </NavLink>
          </div>
        </header>

        {/* Page Canvas */}
        <main className="flex-1 w-full pb-24 md:pb-10">
          <Outlet />
        </main>

        {/* Mobile Bottom Navigation Bar (phones < 768px) */}
        <nav
          aria-label="移动端导航"
          className="editorial-mobile-bar md:hidden fixed bottom-0 inset-x-0 z-30 bg-[var(--bg-canvas)]/92 backdrop-blur-lg border-t border-[var(--border-hairline)] pb-safe"
        >
          <div className="grid grid-cols-5 h-15 px-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) =>
                    `flex flex-col items-center justify-center gap-0.5 text-[11px] transition-colors ${
                      isActive
                        ? 'text-[var(--accent)] font-medium'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <div
                        className={`px-3 py-1 rounded-full transition-colors ${
                          isActive ? 'bg-[var(--accent-soft)]' : ''
                        }`}
                      >
                        <Icon className="w-[18px] h-[18px]" />
                      </div>
                      <span>{item.shortLabel}</span>
                    </>
                  )}
                </NavLink>
              );
            })}
          </div>
        </nav>
      </div>

      {/* Global Quick Dictionary Command Palette */}
      <QuickLookupModal open={lookupOpen} onClose={() => setLookupOpen(false)} />
      </div>
    </div>
  );
};
