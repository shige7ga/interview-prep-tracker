(() => {
  'use strict';

  const LEVELS = ['未着手', '音読', 'キーワード', '実践可能', '習熟済み', '応用可能'];
  const CATEGORIES = { normal: '通常質問', app: 'アプリ開発質問', technical: '技術質問' };
  const CHECKLIST = { resume: '履歴書が完成している', workHistory: '職務経歴書が完成している', portfolio: 'ポートフォリオが公開されている', readme: 'READMEが整理されている', motivation: '志望動機の基本構成が整理されている', questions: '逆質問を3つ以上用意している' };
  const ROLES = { introduction: '自己紹介', 'career-change': '転職理由', 'app-overview': 'アプリの概要' };
  const MAX_COUNT = window.TrackerStorage.MAX_COUNT;
  const STAGE_RULES = Object.freeze({ mockRatio: 0.5, applicationRatio: 0.8, challengeRatio: 0.9, masteredRatio: 0.5, mockCount: 2, experienceCount: 5 });
  const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  let data;
  let randomId = null;
  let answerVisible = false;
  let toastTimer;
  const dialogFocus = new Map();
  let displayedDate = dateKey();

  function dateKey(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function getStats(state, today = dateKey()) {
    const major = state.questions.filter(q => q.isMajor);
    const todayCount = state.practiceHistory.filter(item => item.date === today).reduce((sum, item) => sum + item.count, 0);
    const totalCount = state.questions.reduce((sum, q) => sum + q.count, 0);
    return {
      total: state.questions.length, totalCount, todayCount,
      totalMinutes: totalCount * state.settings.minutesPerPractice,
      todayMinutes: todayCount * state.settings.minutesPerPractice,
      levels: LEVELS.map((_, level) => state.questions.filter(q => q.level === level).length),
      majorTotal: major.length, ready: major.filter(q => q.level >= 3).length,
      mastered: major.filter(q => q.level >= 4).length,
      mock: state.interviews.filter(item => item.type === 'mock').length,
      real: state.interviews.filter(item => item.type === 'real').length,
      applications: state.applications
    };
  }

  function getStage(state) {
    const stats = getStats(state);
    const required = ratio => Math.ceil(stats.majorTotal * ratio);
    const questionRequirement = (ratio, level, count) => ({
      met: stats.majorTotal > 0 && count >= required(ratio),
      text: `主要質問の${Math.round(ratio * 100)}%がLv.${level}以上`,
      detail: `${count} / ${required(ratio)}問 · あと${Math.max(0, required(ratio) - count)}問`
    });
    const requirements = {
      2: [questionRequirement(STAGE_RULES.mockRatio, 3, stats.ready)],
      3: [questionRequirement(STAGE_RULES.applicationRatio, 3, stats.ready), {
        met: stats.mock >= STAGE_RULES.mockCount, text: `模擬面接を${STAGE_RULES.mockCount}回以上経験`, detail: `${stats.mock} / ${STAGE_RULES.mockCount}回 · あと${Math.max(0, STAGE_RULES.mockCount - stats.mock)}回`
      }, ...Object.entries(ROLES).map(([role, name]) => {
        const q = state.questions.find(question => question.role === role);
        return { met: Boolean(q && q.level >= 3), text: `${name}がLv.3以上`, detail: q ? `現在 Lv.${q.level}` : '対象の質問を編集画面で指定してください' };
      }), { met: Object.keys(CHECKLIST).every(key => state.checklist[key]), text: '応募準備チェックリストが完了', detail: `${Object.keys(CHECKLIST).filter(key => state.checklist[key]).length} / 6項目` }],
      4: [questionRequirement(STAGE_RULES.challengeRatio, 3, stats.ready), questionRequirement(STAGE_RULES.masteredRatio, 4, stats.mastered), {
        met: stats.mock + stats.real >= STAGE_RULES.experienceCount, text: `模擬面接・実際の面接を合計${STAGE_RULES.experienceCount}回以上経験`, detail: `${stats.mock + stats.real} / ${STAGE_RULES.experienceCount}回 · あと${Math.max(0, STAGE_RULES.experienceCount - stats.mock - stats.real)}回`
      }, {
        met: state.interviews.some(item => item.improvements.trim() && item.resolved), text: '実践から発見した課題を改善', detail: '改善項目のある面接記録を1件以上「改善対応済み」にする'
      }]
    };
    let current = stats.majorTotal ? 1 : 0;
    if (stats.majorTotal) [2, 3, 4].forEach(step => { if (requirements[step].every(item => item.met)) current = step; });
    return { current, requirements, stats };
  }

  function formatMinutes(value) {
    const minutes = Math.round(value * 10) / 10;
    if (minutes >= 60) return `${Math.floor(minutes / 60).toLocaleString()}時間${minutes % 60 ? ` ${Number((minutes % 60).toFixed(1))}分` : ''}`;
    return `${minutes.toLocaleString()}分`;
  }

  function progressBar(value, total, label) {
    const track = element('div', 'progress-track');
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-label', label);
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '100');
    track.setAttribute('aria-valuenow', String(total ? Math.min(100, Math.round(value / total * 100)) : 0));
    const fill = element('span', 'progress-fill');
    fill.style.width = `${total ? Math.min(100, value / total * 100) : 0}%`;
    track.append(fill);
    return track;
  }

  function renderDashboard() {
    const stats = getStats(data);
    const metrics = $('#metrics');
    metrics.replaceChildren();
    const values = [
      ['登録質問数', `${stats.total}`, '問', `主要質問 ${stats.majorTotal}問`],
      ['累計練習回数', stats.totalCount.toLocaleString(), '回', `累計 ${formatMinutes(stats.totalMinutes)}`],
      ['本日の練習回数', stats.todayCount.toLocaleString(), '回', `本日 ${formatMinutes(stats.todayMinutes)}`],
      ['実践の経験', `${stats.mock + stats.real}`, '回', `模擬 ${stats.mock}回 / 実際 ${stats.real}回 · 応募 ${stats.applications}社`]
    ];
    values.forEach(([label, value, unit, detail]) => {
      const card = element('div', 'card metric-card');
      const number = element('p', 'metric-value', value);
      number.append(element('span', 'metric-unit', unit));
      card.append(element('p', 'metric-label', label), number, element('p', 'metric-detail', detail));
      metrics.append(card);
    });
    $('#question-total').textContent = `全${stats.total}問`;
    const distribution = $('#mastery-distribution');
    distribution.replaceChildren();
    stats.levels.forEach((count, level) => {
      const row = element('div', 'mastery-row');
      const bar = element('div', 'mini-bar');
      const fill = element('span', `level-${level}`);
      fill.style.width = `${stats.total ? count / stats.total * 100 : 0}%`;
      bar.append(fill);
      row.append(element('span', `level-badge level-${level}`, `Lv.${level} ${LEVELS[level]}`), bar, element('span', 'mastery-count', `${count}問`));
      distribution.append(row);
    });
    const majorProgress = $('#major-progress');
    majorProgress.replaceChildren();
    [[3, stats.ready, '実践可能'], [4, stats.mastered, '習熟済み']].forEach(([level, count, name]) => {
      const group = element('div', 'question-progress');
      const label = element('div', 'progress-meta');
      label.append(element('span', '', `Lv.${level}以上 · ${name}`), element('strong', '', `${count} / ${stats.majorTotal}問`));
      group.append(label, progressBar(count, stats.majorTotal, `主要質問の${name}の割合`));
      majorProgress.append(group);
    });
  }

  function renderStage() {
    const stage = getStage(data);
    const names = ['', '基礎練習', '模擬面接開始', '企業への応募開始', '本命企業への挑戦'];
    const messages = ['主要質問が0件のため判定できません。質問を追加するか、主要質問に設定してください。', '主要質問を中心に、原稿なしで話せるように練習しましょう。', '模擬面接を始める目安に到達しました。実践を通じて課題を発見しましょう。', '企業への応募を始める目安に到達しました。準備と実践を並行して進めましょう。', '志望度の高い企業への挑戦を検討しましょう。'];
    const container = $('#stage-content');
    container.replaceChildren();
    const header = element('div', 'stage-header');
    header.append(element('span', 'stage-number', stage.current ? `STEP ${stage.current}` : '未判定'), element('h3', '', names[stage.current] || '主要質問を設定しましょう'));
    const track = element('ol', 'stage-track');
    [1, 2, 3, 4].forEach(step => {
      const item = element('li', `stage-step${stage.current === step ? ' is-current' : ''}${stage.current > step ? ' is-complete' : ''}`);
      if (stage.current === step) item.setAttribute('aria-current', 'step');
      item.append(element('span', 'step-dot', `${step}`), element('span', '', names[step]));
      track.append(item);
    });
    container.append(header, element('p', 'stage-message', messages[stage.current]), track);
    const next = stage.current ? stage.current + 1 : 2;
    container.append(element('p', 'stage-hint', stage.current === 4 ? '実践と改善を続けながら、自分に合う企業へ進みましょう。' : `次の目標：STEP ${next} ${names[next]}。下の条件で残りの準備を確認しましょう。`));
    const criteria = element('div', 'criteria-grid');
    [2, 3, 4].forEach(step => {
      const card = element('div', 'criteria-card');
      card.append(element('h4', '', `STEP ${step} · ${names[step]}`));
      const list = element('ul', 'check-list');
      stage.requirements[step].forEach(requirement => {
        const item = element('li', `check-item${requirement.met ? ' is-met' : ''}`);
        item.append(element('span', 'check-symbol', requirement.met ? '✓' : '○'));
        const content = element('div');
        content.append(element('span', '', requirement.text), element('small', '', `${requirement.met ? '達成 · ' : '未達成 · '}${requirement.detail}`));
        item.append(content);
        list.append(item);
      });
      card.append(list);
      criteria.append(card);
    });
    container.append(criteria, element('p', 'field-help', 'ステージは行動の目安です。条件未達成でも、模擬面接や応募を始められます。'));
    $('#checklist-progress').textContent = `${Object.keys(CHECKLIST).filter(key => data.checklist[key]).length} / 6 完了`;
    const checklist = $('#application-checklist');
    checklist.replaceChildren();
    Object.entries(CHECKLIST).forEach(([key, label]) => {
      const wrapper = element('label', 'checkbox-field');
      const input = element('input');
      input.type = 'checkbox'; input.checked = data.checklist[key]; input.dataset.checklist = key;
      wrapper.append(input, document.createTextNode(label));
      checklist.append(wrapper);
    });
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(text, action, className = 'secondary small', id) {
    const node = element('button', `button ${className}`, text);
    node.type = 'button';
    node.dataset.action = action;
    if (id) node.dataset.id = id;
    return node;
  }

  function notify(message, error = false) {
    const dialog = $('dialog[open]');
    if (error && dialog) {
      let feedback = $('.form-error', dialog);
      if (!feedback) {
        feedback = element('p', 'form-error');
        feedback.setAttribute('role', 'alert');
        $('.modal-body', dialog).append(feedback);
      }
      feedback.textContent = message;
    }
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.toggle('is-error', error);
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, error ? 8000 : 3500);
  }

  function update(mutator, message) {
    const draft = JSON.parse(JSON.stringify(data));
    const focus = captureFocus();
    $$('dialog[open] .form-error').forEach(node => { node.textContent = ''; });
    try {
      mutator(draft);
      window.TrackerStorage.save(draft);
      data = draft;
      $('#storage-warning').hidden = true;
      renderAll();
      restoreFocus(focus);
      if (message) notify(message);
      return true;
    } catch (error) {
      renderAll();
      restoreFocus(focus);
      notify(error.message || '保存できませんでした。', true);
      return false;
    }
  }

  function captureFocus() {
    const active = document.activeElement;
    if (!active) return null;
    return { node: active, dialog: active.closest('dialog')?.id, section: active.closest('section')?.id, action: active.dataset.action, id: active.dataset.id, level: active.dataset.levelId, checklist: active.dataset.checklist };
  }

  function restoreFocus(focus) {
    if (!focus) return;
    if (focus.node.isConnected && !focus.node.disabled) return;
    const root = focus.dialog ? document.getElementById(focus.dialog) : document;
    const target = $$('button, select, input', root).find(node => {
      if (focus.level) return node.dataset.levelId === focus.level;
      if (focus.checklist) return node.dataset.checklist === focus.checklist;
      return focus.action && node.dataset.action === focus.action && node.dataset.id === focus.id;
    });
    const fallback = focus.id ? $$('button', root).find(node => node.dataset.action === 'practice-plus' && node.dataset.id === focus.id) : focus.action === 'application-minus' ? $('[data-action="application-plus"]') : null;
    const next = target && !target.disabled ? target : fallback;
    if (next) next.focus({ preventScroll: true });
    else if (!focus.dialog && focus.section) { const heading = $('h2', document.getElementById(focus.section)); heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
  }

  function getPriority(question) {
    if (question.level >= 4) return 4;
    if (question.isMajor) return question.level <= 2 ? 0 : 1;
    return question.level <= 2 ? 2 : 3;
  }

  function selectQuestions(questions, filters = {}, today = dateKey()) {
    const search = (filters.search || '').trim().toLocaleLowerCase('ja');
    return questions.filter(q => (!search || q.text.toLocaleLowerCase('ja').includes(search))
      && (!filters.category || filters.category === 'all' || q.category === filters.category)
      && (!filters.major || q.isMajor)
      && (!filters.untouched || (filters.todayPracticed ? !filters.todayPracticed.has(q.id) : q.lastPracticed !== today))
      && (!filters.frequency || filters.frequency === 'all' || q.frequency === Number(filters.frequency))
      && (!filters.level || filters.level === 'all'
        || (filters.level === 'unstarted' && q.level === 0)
        || (filters.level === 'weak' && q.level <= 2)
        || (filters.level === 'ready' && q.level >= 3)
        || (filters.level === 'mastered' && q.level >= 4)));
  }

  function sortQuestions(questions, sort = 'priority') {
    const originalOrder = new Map(data ? data.questions.map((q, index) => [q.id, index]) : questions.map((q, index) => [q.id, index]));
    const oldest = (a, b) => (a.lastPracticed || '').localeCompare(b.lastPracticed || '');
    return [...questions].sort((a, b) => {
      let difference = 0;
      if (sort === 'priority') difference = getPriority(a) - getPriority(b) || b.frequency - a.frequency || oldest(a, b);
      if (sort === 'frequency') difference = b.frequency - a.frequency;
      if (sort === 'level') difference = a.level - b.level;
      if (sort === 'count') difference = a.count - b.count;
      if (sort === 'oldest') difference = oldest(a, b);
      return difference || originalOrder.get(a.id) - originalOrder.get(b.id);
    });
  }

  function readFilters() {
    return { search: $('#search').value, category: $('#filter-category').value, level: $('#filter-level').value, frequency: $('#filter-frequency').value, major: $('#filter-major').checked, untouched: $('#filter-untouched').checked, todayPracticed: new Set(data.practiceHistory.filter(item => item.date === dateKey()).map(item => item.questionId)) };
  }

  function filteredQuestions() {
    return sortQuestions(selectQuestions(data.questions, readFilters()), $('#sort').value);
  }

  function renderToday() {
    const stats = getStats(data);
    const isWeekend = [0, 6].includes(new Date().getDay());
    const target = isWeekend ? data.settings.weekendMinutes : data.settings.weekdayMinutes;
    const goal = $('#today-goal');
    goal.replaceChildren();
    goal.append(element('p', 'eyebrow', isWeekend ? 'WEEKEND GOAL' : 'WEEKDAY GOAL'), element('h3', '', '今日も、ひとつ積み重ねよう。'));
    const number = element('p', 'metric-value', formatMinutes(stats.todayMinutes));
    number.append(element('span', 'metric-unit', ` / ${formatMinutes(target)}`));
    const meta = element('div', 'progress-meta');
    meta.append(element('span', '', `本日 ${stats.todayCount}回`), element('strong', '', target ? `達成率 ${Math.round(stats.todayMinutes / target * 100)}%` : '目標未設定'));
    goal.append(number, progressBar(stats.todayMinutes, target, '本日の目標時間の達成率'), meta, element('p', 'field-help', target ? `あと${formatMinutes(Math.max(0, target - stats.todayMinutes))}で目標達成 · 目標は設定から変更できます。` : '設定から目標時間を指定できます。'));
    const days = Array.from({ length: 7 }, (_, index) => {
      const day = new Date(); day.setDate(day.getDate() - 6 + index);
      const key = dateKey(day);
      const count = data.practiceHistory.filter(item => item.date === key).reduce((sum, item) => sum + item.count, 0);
      return { key, day, count, minutes: count * data.settings.minutesPerPractice };
    });
    const sum = days.reduce((total, day) => total + day.count, 0);
    $('#weekly-total').textContent = `${sum.toLocaleString()}回 · ${formatMinutes(sum * data.settings.minutesPerPractice)}`;
    const chart = $('#weekly-chart');
    chart.replaceChildren();
    const max = Math.max(1, ...days.map(day => day.count));
    days.forEach(day => {
      const column = element('div', `chart-column${day.key === dateKey() ? ' is-today' : ''}`);
      column.title = `${day.key}：${day.count}回 / ${formatMinutes(day.minutes)}`;
      column.setAttribute('aria-label', column.title);
      const bar = element('div', 'chart-bar');
      bar.style.height = `${day.count / max * 110}px`;
      column.append(element('span', 'chart-value', `${day.count}回`), bar, element('span', 'chart-label', `${day.day.getMonth() + 1}/${day.day.getDate()}`), element('span', 'chart-label', day.key === dateKey() ? '今日' : '日月火水木金土'[day.day.getDay()]), element('small', 'chart-label', formatMinutes(day.minutes)));
      chart.append(column);
    });
  }

  function answerContent(question) {
    const container = element('div', 'answer-content');
    [['回答原稿', question.script], ['回答キーワード', question.keywords], ['メモ', question.memo]].forEach(([label, value]) => {
      const block = element('div', 'answer-block');
      block.append(element('h4', '', label), element('p', '', value || 'まだ登録されていません。編集から追加できます。'));
      container.append(block);
    });
    return container;
  }

  function newId(prefix) {
    return `${prefix}_${globalThis.crypto?.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)}`;
  }

  function openQuestion(id) {
    const form = $('#question-form'); form.reset();
    const question = data.questions.find(q => q.id === id);
    $('#question-error').textContent = '';
    $('#question-dialog-title').textContent = question ? '質問を編集' : '質問を追加';
    form.elements.namedItem('id').value = question?.id || '';
    if (question) {
      ['text', 'category', 'frequency', 'target', 'script', 'keywords', 'memo', 'role'].forEach(key => { form.elements.namedItem(key).value = question[key] ?? ''; });
      form.elements.namedItem('isMajor').checked = question.isMajor;
    } else form.elements.namedItem('target').value = window.TrackerQuestions.DEFAULT_TARGET;
    openDialog($('#question-dialog'));
    $('#question-text').focus();
  }

  function saveQuestion(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const id = values.get('id');
    const role = values.get('role') || null;
    const text = values.get('text').trim();
    if (!text) { $('#question-error').textContent = '質問内容を入力してください。'; return; }
    if (role && data.questions.some(q => q.id !== id && q.role === role)) { $('#question-error').textContent = `「${ROLES[role]}」はすでに指定されています。先にその質問の指定を解除してください。`; return; }
    const saved = update(draft => {
      let question = draft.questions.find(q => q.id === id);
      if (!question) {
        question = { id: newId('q'), count: 0, level: 0, lastPracticed: null, createdAt: new Date().toISOString() };
        draft.questions.push(question);
      }
      Object.assign(question, { text, role, category: values.get('category'), frequency: Number(values.get('frequency')), target: Number(values.get('target')), isMajor: values.has('isMajor'), script: values.get('script'), keywords: values.get('keywords'), memo: values.get('memo') });
    }, id ? '質問を更新しました。' : '質問を追加しました。');
    if (saved) $('#question-dialog').close();
  }

  function deleteQuestion(id) {
    const question = data.questions.find(q => q.id === id);
    if (!question || !confirm(`「${question.text}」を削除しますか？\nこの質問の練習履歴も削除されます。`)) return;
    update(draft => {
      draft.questions = draft.questions.filter(q => q.id !== id);
      draft.practiceHistory = draft.practiceHistory.filter(item => item.questionId !== id);
      draft.interviews.forEach(item => { item.questionIds = item.questionIds.filter(questionId => questionId !== id); });
    }, '質問と関連する練習履歴を削除しました。');
  }

  function drawRandom() {
    const scope = $('#random-scope').value;
    let candidates = scope === 'filtered' ? filteredQuestions() : data.questions.filter(q => scope === 'all' || (scope === 'major' && q.isMajor) || (scope === 'weak' && q.level <= 2));
    if (candidates.length > 1) candidates = candidates.filter(q => q.id !== randomId);
    randomId = candidates.length ? candidates[Math.floor(Math.random() * candidates.length)].id : null;
    answerVisible = false;
    renderRandom();
  }

  function renderRandom() {
    const container = $('#random-question');
    container.replaceChildren();
    const question = data.questions.find(q => q.id === randomId);
    $('[data-action="reveal-answer"]').disabled = !question;
    $('[data-action="reveal-answer"]').textContent = answerVisible ? '回答を隠す' : '回答を確認';
    if (!question) { container.append(element('p', 'empty-state', '対象の質問がありません。出題範囲や絞り込みを変更してください。')); return; }
    container.append(element('span', 'tag', CATEGORIES[question.category]), element('h3', 'random-question', question.text), element('p', 'field-help', 'まずは何も見ずに、自分の言葉で答えてみましょう。'), practiceControls(question));
    const field = element('div', 'field');
    const label = element('label', '', '回答後に習熟度を自己評価');
    const select = levelSelect(question); select.id = 'random-level'; label.htmlFor = select.id;
    field.append(label, select);
    container.append(field);
    if (answerVisible) container.append(answerContent(question));
  }

  function openInterview(id) {
    const form = $('#interview-form'); form.reset();
    const interview = data.interviews.find(item => item.id === id);
    $('#interview-error').textContent = '';
    $('#interview-dialog-title').textContent = interview ? '面接記録を編集' : '面接を記録';
    form.elements.namedItem('id').value = interview?.id || '';
    form.elements.namedItem('date').value = interview?.date || dateKey();
    if (interview) {
      ['type', 'company', 'rating', 'goodAnswers', 'weakAnswers', 'feedback', 'improvements', 'nextFocus'].forEach(key => { form.elements.namedItem(key).value = interview[key]; });
      form.elements.namedItem('resolved').checked = interview.resolved;
    }
    const options = $('#interview-question-options'); options.replaceChildren();
    data.questions.forEach(q => {
      const label = element('label', 'checkbox-field');
      const input = element('input');
      input.type = 'checkbox'; input.name = 'questionIds'; input.value = q.id;
      input.checked = Boolean(interview?.questionIds.includes(q.id));
      label.append(input, document.createTextNode(q.text));
      options.append(label);
    });
    if (!data.questions.length) options.append(element('p', 'field-help', '登録されている質問はありません。'));
    openDialog($('#interview-dialog'));
    $('#interview-date').focus();
  }

  function saveInterview(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const id = values.get('id');
    const interview = { id: id || newId('interview'), date: values.get('date'), type: values.get('type'), rating: Number(values.get('rating')), resolved: values.has('resolved'), questionIds: values.getAll('questionIds') };
    ['company', 'goodAnswers', 'weakAnswers', 'feedback', 'improvements', 'nextFocus'].forEach(key => { interview[key] = values.get(key).trim(); });
    if (update(draft => {
      const index = draft.interviews.findIndex(item => item.id === id);
      if (index === -1) draft.interviews.push(interview);
      else draft.interviews[index] = interview;
    }, id ? '面接記録を更新しました。' : '面接を記録しました。')) $('#interview-dialog').close();
  }

  function renderInterviews() {
    $('#application-count').textContent = data.applications.toLocaleString();
    $('[data-action="application-minus"]').disabled = data.applications === 0;
    $('[data-action="application-plus"]').disabled = data.applications >= MAX_COUNT;
    const list = $('#interview-list'); list.replaceChildren();
    if (!data.interviews.length) { list.append(element('p', 'card empty-state', 'まだ面接の記録はありません。実践で得た気づきから、次の練習を見つけましょう。')); return; }
    [...data.interviews].sort((a, b) => b.date.localeCompare(a.date)).forEach(interview => {
      const card = element('article', 'card interview-card');
      card.dataset.interviewId = interview.id;
      const meta = element('div', 'interview-meta');
      meta.append(element('span', 'tag', interview.type === 'mock' ? '模擬面接' : '実際の面接'), element('span', '', interview.date), element('span', '', `自己評価 ${interview.rating} / 5`));
      if (interview.resolved) meta.append(element('span', 'resolved-badge', '改善対応済み'));
      const content = element('div', 'interview-content');
      [['うまく回答できた質問', 'goodAnswers'], ['回答できなかった質問', 'weakAnswers'], ['フィードバック', 'feedback'], ['改善すべきこと', 'improvements'], ['次回意識すること', 'nextFocus']].forEach(([label, key]) => {
        if (!interview[key]) return;
        const block = element('div'); block.append(element('h4', '', label), element('p', '', interview[key])); content.append(block);
      });
      if (interview.questionIds.length) {
        const block = element('div'); block.append(element('h4', '', '改善対象の質問'));
        const linked = element('ul', 'linked-questions');
        interview.questionIds.forEach(id => { const q = data.questions.find(q => q.id === id); if (q) linked.append(element('li', '', q.text)); });
        block.append(linked); content.append(block);
      }
      const actions = element('div', 'form-actions');
      actions.append(button(interview.resolved ? '未対応に戻す' : '改善対応済みにする', 'toggle-resolved', 'ghost small', interview.id), button('編集', 'edit-interview', 'secondary small', interview.id), button('削除', 'delete-interview', 'ghost small danger-text', interview.id));
      card.append(element('h3', '', interview.company || '企業名・面接相手の指定なし'), meta, content, actions);
      list.append(card);
    });
  }

  function syncSettings() {
    Object.entries(data.settings).forEach(([key, value]) => { $('#settings-form').elements.namedItem(key).value = value; });
  }

  function saveSettings(event) {
    event.preventDefault();
    if (!data) return notify('先にデータの復元または初期化をしてください。', true);
    const values = new FormData(event.currentTarget);
    if (update(draft => { Object.keys(draft.settings).forEach(key => { draft.settings[key] = Number(values.get(key)); }); }, '時間設定を保存しました。')) syncSettings();
  }

  function replaceData(next, message) {
    try {
      const validated = window.TrackerStorage.save(next);
      data = validated;
      randomId = null; answerVisible = false;
      $$('dialog[open]').forEach(dialog => dialog.close());
      $('#storage-warning').hidden = true;
      renderAll(); syncSettings();
      notify(message);
    } catch (error) { notify(error.message, true); }
  }

  function exportData() {
    try {
      const json = data ? JSON.stringify(data, null, 2) : window.localStorage.getItem(window.TrackerStorage.STORAGE_KEY);
      if (!json) throw new Error('エクスポートできる保存データがありません。');
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const anchor = element('a');
      anchor.href = url; anchor.download = `interview-tracker-${dateKey()}${data ? '' : '-recovery'}.json`;
      document.body.append(anchor); anchor.click(); anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify(data ? 'バックアップをダウンロードしました。' : '保存されていたデータを復旧用にダウンロードしました。');
    } catch (error) { notify(error.message || 'バックアップを作成できませんでした。', true); }
  }

  async function importData(event) {
    const file = event.currentTarget.files[0];
    if (!file) return;
    try {
      if (file.size > MAX_IMPORT_BYTES) throw new Error('JSONファイルは10MB以下にしてください。');
      let raw;
      try { raw = JSON.parse(await file.text()); }
      catch { throw new Error('JSONの形式が正しくありません。既存データは変更していません。'); }
      const validated = window.TrackerStorage.validateData(raw);
      if (confirm(`バックアップの${validated.questions.length}問・面接記録${validated.interviews.length}件で全データを置き換えますか？\n現在のデータは上書きされます。`)) replaceData(validated, 'バックアップから復元しました。');
    } catch (error) { notify(`インポートできませんでした。${error.message}`, true); }
    finally { $('#import-file').value = ''; }
  }

  function levelSelect(question) {
    const select = element('select', 'level-select');
    select.dataset.levelId = question.id;
    select.setAttribute('aria-label', `${question.text} の習熟度`);
    LEVELS.forEach((name, level) => {
      const option = element('option', '', `Lv.${level} ${name}`);
      option.value = level;
      option.selected = question.level === level;
      select.append(option);
    });
    return select;
  }

  function changePractice(id, delta) {
    const question = data.questions.find(q => q.id === id);
    if (!question || (question.count === 0 && delta < 0)) return;
    if (question.count + delta > MAX_COUNT) return notify('練習回数の上限に達しています。', true);
    update(draft => {
      const q = draft.questions.find(item => item.id === id);
      if (delta > 0) {
        const today = dateKey();
        let entry = draft.practiceHistory.find(item => item.questionId === id && item.date === today);
        if (!entry) { entry = { questionId: id, date: today, count: 0 }; draft.practiceHistory.push(entry); }
        entry.count += delta;
        q.count += delta;
      } else {
        // 最新の記録から取り消す。今日の記録がなければ過去の最新日を減らす。
        const latest = draft.practiceHistory.filter(item => item.questionId === id).sort((a, b) => b.date.localeCompare(a.date))[0];
        if (latest) { latest.count -= 1; q.count -= 1; }
        draft.practiceHistory = draft.practiceHistory.filter(item => item.count > 0);
      }
      q.lastPracticed = draft.practiceHistory.filter(item => item.questionId === id).reduce((last, item) => item.date > (last || '') ? item.date : last, null);
    });
  }

  function practiceControls(question) {
    const controls = element('div', 'practice-controls');
    const minus = button('−1', 'practice-minus', 'secondary small', question.id);
    minus.disabled = question.count === 0;
    minus.setAttribute('aria-label', `${question.text} の練習を1回取り消す`);
    const count = element('strong', 'counter', `${question.count.toLocaleString()} 回`);
    controls.append(minus, count, button('＋1', 'practice-plus', 'primary small', question.id), button('＋5', 'practice-five', 'secondary small', question.id));
    return controls;
  }

  function renderQuestions() {
    const list = $('#question-list');
    const openIds = $$('details[open]', list).map(node => node.dataset.answerId);
    list.replaceChildren();
    const questions = filteredQuestions();
    $('#filtered-count').textContent = `${questions.length} / ${data.questions.length} 問`;
    if (!questions.length) {
      list.append(element('p', 'card empty-state', data.questions.length ? '条件に合う質問がありません。絞り込みを変更してください。' : '質問がまだありません。「質問を追加」から始めましょう。'));
    }
    questions.forEach(question => {
      const card = element('article', 'card question-card');
      card.dataset.questionId = question.id;
      const heading = element('div', 'question-heading');
      const title = element('h3', 'question-title', question.text);
      heading.append(title, element('span', `level-badge level-${question.level}`, `Lv.${question.level} ${LEVELS[question.level]}`));
      const tags = element('div', 'question-tags');
      tags.append(element('span', 'tag', CATEGORIES[question.category]));
      if (question.isMajor) tags.append(element('span', 'tag major-tag', '主要質問'));
      const frequency = element('span', 'frequency', '★'.repeat(question.frequency));
      frequency.setAttribute('aria-label', `頻出度 星${question.frequency}`);
      tags.append(frequency);
      const body = element('div', 'question-body');
      body.append(practiceControls(question), levelSelect(question));
      const progress = element('div', 'question-progress');
      progress.append(progressBar(question.count, question.target, `${question.text} の目標練習回数`), element('p', 'field-help', `目標 ${question.target}回 · ${Math.round(question.count / question.target * 100)}% · 最終練習 ${question.lastPracticed || '未練習'}`));
      const actions = element('div', 'question-actions');
      actions.append(button(question.isMajor ? '主要を解除' : '主要にする', 'toggle-major', 'ghost small', question.id), button('編集', 'edit-question', 'secondary small', question.id), button('削除', 'delete-question', 'ghost small danger-text', question.id));
      const details = element('details', 'answer-details');
      details.dataset.answerId = question.id;
      details.open = openIds.includes(question.id);
      details.append(element('summary', '', '回答原稿・キーワード・メモを見る'), answerContent(question));
      card.append(heading, tags, body, progress, actions, details);
      list.append(card);
    });
  }

  function renderAll() {
    $('#current-date').textContent = new Intl.DateTimeFormat('ja-JP', { month: 'long', day: 'numeric', weekday: 'long' }).format(new Date());
    renderQuestions();
    renderDashboard();
    renderStage();
    renderToday();
    renderInterviews();
    if ($('#random-dialog').open) renderRandom();
  }

  function handleClick(event) {
    const target = event.target.closest('[data-action]');
    if (!target) return;
    if (!data && !['export', 'import', 'reset', 'close-dialog'].includes(target.dataset.action)) { notify('保存データを読み込めません。設定から復元または初期化をしてください。', true); return; }
    const actions = { 'practice-minus': -1, 'practice-plus': 1, 'practice-five': 5 };
    if (target.dataset.action in actions) changePractice(target.dataset.id, actions[target.dataset.action]);
    const id = target.dataset.id;
    switch (target.dataset.action) {
      case 'add-question': openQuestion(); break;
      case 'edit-question': openQuestion(id); break;
      case 'delete-question': deleteQuestion(id); break;
      case 'toggle-major': update(draft => { const q = draft.questions.find(q => q.id === id); q.isMajor = !q.isMajor; }); break;
      case 'close-dialog': target.closest('dialog').close(); break;
      case 'random': openDialog($('#random-dialog')); drawRandom(); break;
      case 'next-random': drawRandom(); break;
      case 'reveal-answer': answerVisible = !answerVisible; renderRandom(); break;
      case 'reset-filters':
        $('#search').value = ''; ['#filter-category', '#filter-level', '#filter-frequency'].forEach(selector => { $(selector).value = 'all'; });
        $('#filter-major').checked = false; $('#filter-untouched').checked = false; $('#sort').value = 'priority'; renderQuestions(); break;
      case 'add-interview': openInterview(); break;
      case 'edit-interview': openInterview(id); break;
      case 'delete-interview':
        if (confirm('この面接記録を削除しますか？')) update(draft => { draft.interviews = draft.interviews.filter(item => item.id !== id); }, '面接記録を削除しました。');
        break;
      case 'toggle-resolved': update(draft => { const interview = draft.interviews.find(item => item.id === id); interview.resolved = !interview.resolved; }); break;
      case 'application-plus': update(draft => { draft.applications += 1; }); break;
      case 'application-minus': if (data.applications) update(draft => { draft.applications -= 1; }); break;
      case 'export': exportData(); break;
      case 'import': $('#import-file').click(); break;
      case 'reset':
        if (confirm('すべての記録・設定を削除し、初期20問に戻しますか？\nこの操作は取り消せません。必要なら先にJSONを保存してください。')) replaceData(window.TrackerStorage.createInitialData(), '初期20問に戻しました。');
        break;
    }
  }

  function init() {
    const loaded = window.TrackerStorage.load();
    data = loaded.data;
    if (loaded.error) {
      $('#storage-warning').hidden = false;
      $('#storage-warning').textContent = `${loaded.error.message} 設定からJSONのエクスポート・復元、または初期化ができます。`;
    }
    document.addEventListener('click', handleClick);
    document.addEventListener('change', event => {
      if (!data) return;
      if (event.target.dataset.levelId) update(draft => { draft.questions.find(q => q.id === event.target.dataset.levelId).level = Number(event.target.value); });
      if (event.target.dataset.checklist) update(draft => { draft.checklist[event.target.dataset.checklist] = event.target.checked; });
      if (event.target.matches('#filter-category, #filter-level, #filter-frequency, #filter-major, #filter-untouched, #sort')) renderQuestions();
      if (event.target.id === 'random-scope') drawRandom();
    });
    $('#search').addEventListener('input', () => { if (data) renderQuestions(); });
    $('#question-form').addEventListener('submit', saveQuestion);
    $('#interview-form').addEventListener('submit', saveInterview);
    $('#settings-form').addEventListener('submit', saveSettings);
    $('#import-file').addEventListener('change', importData);
    $$('dialog').forEach(dialog => dialog.addEventListener('close', () => {
      const focus = dialogFocus.get(dialog);
      dialogFocus.delete(dialog);
      if (focus?.node.isConnected && !focus.node.disabled) focus.node.focus({ preventScroll: true });
      else restoreFocus(focus);
    }));
    window.addEventListener('hashchange', updateNavigation);
    updateNavigation();
    const refreshDate = () => { if (data && displayedDate !== dateKey()) { displayedDate = dateKey(); renderAll(); } };
    setInterval(refreshDate, 30000);
    document.addEventListener('visibilitychange', refreshDate);
    window.addEventListener('focus', refreshDate);
    if (data) { renderAll(); syncSettings(); }
  }

  function updateNavigation() {
    const hash = location.hash || '#dashboard';
    $$('.nav-link').forEach(link => {
      const active = link.getAttribute('href') === hash;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
  }

  function openDialog(dialog) {
    dialogFocus.set(dialog, captureFocus());
    $$('.form-error', dialog).forEach(node => { node.textContent = ''; });
    dialog.showModal();
  }

  // 日付・集計などをUIから独立させ、仕様の境界値も検証できるようにする。
  window.TrackerApp = { dateKey, changePractice, getStats, getStage, formatMinutes, getPriority, selectQuestions, sortQuestions };
  document.addEventListener('DOMContentLoaded', init);
})();
