import { z } from 'zod';

export const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .min(2, '用户名至少 2 个字符')
    .max(24, '用户名最多 24 个字符')
    .regex(/^[a-zA-Z0-9_\u4e00-\u9fa5-]+$/, '用户名仅支持中英文、数字、下划线与连字符'),
  email: z.string().trim().email('请输入有效的邮箱地址'),
  password: z.string().min(6, '密码至少 6 位').max(72, '密码过长'),
  displayName: z.string().trim().min(1, '请输入昵称').max(24, '昵称最多 24 个字符').optional(),
  inviteCode: z.string().trim().optional(),
});

export const loginSchema = z.object({
  account: z.string().trim().min(1, '请输入邮箱或用户名'),
  password: z.string().min(1, '请输入密码'),
});

export const updateSettingsSchema = z.object({
  displayName: z.string().trim().min(1).max(24).optional(),
  bio: z.string().trim().max(80).optional(),
  activeDeckId: z.string().trim().min(1).optional(),
  settings: z
    .object({
      dailyNewLimit: z.number().int().min(5).max(200).optional(),
      dailyReviewLimit: z.number().int().min(10).max(400).optional(),
      accent: z.enum(['us', 'uk']).optional(),
      autoPlayAudio: z.boolean().optional(),
      showPhonetic: z.boolean().optional(),
      showContextTranslation: z.boolean().optional(),
      theme: z.enum(['light', 'dark', 'system']).optional(),
      appearance: z
        .object({
          accentPalette: z.enum(['terracotta', 'sage', 'indigo', 'plum', 'ink']).optional(),
          wordFont: z.enum(['serif', 'sans', 'mono']).optional(),
          cardSurface: z.enum(['editorial', 'minimal', 'soft']).optional(),
          ratingStyle: z.enum(['cards', 'pills', 'three-way']).optional(),
          backgroundPreset: z
            .enum([
              'none',
              'warm-mist',
              'sage-breeze',
              'kyoto-dusk',
              'nordic-sea',
              'ink-night',
              'custom',
            ])
            .optional(),
          bgBlur: z.number().int().min(0).max(24).optional(),
          bgDim: z.number().int().min(0).max(65).optional(),
          cardOpacity: z.number().int().min(65).max(100).optional(),
          showWordTags: z.boolean().optional(),
          showExtendedBreakdown: z.boolean().optional(),
        })
        .optional(),
    })
    .optional(),
});

export const reviewSubmissionSchema = z.object({
  wordId: z.string().min(1),
  rating: z.enum(['again', 'hard', 'good', 'easy']),
  mode: z.enum(['card', 'spelling', 'listening']).default('card'),
  durationMs: z.number().int().min(0).max(600000).optional(),
  clientReviewedAt: z.string().datetime().optional(),
});

export const reviewBatchSchema = z.object({
  reviews: z.array(reviewSubmissionSchema).min(1).max(50),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, '请输入当前密码'),
  newPassword: z.string().min(6, '新密码至少 6 位').max(72, '新密码过长'),
});

export const wordNoteSchema = z.object({
  note: z.string().trim().max(300, '笔记最多 300 字'),
});

export const masterWordSchema = z.object({
  mastered: z.boolean().default(true),
});

export const createCustomWordSchema = z.object({
  word: z
    .string()
    .trim()
    .min(1, '请输入英文单词或短语')
    .max(60, '词条长度不能超过 60 字符')
    .regex(/^[a-zA-Z][a-zA-Z\s'-]*$/, '词条请以英文字母开头，仅支持英文、空格、撇号与连字符'),
  phoneticUs: z.string().trim().max(48).optional().default(''),
  phoneticUk: z.string().trim().max(48).optional().default(''),
  pos: z.string().trim().max(16).optional().default('n.'),
  meaningZh: z.string().trim().min(1, '请输入中文释义').max(200, '释义最多 200 字'),
  meaningEn: z.string().trim().max(240).optional().default(''),
  exampleEn: z.string().trim().max(300).optional().default(''),
  exampleZh: z.string().trim().max(300).optional().default(''),
  etymology: z.string().trim().max(240).optional().default(''),
  note: z.string().trim().max(300).optional().default(''),
});
