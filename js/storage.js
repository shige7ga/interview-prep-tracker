/* バージョン付き保存とJSON検証。画面や集計処理には依存しません。 */
(() => {
  'use strict';
  const VERSION = 1;
  const STORAGE_KEY = 'interview-tracker:v1';
  const MAX_COUNT = 1000000000;
  const MAX_ITEMS = 20000;
  const CHECKLIST_KEYS = ['resume', 'workHistory', 'portfolio', 'readme', 'motivation', 'questions'];
  const CATEGORIES = ['normal', 'app', 'technical'];
  const ROLES = ['introduction', 'career-change', 'app-overview'];
  const DEFAULT_SETTINGS = Object.freeze({ weekdayMinutes: 180, weekendMinutes: 480, minutesPerPractice: 1 });

  function fail(message) { throw new Error(message); }
  function object(value, label) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label}の形式が正しくありません。`);
    return value;
  }
  function list(value, label, limit = MAX_ITEMS) {
    if (!Array.isArray(value) || value.length > limit) fail(`${label}は${limit.toLocaleString()}件以下の配列にしてください。`);
    return value;
  }
  function string(value, label, limit = 20000, required = false) {
    if (typeof value !== 'string' || value.length > limit || (required && !value.trim())) {
      fail(`${label}は${required ? '空欄にせず、' : ''}${limit.toLocaleString()}文字以内で入力してください。`);
    }
    return value;
  }
  function bool(value, label) {
    if (typeof value !== 'boolean') fail(`${label}は true または false で指定してください。`);
    return value;
  }
  function number(value, label, min, max, integer = true) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isSafeInteger(value))) {
      fail(`${label}は${min}〜${max}の${integer ? '整数' : '数値'}で入力してください。`);
    }
    return value;
  }
  function choice(value, options, label) {
    if (!options.includes(value)) fail(`${label}の値が正しくありません。`);
    return value;
  }
  function id(value, label) {
    string(value, label, 100, true);
    if (!/^[A-Za-z0-9_-]+$/.test(value)) fail(`${label}は半角英数字・ハイフン・アンダースコアで指定してください。`);
    return value;
  }
  function date(value, label) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(`${label}は YYYY-MM-DD 形式にしてください。`);
    const [year, month, day] = value.split('-').map(Number);
    const check = new Date(0);
    check.setUTCFullYear(year, month - 1, day);
    check.setUTCHours(0, 0, 0, 0);
    if (year < 1 || check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
      fail(`${label}に実在する日付を指定してください。`);
    }
    return value;
  }
  function timestamp(value, label) {
    string(value, label, 40, true);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value) || !Number.isFinite(Date.parse(value))) {
      fail(`${label}の日時形式が正しくありません。`);
    }
    date(value.slice(0, 10), label);
    const normalized = value.includes('.') ? value : value.replace('Z', '.000Z');
    if (new Date(value).toISOString() !== normalized) fail(`${label}に実在する日時を指定してください。`);
    return value;
  }

  function createInitialData() {
    return {
      version: VERSION,
      questions: window.TrackerQuestions.createQuestions(),
      practiceHistory: [], interviews: [],
      checklist: Object.fromEntries(CHECKLIST_KEYS.map(key => [key, false])),
      applications: 0,
      settings: { ...DEFAULT_SETTINGS }
    };
  }

  function validateData(raw) {
    object(raw, 'データ');
    if (raw.version !== VERSION) fail(`対応していないデータバージョンです（対応: ${VERSION}）。`);
    const questionIds = new Set();
    const roles = new Set();
    const questions = list(raw.questions, '質問').map((entry, index) => {
      const label = `質問${index + 1}`;
      object(entry, label);
      const questionId = id(entry.id, `${label}のID`);
      if (questionIds.has(questionId)) fail('質問IDが重複しています。');
      questionIds.add(questionId);
      const role = entry.role === null ? null : choice(entry.role, ROLES, `${label}の基準質問`);
      if (role !== null && roles.has(role)) fail('同じ基準質問が複数登録されています。');
      if (role !== null) roles.add(role);
      return {
        id: questionId,
        text: string(entry.text, `${label}の質問内容`, 1000, true),
        category: choice(entry.category, CATEGORIES, `${label}のカテゴリ`),
        isMajor: bool(entry.isMajor, `${label}の主要質問フラグ`),
        frequency: number(entry.frequency, `${label}の頻出度`, 1, 3),
        script: string(entry.script, `${label}の回答原稿`),
        keywords: string(entry.keywords, `${label}の回答キーワード`),
        count: number(entry.count, `${label}の練習回数`, 0, MAX_COUNT),
        target: number(entry.target, `${label}の目標回数`, 1, MAX_COUNT),
        level: number(entry.level, `${label}の習熟度`, 0, 5),
        lastPracticed: entry.lastPracticed === null ? null : date(entry.lastPracticed, `${label}の最終練習日`),
        memo: string(entry.memo, `${label}のメモ`), role,
        createdAt: timestamp(entry.createdAt, `${label}の登録日時`)
      };
    });
    const historyKeys = new Set();
    const totals = new Map(questions.map(question => [question.id, 0]));
    const lastDates = new Map(questions.map(question => [question.id, null]));
    const practiceHistory = list(raw.practiceHistory, '練習履歴', 100000).map((entry, index) => {
      object(entry, `練習履歴${index + 1}`);
      const questionId = id(entry.questionId, '練習履歴の質問ID');
      if (!questionIds.has(questionId)) fail('練習履歴に存在しない質問が含まれています。');
      const practiceDate = date(entry.date, '練習日');
      const key = `${questionId}:${practiceDate}`;
      if (historyKeys.has(key)) fail('同じ質問・日付の練習履歴が重複しています。');
      historyKeys.add(key);
      const count = number(entry.count, '日別練習回数', 1, MAX_COUNT);
      const total = totals.get(questionId) + count;
      if (!Number.isSafeInteger(total) || total > MAX_COUNT) fail('質問ごとの累計練習回数が上限を超えています。');
      totals.set(questionId, total);
      if (!lastDates.get(questionId) || lastDates.get(questionId) < practiceDate) lastDates.set(questionId, practiceDate);
      return { questionId, date: practiceDate, count };
    });
    questions.forEach(question => {
      if (question.count !== totals.get(question.id)) fail(`「${question.text}」の練習回数と日別履歴が一致しません。`);
      if (question.lastPracticed !== lastDates.get(question.id)) fail(`「${question.text}」の最終練習日と日別履歴が一致しません。`);
    });
    const interviewIds = new Set();
    const interviews = list(raw.interviews, '面接記録').map((entry, index) => {
      const label = `面接記録${index + 1}`;
      object(entry, label);
      const interviewId = id(entry.id, `${label}のID`);
      if (interviewIds.has(interviewId)) fail('面接記録IDが重複しています。');
      interviewIds.add(interviewId);
      const linkedIds = list(entry.questionIds, `${label}の関連質問`, MAX_ITEMS).map(value => id(value, '関連質問ID'));
      if (new Set(linkedIds).size !== linkedIds.length || linkedIds.some(value => !questionIds.has(value))) {
        fail(`${label}の関連質問が重複しているか、存在しません。`);
      }
      return {
        id: interviewId, date: date(entry.date, `${label}の実施日`),
        type: choice(entry.type, ['mock', 'real'], `${label}の種別`),
        company: string(entry.company, `${label}の企業名・面接相手`, 500),
        rating: number(entry.rating, `${label}の自己評価`, 1, 5),
        goodAnswers: string(entry.goodAnswers, `${label}の回答できた質問`),
        weakAnswers: string(entry.weakAnswers, `${label}の回答できなかった質問`),
        feedback: string(entry.feedback, `${label}のフィードバック`),
        improvements: string(entry.improvements, `${label}の改善内容`),
        nextFocus: string(entry.nextFocus, `${label}の次回意識すること`),
        resolved: bool(entry.resolved, `${label}の改善対応済みフラグ`),
        questionIds: linkedIds
      };
    });
    object(raw.checklist, '応募準備チェックリスト');
    object(raw.settings, '設定');
    return {
      version: VERSION, questions, practiceHistory, interviews,
      checklist: Object.fromEntries(CHECKLIST_KEYS.map(key => [key, bool(raw.checklist[key], '応募準備チェックリスト')])),
      applications: number(raw.applications, '応募件数', 0, MAX_COUNT),
      settings: {
        weekdayMinutes: number(raw.settings.weekdayMinutes, '平日の目標時間', 0, 1440),
        weekendMinutes: number(raw.settings.weekendMinutes, '休日の目標時間', 0, 1440),
        minutesPerPractice: number(raw.settings.minutesPerPractice, '1回の練習時間', 0.1, 1440, false)
      }
    };
  }

  function save(data) {
    const validated = validateData(data);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(validated));
    } catch (error) {
      const quota = error && (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED');
      fail(quota ? '保存容量が不足しています。JSONをバックアップしてから不要な内容を減らしてください。' : 'ブラウザへの保存に失敗しました。LocalStorageが許可されているか確認してください。');
    }
    return validated;
  }
  function load() {
    let stored;
    try { stored = window.localStorage.getItem(STORAGE_KEY); }
    catch (error) {
      return { data: null, error: new Error('保存データを読み込めません。ブラウザのLocalStorage設定を確認してください。') };
    }
    if (stored === null) {
      const data = createInitialData();
      try { save(data); return { data, error: null }; }
      catch (error) { return { data, error }; }
    }
    try { return { data: validateData(JSON.parse(stored)), error: null }; }
    catch (error) {
      const detail = error instanceof SyntaxError ? 'JSONの形式が正しくありません。' : error.message;
      return { data: null, error: new Error(`保存データを読み込めません。既存データは保持しています。${detail}`) };
    }
  }
  window.TrackerStorage = Object.freeze({ VERSION, STORAGE_KEY, MAX_COUNT, CHECKLIST_KEYS, createInitialData, validateData, load, save });
})();
