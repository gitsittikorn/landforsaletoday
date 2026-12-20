// แปลหน้า Login (เปิดได้ก่อน Login จึงมีเฉพาะข้อความของหน้านี้)
(function () {
  'use strict';
  const LANGS = ['th', 'zh', 'en'];
  // [ไทย (ตรงกับใน login.html และข้อความจากเซิร์ฟเวอร์), จีน, อังกฤษ]
  const TEXT = {
    title: ['เข้าสู่ระบบ', '登录', 'Sign in'],
    heading: ['แผนที่แปลงที่ดิน', '土地地块地图', 'Land Parcel Map'],
    sub: ['กรุณาเข้าสู่ระบบเพื่อดูข้อมูล', '请登录后查看数据', 'Sign in to view the data'],
    username: ['ชื่อผู้ใช้', '用户名', 'Username'],
    password: ['รหัสผ่าน', '密码', 'Password'],
    submit: ['เข้าสู่ระบบ', '登录', 'Sign in'],
    trouble: ['เข้าใช้งานไม่ได้?', '无法登录？', 'Trouble signing in?'],
    t1: ['ใส่รหัสผิด 5 ครั้งภายใน 15 นาที ต้องรอ 15 นาที', '15 分钟内输错密码 5 次，需等待 15 分钟', '5 wrong passwords within 15 minutes means a 15-minute wait'],
    t2: ['เข้าใช้ได้ครั้งละ 1 ชั่วโมง แล้วต้องเข้าสู่ระบบใหม่', '每次登录有效 1 小时，之后需重新登录', 'Each sign-in lasts 1 hour, then you sign in again'],
    t3: ['ถึงโควตาของวันนี้ (อาจเห็นหน้า error ของ Cloudflare เช่น 1027) ลองใหม่หลัง 07:00 น.', '今日额度已用完（可能看到 Cloudflare 错误页面，如 1027），请于 07:00 之后再试', 'Today’s quota is used up (you may see a Cloudflare error such as 1027). Try again after 07:00'],
    t4: ['ตรวจการเชื่อมต่ออินเทอร์เน็ต', '请检查网络连接', 'Check your internet connection'],
  };
  const ERRORS = [
    [/^ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง$/, '用户名或密码错误', 'Wrong username or password'],
    [/^ลองผิดหลายครั้งเกินไป กรุณารอ (\d+) นาที$/, '尝试次数过多，请等待 $1 分钟', 'Too many failed attempts. Wait $1 minute(s)'],
    [/^ระบบยังไม่ได้ตั้งรหัสผ่าน$/, '系统尚未设置密码', 'No password has been set up yet'],
    [/^เซสชันหมดอายุ.*$/, '会话已过期（每次登录有效 1 小时），请重新登录', 'Your session expired (sign-ins last 1 hour). Please sign in again'],
    [/^ใช้งานถึงโควตาของวันนี้แล้ว.*$/, '今日使用额度已用完，请于 07:00 之后再试', 'Today’s quota is used up. Try again after 07:00'],
    [/^ระบบขัดข้องชั่วคราว.*$/, '系统暂时故障，请稍后再试', 'Temporary system problem. Please try again later'],
  ];

  const select = document.getElementById('lang');
  const error = document.querySelector('.error');
  const thaiError = error.textContent.trim();
  let lang = 'th';
  try {
    const saved = localStorage.getItem('landmap.lang');
    if (LANGS.includes(saved)) lang = saved;
  } catch {}

  function apply() {
    const i = LANGS.indexOf(lang);
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;
    document.title = TEXT.title[i];
    for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = TEXT[node.dataset.i18n][i];
    select.setAttribute('aria-label', ['ภาษา', '语言', 'Language'][i]);
    const match = ERRORS.find(([pattern]) => pattern.test(thaiError));
    error.textContent = match && i ? thaiError.replace(match[0], match[i]) : thaiError;
    select.value = lang;
  }

  select.addEventListener('change', () => {
    lang = select.value;
    try {
      localStorage.setItem('landmap.lang', lang);
    } catch {}
    apply();
  });
  apply();
})();
