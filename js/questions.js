/* 初期質問は初回アクセス時のみ使用します。 */
(() => {
  'use strict';
  const DEFAULT_TARGET = 100;
  const SEEDS = [
    ['q01', '自己紹介をお願いします。', 'normal', 'introduction'],
    ['q02', 'エンジニアを目指したきっかけを教えてください。', 'normal', null],
    ['q03', '退職・転職理由を教えてください。', 'normal', 'career-change'],
    ['q04', '今後のキャリアプランを教えてください。', 'normal', null],
    ['q05', '自分の強みを教えてください。', 'normal', null],
    ['q06', '自分の弱みを教えてください。', 'normal', null],
    ['q07', '前職・現職での実績や成果を教えてください。', 'normal', null],
    ['q08', '失敗・挫折経験を教えてください。', 'normal', null],
    ['q09', '企業選びの軸を教えてください。', 'normal', null],
    ['q10', '学習で分からないことが出てきた場合、どう対処しますか？', 'normal', null],
    ['q11', '個人開発したアプリについて説明してください。', 'app', 'app-overview'],
    ['q12', 'アプリ開発で頑張ったことを教えてください。', 'app', null],
    ['q13', 'アプリ開発で苦労したことと、克服方法を教えてください。', 'app', null],
    ['q14', 'アプリを運用する上で意識していることを教えてください。', 'app', null],
    ['q15', '技術スタックと選定理由を教えてください。', 'app', null],
    ['q16', 'テーブル構成・ER図について説明してください。', 'app', null],
    ['q17', '認証・認可・セキュリティについて説明してください。', 'app', null],
    ['q18', 'GitHubを用いた開発の流れを教えてください。', 'app', null],
    ['q19', 'MVCの仕組みを説明してください。', 'technical', null],
    ['q20', 'テストの重要性と実装方法を説明してください。', 'technical', null]
  ];
  function createQuestions() {
    const createdAt = new Date().toISOString();
    return SEEDS.map(([id, text, category, role]) => ({
      id, text, category, isMajor: true, frequency: 3,
      script: '', keywords: '', count: 0, target: DEFAULT_TARGET, level: 0,
      lastPracticed: null, memo: '', role, createdAt
    }));
  }
  window.TrackerQuestions = Object.freeze({ DEFAULT_TARGET, createQuestions });
})();
