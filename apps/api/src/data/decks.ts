import type { DeckSeed } from '../types.js';

export const SEED_DECKS: DeckSeed[] = [
  {
    id: 'deck-cet4',
    slug: 'cet4',
    title: 'CET-4 四级核心',
    subtitle: '夯实大学英语基础与高频语境',
    category: '大学四级',
    level: 'B1-B2',
    description:
      '基于开源词库 kajweb/dict（CET4luan_2）完整收录大学英语四级核心词汇，附带双语例句、记忆拆解、同根派生与近义辨析。',
    sortOrder: 1,
  },
  {
    id: 'deck-cet6',
    slug: 'cet6',
    title: 'CET-6 六级高频',
    subtitle: '突破长难句与深度阅读表达',
    category: '大学六级',
    level: 'B2',
    description:
      '基于开源词库 kajweb/dict（CET6_3）完整收录大学英语六级核心词汇，强化同义辨析、词族拓展与真题语境运用。',
    sortOrder: 2,
  },
  {
    id: 'deck-kaoyan',
    slug: 'kaoyan',
    title: '考研核心词汇',
    subtitle: '攻克真题熟词僻义与外刊精读',
    category: '考研英语',
    level: 'B2-C1',
    description:
      '基于开源词库 kajweb/dict（KaoYan_2）完整收录考研英语核心词汇，涵盖记忆提示、常用搭配与多维例句，直击长难句与阅读痛点。',
    sortOrder: 3,
  },
  {
    id: 'deck-ielts',
    slug: 'ielts',
    title: '雅思核心高分',
    subtitle: '地道学术表达与思辨写作词汇',
    category: '出国留学',
    level: 'C1',
    description:
      '基于开源词库 kajweb/dict（IELTSluan_2）完整收录雅思核心词汇，覆盖听说读写高频场景搭配、双语例句与近义拓展。',
    sortOrder: 4,
  },
  {
    id: 'deck-toefl',
    slug: 'toefl',
    title: '托福与高阶精选',
    subtitle: '学术讲座与文学级精妙用词',
    category: '学术进阶',
    level: 'C1-C2',
    description:
      '基于开源词库 kajweb/dict（TOEFL_3）完整收录托福高阶学术词汇，结合词根记忆、同源词族与真实学术例句全面进阶。',
    sortOrder: 5,
  },
  {
    id: 'deck-custom',
    slug: 'custom',
    title: '我的私人词库',
    subtitle: '自由收录论文、外刊与日常遇到的专属生词',
    category: '自定义',
    level: 'Custom',
    description:
      '仅你本人可见的专属生词库，支持随时录入单词、例句与助记笔记，自动接入 FSRS-5 间隔重复算法与磨耳朵连播。',
    sortOrder: 6,
  },
];
