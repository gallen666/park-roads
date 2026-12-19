(function (root) {
  'use strict';

  // Single source of truth for the public site contact address.
  // Cloudflare Email Routing forwards mail for contact@openflowone.hk to the existing 163 mailbox.
  const config = Object.freeze({
    publicEmail: 'contact@openflowone.hk',
    // Future system sender — kept disabled. Enabling outbound/system email requires explicit owner approval.
    // systemSender: 'no-reply@openflowone.hk',
  });

  if (typeof module !== 'undefined' && module.exports) module.exports = config;
  else root.OpenFlowSiteContact = config;
})(typeof window !== 'undefined' ? window : globalThis);
