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
    sheetHandle: ['ปรับขนาดแผงข้อมูล', '调整信息面板大小', 'Resize the information panel'],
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
    totalSelected: ['พื้นที่รวมที่เลือก', '所选总面积', 'Total selected area'],
    noneSelected: ['ยังไม่ได้เลือกกลุ่ม', '尚未选择分组', 'No group selected'],
    totalDetail: ['{0} รายการ', '{0} 项', '{0} item(s)'],
    piecesMany: ['แยกเป็น {0} ผืนที่ไม่ติดกันบนแผนที่', '地图上分为 {0} 块不相连的区域', '{0} separate pieces on the map'],
    piecesOne: ['ติดกันเป็นผืนเดียวบนแผนที่', '地图上连成一整块', 'One continuous piece on the map'],
    mergedTitle: ['ผืนรวมตามกลุ่มที่เลือก', '所选分组的合并地块', 'Combined area of selected groups'],
    byDeed: ['ตามโฉนด', '按地契', 'Per title deeds'],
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
    tools: ['เครื่องมือแผนที่', '地图工具', 'Map tools'],
    'tool.select': ['เลือกและแก้ไข', '选择和编辑', 'Select and edit'],
    'tool.line': ['วัดระยะเส้นตรง', '直线测距', 'Straight line'],
    'tool.polyline': ['วัดระยะหลายมุม', '折线测距', 'Polyline'],
    'tool.text': ['เพิ่มกล่องข้อความ', '添加文本框', 'Text box'],
    'tool.undo': ['ย้อนกลับ (Undo)', '撤销', 'Undo'],
    'tool.redo': ['ทำซ้ำ (Redo)', '重做', 'Redo'],
    'tool.delete': ['ลบรายการที่เลือก', '删除所选项', 'Delete selected'],
    'tool.clear': ['ลบทั้งหมด', '全部删除', 'Delete all'],
    'tool.hide': ['ซ่อนรายการทั้งหมด', '隐藏所有标注', 'Hide all items'],
    'tool.showItems': ['แสดงรายการทั้งหมด', '显示所有标注', 'Show all items'],
    finish: ['เสร็จสิ้น', '完成', 'Finish'],
    undoPoint: ['ลบจุดล่าสุด', '撤销上一点', 'Undo last point'],
    cancel: ['ยกเลิก', '取消', 'Cancel'],
    deletePoint: ['ลบจุดนี้', '删除此点', 'Delete this point'],
    editText: ['แก้ไขข้อความ', '编辑文字', 'Edit text'],
    remove: ['ลบรายการ', '删除', 'Delete'],
    'hint.select': ['แตะเพื่อแก้ไข ลากเพื่อจัดวาง', '点击编辑，拖动摆放', 'Tap to edit, drag to arrange'],
    'hint.line': ['คลิกจุดเริ่มต้น แล้วคลิกจุดสิ้นสุด', '点击起点，再点击终点', 'Click the start point, then the end point'],
    'hint.polyline': ['คลิกเพิ่มจุด กด "เสร็จสิ้น" หรือคลิกจุดสุดท้ายซ้ำเมื่อจบ', '点击添加节点；按“完成”或再次点击最后一点结束', 'Click to add points. Press Finish or click the last point again'],
    'hint.text': ['คลิกตำแหน่งที่ต้องการวางข้อความ', '点击要放置文字的位置', 'Click where the text should go'],
    'hint.vertex': ['จุดกลม = แก้จุดวัด · เส้น/ป้าย = จัดวาง', '圆点改测量 · 线条/标签调位置', 'Dots edit points · lines/labels arrange'],
    distanceTotal: ['รวม {0} ม.', '合计 {0} 米', 'Total {0} m'],
    distance: ['{0} ม.', '{0} 米', '{0} m'],
    confirmClear: ['ลบเส้นและข้อความทั้งหมด?', '删除全部线条和文字？', 'Delete all lines and text?'],
    textTitle: ['กล่องข้อความ', '文本框', 'Text box'],
    textTh: ['ภาษาไทย (ต้นฉบับ)', '泰语（原文）', 'Thai (original)'],
    textZh: ['ภาษาจีนตัวย่อ', '简体中文', 'Simplified Chinese'],
    textEn: ['ภาษาอังกฤษ', '英语', 'English'],
    textNote: ['เว้นช่องจีน/อังกฤษว่างไว้ ระบบจะแปลจากภาษาไทยให้ (ส่งข้อความไปแปลที่ Cloudflare Workers AI) แก้คำแปลเองได้', '中文/英文留空时，将根据泰语自动翻译（文字会发送至 Cloudflare Workers AI），译文可手动修改。', 'Leave Chinese/English empty to translate from Thai (the text is sent to Cloudflare Workers AI). You can edit the translations.'],
    textSize: ['ขนาดตัวอักษร', '字号', 'Font size'],
    textColor: ['สีตัวอักษร', '文字颜色', 'Text colour'],
    textBg: ['สีพื้นหลัง', '背景颜色', 'Background colour'],
    textOpacity: ['ความทึบของพื้นหลัง', '背景不透明度', 'Background opacity'],
    textRequired: ['กรุณาพิมพ์ข้อความอย่างน้อยหนึ่งภาษา', '请至少输入一种语言的文字', 'Type the text in at least one language'],
    translate: ['แปลภาษา', '翻译', 'Translate'],
    translationStale: ['คำแปลยังไม่อัปเดต', '译文尚未更新', 'Translation is out of date'],
    translating: ['กำลังแปล…', '翻译中…', 'Translating…'],
    translateFailed: ['แปลไม่สำเร็จ แสดงข้อความต้นฉบับ (กรอกคำแปลเองได้)', '翻译失败，显示原文（可手动填写译文）', 'Translation failed; showing the original (you can type it yourself)'],
    save: ['บันทึก', '保存', 'Save'],
    storageFailed: ['เบราว์เซอร์ไม่ให้บันทึก รายการจะหายเมื่อปิดหน้า', '浏览器无法保存，关闭页面后内容将丢失', 'This browser cannot save; items are lost when the page closes'],
    resetLayout: ['คืนค่าตำแหน่งเริ่มต้น', '恢复默认位置', 'Reset label positions'],
    textSizing: ['ขนาดกล่อง', '文本框尺寸', 'Box size'],
    sizeAuto: ['ปรับตามข้อความ (Auto)', '随文字自动调整', 'Auto (fit the text)'],
    sizeManual: ['กำหนดเอง (Manual)', '手动设置', 'Manual'],
    'hint.resize': ['ลากกล่องเพื่อย้าย ลากจุดเพื่อปรับขนาด', '拖动文本框移动，拖动控制点缩放', 'Drag the box to move, a handle to resize'],
    project: ['โครงการ', '项目', 'Project'],
    defaultProject: ['โครงการปัจจุบัน', '当前项目', 'Current project'],
    manage: ['จัดการ', '管理', 'Manage'],
    manageProjects: ['จัดการโครงการ', '项目管理', 'Manage projects'],
    thisName: ['ชื่อโครงการนี้', '当前项目名称', 'Name of this project'],
    saveName: ['บันทึกชื่อ', '保存名称', 'Save name'],
    createProject: ['สร้างโครงการใหม่', '新建项目', 'New project'],
    projectName: ['ชื่อโครงการ', '项目名称', 'Project name'],
    create: ['สร้าง', '创建', 'Create'],
    backup: ['ดาวน์โหลดไฟล์สำรอง', '下载备份文件', 'Download backup'],
    restore: ['กู้คืนจากไฟล์', '从文件恢复', 'Restore from file'],
    backupNote: ['ไฟล์สำรองเป็น JSON การกู้คืนจะสร้างโครงการใหม่ ไม่เขียนทับโครงการเดิม', '备份文件为 JSON。恢复时会新建项目，不会覆盖原项目。', 'Backups are JSON files. Restoring creates a new project and never overwrites an existing one.'],
    noParcels: ['โครงการนี้ยังไม่มีข้อมูลแปลง', '该项目尚无地块数据', 'This project has no parcels yet'],
    working: ['กำลังทำงาน…', '处理中…', 'Working…'],
    nameSaved: ['บันทึกชื่อแล้ว', '名称已保存', 'Name saved'],
    backupDone: ['ดาวน์โหลดแล้ว ไฟล์มีข้อมูลแปลงที่ดิน ควรเก็บไว้ในที่ปลอดภัย', '已下载。文件包含地块数据，请妥善保管。', 'Downloaded. The file contains parcel data, so keep it somewhere safe.'],
    tooLarge: ['ไฟล์ใหญ่เกินไป', '文件过大', 'The file is too large'],
    saveFailed: ['บันทึกไม่สำเร็จ (HTTP {0})', '保存失败（HTTP {0}）', 'Could not save (HTTP {0})'],
    badJson: ['อ่านไฟล์ JSON ไม่ได้', '无法读取 JSON 文件', 'Could not read the JSON file'],
    restoredSuffix: [' (กู้คืน)', '（已恢复）', ' (restored)'],
    editData: ['แก้ไขกลุ่ม แปลง และมุมมองด่วน', '编辑分组、地块和快捷视图', 'Edit groups, plots and quick views'],
    statusLabel: ['สถานะ', '状态', 'Status'],
    'status.sale': ['เสนอขาย', '出售中', 'For sale'],
    'status.reserved': ['จองแล้ว', '已预订', 'Reserved'],
    'status.sold': ['ขายแล้ว', '已售出', 'Sold'],
    'status.notForSale': ['ไม่เสนอขาย', '不出售', 'Not for sale'],
    oneColor: ['ใช้สีเดียวทั้งกลุ่ม', '整组使用同一颜色', 'One colour for the group'],
    groupInUse: ['ย้ายแปลงออกจากกลุ่มก่อนจึงลบได้', '请先将地块移出该组再删除', 'Move its plots out before deleting'],
    mainGroup: ['กลุ่มหลัก', '主分组', 'Main group'],
    extraGroups: ['แสดงในกลุ่มอื่นด้วย', '同时显示在其他分组', 'Also show in other groups'],
    addGroup: ['เพิ่มกลุ่ม', '添加分组', 'Add group'],
    newGroup: ['กลุ่มใหม่', '新分组', 'New group'],
    groupNameRequired: ['กรุณาตั้งชื่อภาษาไทยให้ทุกกลุ่ม', '请填写每个分组的泰语名称', 'Every group needs a Thai name'],
    presetFromSelection: ['ชื่อมุมมองใหม่ (ใช้กลุ่มที่เลือกอยู่บนแผนที่)', '新视图名称（使用地图上当前选中的分组）', 'New view name (uses the groups selected on the map)'],
    addPreset: ['เพิ่มมุมมอง', '添加视图', 'Add view'],
    defaultPresets: ['ใช้มุมมองเริ่มต้น', '使用默认视图', 'Use default views'],
    presetNeeds: ['ใส่ชื่อ และเลือกกลุ่มบนแผนที่อย่างน้อยหนึ่งกลุ่ม', '请输入名称，并在地图上至少选择一个分组', 'Enter a name and select at least one group on the map'],
    accessParcel: ['อยู่ในแปลง', '所属地块', 'Inside plot'],
    accessSqWa: ['เนื้อที่โดยประมาณ (วา²)', '估算面积（哇²）', 'Approximate area (wah²)'],
    accessDraw: ['วาดทางเชื่อมใหม่บนแผนที่', '在地图上重新绘制通道', 'Draw the strip on the map'],
    accessRemove: ['ลบทางเชื่อม', '删除通道', 'Remove the strip'],
    ringHint: ['คลิกบนแผนที่ทีละจุดให้ครบรอบทางเชื่อม (อย่างน้อย 3 จุด)', '在地图上依次点击通道的各个顶点（至少 3 个）', 'Click each corner of the strip on the map (at least 3)'],
    resetData: ['คืนค่าข้อมูลเดิม', '恢复原始数据', 'Restore original data'],
    confirmReset: ['ทิ้งการแก้ไขทั้งหมดของโครงการนี้ แล้วกลับไปใช้ข้อมูลเดิม?', '放弃本项目的全部修改并恢复原始数据？', 'Discard all edits to this project and go back to the original data?'],
    conflict: ['มีการแก้ไขจากหน้าต่างอื่น กรุณาโหลดหน้าใหม่แล้วทำอีกครั้ง', '已在其他窗口修改，请重新加载页面后再试', 'Changed in another window. Reload the page and try again'],
    pricePerRai: ['ราคาต่อไร่ (บาท)', '每莱价格（泰铢）', 'Price per Rai (THB)'],
    partPrice: ['ราคาต่อไร่เฉพาะแปลงนี้ (บาท)', '本地块每莱价格（泰铢）', 'Price per Rai for this plot (THB)'],
    saleSqWa: ['ขายบางส่วน: เนื้อที่ที่ขาย (วา²)', '部分出售：出售面积（哇²）', 'Partial sale: area offered (wah²)'],
    priceTitle: ['ราคา', '价格', 'Price'],
    showPrice: ['แสดงราคาบนเว็บสาธารณะเมื่อเผยแพร่', '发布时在公开网站显示价格', 'Show prices on the public site when publishing'],
    baht: ['{0} บาท', '{0} 泰铢', 'THB {0}'],
    salePart: ['ขายบางส่วน {0}', '部分出售 {0}', 'Partial sale: {0}'],
    priceLine: ['ไร่ละ {0} · รวม {1}', '每莱 {0} · 合计 {1}', '{0} per Rai · total {1}'],
    'sum.sale': ['ว่างขาย {0}', '可售 {0}', 'Available {0}'],
    'sum.reserved': ['จองแล้ว {0}', '已预订 {0}', 'Reserved {0}'],
    'sum.sold': ['ขายแล้ว {0}', '已售出 {0}', 'Sold {0}'],
    unpriced: ['ยังไม่ตั้งราคา {0} รายการ (ไม่รวมในมูลค่า)', '{0} 项未定价（未计入总价）', '{0} item(s) without a price (not in the value)'],
    publish: ['เผยแพร่ไปเว็บสาธารณะ', '发布到公开网站', 'Publish to the public site'],
    publishHint: ['เลือกกลุ่มที่คนภายนอกจะเห็น ข้อมูลบนเว็บสาธารณะจะถูกแทนที่ด้วยโครงการที่เปิดอยู่', '请选择对外显示的分组。公开网站的数据将被当前项目替换。', 'Choose the groups outsiders will see. The public site data is replaced by the open project.'],
    publishRun: ['เผยแพร่', '发布', 'Publish'],
    publishUndo: ['ย้อนการเผยแพร่ล่าสุด', '撤销上次发布', 'Undo the last publish'],
    publishWithPrice: ['จะส่งราคาไปด้วย', '将同时发布价格', 'Prices will be included'],
    publishNoPrice: ['ไม่ส่งราคา (เปิดได้ในหน้าแก้ไข)', '不发布价格（可在编辑页面开启）', 'Prices are not included (turn on in the editor)'],
    publishNone: ['เลือกอย่างน้อยหนึ่งกลุ่มที่มีแปลง', '请至少选择一个含地块的分组', 'Choose at least one group that has plots'],
    publishConfirm: ['คนภายนอกจะเห็นกลุ่มเหล่านี้: {0} ยืนยันเผยแพร่?', '外部访客将看到这些分组：{0}。确认发布？', 'Outsiders will see these groups: {0}. Publish?'],
    published: ['เผยแพร่แล้ว เว็บสาธารณะจะเปลี่ยนภายในประมาณ 1 นาที', '已发布。公开网站约 1 分钟内更新。', 'Published. The public site updates within about a minute.'],
    publishUndoConfirm: ['นำข้อมูลเว็บสาธารณะชุดก่อนหน้ากลับมา?', '恢复公开网站的上一版数据？', 'Bring back the previous public site data?'],
    publishUndone: ['ย้อนแล้ว', '已撤销', 'Undone'],
    helpTitle: ['ใช้งานไม่ได้ เกิดจากอะไรได้บ้าง', '无法使用的可能原因', 'Why it might not be working'],
    code: ['รหัส: {0}', '代码：{0}', 'Code: {0}'],
  };

  // ข้อความในข้อมูลแผนที่ (ป้ายส่วนแบ่งขายและหัวข้อเนื้อที่)
  const DATA_TEXT = {
    'โคกกลอย': ['Khok Kloi', 'Khok Kloi'], // ชื่อตำบล: ใช้อักษรโรมันทั้งจีนและอังกฤษ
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
    [['ถูกพากลับหน้า Login', 'เข้าใช้ได้ครั้งละ 14 วัน', 'เข้าสู่ระบบใหม่'],
      ['被带回登录页面', '每次登录有效期为 14 天', '重新登录'],
      ['Sent back to the sign-in page', 'Each sign-in lasts 14 days', 'Sign in again']],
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
