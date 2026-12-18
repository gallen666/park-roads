// Local development uses the isolated Wrangler D1 database. The public site uses the park service.
window.ParkCloudConfig = Object.freeze({
  origin: ['127.0.0.1', 'localhost'].includes(location.hostname)
    ? 'http://127.0.0.1:56322'
    : 'https://park-api.openflowone.hk'
});
