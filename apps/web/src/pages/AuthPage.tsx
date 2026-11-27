import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Eye, EyeOff, ArrowRight, Sun, Moon, Sparkles, BookOpen, Brain, CalendarCheck } from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { api, ApiError } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';
import { useTheme } from '../lib/theme';
import { toast } from '../store/useToastStore';

type AuthMode = 'login' | 'register';

export const AuthPage: React.FC = () => {
  const navigate = useNavigate();
  const setAuth = useAuthStore((s) => s.setAuth);
  const { isDark, toggleLightDark } = useTheme();

  const [mode, setMode] = useState<AuthMode>('login');
  const [inviteRequired, setInviteRequired] = useState(false);

  // Login fields
  const [account, setAccount] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register fields
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .health()
      .then((res) => {
        if (active && res.inviteRequired) {
          setInviteRequired(true);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!account.trim() || !loginPassword) {
      setErrorMsg('请输入账号和密码');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.login({
        account: account.trim(),
        password: loginPassword,
      });
      setAuth(res.token, res.user);
      toast.success(`欢迎回来，${res.user.displayName || res.user.username}`);
      navigate('/', { replace: true });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : '登录失败，请检查账号或密码');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!username.trim() || !email.trim() || regPassword.length < 6) {
      setErrorMsg('请完整填写用户名、邮箱，且密码不少于 6 位');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.register({
        username: username.trim(),
        email: email.trim(),
        password: regPassword,
        displayName: displayName.trim() || undefined,
        inviteCode: inviteCode.trim() || undefined,
      });
      setAuth(res.token, res.user);
      toast.success(`账号创建成功，欢迎加入 YESword`);
      navigate('/', { replace: true });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : '注册失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async () => {
    setErrorMsg(null);
    setDemoLoading(true);
    try {
      const res = await api.login({
        account: 'demo',
        password: 'yesword123',
      });
      setAuth(res.token, res.user);
      toast.success('已进入内置演示账号，随时体验完整功能');
      navigate('/', { replace: true });
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : '演示账号登录失败，请检查后端服务是否已启动'
      );
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--ink-primary)] flex flex-col lg:flex-row relative">
      {/* Top-right subtle theme toggle */}
      <button
        type="button"
        onClick={() => toggleLightDark()}
        aria-label="切换明暗模式"
        className="fixed top-4 right-4 z-20 p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] shadow-xs transition-colors"
      >
        {isDark ? <Sun className="w-4 h-4 text-[var(--accent)]" /> : <Moon className="w-4 h-4" />}
      </button>

      {/* Left Literary Editorial Showcase (Desktop) */}
      <section className="hidden lg:flex lg:w-[48%] xl:w-[50%] bg-[var(--bg-sidebar)] border-r border-[var(--border-hairline)] p-12 xl:p-16 flex-col justify-between">
        <div>
          <div className="flex items-center gap-3">
            <BrandMark size={36} />
            <div>
              <div className="font-serif-editorial text-2xl font-medium tracking-[-0.02em] leading-none">
                YESword
              </div>
              <div className="text-xs text-[var(--ink-muted)] mt-1">
                温润克制的 FSRS 深度记忆词典
              </div>
            </div>
          </div>

          <div className="mt-16 max-w-md">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-medium mb-5">
              <Sparkles className="w-3.5 h-3.5" />
              <span>FSRS-5 科学遗忘曲线 × 真实语境</span>
            </div>

            <h1 className="font-serif-editorial text-[42px] xl:text-[48px] font-medium leading-[1.16] tracking-[-0.025em] text-[var(--ink-primary)]">
              让背单词回到
              <br />
              阅读的平静节律
            </h1>

            <p className="mt-5 text-[15px] leading-[1.75] text-[var(--ink-secondary)]">
              没有喧嚣的弹窗与花哨红点。用温暖的纸面排版、真实外刊双语语境、词根语源拆解与自适应间隔算法，陪你把每个词稳稳种进长期记忆。
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-4 max-w-md">
            <div className="flex items-start gap-3.5 p-4 rounded-xl bg-[var(--bg-surface)]/80 border border-[var(--border-hairline)]">
              <div className="p-2 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] shrink-0">
                <Brain className="w-4 h-4" />
              </div>
              <div>
                <div className="text-sm font-medium text-[var(--ink-primary)]">
                  FSRS 自适应复习调度
                </div>
                <p className="text-xs text-[var(--ink-secondary)] mt-0.5 leading-relaxed">
                  根据你的每次回忆反馈动态计算记忆稳定度，精准卡在遗忘临界点唤醒记忆。
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5 p-4 rounded-xl bg-[var(--bg-surface)]/80 border border-[var(--border-hairline)]">
              <div className="p-2 rounded-lg bg-[var(--sage-soft)] text-[var(--sage)] shrink-0">
                <BookOpen className="w-4 h-4" />
              </div>
              <div>
                <div className="text-sm font-medium text-[var(--ink-primary)]">
                  语境先行 · 拼写听音闭环
                </div>
                <p className="text-xs text-[var(--ink-secondary)] mt-0.5 leading-relaxed">
                  从 TED、经济学人语境中自然习得词汇，配合听音辨义与拼写巩固强化肌肉记忆。
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5 p-4 rounded-xl bg-[var(--bg-surface)]/80 border border-[var(--border-hairline)]">
              <div className="p-2 rounded-lg bg-[var(--ochre-soft)] text-[var(--ochre)] shrink-0">
                <CalendarCheck className="w-4 h-4" />
              </div>
              <div>
                <div className="text-sm font-medium text-[var(--ink-primary)]">
                  好友共学与极简打卡海报
                </div>
                <p className="text-xs text-[var(--ink-secondary)] mt-0.5 leading-relaxed">
                  16 周热力图记录每一步沉淀，一键生成杂志质感的高清打卡海报与好友同行。
                </p>
              </div>
            </div>
          </div>
        </div>

        <blockquote className="pt-8 border-t border-[var(--border-hairline)] max-w-md">
          <p className="font-serif-editorial italic text-[15px] text-[var(--ink-secondary)] leading-relaxed">
            “The limits of my language mean the limits of my world.”
          </p>
          <footer className="mt-1.5 text-xs text-[var(--ink-muted)] font-mono-num">
            — Ludwig Wittgenstein · 语言的边界，就是世界的边界
          </footer>
        </blockquote>
      </section>

      {/* Right Auth Form Canvas */}
      <section className="flex-1 flex items-center justify-center p-6 sm:p-10">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="w-full max-w-[420px]"
        >
          {/* Mobile Brand Header */}
          <div className="lg:hidden flex flex-col items-center text-center mb-8">
            <BrandMark size={40} />
            <h1 className="mt-3 font-serif-editorial text-3xl font-medium tracking-[-0.02em]">
              YESword
            </h1>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              温润克制的 FSRS 深度记忆词典
            </p>
          </div>

          <div className="paper-card rounded-2xl p-6 sm:p-8">
            {/* Mode Segmented Switcher */}
            <div className="grid grid-cols-2 p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg(null);
                }}
                className={`py-2 rounded-lg text-sm font-medium transition-all ${
                  mode === 'login'
                    ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                登录账号
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setErrorMsg(null);
                }}
                className={`py-2 rounded-lg text-sm font-medium transition-all ${
                  mode === 'register'
                    ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                注册新账号
              </button>
            </div>

            {errorMsg && (
              <div className="mb-5 px-3.5 py-2.5 rounded-xl bg-[var(--clay-soft)] border border-[var(--clay)]/20 text-xs text-[var(--clay)] leading-relaxed">
                {errorMsg}
              </div>
            )}

            {mode === 'login' ? (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                    用户名或邮箱
                  </label>
                  <input
                    type="text"
                    autoComplete="username"
                    value={account}
                    onChange={(e) => setAccount(e.target.value)}
                    placeholder="输入用户名或邮箱"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                    密码
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="输入登录密码"
                      className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? '隐藏密码' : '显示密码'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full mt-2 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium transition-colors disabled:opacity-60"
                >
                  <span>{submitting ? '正在登录…' : '进入今日学习'}</span>
                  {!submitting && <ArrowRight className="w-4 h-4" />}
                </button>

                {/* Built-in Demo Account Helper */}
                <div className="pt-4 mt-4 border-t border-[var(--border-hairline)]">
                  <button
                    type="button"
                    disabled={demoLoading}
                    onClick={() => void handleDemoLogin()}
                    className="w-full py-2.5 px-3.5 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-hairline)] text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors flex items-center justify-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>
                      {demoLoading
                        ? '正在进入演示空间…'
                        : '一键体验内置演示账号 (demo / yesword123)'}
                    </span>
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleRegister} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                      用户名 *
                    </label>
                    <input
                      type="text"
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="2-24 位字母/中文"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                      展示昵称
                    </label>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="选填，排行展示名"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                    邮箱地址 *
                  </label>
                  <input
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                    设置密码 *
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="至少 6 位字符"
                      className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? '隐藏密码' : '显示密码'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {inviteRequired && (
                  <div>
                    <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
                      好友邀请码 *
                    </label>
                    <input
                      type="text"
                      value={inviteCode}
                      onChange={(e) => setInviteCode(e.target.value)}
                      placeholder="请输入站长分享的邀请码"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-sm font-mono-num text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full mt-2 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium transition-colors disabled:opacity-60"
                >
                  <span>{submitting ? '正在创建账号…' : '创建账号并开始背词'}</span>
                  {!submitting && <ArrowRight className="w-4 h-4" />}
                </button>
              </form>
            )}
          </div>

          <p className="mt-5 text-center text-xs text-[var(--ink-muted)]">
            支持 PWA 安装至手机主屏幕与桌面，离线亦可顺畅复习
          </p>
        </motion.div>
      </section>
    </div>
  );
};
