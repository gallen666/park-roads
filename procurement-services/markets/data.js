// Public profiles and notices reviewed on the date shown on each record.
// EEN profile validity, qualification applications and tender deadlines have distinct meanings.
(() => {
  'use strict';

  const verified = '2026-12-17';
  const opportunities = [
    {
      id: 'een-brsi20261202032', title: '食品加工与包装设备供货合作',
      buyer: '斯洛文尼亚农业合作社（企业名称由 EEN 对接）', country: '斯洛文尼亚', market: '欧洲',
      channel: 'commercial', sector: '食品加工设备', keywords: ['食品包装机', '真空包装机', '肉类包装机', '包装设备', '包装机', '切片机', '切肉机', '肉类搅拌机', '不锈钢工作台', '熟成柜', 'packaging machine', 'vacuum packaging', 'meat slicer', 'stainless steel worktable'],
      deadline: '2027-12-02', deadlineLabel: '合作信息有效至', verified,
      url: 'https://een.ec.europa.eu/partnering-opportunities/slovenian-agricultural-cooperative-seeks-international-suppliers-and',
      description: '合作社面向全球寻找肉类切片、真空包装设备及不锈钢工作台。需备技术规格、适用的合规文件、备件及售后方案，数量和价格待洽谈。'
    },
    {
      id: 'een-brnl20261210040', title: '卫生耗材与餐饮包装制造商合作',
      buyer: '荷兰 B2B 批发商（企业名称由 EEN 对接）', country: '荷兰', market: '欧洲',
      channel: 'commercial', sector: '日用耗材', keywords: ['丁腈手套', '一次性手套', '纸巾', '擦手纸', '卫生纸', '卫生耗材', '食品包装', '餐饮耗材', 'nitrile gloves', 'tissue paper', 'food packaging'],
      deadline: '2027-12-10', deadlineLabel: '合作信息有效至', verified,
      url: 'https://een.ec.europa.eu/partnering-opportunities/dutch-b2b-wholesaler-hygiene-horeca-and-healthcare-consumables-own-glove',
      description: '批发商为卫生、餐饮及医护耗材寻找制造伙伴，意向国家包含中国、印度和越南。可洽谈供货或经销，具体品类与订单量待确认。'
    },
    {
      id: 'fao-ethiopia-139338', title: '农业研究机构壁装冷库系统及安装',
      buyer: '联合国粮农组织（FAO）', country: '埃塞俄比亚', market: '非洲',
      channel: 'multilateral', sector: '冷链设备', keywords: ['冷库', '制冷设备', '冷链设备', '冷藏室', '冷库安装', 'cold room', 'refrigeration', 'cold storage'],
      deadline: '2027-01-20', deadlineAt: '2027-01-20T14:00:00+03:00', deadlineLabel: '投标截止', verified,
      url: 'https://www.ungm.org/Public/Notice/325689',
      description: '交付地点为阿姆哈拉地区的农业研究机构，范围包含安装。响应方应核实现场服务能力和正式技术清单，按公告办理 FAO 注册。'
    },
    {
      id: 'yukon-rfq-2026-10-5634', title: '办公椅供货及配送商资格征集',
      buyer: '加拿大育空地区政府', country: '加拿大', market: '北美洲',
      channel: 'public', sector: '办公家具', keywords: ['办公椅', '办公家具', '座椅', '任务椅', 'office chair', 'office furniture', 'seating'],
      deadline: '2027-01-18', deadlineAt: '2027-01-18T16:00:00-07:00', deadlineLabel: '资格申请截止', verified,
      url: 'https://yukon.bidsandtenders.ca/Module/Tenders/en/Tender/Detail/68e42287-1a06-40b5-b7a3-4119d385a4b4',
      description: '政府为 Whitehorse 的办公椅供货及配送建立合资格企业名单。入围后的购买量有待下单，申请方须在原采购系统核对参与条件和送货要求。'
    },
    {
      id: 'fao-jordan-139290', title: '约旦三地实验室设备和套件采购',
      buyer: '联合国粮农组织（FAO）', country: '约旦', market: '亚洲',
      channel: 'multilateral', sector: '实验室设备', keywords: ['实验室设备', '实验仪器', '实验室套件', '检测设备', 'laboratory equipment', 'laboratory kit', 'lab equipment'],
      deadline: '2027-01-16', deadlineAt: '2027-01-16T23:59:00+03:00', deadlineLabel: '投标截止', verified,
      url: 'https://www.ungm.org/Public/Notice/325388',
      description: '设备交付安曼、卡拉克和伊尔比德。按正式文件确认套件规格与运输要求，需要通过 UNGM 的 FAO 注册账户递交。'
    },
    {
      id: 'paho-brazil-itb18-2026', title: '卫生数据分析室设备及系统集成',
      buyer: '泛美卫生组织（PAHO）', country: '巴西', market: '南美洲',
      channel: 'multilateral', sector: '信息设备与集成', keywords: ['系统集成', '信息设备', '数据分析室', '信息系统', '设备安装', '设备配置', 'system integration', 'information systems'],
      deadline: '2027-01-04', deadlineAt: '2027-01-04T18:00:00Z', deadlineLabel: '投标截止', verified,
      url: 'https://www.ungm.org/Public/Notice/324983',
      description: '为圣埃斯皮里图州卫生部门的分析室整体供货，范围包括安装、配置、测试、培训与质保。葡语原公告载明操作要求。'
    },
    {
      id: 'unicef-pacific-9207444', title: '太平洋地区印刷与制作服务长期协议',
      buyer: '联合国儿童基金会（UNICEF Pacific）', country: '斐济', market: '大洋洲',
      channel: 'multilateral', sector: '印刷与制作', keywords: ['印刷', '印刷品', '宣传物料', '印刷服务', '宣传印刷', 'printing', 'print production', 'print services'],
      deadline: '2027-01-03', deadlineAt: '2027-01-03T23:59:00+12:00', deadlineLabel: '方案递交截止', verified,
      url: 'https://www.ungm.org/Public/Notice/323320',
      description: '为太平洋地区项目建立印刷与制作服务长期协议。延期补遗与正文均指明 1 月 3 日 23:59 斐济时间。摘要的时区标记有差异，递交前请核对最新补遗。'
    },
    {
      id: 'undp-solar-gp601424', title: '多个国家和地区的光伏交钥匙工程长期协议',
      buyer: '联合国开发计划署（UNDP）', country: '多个国家和地区', market: '全球',
      channel: 'multilateral', sector: '能源系统', keywords: ['光伏系统', '光伏工程', '太阳能发电', '光伏', '交钥匙工程', 'solar pv', 'solar photovoltaic', 'solar power'],
      deadline: '2027-01-18', deadlineAt: '2027-01-18T15:00:00+01:00', deadlineLabel: '方案递交截止', verified,
      url: 'https://www.ungm.org/Public/Notice/325553',
      description: '面向多个项目地选择长期合作方，范围包括设计、供应、施工、调试和交付。单独供应组件的企业需核对能否满足整套履约要求。'
    }
  ];

  const sources = [
    {name:'Enterprise Europe Network', market:'欧洲', kind:'sell', type:'企业合作', url:'https://een.ec.europa.eu/partnering-opportunities', description:'按 Business Request 查企业采购和制造合作，按 Business Offer 查经销邀请。每条项目注明意向伙伴所在国家。'},
    {name:'联合国全球采购市场 UNGM', market:'全球', kind:'sell', type:'国际组织采购', url:'https://www.ungm.org/Public/Notice', description:'按项目国家、联合国机构与品类检索公开公告，核对注册、授权和提交方式。'},
    {name:'新加坡 GeBIZ', market:'亚洲', kind:'sell', type:'政府采购', url:'https://www.gebiz.gov.sg/ptn/opportunity/BOListing.xhtml', description:'按关键字检索采购机会，打开原文查看买方、批次及参与条件。'},
    {name:'美国 SAM.gov', market:'北美洲', kind:'sell', type:'政府采购', url:'https://sam.gov/opportunities', description:'查联邦采购需求和公告变更，逐项确认预告、投标阶段、保留采购及注册条件。'},
    {name:'巴西 PNCP', market:'南美洲', kind:'sell', type:'政府采购', url:'https://pncp.gov.br/app/editais', description:'用葡语产品词查询巴西公共采购公告，进入发布单位原文核对资格和截止时间。'},
    {name:'南非国家财政部 eTenders', market:'非洲', kind:'sell', type:'政府采购', url:'https://www.etenders.gov.za/Home/opportunities', description:'查正在公告的货物、服务或工程，展开条目获取正式文件。'},
    {name:'JETRO 日本贸易振兴机构', market:'亚洲', kind:'buy', type:'贸易对接', url:'https://www.jetro.go.jp/en/database/', description:'通过 e-Venue 浏览商贸合作，查找可供产品。Japan Street 商品目录面向获邀海外买家。'},
    {name:'印度 FIEO 商贸平台', market:'亚洲', kind:'buy', type:'出口商目录', url:'https://www.indianbusinessportal.in/ibp-buyer', description:'按产品寻找印度出口商；进入企业资料后再核实规格、样品和最低起订量。'},
    {name:'Thomasnet 工业供应商', market:'北美洲', kind:'buy', type:'工业供应商目录', url:'https://www.thomasnet.com/browse', description:'按品类和制造能力筛选北美厂商及加工服务商，适合机械部件和定制制造。'},
    {name:'ApexBrasil · Buy Brazil', market:'南美洲', kind:'buy', type:'出口商名录', url:'https://www.buybrazil.com/supplierscatalogs', description:'在巴西贸易投资促进机构的行业与展会名录中查找出口商，另核交货条件和产能。'},
    {name:'南非 Wesgro 供应商对接', market:'非洲', kind:'buy', type:'贸易对接', url:'https://www.wesgro.co.za/export/find-a-supplier', description:'查看西开普省贸易促进机构提供的供应商对接服务，适合整理地区采购需求。'},
    {name:'Australian Made B2B', market:'大洋洲', kind:'buy', type:'供应商目录', url:'https://australianmade.com.au/for-business/australian-made-b2b-portal', description:'通过澳大利亚制造推广计划的企业检索入口，按能力定位候选厂商。'},
    {name:'EEN 企业供给目录', market:'欧洲', kind:'buy', type:'制造与供货合作', url:'https://een.ec.europa.eu/partnering-opportunities', description:'选择 Business Offer 查欧盟及合作市场的产品、加工或 OEM 供给，再逐项核实伙伴条件。'}
  ];

  const suppliers = [
    {
      id: 'skf-6205', name: 'SKF 斯凯孚', product: '6205 单列深沟球轴承', country: '瑞典', market: '欧洲',
      keywords: ['轴承', '深沟球轴承', '精密轴承', '精密球轴承', '滚动轴承', '6205', 'deep groove ball bearing', 'bearing'],
      url: 'https://cdn.skfmediahub.skf.com/api/public/094fb6b37ba6122e/pdf_preview_medium/094fb6b37ba6122e_pdf_preview_medium.pdf', verified,
      description: '官方目录列示内径 25、外径 52、宽 15 毫米。询价时写明游隙、密封形式、精度和批量，再核对交期及原产地。公开产品能力，未询价，供货资格待核。'
    },
    {
      id: 'nsk-6205', name: 'NSK 日本精工', product: '6205 单列深沟球轴承', country: '日本', market: '亚洲',
      keywords: ['轴承', '深沟球轴承', '精密轴承', '精密球轴承', '滚动轴承', '6205', 'deep groove ball bearing', 'bearing'],
      url: 'https://www.nsk.com/jp-ja/engineering/products/bearings/ball-bearings/deep-groove-ball-bearings/single-row-deep-groove-ball-bearings/6205-apn.html', verified,
      description: '日本精工目录列示 25 × 52 × 15 毫米的 6205 型号。比价前分别确认型号后缀、精度和检验文件，按实际批次核原产地。公开产品能力，未询价，供货资格待核。'
    },
    {
      id: 'rooibos-ltd-bulk-tea', name: 'Rooibos Ltd', product: '散装南非国宝茶和蜜树茶', country: '南非', market: '非洲',
      keywords: ['茶叶', '茶叶原料', '散装茶', '南非国宝茶', '路易波士茶', '蜜树茶', 'rooibos', 'honeybush', 'bulk tea'],
      url: 'https://rooibosltd.co.za/index.php/products/', verified,
      description: '企业展示多种切段、等级的国宝茶和蜜树茶。买方可按茶包填充或散茶用途准备规格，核对等级、批次、包装和出口文件。公开产品能力，未询价，供货资格待核。'
    },
    {
      id: 'iguacu-bulk-coffee', name: 'Cia. Iguaçu de Café Solúvel', product: '大宗冻干及喷雾干燥速溶咖啡', country: '巴西', market: '南美洲',
      keywords: ['咖啡', '咖啡原料', '冻干咖啡', '速溶咖啡', '散装咖啡', 'bulk coffee', 'freeze dried coffee', 'instant coffee'],
      url: 'https://iguacu.com.br/en/products/bulk/', verified,
      description: '厂商列出冻干、喷雾干燥及造粒速溶咖啡。可按工艺、装箱重量、月采购量和目的港分别询价。公开产品能力，未询价，供货资格待核。'
    },
    {
      id: 'detpak-carry-bags', name: 'Detpak', product: '牛皮纸手提外卖袋', country: '澳大利亚', market: '大洋洲',
      keywords: ['牛皮纸袋', '纸袋', '手提袋', '餐饮包装', '食品包装', '牛皮纸包装', 'kraft paper bag', 'carry bags'],
      url: 'https://www.detpak.com/bags/carry-bags/', verified,
      description: '品牌目录列出不同尺寸的牛皮纸手提袋。按尺寸、承重及印刷要求核对具体货号、生产地和运费。公开产品能力，未询价，供货资格待核。'
    }
  ];

  const data = {opportunities, sources, suppliers};
  if (typeof window !== 'undefined') window.OpenFlowMarkets = data;
  if (typeof module !== 'undefined' && module.exports) module.exports = data;
})();
