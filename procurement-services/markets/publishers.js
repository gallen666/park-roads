/* The public desk and private daily matcher accept the same evidence and publisher URLs. */
(() => {
  'use strict';
  const publishers=new Map();
  function register(name,host,path,side,channel,catalogue=false) {
    publishers.set(name,{host,path,side,channel,catalogue});
  }
  register('EEN Business Request','een.ec.europa.eu',/^\/partnering-opportunities\/[\w-]+\/?$/,'demand','commercial');
  register('EEN Business Offer','een.ec.europa.eu',/^\/partnering-opportunities\/[\w-]+\/?$/,'supply','commercial');
  register('HK GLD e-Tender Box','pcms2.gld.gov.hk',/^\/iprod\/$/,'demand','public');
  register('CanadaBuys','canadabuys.canada.ca',/^\/en\/tender-opportunities\/tender-notice\/[\w-]+\/?$/,'demand','public');
  register('UK Find a Tender','www.find-tender.service.gov.uk',/^\/Notice\/[\d-]+\/?$/,'demand','public');
  register('World Bank Project Procurement','projects.worldbank.org',/^\/en\/projects-operations\/procurement-detail\/OP\d{8}\/?$/,'demand','multilateral');
  register('Brazil PNCP','pncp.gov.br',/^\/app\/editais\/\d{14}\/\d{4}\/\d+\/?$/,'demand','public');
  register('Iguaçu bulk coffee','iguacu.com.br',/^\/en\/produtos_igc\/[\w-]+\/?$/,'supply','commercial',true);
  register('Detpak carry bags','www.detpak.com',/^\/bags\/[\w/-]+$/,'supply','commercial',true);
  register('Rooibos Ltd tea','rooibosltd.co.za',/^\/index\.php\/products\/?$/,'supply','commercial',true);
  register('Sri Lanka EDB exporters','www.srilankabusiness.com',/^\/exporters-directory\/company-profiles\/[\w.-]+\/?$/,'supply','commercial',true);
  register('Morningstar solar controllers','www.morningstarcorp.com',/^\/products\/sunlight\/?$/,'supply','commercial',true);
  function forRecord(row) {
    const entry=publishers.get(row?.source);
    if (!entry || entry.side!==row.side) return null;
    if (entry.catalogue && !['manufacturer_catalogue','exporter_directory'].includes(row.evidenceType)) return null;
    let url;
    try {url=new URL(row.url);} catch {return null;}
    return url.protocol==='https:' && url.host===entry.host && !url.username && !url.password && entry.path.test(url.pathname) ? entry : null;
  }
  // Resolve a published snapshot before reading its bytes. Mutable raw branch URLs
  // can lag a successful source refresh on a different CDN edge.
  async function readInternational(readJSON) {
    const repo='gallen666/park-roads', branch='of-international-trade';
    const raw='https://raw.githubusercontent.com/'+repo+'/';
    try {
      const ref=await readJSON('https://api.github.com/repos/'+repo+'/git/ref/heads/'+branch);
      const sha=ref?.object?.sha;
      if (/^[a-f0-9]{40}$/.test(sha)) {
        const feed=await readJSON(raw+sha+'/feed.json');
        if (Array.isArray(feed?.records) && Array.isArray(feed.sources)) return feed;
      }
    } catch { /* The cached public branch remains usable if the reference API is rate limited. */ }
    return readJSON(raw+branch+'/feed.json');
  }
  const api=Object.freeze({forRecord,readInternational});
  if (typeof module!=='undefined' && module.exports) module.exports=api;
  if (typeof window!=='undefined') window.OpenFlowPublishers=api;
})();
