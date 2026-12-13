# Parcl buyers

Buyer segments from the Parcl client and listing files.

Live demo: https://devithororg-commits.github.io/parcl-buyer-intelligence/

```bash
node src/pipeline.mjs
node src/server.mjs
```

Open http://127.0.0.1:4173

`src/pipeline.mjs` writes `outputs/` and `public/data/`. After that, `node src/server.mjs` is enough.

Data files: `data/raw/clients.csv` (2,000 clients), `data/raw/properties.csv` (10,000 listings).

Vercel: import this repo, leave the framework empty, build command `node src/pipeline.mjs`, output directory `public`. A Vercel account is required. This demo is on GitHub Pages because no other host is connected.
