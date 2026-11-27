// pm2 process for the Crisply web app (static build in ./dist).
// Start or reload with:  pm2 startOrReload ecosystem.config.cjs --update-env
// Change the port with:  PORT=3070 pm2 startOrReload ecosystem.config.cjs --update-env
module.exports = {
  apps: [
    {
      name: 'crisply-web',
      script: './node_modules/serve/build/main.js',
      // -s: single-page app (every route falls back to index.html, needed for Expo Router links)
      args: `-s dist -l tcp://127.0.0.1:${process.env.PORT || 3060} --no-clipboard`,
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '200M',
      env: { NODE_ENV: 'production' },
    },
  ],
};
