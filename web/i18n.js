// ข้อความ 3 ภาษา: ไทย (ค่าเริ่มต้น) จีนตัวย่อ และอังกฤษ (ใช้ทั้งในเบราว์เซอร์และ Node)
(function (root) {
  'use strict';
  const LANGS = ['th', 'zh', 'en'];
  const STORAGE_KEY = 'landmap.lang';

  // แต่ละรายการ: [ไทย, จีน, อังกฤษ]
  const TEXT = {
    pageTitle: ['แผนที่แปลงที่ดิน', '土地地块地图', 'Land Parcel Map'],
    mapLabel: ['แผนที่', '地图', 'Map'],
    heading: ['แปลงที่ดิน', '土地地块', 'Land Parcels'],
    language: ['ภาษา', '语言', 'Language'],
    hide: ['ซ่อน', '收起', 'Hide'],
    show: ['แสดง', '展开', 'Show'],
    loading: ['กำลังโหลด…', '加载中…', 'Loading…'],
    loadFailed: ['โหลดข้อมูลไม่สำเร็จ ({0})', '数据加载失败（{0}）', 'Could not load data ({0})'],
    offlineError: ['เชื่อมต่อไม่ได้', '无法连接', 'cannot connect'],
    unified: ['มุมมองผืนรวม', '合并视图', 'Unified view'],
    unifiedHint: ['Unified View · แสดงพื้นที่ที่เลือกเป็นสีเดียว', '所选区域以单一颜色显示', 'Show the selected area in one colour'],
    presets: ['มุมมองด่วน', '快捷视图', 'Quick views'],
    'preset.big': ['แปลงใหญ่', '大地块', 'Large plots'],
    'preset.small': ['แปลงเล็ก', '小地块', 'Small plots'],
    'preset.sale': ['แปลงใหญ่ + แปลงเล็ก', '大地块 + 小地块', 'Large + small plots'],
    'preset.all': ['แสดงทั้งหมด', '全部显示', 'Show all'],
    groups: ['กลุ่มพื้นที่', '区域分组', 'Area groups'],
    settings: ['ตั้งค่าการแสดงผล', '显示设置', 'Display settings'],
    settingsHint: ['เลือกตัวเลือกที่ต้องการให้แสดง ตัวเลือกที่ซ่อนจะถูกยกเลิกการเลือก (จำค่าไว้ในเบราว์เซอร์นี้)',
      '选择要显示的选项。隐藏的选项会被取消勾选（设置保存在本浏览器）。', 'Choose which options to show. Hidden options are unticked (remembered in this browser).'],
    showAll: ['แสดงทั้งหมด', '全部显示', 'Show all'],
    reset: ['คืนค่าเริ่มต้น', '恢复默认', 'Reset to default'],
    close: ['ปิด', '关闭', 'Close'],
    access: ['ทางเชื่อมแปลงเล็ก', '小地块连接通道', 'Small-plot access strip'],
    accessHint: ['โดยประมาณ {0} · ไม่รวมในพื้นที่ขาย', '约 {0} · 不计入出售面积', 'Approx. {0} · not included in the sale area'],
    accessNote: ['(พื้นที่ทางเชื่อมแปลงเล็ก {0} ไม่รวมในพื้นที่ขาย · ค่าประมาณ)', '（小地块连接通道面积 {0}，不计入出售面积 · 估算值）', '(Small-plot access strip {0}, not included in the sale area · estimate)'],
    accessPart: ['ส่วนหนึ่งของแปลงลำดับที่ {0}', '属于第 {0} 号地块的一部分', 'Part of plot no. {0}'],
    accessArea: ['พื้นที่โดยประมาณ {0}', '面积约 {0}', 'Approximate area {0}'],
    notForSale: ['ไม่รวมในพื้นที่ขาย', '不计入出售面积', 'Not included in the sale area'],
    lines: ['เส้นรูปแปลง (ภาพจาก LandsMaps)', '地块界线（LandsMaps 图像）', 'Parcel lines (LandsMaps imagery)'],
    parcels: ['รายการแปลง', '地块列表', 'Parcel list'],
    disclaimer: ['สีแปลงและแนวแบ่งเป็นการประมาณเพื่อประกอบการเสนอขายเบื้องต้น ไม่ใช่แนวเขตจากการรังวัดของกรมที่ดิน ใช้อ้างอิงทางกฎหมายไม่ได้',
      '地块颜色和分割线仅为初步报价用的估算，并非土地厅的测量界线，不具法律效力。', 'Plot colours and split lines are estimates for preliminary offers only. They are not Land Department survey boundaries and have no legal standing.'],
    help: ['ใช้งานไม่ได้? ดูสาเหตุที่เป็นไปได้', '无法使用？查看可能原因', 'Not working? See possible causes'],
    share: ['คัดลอกลิงก์มุมมองนี้', '复制此视图链接', 'Copy link to this view'],
    copied: ['คัดลอกแล้ว', '已复制', 'Copied'],
    copyManually: ['คัดลอกจากแถบที่อยู่ได้เลย', '请从地址栏复制', 'Copy it from the address bar'],
    logout: ['ออกจากระบบ', '退出登录', 'Sign out'],
    reload: ['โหลดหน้าใหม่', '重新加载', 'Reload'],
    attribution: ['ภาพถ่าย: Esri World Imagery | เส้นแปลง: LandsMaps กรมที่ดิน', '影像：Esri World Imagery | 地块界线：LandsMaps（土地厅）', 'Imagery: Esri World Imagery | Parcel lines: LandsMaps, Department of Lands'],
    zoomIn: ['ซูมเข้า', '放大', 'Zoom in'],
    zoomOut: ['ซูมออก', '缩小', 'Zoom out'],
    deed: ['โฉนด {0}', '地契 {0}', 'Title deed {0}'],
    subdistrict: ['ต.{0}', '{0} 分区', '{0} subdistrict'],
    sqm: ['{0} ตร.ม.', '{0} 平方米', '{0} m²'],
    totalSelected: ['พื้นที่รวมที่เลือก', '所选总面积', 'Total selected area'],
    noneSelected: ['ยังไม่ได้เลือกกลุ่ม', '尚未选择分组', 'No group selected'],
    totalDetail: ['{0} ตร.ม. · {1} รายการ', '{0} 平方米 · {1} 项', '{0} m² · {1} item(s)'],
    piecesMany: ['แยกเป็น {0} ผืนที่ไม่ติดกันบนแผนที่', '地图上分为 {0} 块不相连的区域', '{0} separate pieces on the map'],
    piecesOne: ['ติดกันเป็นผืนเดียวบนแผนที่', '地图上连成一整块', 'One continuous piece on the map'],
    mergedTitle: ['ผืนรวมตามกลุ่มที่เลือก', '所选分组的合并地块', 'Combined area of selected groups'],
    byDeed: ['{0} ตร.ม. (ตามโฉนด)', '{0} 平方米（按地契）', '{0} m² (per title deeds)'],
    measure: ['ขนาดพื้นที่', '区域尺寸', 'Area dimensions'],
    'measure.all': ['แสดงทั้งหมด', '全部显示', 'Show all'],
    'measure.north': ['ด้านทิศเหนือ', '北侧', 'North side'],
    'measure.south': ['ด้านทิศใต้', '南侧', 'South side'],
    'measure.east': ['ด้านทิศตะวันออก', '东侧', 'East side'],
    'measure.west': ['ด้านทิศตะวันตก', '西侧', 'West side'],
    'measure.width': ['ความกว้างสูงสุด', '最大宽度', 'Maximum width'],
    'measure.length': ['ความยาวสูงสุด', '最大长度', 'Maximum length'],
    'short.north': ['ทิศเหนือ', '北', 'North'],
    'short.south': ['ทิศใต้', '南', 'South'],
    'short.east': ['ทิศตะวันออก', '东', 'East'],
    'short.west': ['ทิศตะวันตก', '西', 'West'],
    'short.width': ['กว้างสุด', '最宽', 'Width'],
    'short.length': ['ยาวสุด', '最长', 'Length'],
    meters: ['≈ {0} ม.', '≈ {0} 米', '≈ {0} m'],
    measureNote: ['ค่าประมาณจากภาพเส้นแปลง ไม่ใช่ผลการรังวัด', '根据地块界线图像估算，非实测结果', 'Estimated from parcel line imagery, not a survey'],
    helpTitle: ['ใช้งานไม่ได้ เกิดจากอะไรได้บ้าง', '无法使用的可能原因', 'Why it might not be working'],
    code: ['รหัส: {0}', '代码：{0}', 'Code: {0}'],
  };

  // ข้อความในข้อมูลแผนที่ (ป้ายส่วนแบ่งขายและหัวข้อเนื้อที่)
  const DATA_TEXT = {
    'พื้นที่ตามโฉนด': ['地契面积', 'Title deed area'],
    'พื้นที่เสนอขาย': ['出售面积', 'Area for sale'],
    'พื้นที่คงเหลือ': ['剩余面积', 'Remaining area'],
    'ส่วนเสนอขาย': ['出售部分', 'For-sale portion'],
    'ส่วนคงเหลือ': ['剩余部分', 'Remaining portion'],
  };

  // สาเหตุใน modal ภาษาไทยอยู่ใน notice.js
  const NOTICES = {
    zh: {
      quota: ['今日使用额度已用完', '系统使用 Cloudflare 免费服务，每日使用次数有限。', '请于泰国时间 07:00 之后再试'],
      cpu: ['服务器处理超出限制', '请求的处理时间超过套餐规定。', '请稍后再试；如反复出现请联系管理员'],
      nodata: ['暂无地图数据', '管理员尚未上传数据。', '请联系管理员'],
      offline: ['没有网络连接', '设备无法连接服务器。', '请检查 Wi-Fi 或移动网络后重试'],
      server: ['系统暂时故障', '服务器响应异常。', '请稍后再试；仍无法使用请将下方代码告知管理员'],
      tiles: ['卫星影像加载不完整', '卫星影像服务（Esri）无响应、受到限制或被网络屏蔽。', '地块数据和界线仍可正常使用，请稍后重新加载页面'],
    },
    en: {
      quota: ['Today’s usage quota is used up', 'The system runs on Cloudflare’s free service, which limits daily usage.', 'Try again after 07:00 (Thailand time)'],
      cpu: ['Server processing limit exceeded', 'The request took longer than the plan allows.', 'Wait a moment and try again; if it keeps happening, tell the administrator'],
      nodata: ['No map data yet', 'The administrator has not uploaded the data.', 'Contact the administrator'],
      offline: ['No internet connection', 'This device cannot reach the server.', 'Check Wi-Fi or mobile signal and try again'],
      server: ['Temporary system problem', 'The server returned an unexpected response.', 'Wait a moment and retry; if it persists, send the administrator the code below'],
      tiles: ['Satellite imagery did not fully load', 'The imagery service (Esri) is not responding, is rate limited, or is blocked by the network.', 'Parcel data and lines still work. Reload the page later'],
    },
  };
  // รายการเพิ่มเติมใน "ใช้งานไม่ได้?"
  const EXTRA = [
    [['ถูกพากลับหน้า Login', 'เข้าใช้ได้ครั้งละ 1 ชั่วโมง', 'เข้าสู่ระบบใหม่'],
      ['被带回登录页面', '每次登录有效期为 1 小时', '重新登录'],
      ['Sent back to the sign-in page', 'Each sign-in lasts 1 hour', 'Sign in again']],
    [['Login ไม่ได้ชั่วคราว', 'ใส่รหัสผิด 5 ครั้งภายใน 15 นาที', 'รอ 15 นาที'],
      ['暂时无法登录', '15 分钟内密码输错 5 次', '等待 15 分钟'],
      ['Sign-in temporarily blocked', '5 wrong passwords within 15 minutes', 'Wait 15 minutes']],
    [['เห็นหน้า error ของ Cloudflare (เช่น 1027)', 'ถึงโควตาของวันนี้', 'ลองใหม่หลัง 07:00 น.'],
      ['看到 Cloudflare 错误页面（如 1027）', '今日额度已用完', '07:00 之后再试'],
      ['Cloudflare error page (e.g. 1027)', 'Today’s quota is used up', 'Try again after 07:00']],
  ];

  const index = (lang) => Math.max(0, LANGS.indexOf(lang));
  const t = (lang, key, ...args) => TEXT[key][index(lang)].replace(/\{(\d)\}/g, (_, i) => args[i]);
  const dataText = (lang, thai) => (lang === 'th' ? thai : DATA_TEXT[thai]?.[index(lang) - 1] ?? thai);
  const notice = (lang, kind, thai) => {
    const found = NOTICES[lang]?.[kind];
    return found ? { title: found[0], cause: found[1], action: found[2] } : thai;
  };
  const extraNotices = (lang) => EXTRA.map((row) => {
    const [title, cause, action] = row[index(lang)];
    return { title, cause, action };
  });
  const load = () => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return LANGS.includes(saved) ? saved : 'th';
    } catch {
      return 'th';
    }
  };
  const save = (lang) => {
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {} // เบราว์เซอร์ไม่ให้บันทึก: ใช้ได้จนกว่าจะปิดหน้า
  };

  const api = { LANGS, TEXT, NOTICES, t, dataText, notice, extraNotices, load, save };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LandI18n = api;
})(this);
