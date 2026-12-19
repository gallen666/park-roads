// Local development uses the isolated Wrangler trade desk. The public site uses the branded API host.
window.TradeServiceConfig = Object.freeze({
  origin: ['127.0.0.1', 'localhost'].includes(location.hostname)
    ? 'http://127.0.0.1:8787'
    : 'https://trade-api.openflowone.hk'
});
