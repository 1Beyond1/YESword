import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Save,
  Sun,
  Moon,
  Monitor,
  Volume2,
  Smartphone,
  RefreshCw,
  LogOut,
  Check,
  ShieldCheck,
  Download,
  FileSpreadsheet,
  FileJson,
  Eye,
  EyeOff,
  Loader2,
} from 'lucide-react';
import type { UserSettings } from '@yesword/shared';
import { api, ApiError, reviewQueue, usePendingSyncStatus } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';
import { useTheme, type ThemePreference } from '../lib/theme';
import { toast } from '../store/useToastStore';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const SwitchRow: React.FC<{
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ label, description, checked, onChange }) => (
  <div className="flex items-center justify-between gap-4 py-3.5">
    <div>
      <div className="text-sm font-medium text-[var(--ink-primary)]">{label}</div>
      <div className="text-xs text-[var(--ink-muted)] mt-0.5">{description}</div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
        checked ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
      }`}
    >
      <span
        className={`block w-4.5 h-4.5 rounded-full bg-white shadow-xs transition-transform ${
          checked ? 'translate-x-[22px]' : 'translate-x-[3px]'
        }`}
      />
    </button>
  </div>
);

export const SettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const updateUser = useAuthStore((s) => s.updateUser);
  const patchSettings = useAuthStore((s) => s.patchSettings);
  const logout = useAuthStore((s) => s.logout);
  const { setTheme } = useTheme();
  const syncStatus = usePendingSyncStatus();

  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [dailyNewLimit, setDailyNewLimit] = useState(user?.settings?.dailyNewLimit ?? 20);
  const [dailyReviewLimit, setDailyReviewLimit] = useState(user?.settings?.dailyReviewLimit ?? 60);
  const [accent, setAccent] = useState<'us' | 'uk'>(user?.settings?.accent ?? 'us');
  const [autoPlayAudio, setAutoPlayAudio] = useState(user?.settings?.autoPlayAudio ?? true);
  const [showPhonetic, setShowPhonetic] = useState(user?.settings?.showPhonetic ?? true);
  const [showContextTranslation, setShowContextTranslation] = useState(
    user?.settings?.showContextTranslation ?? false
  );
  const [selectedTheme, setSelectedTheme] = useState<ThemePreference>(
    user?.settings?.theme ?? 'light'
  );

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);

  // Security & Data Export state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'csv' | 'json' | null>(null);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.displayName);
    setBio(user.bio);
    setDailyNewLimit(user.settings.dailyNewLimit);
    setDailyReviewLimit(user.settings.dailyReviewLimit);
    setAccent(user.settings.accent);
    setAutoPlayAudio(user.settings.autoPlayAudio);
    setShowPhonetic(user.settings.showPhonetic);
    setShowContextTranslation(user.settings.showContextTranslation);
    setSelectedTheme(user.settings.theme);
  }, [user]);

  useEffect(() => {
    setIsStandalone(
      window.matchMedia('(display-mode: standalone)').matches ||
        ('standalone' in navigator && Boolean((navigator as { standalone?: boolean }).standalone))
    );

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  const persistSettings = async (partial: Partial<UserSettings>, silent = false) => {
    patchSettings(partial);
    try {
      const res = await api.updateMe({ settings: partial });
      updateUser(res.user);
      if (!silent) toast.success('偏好设置已保存');
      if (partial.dailyNewLimit !== undefined || partial.dailyReviewLimit !== undefined) {
        void queryClient.invalidateQueries({ queryKey: ['study-session'] });
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : '保存设置失败');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      toast.warning('昵称不能为空');
      return;
    }
    setSavingProfile(true);
    try {
      const res = await api.updateMe({
        displayName: displayName.trim(),
        bio: bio.trim(),
      });
      updateUser(res.user);
      void queryClient.invalidateQueries({ queryKey: ['leaderboard'] });
      toast.success('个人资料已更新');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : '更新资料失败');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveStudyPlan = async () => {
    setSavingPlan(true);
    try {
      await persistSettings({ dailyNewLimit, dailyReviewLimit });
    } finally {
      setSavingPlan(false);
    }
  };

  const handleSelectTheme = (next: ThemePreference) => {
    setSelectedTheme(next);
    setTheme(next);
    void persistSettings({ theme: next }, true);
  };

  const handleInstallPwa = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    const choice = await installEvent.userChoice;
    if (choice.outcome === 'accepted') {
      toast.success('YESword 已添加到桌面');
      setInstallEvent(null);
    }
  };

  const handleLogout = () => {
    reviewQueue.clear();
    queryClient.clear();
    logout();
    toast.info('已退出登录');
    navigate('/auth', { replace: true });
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword || !newPassword) {
      toast.warning('请完整填写当前密码与新密码');
      return;
    }
    if (newPassword.length < 6) {
      toast.warning('新密码长度至少为 6 位');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.warning('两次输入的新密码不一致');
      return;
    }
    setChangingPassword(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('登录密码已更新');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : '修改密码失败，请核对当前密码');
    } finally {
      setChangingPassword(false);
    }
  };

  const handleExport = async (format: 'csv' | 'json') => {
    if (exportingFormat) return;
    setExportingFormat(format);
    try {
      const { blob, filename } = await api.exportUserData(format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(
        format === 'csv'
          ? `已导出词表 CSV (${filename})`
          : `已导出完整备份 JSON (${filename})`
      );
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : '导出数据失败，请稍后重试');
    } finally {
      setExportingFormat(null);
    }
  };

  const isDemoAccount = user?.username.toLowerCase() === 'demo';

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-6 sm:pt-9 space-y-6">
      <header>
        <p className="font-mono-num text-[11px] uppercase tracking-[0.14em] text-[var(--accent)]">
          PREFERENCES · 偏好设置
        </p>
        <h1 className="mt-1 font-serif-editorial text-2xl sm:text-3xl font-medium tracking-[-0.02em]">
          个人资料与学习节奏
        </h1>
      </header>

      {/* 1. Profile */}
      <section className="paper-card rounded-2xl p-5 sm:p-7">
        <h2 className="font-serif-editorial text-lg font-medium mb-4">个人资料</h2>
        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="flex items-center gap-4 pb-3 border-b border-[var(--border-hairline)]">
            <div
              className="w-13 h-13 rounded-full flex items-center justify-center text-white font-serif-editorial text-xl font-medium shrink-0"
              style={{ backgroundColor: user?.avatarColor || '#D97757' }}
            >
              {(displayName || user?.username || 'Y').slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium text-[var(--ink-primary)] truncate">
                {displayName || user?.username}
              </div>
              <div className="text-xs font-mono-num text-[var(--ink-muted)] truncate">
                @{user?.username} · {user?.email}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                展示昵称
              </label>
              <input
                type="text"
                maxLength={24}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm text-[var(--ink-primary)]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                学习签名（展示于排行榜）
              </label>
              <input
                type="text"
                maxLength={80}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="例如：每天 20 词，保持阅读手感"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium transition-colors disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              {savingProfile ? '保存中…' : '保存资料'}
            </button>
          </div>
        </form>
      </section>

      {/* 2. Study Plan Sliders */}
      <section className="paper-card rounded-2xl p-5 sm:p-7 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-serif-editorial text-lg font-medium">每日学习计划</h2>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              建议保持从容的每日上限，比突击更能维持高记忆保持率
            </p>
          </div>
        </div>

        <div className="space-y-5">
          <div>
            <div className="flex items-center justify-between mb-2">
              <label htmlFor="daily-new-range" className="text-sm text-[var(--ink-primary)]">
                每日新词上限
              </label>
              <span className="px-2.5 py-0.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] font-mono-num text-xs font-medium">
                {dailyNewLimit} 词 / 天
              </span>
            </div>
            <input
              id="daily-new-range"
              type="range"
              min={5}
              max={100}
              step={5}
              value={dailyNewLimit}
              onChange={(e) => setDailyNewLimit(Number(e.target.value))}
              className="w-full editorial-range"
            />
            <div className="flex justify-between text-[11px] font-mono-num text-[var(--ink-muted)] mt-1">
              <span>5</span>
              <span>20（推荐）</span>
              <span>50</span>
              <span>100</span>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label htmlFor="daily-review-range" className="text-sm text-[var(--ink-primary)]">
                每日复习上限
              </label>
              <span className="px-2.5 py-0.5 rounded-lg bg-[var(--sage-soft)] text-[var(--sage)] font-mono-num text-xs font-medium">
                {dailyReviewLimit} 词 / 天
              </span>
            </div>
            <input
              id="daily-review-range"
              type="range"
              min={10}
              max={300}
              step={10}
              value={dailyReviewLimit}
              onChange={(e) => setDailyReviewLimit(Number(e.target.value))}
              className="w-full editorial-range"
            />
            <div className="flex justify-between text-[11px] font-mono-num text-[var(--ink-muted)] mt-1">
              <span>10</span>
              <span>60（推荐）</span>
              <span>150</span>
              <span>300</span>
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            disabled={savingPlan}
            onClick={() => void handleSaveStudyPlan()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium transition-colors disabled:opacity-60"
          >
            <Check className="w-3.5 h-3.5" />
            {savingPlan ? '应用中…' : '应用学习计划'}
          </button>
        </div>
      </section>

      {/* 3. Pronunciation & Card Experience */}
      <section className="paper-card rounded-2xl p-5 sm:p-7">
        <div className="flex items-center gap-2 mb-3">
          <Volume2 className="w-4 h-4 text-[var(--accent)]" />
          <h2 className="font-serif-editorial text-lg font-medium">发音与词卡体验</h2>
        </div>

        <div className="py-3.5 flex items-center justify-between gap-4 border-b border-[var(--border-hairline)]">
          <div>
            <div className="text-sm font-medium text-[var(--ink-primary)]">偏好发音口音</div>
            <div className="text-xs text-[var(--ink-muted)] mt-0.5">
              切换词卡朗读、听音模式与默认音标展示
            </div>
          </div>
          <div className="inline-flex p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] shrink-0">
            <button
              type="button"
              onClick={() => {
                setAccent('us');
                void persistSettings({ accent: 'us' }, true);
              }}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                accent === 'us'
                  ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                  : 'text-[var(--ink-secondary)]'
              }`}
            >
              美音 US
            </button>
            <button
              type="button"
              onClick={() => {
                setAccent('uk');
                void persistSettings({ accent: 'uk' }, true);
              }}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                accent === 'uk'
                  ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                  : 'text-[var(--ink-secondary)]'
              }`}
            >
              英音 UK
            </button>
          </div>
        </div>

        <div className="divide-y divide-[var(--border-hairline)]">
          <SwitchRow
            label="自动朗读单词"
            description="切换到新词卡时自动播放真人 / 语音发音"
            checked={autoPlayAudio}
            onChange={(next) => {
              setAutoPlayAudio(next);
              void persistSettings({ autoPlayAudio: next }, true);
            }}
          />
          <SwitchRow
            label="默认显示音标"
            description="在词卡英文主词下方展示国际音标"
            checked={showPhonetic}
            onChange={(next) => {
              setShowPhonetic(next);
              void persistSettings({ showPhonetic: next }, true);
            }}
          />
          <SwitchRow
            label="默认展开例句译文"
            description="关闭时例句中文将轻度雾化，帮助纯英文语境盲测"
            checked={showContextTranslation}
            onChange={(next) => {
              setShowContextTranslation(next);
              void persistSettings({ showContextTranslation: next }, true);
            }}
          />
        </div>
      </section>

      {/* 4. Appearance Theme Preview Cards */}
      <section className="paper-card rounded-2xl p-5 sm:p-7">
        <h2 className="font-serif-editorial text-lg font-medium mb-1">外观主题</h2>
        <p className="text-xs text-[var(--ink-muted)] mb-4">
          护眼暖调纸面配色，支持日间与夜间阅读切换
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {(
            [
              {
                key: 'light',
                label: '日间羊皮纸',
                desc: '#FAF9F5 温润纸感',
                icon: Sun,
                previewBg: '#FAF9F5',
                previewCard: '#FFFFFF',
                previewInk: '#1F1E1D',
              },
              {
                key: 'dark',
                label: '深焙暖炭',
                desc: '#1A1917 柔和夜读',
                icon: Moon,
                previewBg: '#1A1917',
                previewCard: '#252420',
                previewInk: '#F3F1EA',
              },
              {
                key: 'system',
                label: '跟随系统',
                desc: '随设备自动切换',
                icon: Monitor,
                previewBg: 'linear-gradient(135deg, #FAF9F5 50%, #1A1917 50%)',
                previewCard: '#F0EEE6',
                previewInk: '#D97757',
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = selectedTheme === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleSelectTheme(item.key)}
                className={`rounded-xl p-3.5 text-left border transition-all ${
                  active
                    ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/40 bg-[var(--accent-soft)]/35'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div
                  className="h-14 rounded-lg border border-black/10 p-2 flex flex-col justify-between mb-3"
                  style={{ background: item.previewBg }}
                >
                  <div className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-[#D97757]" />
                    <span
                      className="h-1.5 w-10 rounded-full opacity-35"
                      style={{ backgroundColor: item.previewInk }}
                    />
                  </div>
                  <div
                    className="h-5 rounded border border-black/10"
                    style={{ backgroundColor: item.previewCard }}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-[var(--ink-primary)] inline-flex items-center gap-1.5">
                    <Icon className="w-3.5 h-3.5 text-[var(--accent)]" />
                    {item.label}
                  </span>
                  {active && <Check className="w-3.5 h-3.5 text-[var(--accent)]" />}
                </div>
                <div className="text-[11px] text-[var(--ink-muted)] mt-0.5">{item.desc}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 5. Account Security & Data Export */}
      <section className="paper-card rounded-2xl p-5 sm:p-7 space-y-6">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
          <h2 className="font-serif-editorial text-lg font-medium">账号安全与数据导出</h2>
        </div>

        {/* Change Password Compact Form */}
        <div className="space-y-3.5 pb-6 border-b border-[var(--border-hairline)]">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <div className="text-sm font-medium text-[var(--ink-primary)]">修改登录密码</div>
              <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                {isDemoAccount
                  ? '当前为公共演示账号（demo），建议注册专属个人账号以自定义密码与独立保存数据'
                  : '定期更新密码以保障个人词库与学习进度安全'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowPasswords((v) => !v)}
              className="inline-flex items-center gap-1 text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)] transition-colors"
            >
              {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showPasswords ? '隐藏密码' : '显示密码'}</span>
            </button>
          </div>

          {isDemoAccount && (
            <div className="px-3.5 py-2.5 rounded-xl bg-[var(--ochre-soft)] border border-[var(--ochre)]/25 text-xs text-[var(--ochre)] leading-relaxed">
              内置演示账号 <span className="font-mono-num font-medium">demo</span> 受只读保护，服务端可能会拒绝修改其密码。
            </div>
          )}

          <form onSubmit={handleChangePassword} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type={showPasswords ? 'text' : 'password'}
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="当前密码"
                className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
              />
              <input
                type={showPasswords ? 'text' : 'password'}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="新密码（至少 6 位）"
                className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
              />
              <input
                type={showPasswords ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="确认新密码"
                className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={changingPassword || !currentPassword || !newPassword || !confirmPassword}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border-hairline)] hover:border-[var(--accent)] text-xs font-medium text-[var(--ink-primary)] transition-colors disabled:opacity-50"
              >
                {changingPassword ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    正在更新…
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    更新登录密码
                  </>
                )}
              </button>
            </div>
          </form>
        </div>

        {/* Export Learning Data */}
        <div className="space-y-3">
          <div>
            <div className="flex items-center gap-1.5 text-sm font-medium text-[var(--ink-primary)]">
              <Download className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>导出个人学习数据</span>
            </div>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5 leading-relaxed">
              随时带走你的全部记忆进度、收藏词条、个人助记笔记与打卡历史，真正拥有自己的数据。
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => void handleExport('csv')}
              className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] text-left transition-colors disabled:opacity-55 group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 rounded-lg bg-[var(--sage-soft)] text-[var(--sage)] shrink-0">
                  <FileSpreadsheet className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-[13px] font-medium text-[var(--ink-primary)] truncate">
                    导出词表 CSV
                  </div>
                  <div className="text-[11px] text-[var(--ink-muted)] truncate">
                    适配 Anki / Excel 表格
                  </div>
                </div>
              </div>
              {exportingFormat === 'csv' ? (
                <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin shrink-0" />
              ) : (
                <Download className="w-4 h-4 text-[var(--ink-muted)] group-hover:text-[var(--accent)] shrink-0 transition-colors" />
              )}
            </button>

            <button
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => void handleExport('json')}
              className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] text-left transition-colors disabled:opacity-55 group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] shrink-0">
                  <FileJson className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-[13px] font-medium text-[var(--ink-primary)] truncate">
                    导出完整备份 JSON
                  </div>
                  <div className="text-[11px] text-[var(--ink-muted)] truncate">
                    含 FSRS 参数、笔记与打卡记录
                  </div>
                </div>
              </div>
              {exportingFormat === 'json' ? (
                <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin shrink-0" />
              ) : (
                <Download className="w-4 h-4 text-[var(--ink-muted)] group-hover:text-[var(--accent)] shrink-0 transition-colors" />
              )}
            </button>
          </div>
        </div>
      </section>

      {/* 6. PWA & Sync Utility */}
      <section className="paper-card rounded-2xl p-5 sm:p-7 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="font-serif-editorial text-lg font-medium">PWA 安装与离线同步</h2>
          </div>

          {syncStatus.pendingCount > 0 ? (
            <button
              type="button"
              onClick={() => void reviewQueue.flush()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--ochre-soft)] text-[var(--ochre)] text-xs font-medium"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncStatus.isSyncing ? 'animate-spin' : ''}`} />
              立即同步 {syncStatus.pendingCount} 条待传记录
            </button>
          ) : (
            <span className="text-xs text-[var(--sage)] font-mono-num">● 云端记录已全部同步</span>
          )}
        </div>

        {isStandalone ? (
          <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
            你正在以独立 PWA 应用模式运行 YESword，已开启发音与界面离线缓存。
          </p>
        ) : installEvent ? (
          <div className="flex items-center justify-between gap-4 flex-wrap rounded-xl bg-[var(--bg-subtle)] p-4 border border-[var(--border-hairline)]">
            <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
              将 YESword 安装为桌面 / 主屏幕应用，获得全屏无干扰背词体验。
            </p>
            <button
              type="button"
              onClick={() => void handleInstallPwa()}
              className="px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium transition-colors"
            >
              立即安装应用
            </button>
          </div>
        ) : (
          <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
            <strong>iOS Safari：</strong>轻触底部分享按钮，选择「添加到主屏幕」。
            <br />
            <strong>Chrome / Edge：</strong>点击地址栏右侧「安装应用」图标即可固定到桌面。
          </p>
        )}

        <div className="pt-3 border-t border-[var(--border-hairline)] flex justify-end">
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[var(--clay)]/30 bg-[var(--clay-soft)]/60 hover:bg-[var(--clay-soft)] text-[var(--clay)] text-xs font-medium transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            退出当前账号
          </button>
        </div>
      </section>
    </div>
  );
};
