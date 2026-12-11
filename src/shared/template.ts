// The public template every copy is deployed from (scripts/publish-template.sh publishes it). Its README
// walks a friend through it; the Deploy link makes a new copy with its password and free Upstash store.

export const TEMPLATE_REPO = 'https://github.com/EvanJPrice/tri-training';

const STORES = [{ type: 'integration', integrationSlug: 'upstash', productSlug: 'upstash-kv', protocol: 'storage' }];

export const DEPLOY_URL =
  'https://vercel.com/new/clone?' +
  new URLSearchParams({
    'repository-url': TEMPLATE_REPO,
    'project-name': 'training',
    'repository-name': 'training',
    env: 'DASHBOARD_PASSWORD',
    envDescription: "The password you'll sign in with",
    stores: JSON.stringify(STORES),
  });
