[&larr; Spar buoy simulator](../README.md)

# Hosting it at boa.tintan.do

The page is a static site on Cloudflare Pages, project `spar-buoy-sim`, served at `boa.tintan.do`. `.github/workflows/pages.yaml` deploys it on every push to `main`, after the same test suite CI runs, so a change that breaks the engine or the self-test never reaches the published page.

The modular page ships, not `web/dist/index.html`: over HTTP the ES modules load fine and the blob worker builds, so the RAO sweep stays off the main thread. The workflow copies the files it needs out of `web/` one by one (`index.html`, `404.html`, the icons `favicon.svg`, `favicon.ico` and `apple-touch-icon.png`, the link-preview picture `og.png`, `_headers`, `cases.js`, `reference_cases.json`, `src/`, `fonts/`) instead of the whole directory, because `web/dist/` is a gitignored build artefact that would otherwise be served at `/dist/index.html`. `404.html` matters for more than looks: without it Pages treats the project as a single-page app and answers every unknown path, `/favicon.ico` once included, with `index.html` and a 200. `og.png` is the spar buoy card from tintan.do (`tools/og/` in tintan-do-site), copied here.

`web/_headers` sets `Cache-Control: no-cache` on everything. That is revalidate before use, not "do not store": a deploy is picked up immediately and unchanged files still answer 304. A long `max-age` would let a browser pair a fresh `index.html` with an old module, and the filenames carry no hash to stop it.

The deploy job needs two settings in the GitHub repository: the variable `CLOUDFLARE_ACCOUNT_ID` and the secret `CLOUDFLARE_API_TOKEN`, a token with Cloudflare Pages edit rights. It runs only on `main` in the `tintando` repository, so a fork's run or a manual run from another branch skips it instead of overwriting the live page.

To try the published layout locally:

```bash
python3 -m http.server 8000 --directory web   # http://localhost:8000
```
