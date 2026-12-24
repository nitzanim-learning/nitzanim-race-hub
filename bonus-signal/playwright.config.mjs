import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir:'./tests', testMatch:'**/*.spec.mjs', timeout:45_000,
  reporter:[['list'],['html',{open:'never'}]],
  use:{ baseURL:'http://127.0.0.1:4337', trace:'retain-on-failure', screenshot:'only-on-failure' },
  webServer:{ command:'npm run preview:signal', url:'http://127.0.0.1:4337/bonus-signal/', timeout:40_000 }
});
